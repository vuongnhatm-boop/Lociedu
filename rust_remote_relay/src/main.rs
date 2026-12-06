mod protocol;

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    http::{Method, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use dashmap::DashMap;
use futures_util::{SinkExt, StreamExt};
use protocol::{
    constant_time_eq, generate_pin, generate_room_code, make_relay_packet, normalize_room_code,
    now_ms, valid_pin, PeerRole, WireEnvelope, MAX_CONTROLLERS_PER_ROOM, MAX_FRAME_BYTES,
    PROTOCOL_NAME, PROTOCOL_VERSION, ROOM_TTL_MS,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::HashMap,
    env,
    net::SocketAddr,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};
use tokio::sync::{mpsc, RwLock};
use tower_http::cors::{Any, CorsLayer};
use tracing::{info, warn};

#[derive(Clone)]
struct PeerHandle {
    id: String,
    role: PeerRole,
    name: String,
    tx: mpsc::Sender<Message>,
}

struct RoomState {
    pin: String,
    persistent: bool,
    host_confirmed_off: bool,
    controller_confirmed_off: bool,
    host: Option<PeerHandle>,
    controllers: HashMap<String, PeerHandle>,
    last_host_state: Option<serde_json::Value>,
    last_activity_ms: u64,
}

struct AppState {
    rooms: DashMap<String, Arc<RwLock<RoomState>>>,
    next_peer_seq: AtomicU64,
}

impl AppState {
    fn new() -> Self {
        Self {
            rooms: DashMap::new(),
            next_peer_seq: AtomicU64::new(1),
        }
    }

    fn alloc_peer_id(&self, role: PeerRole) -> String {
        let n = self.next_peer_seq.fetch_add(1, Ordering::Relaxed);
        format!("{}_{}", role.as_str(), n)
    }
}

#[derive(Deserialize)]
struct WsQuery {
    room: String,
    pin: String,
    role: String,
    #[serde(default)]
    name: Option<String>,
}

#[derive(Serialize)]
struct CreateRoomResponse {
    room: String,
    pin: String,
    #[serde(rename = "expiresInSec")]
    expires_in_sec: u64,
    protocol: &'static str,
}

async fn health_handler(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "service": "loci-remote-relay",
        "protocol": PROTOCOL_NAME,
        "version": PROTOCOL_VERSION,
        "activeRooms": state.rooms.len(),
        "serverTs": now_ms(),
    }))
}

async fn create_room_handler(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let mut code = generate_room_code();
    while state.rooms.contains_key(&code) {
        code = generate_room_code();
    }
    let pin = generate_pin();
    let room = Arc::new(RwLock::new(RoomState {
        pin: pin.clone(),
        persistent: true,
        host_confirmed_off: false,
        controller_confirmed_off: false,
        host: None,
        controllers: HashMap::new(),
        last_host_state: None,
        last_activity_ms: now_ms(),
    }));
    state.rooms.insert(code.clone(), room);
    info!("Created room {} via REST", code);
    Json(CreateRoomResponse {
        room: code,
        pin,
        expires_in_sec: ROOM_TTL_MS / 1000,
        protocol: PROTOCOL_NAME,
    })
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    Query(q): Query<WsQuery>,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    let Some(room_code) = normalize_room_code(&q.room) else {
        return (StatusCode::BAD_REQUEST, "Invalid room code").into_response();
    };
    let Some(role) = PeerRole::from_str_param(&q.role) else {
        return (StatusCode::BAD_REQUEST, "Invalid role (host|controller)").into_response();
    };
    if !valid_pin(&q.pin) {
        return (StatusCode::BAD_REQUEST, "Invalid PIN (4-16 alphanumeric)").into_response();
    }
    let peer_name = q
        .name
        .unwrap_or_else(|| role.as_str().to_string())
        .chars()
        .take(40)
        .collect::<String>();

    ws.max_message_size(MAX_FRAME_BYTES)
        .on_upgrade(move |socket| handle_socket(socket, state, room_code, q.pin, role, peer_name))
}

async fn handle_socket(
    socket: WebSocket,
    state: Arc<AppState>,
    room_code: String,
    pin: String,
    role: PeerRole,
    peer_name: String,
) {
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let (tx, mut rx) = mpsc::channel::<Message>(128);

    // Writer task
    let writer_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if ws_sender.send(msg).await.is_err() {
                break;
            }
        }
    });

    // Get or create room
    let room_arc = state
        .rooms
        .entry(room_code.clone())
        .or_insert_with(|| {
            Arc::new(RwLock::new(RoomState {
                pin: pin.clone(),
                persistent: true,
                host_confirmed_off: false,
                controller_confirmed_off: false,
                host: None,
                controllers: HashMap::new(),
                last_host_state: None,
                last_activity_ms: now_ms(),
            }))
        })
        .clone();

    let peer_id = state.alloc_peer_id(role);
    let peer = PeerHandle {
        id: peer_id.clone(),
        role,
        name: peer_name.clone(),
        tx: tx.clone(),
    };

    let (host_online, ctrl_count, cached_state, host_off, ctrl_off, other_peers) = {
        let mut r = room_arc.write().await;
        if !constant_time_eq(&r.pin, &pin) {
            let err_pkt = make_relay_packet(
                "ERROR",
                &room_code,
                json!({ "code": "INVALID_PIN", "message": "Mã PIN không đúng cho phòng này." }),
            );
            let _ = tx.send(Message::Text(err_pkt.into())).await;
            let _ = tx.send(Message::Close(None)).await;
            return;
        }

        if role == PeerRole::Controller && r.controllers.len() >= MAX_CONTROLLERS_PER_ROOM {
            let err_pkt = make_relay_packet(
                "ERROR",
                &room_code,
                json!({ "code": "ROOM_FULL", "message": "Phòng đã đạt tối đa thiết bị điều khiển." }),
            );
            let _ = tx.send(Message::Text(err_pkt.into())).await;
            let _ = tx.send(Message::Close(None)).await;
            return;
        }

        r.last_activity_ms = now_ms();
        match role {
            PeerRole::Host => {
                if let Some(old_host) = r.host.replace(peer.clone()) {
                    let msg = make_relay_packet(
                        "ERROR",
                        &room_code,
                        json!({ "code": "REPLACED", "message": "Có tab Laptop Host mới thay thế kết nối." }),
                    );
                    let _ = old_host.tx.try_send(Message::Text(msg.into()));
                    let _ = old_host.tx.try_send(Message::Close(None));
                }
            }
            PeerRole::Controller => {
                r.controllers.insert(peer_id.clone(), peer.clone());
            }
        }

        let mut others = Vec::new();
        if role == PeerRole::Controller {
            if let Some(h) = &r.host {
                others.push(h.clone());
            }
        } else {
            others.extend(r.controllers.values().cloned());
        }

        (
            r.host.is_some(),
            r.controllers.len(),
            r.last_host_state.clone(),
            r.host_confirmed_off,
            r.controller_confirmed_off,
            others,
        )
    };

    // Send WELCOME to newly joined peer
    let welcome = make_relay_packet(
        "WELCOME",
        &room_code,
        json!({
            "protocol": PROTOCOL_NAME,
            "peerId": peer_id,
            "role": role.as_str(),
            "persistent": true,
            "hostConfirmedOff": host_off,
            "controllerConfirmedOff": ctrl_off,
            "hostOnline": host_online,
            "controllers": ctrl_count,
        }),
    );
    let _ = tx.send(Message::Text(welcome.into())).await;

    // Replay cached STATE_SYNC immediately when controller joins
    if role == PeerRole::Controller {
        if let Some(st) = cached_state {
            let sync_pkt = make_relay_packet("STATE_SYNC", &room_code, st);
            let _ = tx.send(Message::Text(sync_pkt.into())).await;
        }
    }

    // Notify counterpart peers
    let joined_pkt = make_relay_packet(
        "PEER_JOINED",
        &room_code,
        json!({
            "peerId": peer_id,
            "role": role.as_str(),
            "name": peer_name,
            "hostOnline": host_online,
            "controllers": ctrl_count,
        }),
    );
    for p in other_peers {
        let _ = p.tx.try_send(Message::Text(joined_pkt.clone().into()));
    }

    info!("Room {} +{} ({})", room_code, peer_id, peer_name);

    // Rate limiting window (max 60 msgs / sec)
    let mut window_start_ms = now_ms();
    let mut window_count: u32 = 0;

    while let Some(Ok(frame)) = ws_receiver.next().await {
        let now = now_ms();
        if now.saturating_sub(window_start_ms) >= 1000 {
            window_start_ms = now;
            window_count = 0;
        }
        window_count += 1;
        if window_count > 65 {
            let warn_pkt = make_relay_packet(
                "ERROR",
                &room_code,
                json!({ "code": "RATE_LIMITED", "message": "Vượt quá 60 gói tin/giây." }),
            );
            let _ = tx.try_send(Message::Text(warn_pkt.into()));
            continue;
        }

        match frame {
            Message::Text(txt) => {
                if txt.len() > MAX_FRAME_BYTES {
                    continue;
                }
                let Ok(mut env) = serde_json::from_str::<WireEnvelope>(&txt) else {
                    let bad = make_relay_packet(
                        "ERROR",
                        &room_code,
                        json!({ "code": "BAD_PAYLOAD", "message": "Gói tin JSON không hợp lệ." }),
                    );
                    let _ = tx.try_send(Message::Text(bad.into()));
                    continue;
                };

                // Echo PING directly for low-latency RTT measurement
                if env.msg_type == "PING" {
                    let pong = make_relay_packet(
                        "PONG",
                        &room_code,
                        json!({ "echoTs": env.ts, "serverTs": now }),
                    );
                    let _ = tx.try_send(Message::Text(pong.into()));
                    continue;
                }

                // Xác nhận tắt 2 chiều: mã chỉ bị huỷ khi cả Host và Controller đều xác nhận
                if env.msg_type == "SHUTDOWN_REQUEST"
                    || env.msg_type == "SHUTDOWN_CONFIRM"
                    || env.msg_type == "SHUTDOWN_CANCEL"
                {
                    let (both_off, all_targets, state_pkt, term_pkt) = {
                        let mut r = room_arc.write().await;
                        r.last_activity_ms = now;
                        if env.msg_type == "SHUTDOWN_CANCEL" {
                            r.host_confirmed_off = false;
                            r.controller_confirmed_off = false;
                        } else {
                            match role {
                                PeerRole::Host => r.host_confirmed_off = true,
                                PeerRole::Controller => r.controller_confirmed_off = true,
                            }
                        }
                        let both = r.host_confirmed_off && r.controller_confirmed_off;
                        let st = make_relay_packet(
                            "SHUTDOWN_STATE",
                            &room_code,
                            json!({
                                "hostConfirmedOff": r.host_confirmed_off,
                                "controllerConfirmedOff": r.controller_confirmed_off,
                                "requestedBy": role.as_str(),
                                "cancelled": env.msg_type == "SHUTDOWN_CANCEL",
                            }),
                        );
                        let term = make_relay_packet(
                            "SESSION_TERMINATED",
                            &room_code,
                            json!({ "reason": "mutual_confirm" }),
                        );
                        let mut targets = Vec::new();
                        if let Some(h) = &r.host {
                            targets.push(h.clone());
                        }
                        targets.extend(r.controllers.values().cloned());
                        (both, targets, st, term)
                    };

                    for t in &all_targets {
                        let _ = t.tx.try_send(Message::Text(state_pkt.clone().into()));
                    }
                    if both_off {
                        for t in all_targets {
                            let _ = t.tx.try_send(Message::Text(term_pkt.clone().into()));
                            let _ = t.tx.try_send(Message::Close(None));
                        }
                        state.rooms.remove(&room_code);
                        info!("Room {} terminated by mutual 2-side confirmation", room_code);
                        break;
                    }
                    continue;
                }

                env.room = room_code.clone();
                env.from = Some(role.as_str().to_string());
                let serialized = match serde_json::to_string(&env) {
                    Ok(s) => s,
                    Err(_) => continue,
                };

                let mut r = room_arc.write().await;
                r.last_activity_ms = now;

                match role {
                    PeerRole::Controller => {
                        if let Some(h) = &r.host {
                            let _ = h.tx.try_send(Message::Text(serialized.into()));
                        } else {
                            let err = make_relay_packet(
                                "ERROR",
                                &room_code,
                                json!({ "code": "HOST_OFFLINE", "message": "Laptop Host chưa mở hoặc đang ngắt kết nối." }),
                            );
                            let _ = tx.try_send(Message::Text(err.into()));
                        }
                    }
                    PeerRole::Host => {
                        if env.msg_type == "STATE_SYNC" {
                            r.last_host_state = Some(env.payload.clone());
                        }
                        for c in r.controllers.values() {
                            let _ = c.tx.try_send(Message::Text(serialized.clone().into()));
                        }
                    }
                }
            }
            Message::Ping(v) => {
                let _ = tx.try_send(Message::Pong(v));
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    // Cleanup on disconnect
    let (host_online, ctrl_count, remaining_peers) = {
        let mut r = room_arc.write().await;
        r.last_activity_ms = now_ms();
        match role {
            PeerRole::Host => {
                if r.host.as_ref().map(|h| h.id == peer_id).unwrap_or(false) {
                    r.host = None;
                }
            }
            PeerRole::Controller => {
                r.controllers.remove(&peer_id);
            }
        }
        let mut rem = Vec::new();
        if let Some(h) = &r.host {
            rem.push(h.clone());
        }
        rem.extend(r.controllers.values().cloned());
        (r.host.is_some(), r.controllers.len(), rem)
    };

    let left_pkt = make_relay_packet(
        "PEER_LEFT",
        &room_code,
        json!({
            "peerId": peer_id,
            "role": role.as_str(),
            "hostOnline": host_online,
            "controllers": ctrl_count,
        }),
    );
    for p in remaining_peers {
        let _ = p.tx.try_send(Message::Text(left_pkt.clone().into()));
    }

    drop(tx);
    let _ = writer_task.await;
    info!("Room {} -{}", room_code, peer_id);
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(env::var("RUST_LOG").unwrap_or_else(|_| "info".into()))
        .init();

    let state = Arc::new(AppState::new());

    // Background task: reaps stale empty rooms after ROOM_TTL_MS
    let reaper_state = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(60));
        loop {
            interval.tick().await;
            let cutoff = now_ms().saturating_sub(ROOM_TTL_MS);
            let mut stale = Vec::new();
            for entry in reaper_state.rooms.iter() {
                if let Ok(r) = entry.value().try_read() {
                    // Phòng persistent giữ mã vĩnh viễn cho đến khi cả 2 bên xác nhận tắt
                    if !r.persistent && r.host.is_none() && r.controllers.is_empty() && r.last_activity_ms < cutoff {
                        stale.push(entry.key().clone());
                    }
                }
            }
            for code in stale {
                reaper_state.rooms.remove(&code);
                warn!("Reaped stale room {}", code);
            }
        }
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(Any);

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/api/rooms", post(create_room_handler))
        .route("/ws", get(ws_handler))
        .layer(cors)
        .with_state(state);

    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8787);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    info!("LOCI Remote Rust Relay (LRP/1.0) listening on ws://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");
    axum::serve(listener, app)
        .await
        .expect("Server exited with error");
}

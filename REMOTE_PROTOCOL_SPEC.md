# Đặc tả Giao thức Điều khiển Từ xa Thời gian Thực — **LRP/1.0**
**LOCI Remote Control Protocol (Cross-Network Real-Time WebSocket Relay via Rust)**

---

## 1. Mục tiêu & Kiến trúc (Không cần chung Wi-Fi)

Vì điện thoại (4G/5G) và máy tính (Wi-Fi/LAN sau NAT/Firewall) không nằm trên cùng mạng nội bộ, **LRP/1.0** sử dụng mô hình **Symmetric Cloud WebSocket Relay** viết bằng **Rust (`axum` + `tokio` + `dashmap`)**:

```
┌───────────────────────────┐             wss://relay.domain/ws              ┌───────────────────────────┐
│   ĐIỆN THOẠI (Controller) │ ─────────────────────────────────────────────▶ │     RUST RELAY SERVER     │
│     remote_control.html   │ ◀───────────────────────────────────────────── │  (rust_remote_relay/main) │
│        Mạng 4G / 5G       │    CMD / JOYSTICK / POINTER / PING (JSON)      │  Public WSS Endpoint      │
└───────────────────────────┘                                                └─────────────┬─────────────┘
                                                                                           │ ▲
                                                                CMD / JOYSTICK             │ │ STATE_SYNC / ACK
                                                                (Forward < 15ms)           │ │ (Forward + Cache)
                                                                                           ▼ │
                                                                             ┌───────────────────────────┐
                                                                             │      LAPTOP (Host)        │
                                                                             │ remote_host.html + Bridge │
                                                                             │  (Web LOCI EDU / 3D / 360)│
                                                                             └───────────────────────────┘
```

### Đặc tính kỹ thuật chính
1. **Không cần chung Wi-Fi / Không cần mở port trên Laptop**: Cả Laptop (`host`) và Điện thoại (`controller`) đều chủ động mở kết nối **outbound WebSocket (`wss://`)** tới Rust Relay Server công khai.
2. **Hiệu năng Rust Async**: Server Rust xử lý từng phòng bằng `DashMap<String, Room>` + `tokio::sync::mpsc` bounded channels, định tuyến gói tin không khóa toàn cục (`lock-free lookup`), độ trễ chuyển tiếp < 5–15ms.
3. **Ghép nối tức thì bằng Room Code + PIN**:
   - `room`: Mã phòng 6 ký tự chữ-số dễ nhập (loại bỏ `0/O`, `1/I`).
   - `pin`: Mã PIN 4–6 chữ số xác thực phiên điều khiển; mọi kết nối `controller` phải khớp `pin` do `host` đăng ký.
4. **Cơ chế khôi phục & đồng bộ trạng thái (`STATE_SYNC`)**:
   - Rust Relay giữ bản sao `last_host_state` của mỗi phòng.
   - Khi điện thoại mất sóng 4G và kết nối lại, server tự động đẩy ngay `STATE_SYNC` gần nhất về điện thoại.

---

## 2. Quy trình Bắt tay (Handshake & Pairing)

### 2.1 Tạo phòng qua REST (tuỳ chọn)
```http
POST /api/rooms
Content-Type: application/json
```
Phản hồi `200 OK`:
```json
{
  "room": "K7M4P9",
  "pin": "4821",
  "expiresInSec": 1800,
  "protocol": "lrp/1.0"
}
```

### 2.2 Kết nối WebSocket
- **Laptop (Host)**:
  `GET wss://<relay-host>/ws?room=K7M4P9&pin=4821&role=host&name=Laptop-Trinh-Chieu&proto=lrp/1.0`
- **Điện thoại (Controller)**:
  `GET wss://<relay-host>/ws?room=K7M4P9&pin=4821&role=controller&name=iPhone-Controller&proto=lrp/1.0`

**Quy tắc xác thực ở Relay Server**:
1. Kiểm tra `room` hợp lệ (`4..=12` ký tự ASCII chữ-số, chuẩn hoá UPPERCASE).
2. Nếu `role=host` và phòng chưa tồn tại → tạo phòng mới với `pin` đã gửi (hoặc nâng cấp host nếu trùng `pin`). Nếu sai `pin` với phòng đang có host khác → đóng WS với mã lỗi `4003` (`INVALID_PIN`).
3. Nếu `role=controller`:
   - Phòng chưa có hoặc chưa có host vẫn có thể chờ nếu có `pin` hợp lệ, hoặc server gửi `WELCOME { hostOnline: false }`.
   - Nếu `pin` không khớp `room.pin` → gửi `ERROR { code: "INVALID_PIN" }` rồi đóng WS (`4003`).
4. Khi bắt tay thành công → server gửi gói `WELCOME` cho client mới và gửi `PEER_JOINED` cho các peer cùng phòng.

---

## 3. Khuôn dạng Gói tin Chuẩn (Wire Format v1)

Tất cả gói tin chạy trên WebSocket dạng **UTF-8 JSON** theo schema thống nhất:

```json
{
  "v": 1,
  "type": "CMD",
  "id": "msg_1733500000_a1b2",
  "seq": 42,
  "ts": 1733500000123,
  "room": "K7M4P9",
  "from": "controller",
  "payload": {}
}
```

| Trường | Kiểu | Mô tả |
|---|---|---|
| `v` | `u8` | Phiên bản giao thức, cố định `1` |
| `type` | `string` | Loại thông điệp (`HELLO`, `WELCOME`, `PEER_JOINED`, `PEER_LEFT`, `PING`, `PONG`, `CMD`, `JOYSTICK`, `POINTER`, `STATE_SYNC`, `ACK`, `ERROR`) |
| `id` | `string` | Định danh duy nhất của gói tin (dùng để trả `ACK`) |
| `seq` | `u64` | Số thứ tự tăng dần từ phía gửi (phát hiện mất/lệch gói) |
| `ts` | `u64` | Epoch milliseconds phía gửi (dùng tính RTT & độ trễ) |
| `room` | `string` | Mã phòng |
| `from` | `string?` | Vai trò nguồn (`host`, `controller`, `relay`) |
| `payload` | `object` | Dữ liệu nghiệp vụ theo từng `type` |

---

## 4. Từ điển Thông điệp (`type` & `payload`)

### 4.1 Điều khiển hệ thống & Đo độ trễ
- **`PING`** (bất kỳ bên nào gửi): `{}` → **Rust Relay hoặc peer** phản hồi ngay **`PONG`**: `{ "echoTs": <ts>, "serverTs": <now> }`.
  - Độ trễ hai chiều `RTT = Date.now() - echoTs`.
- **`WELCOME`** (`relay -> client`):
  ```json
  { "peerId": "ctrl_9f2a", "role": "controller", "hostOnline": true, "controllers": 1 }
  ```
- **`PEER_JOINED` / `PEER_LEFT`** (`relay -> room`):
  ```json
  { "peerId": "ctrl_9f2a", "role": "controller", "name": "Phone", "hostOnline": true, "controllers": 1 }
  ```
- **`ERROR`** (`relay -> client`):
  ```json
  { "code": "INVALID_PIN | ROOM_FULL | RATE_LIMITED | BAD_PAYLOAD", "message": "..." }
  ```

### 4.2 Lệnh Điều khiển Rời rạc — `CMD` (`controller -> host`)
| `action` | `value` / tham số | Tác dụng trên Laptop Web |
|---|---|---|
| `open_page` | `"portal_v2.html" \| "app/index.html" \| "khong_gian_360.html" \| "trinh_chieu_loci.html" \| "de_thi.html" \| "review.html"` | Chuyển trang đang hiển thị trên Laptop |
| `switch_tab` | `"overview" \| "spaces" \| "ai" \| "review" \| "exam" \| "pet" \| "connect"` | Chuyển tab ngay trong Portal |
| `select_lesson` | `"bai_6" \| "bai_7" \| "bai_8"` | Chuyển bài học Lịch sử trong Không gian 3D/360° |
| `jump_station` | `1..9` | Bay thẳng camera đến Trạm 1–9 trong Cung điện Loci |
| `next_station` / `prev_station` | `null` | Chuyển tới / lùi trạm kế tiếp |
| `toggle_tour` | `boolean?` | Bật/tắt chế độ Tự động tham quan 3D |
| `slide_next` / `slide_prev` | `null` | Chuyển slide kế tiếp / trước trong `trinh_chieu_loci.html` |
| `scroll` | `{ "dy": -400 \| 400 }` | Cuộn trang web trên Laptop |
| `ai_prompt` | `{ "text": "..." }` | Gửi câu hỏi/lệnh từ điện thoại sang Gia sư AI trên Laptop |
| `open_quiz` | `null` | Mở pop-up / chế độ khảo bài trạm hiện tại |
| `tts_toggle` | `null` | Phát / dừng giọng đọc thuyết minh trên Laptop |
| `fullscreen` | `null` | Bật/tắt toàn màn hình sân khấu trên Laptop |
| `reload` | `null` | Tải lại trang con trên Laptop |

Sau khi thực thi `CMD`, Host gửi lại **`ACK`**:
```json
{ "refId": "msg_1733500000_a1b2", "ok": true, "detail": "Jumped to Trạm 6" }
```

### 4.3 Điều khiển Liên tục 3D/360° — `JOYSTICK` (`controller -> host`)
Gửi ở tần suất tối đa **20 Hz** (mỗi 50ms khi ngón tay chạm joystick/touchpad):
```json
{
  "dx": 0.0,
  "dy": -0.85,
  "lookX": 0.35,
  "lookY": -0.10,
  "sprint": false
}
```
- `dx, dy ∈ [-1.0, 1.0]`: di chuyển ngang/tiến lùi trong không gian 3D.
- `lookX, lookY ∈ [-1.0, 1.0]`: xoay góc nhìn (yaw/pitch) trong 3D & 360° viewer.

### 4.4 Con trỏ Laser & Touchpad — `POINTER` (`controller -> host`)
```json
{
  "kind": "move | click | wheel | hide",
  "normX": 0.52,
  "normY": 0.41,
  "deltaY": 0
}
```
- Hiển thị con trỏ laser đồng bộ trên màn hình Laptop theo tọa độ chuẩn hóa `[0..1]`, hỗ trợ bấm chuột ảo từ xa khi thuyết trình.

### 4.5 Đồng bộ Trạng thái Ngược — `STATE_SYNC` (`host -> relay -> controller`)
Rust Relay lưu cache `last_host_state` mỗi khi nhận `STATE_SYNC` từ Host và gửi tới toàn bộ `controllers`:
```json
{
  "page": "app/index.html",
  "title": "Bài 6: Cách mạng tháng Tám 1945",
  "tab": "spaces",
  "lesson": "bai_6",
  "stationOrder": 6,
  "stationName": "Hà Nội giành chính quyền 19/8/1945",
  "totalStations": 9,
  "slideIndex": 4,
  "updatedAt": 1733500001000
}
```

### 4.6 Phiên Vĩnh viễn & Xác nhận Tắt 2 Chiều (`SHUTDOWN_*`)
Mã ghép nối (`room` + `pin`) mặc định tồn tại **vĩnh viễn** (`persistent: true`), không hết hạn theo thời gian và tự động kết nối lại sau khi F5 hoặc đổi trang trên Laptop/Điện thoại, **cho đến khi cả 2 phía cùng xác nhận tắt**:
- **`SHUTDOWN_REQUEST` / `SHUTDOWN_CONFIRM`** (`host` hoặc `controller -> relay`): đánh dấu cờ xác nhận tắt của phía gửi (`hostConfirmedOff` hoặc `controllerConfirmedOff`).
- **`SHUTDOWN_STATE`** (`relay -> tất cả peer`):
  ```json
  { "hostConfirmedOff": true, "controllerConfirmedOff": false, "requestedBy": "host" }
  ```
- **`SHUTDOWN_CANCEL`** (`bên nào -> relay`): huỷ yêu cầu tắt, đưa cả hai cờ về `false`.
- **`SESSION_TERMINATED`** (`relay -> tất cả peer`): chỉ phát ra khi `hostConfirmedOff === true && controllerConfirmedOff === true`. Lúc này Relay xoá phòng vĩnh viễn và cả Laptop lẫn Điện thoại xoá mã lưu trong `localStorage`.

---

## 5. Bảo mật & Giới hạn Tài nguyên

1. **Giới hạn kích thước khung**: tối đa `32 KB` / message.
2. **Giới hạn tốc độ (Rate limit)**: tối đa `60 msg/giây` mỗi kết nối (vượt quá trả `RATE_LIMITED`, không sập relay).
3. **Phiên vĩnh viễn (Persistent Room)**: phòng đang ghép nối (`persistent: true`) **không bị thu hồi bởi TTL**, chỉ bị xoá khi nhận đủ **xác nhận tắt từ cả 2 phía** (`SESSION_TERMINATED`). Phòng tạm không kích hoạt persistent mới dọn sau 7 ngày nhàn rỗi.
4. **TLS bắt buộc khi chạy Internet**: triển khai sau proxy HTTPS/TLS (Fly.io, Render, Railway, Cloudflare Tunnel, Nginx) để điện thoại 4G/5G và trang HTTPS trên Vercel dùng `wss://` (tránh Mixed Content).

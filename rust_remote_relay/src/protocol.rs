use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::{SystemTime, UNIX_EPOCH};

pub const PROTOCOL_VERSION: u8 = 1;
pub const PROTOCOL_NAME: &str = "lrp/1.0";
pub const MAX_FRAME_BYTES: usize = 32 * 1024;
pub const ROOM_TTL_MS: u64 = 30 * 60 * 1000;
pub const MAX_CONTROLLERS_PER_ROOM: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PeerRole {
    Host,
    Controller,
}

impl PeerRole {
    pub fn from_str_param(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "host" | "laptop" => Some(Self::Host),
            "controller" | "phone" | "mobile" => Some(Self::Controller),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Host => "host",
            Self::Controller => "controller",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WireEnvelope {
    #[serde(default = "default_version")]
    pub v: u8,
    #[serde(rename = "type")]
    pub msg_type: String,
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub seq: u64,
    #[serde(default = "now_ms")]
    pub ts: u64,
    #[serde(default)]
    pub room: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    #[serde(default)]
    pub payload: Value,
}

fn default_version() -> u8 {
    PROTOCOL_VERSION
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn normalize_room_code(raw: &str) -> Option<String> {
    let trimmed = raw.trim().to_ascii_uppercase();
    if trimmed.len() < 4 || trimmed.len() > 12 {
        return None;
    }
    if trimmed.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        Some(trimmed)
    } else {
        None
    }
}

pub fn valid_pin(raw: &str) -> bool {
    let t = raw.trim();
    t.len() >= 4 && t.len() <= 16 && t.bytes().all(|b| b.is_ascii_alphanumeric())
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn generate_room_code() -> String {
    // Loại bỏ ký tự dễ nhầm 0/O, 1/I
    const ALPHABET: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let mut rng = rand::thread_rng();
    (0..6)
        .map(|_| ALPHABET[rng.gen_range(0..ALPHABET.len())] as char)
        .collect()
}

pub fn generate_pin() -> String {
    let mut rng = rand::thread_rng();
    format!("{:04}", rng.gen_range(1000..10000))
}

pub fn make_relay_packet(msg_type: &str, room: &str, payload: Value) -> String {
    let env = WireEnvelope {
        v: PROTOCOL_VERSION,
        msg_type: msg_type.to_string(),
        id: format!("relay_{}", now_ms()),
        seq: 0,
        ts: now_ms(),
        room: room.to_string(),
        from: Some("relay".to_string()),
        payload,
    };
    serde_json::to_string(&env).unwrap_or_else(|_| "{}".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_room_code_normalization() {
        assert_eq!(normalize_room_code(" k7m4p9 "), Some("K7M4P9".into()));
        assert_eq!(normalize_room_code("ab"), None);
        assert_eq!(normalize_room_code("abc$%"), None);
    }

    #[test]
    fn test_constant_time_pin() {
        assert!(constant_time_eq("4821", "4821"));
        assert!(!constant_time_eq("4821", "4822"));
        assert!(!constant_time_eq("4821", "48210"));
    }

    #[test]
    fn test_generated_codes() {
        let code = generate_room_code();
        let pin = generate_pin();
        assert_eq!(code.len(), 6);
        assert!(normalize_room_code(&code).is_some());
        assert!(valid_pin(&pin));
    }
}

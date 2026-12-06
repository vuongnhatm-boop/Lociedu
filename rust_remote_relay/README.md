# LOCI Remote Rust Relay (`LRP/1.0`)

Server WebSocket Relay hiệu năng cao viết bằng **Rust (`axum` + `tokio` + `dashmap`)**, cho phép **điện thoại điều khiển web trên laptop theo thời gian thực qua Internet mà không cần chung Wi-Fi**.

## Chạy trên máy cục bộ (nếu đã cài Rust `cargo`)
```bash
cd rust_remote_relay
cargo test
cargo run --release
# Server chạy tại: ws://0.0.0.0:8787/ws
```

### Đưa ra Internet không cần chung Wi-Fi ngay lập tức (Cloudflare Quick Tunnel)
```bash
cloudflared tunnel --url http://localhost:8787
# Copy URL https://xxxx.trycloudflare.com -> đổi thành wss://xxxx.trycloudflare.com/ws
```

## Deploy miễn phí cố định (Fly.io / Render / Docker)
- **Fly.io** (chọn Singapore `sin` cho độ trễ thấp nhất về VN):
  ```bash
  cd rust_remote_relay
  fly launch --no-deploy
  fly deploy
  # URL chuẩn: wss://loci-remote-relay.fly.dev/ws
  ```
- **Render / Railway**: trỏ trực tiếp tới thư mục `rust_remote_relay` (dùng `Dockerfile` có sẵn).

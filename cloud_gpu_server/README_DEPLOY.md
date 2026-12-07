# LOCI EDU Cloud GPU Rendering / Pixel Streaming Server

Máy chủ render 3D phía Server (Chromium + ANGLE Vulkan/D3D11/EGL Hardware GPU) truyền luồng hình ảnh (WebRTC + WebSocket JPEG Adaptive) về điện thoại / máy yếu với cơ chế **Tự động làm mặc định** (tự động stream khi có máy chủ GPU khả dụng, tự động quay về WebGL máy nếu chưa cấu hình hoặc mất kết nối).

## 1. Kiến trúc hoạt động
- **Server (`server.js`):** Phục vụ toàn bộ file `.glb` Bài 6, 7, 8 qua loopback `127.0.0.1` (<1ms), mở phiên Chromium dùng phần cứng GPU (`--use-angle=vulkan` / `--use-angle=d3d11`), phát luồng WebRTC (nếu thông mạng P2P/STUN) kèm kênh dự phòng Binary JPEG điều tiết theo `ack` (`max 2 frames in flight`), và nhận lệnh chuột / chạm cảm ứng / phím W-A-S-D / joystick / chuyển trạm từ client.
- **Web Client (`loci_cloud_gpu.js`):** Tự động dò `GET <serverUrl>/health` trong 1.2 giây ở chế độ mặc định **Tự động**. Khi Server sẵn sàng, tắt vòng render WebGL trên máy người dùng để tiết kiệm pin/RAM và phát hình ảnh trực tiếp từ Server GPU.

---

## 2. Chạy nhanh trên máy cá nhân có card NVIDIA (Windows / Linux)

### Cách 1: Chạy trực tiếp bằng Node.js
```bash
cd d:\NCKH\cloud_gpu_server
npm start
```
Kiểm tra máy chủ đang chạy: mở `http://127.0.0.1:8788/health`.

### Đưa ra Internet HTTPS/WSS cho điện thoại ngoài mạng truy cập (Cloudflare Tunnel)
1. Cài `cloudflared` (miễn phí, không cần mua tên miền riêng):
   ```bash
   cloudflared tunnel --url http://127.0.0.1:8788
   ```
2. Copy link `https://xxxx.trycloudflare.com` dán vào:
   - Tạm thời để test trên điện thoại: bấm nút **Đồ họa** góc phải dưới → nhập URL vào ô **GPU Server URL** → **Lưu & Kết nối** (hoặc mở URL `?gpu_server=https://xxxx.trycloudflare.com`).
   - Áp dụng **Tự động mặc định** cho mọi học sinh: điền URL cố định vào `defaultServerUrl` trong `loci_cloud_gpu_config.js` (và `app/loci_cloud_gpu_config.js`) rồi push lên GitHub.

---

## 3. Deploy lên GPU Cloud (RunPod / Vast.ai / GCP / AWS)

### RunPod hoặc Vast.ai (NVIDIA T4 / RTX 3090 / RTX 4090)
1. Thuê Pod có GPU NVIDIA (hình ảnh Docker có NVIDIA Container Toolkit), clone repo:
   ```bash
   git clone https://github.com/vuongnhatm-boop/Lociedu.git
   cd Lociedu
   docker compose -f cloud_gpu_server/docker-compose.yml up -d --build
   ```
2. Mở port TCP `8788` (RunPod cấp sẵn proxy HTTPS `https://<pod-id>-8788.proxy.runpod.net`), lấy URL đó điền vào `defaultServerUrl` trong `loci_cloud_gpu_config.js`.

### GCP Compute Engine (L4 / T4) hoặc AWS EC2 (`g4dn.xlarge`) + HTTPS/WSS tự động
1. Cài Docker + NVIDIA Container Toolkit trên VM Ubuntu.
2. Chạy container:
   ```bash
   docker compose -f cloud_gpu_server/docker-compose.yml up -d --build
   ```
3. Đặt Reverse Proxy **Caddy** (tự cấp SSL Let's Encrypt hỗ trợ WSS):
   ```caddyfile
   gpu.lociedu.com {
       reverse_proxy 127.0.0.1:8788
   }
   ```
4. Điền `'https://gpu.lociedu.com'` vào `defaultServerUrl` trong `loci_cloud_gpu_config.js` và `app/loci_cloud_gpu_config.js`.

---

## 4. Tối ưu 4G & Wi-Fi (Biến môi trường)
- `GPU_MODE`: `hardware` (card NVIDIA/D3D11/Vulkan), `software` (chỉ test khi không có GPU), `auto` (mặc định tự nhận).
- `MAX_SESSIONS`: Số người dùng stream đồng thời tối đa trên 1 GPU (mặc định `4`, máy T4/L4 nên đặt `6–10`).
- `IDLE_TIMEOUT_MS`: Tự đóng tab GPU nếu người dùng không thao tác quá 3 phút (`180000`).
- **3 cấu hình băng thông sẵn có cho client:**
  - `4g`: `640×360 @ 24 FPS` (JPEG 58% — tiết kiệm dung lượng 4G, vẫn mượt).
  - `balanced`: `960×540 @ 30 FPS` (JPEG 70% — mặc định cho 4G+/Wi-Fi).
  - `wifi_hd`: `1280×720 @ 50 FPS` (JPEG 80% / WebRTC — sắc nét cho Wi-Fi).

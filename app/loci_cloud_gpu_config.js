/**
 * LOCI EDU - Cấu hình Cloud GPU Rendering (Pixel Streaming)
 * - defaultMode: 'auto' (Tự động làm mặc định: tự kết nối GPU Server nếu khả dụng,
 *   im lặng chạy WebGL trên máy nếu chưa cấu hình server hoặc server không phản hồi).
 */
window.LOCI_CLOUD_GPU_CONFIG = Object.assign({
  defaultMode: 'auto', // 'auto' | 'cloud' | 'local'
  defaultServerUrl: '', // Điền URL GPU Server cố định (VD: 'https://gpu.lociedu.com') khi đã deploy
  defaultQuality: 'auto', // 'auto' | '4g' | 'balanced' | 'wifi_hd'
  probeTimeoutMs: 3500,
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
}, window.LOCI_CLOUD_GPU_CONFIG || {});

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { URL } = require('node:url');

function reqPkg(name) {
  try {
    return require(name);
  } catch (_) {
    return require(path.resolve(__dirname, '..', 'node_modules', name));
  }
}

const express = reqPkg('express');
const { WebSocketServer } = reqPkg('ws');
const puppeteer = reqPkg('puppeteer-core');

const PORT = process.env.PORT !== undefined ? Number(process.env.PORT) : 8788;
const HOST = process.env.HOST || '0.0.0.0';
const STATIC_ROOT = path.resolve(process.env.STATIC_ROOT || path.resolve(__dirname, '..'));
const GPU_MODE = (process.env.GPU_MODE || 'auto').toLowerCase(); // 'hardware' | 'software' | 'auto'
const MAX_SESSIONS = Math.max(1, Number(process.env.MAX_SESSIONS || 4));
const IDLE_TIMEOUT_MS = Math.max(30000, Number(process.env.IDLE_TIMEOUT_MS || 180000));
const START_TIME = Date.now();

let ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];
if (process.env.ICE_SERVERS_JSON) {
  try {
    const parsed = JSON.parse(process.env.ICE_SERVERS_JSON);
    if (Array.isArray(parsed) && parsed.length) ICE_SERVERS = parsed;
  } catch (e) {
    console.warn('[CloudGPU] Invalid ICE_SERVERS_JSON:', e.message);
  }
}

const QUALITY_PRESETS = {
  '4g': { id: '4g', label: '4G Tiết kiệm (Mượt)', width: 640, height: 360, fps: 24, jpegQuality: 58 },
  'balanced': { id: 'balanced', label: 'Cân bằng (Wi-Fi / 4G+)', width: 960, height: 540, fps: 30, jpegQuality: 70 },
  'wifi_hd': { id: 'wifi_hd', label: 'Wi-Fi HD (Nét cao)', width: 1280, height: 720, fps: 50, jpegQuality: 80 }
};

function clampPreset(qualityKey, reqW, reqH) {
  const base = QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.balanced;
  const maxW = base.width;
  const maxH = base.height;
  let w = Number(reqW) || maxW;
  let h = Number(reqH) || maxH;
  const ratio = Math.min(1, maxW / Math.max(1, w), maxH / Math.max(1, h));
  w = Math.max(320, Math.round((w * ratio) / 2) * 2);
  h = Math.max(200, Math.round((h * ratio) / 2) * 2);
  return { ...base, width: w, height: h };
}

function findChromeExecutable() {
  const envPath = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const candidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function resolveGpuArgs() {
  const isWin = process.platform === 'win32';
  const common = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required',
    '--enable-webgl',
    '--ignore-gpu-blocklist'
  ];
  if (GPU_MODE === 'software') {
    return {
      backend: 'swiftshader-webgl',
      args: [...common, '--use-gl=angle', '--use-angle=swiftshader']
    };
  }
  const hasNvidiaLinux = !isWin && (fs.existsSync('/dev/nvidia0') || fs.existsSync('/usr/bin/nvidia-smi'));
  if (GPU_MODE === 'hardware' || isWin || hasNvidiaLinux) {
    return {
      backend: isWin ? 'angle-d3d11' : (hasNvidiaLinux ? 'angle-vulkan-egl' : 'angle-gl'),
      args: [
        ...common,
        '--enable-gpu',
        '--use-gl=angle',
        ...(isWin ? ['--use-angle=d3d11'] : (hasNvidiaLinux ? ['--use-angle=vulkan', '--enable-features=Vulkan'] : [])),
        '--enable-unsafe-swiftshader'
      ]
    };
  }
  return {
    backend: 'auto-swiftshader',
    args: [...common, '--use-gl=angle', '--use-angle=swiftshader']
  };
}

let sharedBrowser = null;
let browserLaunchPromise = null;
let gpuBackendName = resolveGpuArgs().backend;
const sessions = new Map();

async function ensureBrowser() {
  if (sharedBrowser && sharedBrowser.connected) return sharedBrowser;
  if (browserLaunchPromise) return browserLaunchPromise;
  browserLaunchPromise = (async () => {
    const exe = findChromeExecutable();
    if (!exe) {
      throw new Error('Không tìm thấy Chrome/Chromium. Hãy đặt biến môi trường CHROME_PATH.');
    }
    const gpuCfg = resolveGpuArgs();
    gpuBackendName = gpuCfg.backend;
    console.log(`[CloudGPU] Launching Chromium (${exe}) with backend=${gpuBackendName}`);
    const browser = await puppeteer.launch({
      headless: 'new',
      executablePath: exe,
      userDataDir: path.join(os.tmpdir(), 'loci_cgpu_' + process.pid),
      args: gpuCfg.args,
      defaultViewport: null
    });
    browser.on('disconnected', () => {
      sharedBrowser = null;
    });
    sharedBrowser = browser;
    return browser;
  })();
  try {
    return await browserLaunchPromise;
  } finally {
    browserLaunchPromise = null;
  }
}

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2'
};

const app = express();
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'loci-cloud-gpu',
    gpuMode: GPU_MODE,
    gpuBackend: gpuBackendName,
    activeSessions: sessions.size,
    maxSessions: MAX_SESSIONS,
    codecs: ['webrtc', 'ws-jpeg'],
    uptimeSec: Math.round((Date.now() - START_TIME) / 1000)
  });
});

app.get('/api/presets', (req, res) => {
  res.json({ presets: Object.values(QUALITY_PRESETS), iceServers: ICE_SERVERS });
});

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let reqPath;
  try {
    reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (_) {
    return res.status(400).end('Bad path');
  }
  const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  let fp = path.resolve(STATIC_ROOT, rel);
  if (!fp.startsWith(STATIC_ROOT)) return res.status(403).end('Forbidden');
  if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) fp = path.join(fp, 'index.html');
  if (!fs.existsSync(fp)) return next();
  const ext = path.extname(fp).toLowerCase();
  res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream');
  res.setHeader('Content-Length', fs.statSync(fp).size);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(fp).pipe(res);
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/stream' });

let actualPort = PORT;

function buildWorkerUrl(params) {
  const space = params.get('space') || 'app';
  const lesson = params.get('lesson') || 'bai_6';
  const mode = params.get('mode') || 'study';
  const base = `http://127.0.0.1:${actualPort}`;
  if (space === '360') {
    return `${base}/khong_gian_360.html?preview=guest&direct=1&cloud_render_worker=1`;
  }
  if (space === 'cung_dien') {
    return `${base}/cung_dien_ky_uc.html?preview=guest&direct=1&cloud_render_worker=1`;
  }
  return `${base}/app/index.html?lesson=${encodeURIComponent(lesson)}&skip_start=1&direct=1&mode=${encodeURIComponent(mode)}&cloud_render_worker=1`;
}

wss.on('connection', async (ws, req) => {
  const fullUrl = new URL(req.url || '/ws/stream', `http://127.0.0.1:${actualPort}`);
  const params = fullUrl.searchParams;

  if (sessions.size >= MAX_SESSIONS) {
    ws.send(JSON.stringify({ type: 'error', code: 'SERVER_FULL', message: 'Máy chủ GPU đang phục vụ tối đa phiên. Tự động dùng WebGL máy.' }));
    ws.close(1013, 'Server full');
    return;
  }

  const sessionId = 'cgpu_' + Math.random().toString(36).slice(2, 9);
  const qualityKey = params.get('quality') || 'balanced';
  let preset = clampPreset(qualityKey, params.get('w'), params.get('h'));

  const session = {
    id: sessionId,
    ws,
    page: null,
    cdp: null,
    closed: false,
    inFlightFrames: 0,
    lastAckedSeq: 0,
    framesSent: 0,
    lastActivity: Date.now(),
    mouseDownButtons: 0,
    preset,
    screencastActive: false,
    webrtcActive: false,
    idleTimer: null
  };
  sessions.set(sessionId, session);
  console.log(`[CloudGPU] Session ${sessionId} opened (space=${params.get('space') || 'app'}, lesson=${params.get('lesson') || 'bai_6'})`);

  const safeSendJson = (obj) => {
    if (!session.closed && ws.readyState === 1) {
      try { ws.send(JSON.stringify(obj)); } catch (_) {}
    }
  };

  const cleanupSession = async () => {
    if (session.closed) return;
    session.closed = true;
    sessions.delete(sessionId);
    if (session.idleTimer) clearInterval(session.idleTimer);
    try {
      if (session.cdp && session.screencastActive) {
        await session.cdp.send('Page.stopScreencast').catch(() => {});
      }
    } catch (_) {}
    try { if (session.cdp) await session.cdp.detach().catch(() => {}); } catch (_) {}
    try { if (session.page && !session.page.isClosed()) await session.page.close().catch(() => {}); } catch (_) {}
    console.log(`[CloudGPU] Session ${sessionId} closed (active=${sessions.size})`);
  };

  session.idleTimer = setInterval(() => {
    if (Date.now() - session.lastActivity > IDLE_TIMEOUT_MS) {
      safeSendJson({ type: 'error', code: 'IDLE_TIMEOUT', message: 'Phiên Cloud GPU tạm dừng do không thao tác.' });
      try { ws.close(1000, 'Idle timeout'); } catch (_) {}
      cleanupSession();
    }
  }, 15000);

  const handleInputMessage = async (msg) => {
    session.lastActivity = Date.now();
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ping') {
      safeSendJson({ type: 'pong', t: msg.t, serverTime: Date.now(), fps: session.preset.fps, transport: session.webrtcActive ? 'webrtc' : 'ws-jpeg' });
      return;
    }
    if (msg.type === 'ack') {
      session.inFlightFrames = Math.max(0, session.inFlightFrames - 1);
      return;
    }
    if (!session.page || !session.cdp || session.page.isClosed()) return;

    try {
      if (msg.type === 'pointer') {
        const x = Math.round(Math.max(0, Math.min(1, Number(msg.nx || 0))) * session.preset.width);
        const y = Math.round(Math.max(0, Math.min(1, Number(msg.ny || 0))) * session.preset.height);
        const btnMap = { 0: 'left', 1: 'middle', 2: 'right' };
        const button = btnMap[msg.button] || 'left';
        if (msg.action === 'down') {
          session.mouseDownButtons = msg.buttons || 1;
          await session.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: session.mouseDownButtons, clickCount: 1 });
        } else if (msg.action === 'move') {
          await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: session.mouseDownButtons ? button : 'none', buttons: msg.buttons ?? session.mouseDownButtons });
        } else if (msg.action === 'up') {
          session.mouseDownButtons = 0;
          await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1 });
        }
      } else if (msg.type === 'wheel') {
        const x = Math.round(Math.max(0, Math.min(1, Number(msg.nx ?? 0.5))) * session.preset.width);
        const y = Math.round(Math.max(0, Math.min(1, Number(msg.ny ?? 0.5))) * session.preset.height);
        await session.cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x,
          y,
          deltaX: Number(msg.dx || 0),
          deltaY: Number(msg.dy || 0)
        });
      } else if (msg.type === 'key') {
        const type = msg.action === 'up' ? 'keyUp' : 'keyDown';
        await session.cdp.send('Input.dispatchKeyEvent', {
          type,
          key: msg.key || '',
          code: msg.code || ''
        });
      } else if (msg.type === 'joystick') {
        await session.page.evaluate((d) => {
          if (window.Loci3DRemoteAPI && typeof window.Loci3DRemoteAPI.applyJoystick === 'function') {
            window.Loci3DRemoteAPI.applyJoystick(d.dx, d.dy, d.lookX, d.lookY, d.sprint);
          } else if (window.Loci360Bridge && typeof window.Loci360Bridge.applyJoystick === 'function') {
            window.Loci360Bridge.applyJoystick(d.dx, d.dy, d.lookX, d.lookY);
          }
        }, { dx: Number(msg.dx || 0), dy: Number(msg.dy || 0), lookX: Number(msg.lookX || 0), lookY: Number(msg.lookY || 0), sprint: !!msg.sprint });
      } else if (msg.type === 'station') {
        await session.page.evaluate((d) => {
          if (d.action === 'next') {
            if (window.Loci3DRemoteAPI && window.Loci3DRemoteAPI.nextStation) window.Loci3DRemoteAPI.nextStation();
            else if (window.Loci360Bridge && window.Loci360Bridge.nextStation) window.Loci360Bridge.nextStation();
          } else if (d.action === 'prev') {
            if (window.Loci3DRemoteAPI && window.Loci3DRemoteAPI.prevStation) window.Loci3DRemoteAPI.prevStation();
            else if (window.Loci360Bridge && window.Loci360Bridge.prevStation) window.Loci360Bridge.prevStation();
          } else if (d.action === 'jump') {
            if (typeof window.jumpToStationOrder === 'function') window.jumpToStationOrder(Number(d.order || 1));
            else if (window.Loci3DRemoteAPI && window.Loci3DRemoteAPI.jumpStation) window.Loci3DRemoteAPI.jumpStation(Number(d.order || 1));
            else if (window.Loci360Bridge && window.Loci360Bridge.jumpStation) window.Loci360Bridge.jumpStation(Number(d.order || 1));
          }
        }, msg);
      } else if (msg.type === 'lesson') {
        const nextUrl = buildWorkerUrl(new URLSearchParams({
          space: params.get('space') || 'app',
          lesson: msg.lesson || 'bai_6',
          mode: params.get('mode') || 'study'
        }));
        await session.page.goto(nextUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      } else if (msg.type === 'resize') {
        session.preset = clampPreset(msg.quality || qualityKey, msg.w, msg.h);
        await session.page.setViewport({ width: session.preset.width, height: session.preset.height, deviceScaleFactor: 1 });
        if (session.screencastActive) {
          await session.cdp.send('Page.stopScreencast').catch(() => {});
          await session.cdp.send('Page.startScreencast', {
            format: 'jpeg',
            quality: session.preset.jpegQuality,
            maxWidth: session.preset.width,
            maxHeight: session.preset.height,
            everyNthFrame: 1
          });
        }
        safeSendJson({ type: 'preset_applied', preset: session.preset });
      } else if (msg.type === 'webrtc_answer' && msg.sdp) {
        await session.page.evaluate(async (sdp) => {
          if (window.__lociCloudGpuAcceptAnswer) await window.__lociCloudGpuAcceptAnswer(sdp);
        }, msg.sdp);
      } else if (msg.type === 'webrtc_ice' && msg.candidate) {
        await session.page.evaluate(async (cand) => {
          if (window.__lociCloudGpuAddIce) await window.__lociCloudGpuAddIce(cand);
        }, msg.candidate);
      }
    } catch (err) {
      if (!session.closed) console.warn(`[CloudGPU] Input error (${msg.type}):`, err.message);
    }
  };

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    try {
      const parsed = JSON.parse(data.toString('utf8'));
      handleInputMessage(parsed);
    } catch (_) {}
  });
  ws.on('close', cleanupSession);
  ws.on('error', cleanupSession);

  try {
    safeSendJson({ type: 'status', phase: 'launching_gpu', message: 'Đang khởi tạo máy chủ GPU 3D...', preset, gpuBackend: gpuBackendName });
    const browser = await ensureBrowser();
    if (session.closed) return;

    const page = await browser.newPage();
    session.page = page;
    await page.setViewport({ width: preset.width, height: preset.height, deviceScaleFactor: 1 });

    // Expose WebRTC signaling & fast DataChannel input hooks from worker browser to WS server
    await page.exposeFunction('__lociServerSendSignal', (payload) => {
      if (payload && payload.type === 'webrtc_state') {
        session.webrtcActive = (payload.state === 'connected');
      }
      safeSendJson(payload);
    });
    await page.exposeFunction('__lociServerDataChannelMsg', (jsonStr) => {
      try { handleInputMessage(JSON.parse(jsonStr)); } catch (_) {}
    });

    const workerUrl = buildWorkerUrl(params);
    safeSendJson({ type: 'status', phase: 'loading_scene', message: 'Đang nạp mô hình 3D trên GPU Server...', url: workerUrl });
    await page.goto(workerUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (session.closed) return;

    // Wait briefly until Three.js renderer & canvas exist
    await page.waitForFunction(() => !!document.querySelector('canvas'), { timeout: 15000 }).catch(() => {});

    const cdp = await page.createCDPSession();
    session.cdp = cdp;

    // Start low-latency backpressure-paced JPEG Screencast immediately so frames arrive at <150ms
    cdp.on('Page.screencastFrame', async (ev) => {
      if (session.closed) return;
      try {
        await cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId });
      } catch (_) {}
      // If WebRTC is actively flowing OR client buffer has >= 2 unacked frames, drop extra screencast frames
      if (session.webrtcActive || session.inFlightFrames >= 2 || ws.readyState !== 1) return;
      try {
        const imgBuf = Buffer.from(ev.data, 'base64');
        session.inFlightFrames++;
        session.framesSent++;
        ws.send(imgBuf, { binary: true });
      } catch (_) {}
    });

    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: preset.jpegQuality,
      maxWidth: preset.width,
      maxHeight: preset.height,
      everyNthFrame: 1
    });
    session.screencastActive = true;

    safeSendJson({
      type: 'ready',
      sessionId,
      preset,
      gpuBackend: gpuBackendName,
      iceServers: ICE_SERVERS
    });

    // Attempt WebRTC canvas stream upgrade in parallel (client accepts Offer if P2P ICE succeeds)
    if (params.get('webrtc') !== '0') {
      await page.evaluate(async (cfg) => {
        try {
          const canvas = (window.renderer && window.renderer.domElement) || document.querySelector('canvas');
          if (!canvas || typeof canvas.captureStream !== 'function' || typeof RTCPeerConnection === 'undefined') return;
          const stream = canvas.captureStream(cfg.fps || 30);
          const pc = new RTCPeerConnection({ iceServers: cfg.iceServers || [] });
          stream.getTracks().forEach((t) => pc.addTrack(t, stream));
          const dc = pc.createDataChannel('loci_input', { ordered: false, maxRetransmits: 0 });
          dc.onmessage = (ev) => {
            if (typeof window.__lociServerDataChannelMsg === 'function') {
              window.__lociServerDataChannelMsg(ev.data);
            }
          };
          pc.onicecandidate = (ev) => {
            if (ev.candidate && typeof window.__lociServerSendSignal === 'function') {
              window.__lociServerSendSignal({ type: 'webrtc_ice', candidate: ev.candidate });
            }
          };
          pc.onconnectionstatechange = () => {
            if (typeof window.__lociServerSendSignal === 'function') {
              window.__lociServerSendSignal({ type: 'webrtc_state', state: pc.connectionState });
            }
          };
          window.__lociCloudGpuAcceptAnswer = async (sdp) => {
            await pc.setRemoteDescription(sdp);
          };
          window.__lociCloudGpuAddIce = async (cand) => {
            try { await pc.addIceCandidate(cand); } catch (_) {}
          };
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          window.__lociServerSendSignal({ type: 'webrtc_offer', sdp: pc.localDescription });
        } catch (err) {
          console.warn('[Worker WebRTC] fallback ws-jpeg:', err && err.message);
        }
      }, { fps: preset.fps, iceServers: ICE_SERVERS });
    }
  } catch (err) {
    console.error(`[CloudGPU] Session ${sessionId} error:`, err.message);
    safeSendJson({ type: 'error', code: 'STREAM_INIT_FAILED', message: err.message });
    cleanupSession();
  }
});

// Listen for WebRTC state notifications to pause/resume JPEG screencast cleanly
wss.on('headers', () => {});

server.listen(PORT, HOST, () => {
  actualPort = server.address().port;
  console.log(`[LOCI Cloud GPU Server] Listening on http://${HOST}:${actualPort} (ws://127.0.0.1:${actualPort}/ws/stream)`);
  console.log(`[LOCI Cloud GPU Server] STATIC_ROOT=${STATIC_ROOT} | GPU_MODE=${GPU_MODE} | MAX_SESSIONS=${MAX_SESSIONS}`);
});

async function shutdown() {
  console.log('\n[CloudGPU] Shutting down...');
  for (const s of sessions.values()) {
    try { if (s.page && !s.page.isClosed()) await s.page.close(); } catch (_) {}
  }
  try { if (sharedBrowser) await sharedBrowser.close(); } catch (_) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

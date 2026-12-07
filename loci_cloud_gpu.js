/**
 * LOCI EDU - Cloud GPU Pixel Streaming Client
 * - Mặc định 'auto': tự động kiểm tra GPU Server; nếu sẵn sàng thì stream 3D từ GPU Server,
 *   nếu chưa cấu hình hoặc mất kết nối thì giữ nguyên/tự chuyển về WebGL trên máy người dùng.
 * - Hỗ trợ đồng thời WebRTC VP8/H.264 + DataChannel và kênh Binary JPEG điều tiết ack cho 4G/Wi-Fi.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.LociCloudGPU) return;

  var IS_WORKER = /[?&]cloud_render_worker=1(?:&|$)/i.test(window.location.search || '');
  if (IS_WORKER) {
    try {
      var wkStyle = document.createElement('style');
      wkStyle.id = 'loci-cloud-worker-css';
      wkStyle.textContent = [
        '#loci-gfx-widget, #loci-pwa-setup-dock, #loci-mobile-fs-pill, #btn-toggle-clean-ui, #lm-root { display: none !important; }'
      ].join('\n');
      (document.head || document.documentElement).appendChild(wkStyle);
    } catch (_) {}
    window.LOCI_HIDE_GFX_WIDGET = true;
    window.LociCloudGPU = {
      isWorker: true,
      getMode: function () { return 'local'; },
      isStreaming: function () { return false; }
    };
    return;
  }

  var CFG = window.LOCI_CLOUD_GPU_CONFIG || {};
  var MODE_KEY = 'loci_cloud_gpu_mode';
  var URL_KEY = 'loci_cloud_gpu_url';
  var QUAL_KEY = 'loci_cloud_gpu_quality';

  function getStored(k, fb) {
    try { var v = localStorage.getItem(k); return v !== null && v !== '' ? v : fb; } catch (_) { return fb; }
  }
  function setStored(k, v) {
    try {
      if (v === '' || v === null || v === undefined) localStorage.removeItem(k);
      else localStorage.setItem(k, String(v));
    } catch (_) {}
  }

  function normalizeServerUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    s = s.replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(s)) {
      if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(s)) s = 'http://' + s;
      else s = 'https://' + s;
    }
    return s;
  }

  function getUrlParamGpu() {
    try {
      var sp = new URLSearchParams(window.location.search || '');
      return normalizeServerUrl(sp.get('gpu_server') || '');
    } catch (_) { return ''; }
  }

  var urlParamServer = getUrlParamGpu();
  if (urlParamServer) setStored(URL_KEY, urlParamServer);

  var state = {
    mode: getStored(MODE_KEY, CFG.defaultMode || 'auto'),
    serverUrl: urlParamServer || normalizeServerUrl(getStored(URL_KEY, CFG.defaultServerUrl || '')),
    quality: getStored(QUAL_KEY, CFG.defaultQuality || 'auto'),
    streaming: false,
    connecting: false,
    transport: 'none', // 'webrtc' | 'ws-jpeg' | 'none'
    rttMs: 0,
    fps: 0,
    framesReceived: 0,
    gpuBackend: '',
    lastStatusText: 'Chưa cấu hình máy chủ GPU',
    ws: null,
    pc: null,
    dc: null,
    pingTimer: null,
    fpsTimer: null,
    stageEl: null,
    videoEl: null,
    canvasEl: null,
    hudMetaEl: null,
    pauseWatchTimer: null
  };

  function detectContext() {
    var p = (window.location.pathname || '').toLowerCase();
    var sp = new URLSearchParams(window.location.search || '');
    var space = 'app';
    if (p.indexOf('khong_gian_360') !== -1 || p.indexOf('/360') !== -1) space = '360';
    else if (p.indexOf('cung_dien_ky_uc') !== -1) space = 'cung_dien';
    var lesson = sp.get('lesson') || 'bai_6';
    var mode = sp.get('mode') || 'study';
    return { space: space, lesson: lesson, mode: mode };
  }

  function pickAdaptiveQuality() {
    if (state.quality && state.quality !== 'auto') return state.quality;
    try {
      var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn) {
        if (conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === '3g' || conn.effectiveType === 'slow-2g') {
          return '4g';
        }
        if (conn.effectiveType === '4g' && (conn.downlink || 10) < 6) {
          return 'balanced';
        }
      }
    } catch (_) {}
    var isMob = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    return isMob ? 'balanced' : 'wifi_hd';
  }

  async function probeServer(url) {
    var base = normalizeServerUrl(url || state.serverUrl);
    if (!base) return { ok: false, reason: 'NO_URL' };
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctrl) ctrl.abort(); }, Number(CFG.probeTimeoutMs || 3500));
    try {
      var res = await fetch(base + '/health', {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) return { ok: false, reason: 'HTTP_' + res.status };
      var json = await res.json();
      if (!json || !json.ok) return { ok: false, reason: 'INVALID_HEALTH' };
      if (Number(json.activeSessions || 0) >= Number(json.maxSessions || 99)) {
        return { ok: false, reason: 'SERVER_FULL', data: json };
      }
      return { ok: true, data: json };
    } catch (err) {
      return { ok: false, reason: err && err.name === 'AbortError' ? 'TIMEOUT' : 'UNREACHABLE' };
    } finally {
      clearTimeout(tm);
    }
  }

  function pauseLocalWebGL(paused) {
    try {
      if (state.pauseWatchTimer) {
        clearInterval(state.pauseWatchTimer);
        state.pauseWatchTimer = null;
      }
      if (paused) {
        window.__lociLocalRenderPaused = true;
        if (window.renderer && typeof window.renderer.setAnimationLoop === 'function') {
          window.renderer.setAnimationLoop(null);
        } else {
          var elapsed = 0;
          state.pauseWatchTimer = setInterval(function () {
            elapsed += 200;
            if (!state.streaming && !state.connecting) {
              clearInterval(state.pauseWatchTimer);
              state.pauseWatchTimer = null;
              return;
            }
            if (window.renderer && typeof window.renderer.setAnimationLoop === 'function') {
              window.renderer.setAnimationLoop(null);
              clearInterval(state.pauseWatchTimer);
              state.pauseWatchTimer = null;
            } else if (elapsed >= 15000) {
              clearInterval(state.pauseWatchTimer);
              state.pauseWatchTimer = null;
            }
          }, 200);
        }
      } else if (window.__lociLocalRenderPaused) {
        window.__lociLocalRenderPaused = false;
        if (typeof window.animate === 'function') {
          window.animate();
        } else {
          // Trigger visibilitychange/resize so pages without global animate() resume smoothly
          window.dispatchEvent(new Event('resize'));
        }
      }
    } catch (_) {}
  }

  function injectStageStyles() {
    if (document.getElementById('loci-cgpu-style')) return;
    var st = document.createElement('style');
    st.id = 'loci-cgpu-style';
    st.textContent = [
      '#loci-cloud-gpu-stage{position:fixed;inset:0;z-index:2147483645;background:#070b14;display:none;flex-direction:column;user-select:none;touch-action:none;font-family:"Be Vietnam Pro",system-ui,sans-serif;}',
      '#loci-cloud-gpu-stage.active{display:flex;}',
      '#loci-cgpu-viewport{position:relative;flex:1;width:100%;height:100%;overflow:hidden;background:#070b14;}',
      '#loci-cgpu-video,#loci-cgpu-canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:none;background:#070b14;touch-action:none;}',
      '#loci-cgpu-video.on,#loci-cgpu-canvas.on{display:block;}',
      '#loci-cgpu-hud{position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:20;display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:rgba(15,23,42,0.84);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid rgba(56,189,248,0.45);color:#f8fafc;font-size:12px;max-width:calc(100vw - 20px);overflow-x:auto;scrollbar-width:none;box-shadow:0 10px 28px rgba(0,0,0,0.45);}',
      '#loci-cgpu-hud::-webkit-scrollbar{display:none;}',
      '#loci-cgpu-hud button,#loci-cgpu-hud select{flex-shrink:0;border-radius:99px;border:1px solid rgba(148,163,184,0.28);background:rgba(30,41,59,0.9);color:#f8fafc;padding:4px 10px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;}',
      '#loci-cgpu-hud button.primary{background:linear-gradient(135deg,#0284c7,#2563eb);border-color:rgba(125,211,252,0.5);}',
      '#loci-cgpu-hud button.danger{background:rgba(220,38,38,0.24);border-color:rgba(248,113,113,0.45);color:#fecaca;}',
      '#loci-cgpu-meta{font-size:11px;font-weight:700;color:#7dd3fc;white-space:nowrap;padding:0 4px;}',
      '#loci-cgpu-stations{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:20;display:flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:rgba(15,23,42,0.82);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.18);box-shadow:0 8px 24px rgba(0,0,0,0.4);}',
      '#loci-cgpu-stations button{border:1px solid rgba(148,163,184,0.25);background:rgba(30,41,59,0.85);color:#e2e8f0;border-radius:99px;padding:5px 10px;font-size:11.5px;font-weight:700;cursor:pointer;}',
      '#loci-cgpu-stations button:hover{border-color:#38bdf8;color:#fff;}',
      '#loci-cgpu-banner{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:2147481900;background:rgba(15,23,42,0.92);color:#f8fafc;border:1px solid rgba(56,189,248,0.45);border-radius:999px;padding:7px 14px;font-size:12px;font-weight:700;display:none;align-items:center;gap:8px;box-shadow:0 10px 26px rgba(0,0,0,0.45);}',
      '#loci-cgpu-fab{position:fixed;right:14px;bottom:14px;z-index:2147483646;font-family:"Be Vietnam Pro",system-ui,sans-serif;pointer-events:auto;user-select:none;}',
      'body.loci-clean-view #loci-cgpu-fab{display:none!important;}',
      '#loci-cgpu-fab-pill{display:flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;background:rgba(15,23,42,0.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#f8fafc;border:1px solid rgba(56,189,248,0.42);box-shadow:0 8px 22px rgba(2,6,23,0.45);cursor:pointer;font-size:12px;font-weight:700;}',
      '#loci-cgpu-fab-pop{display:none;position:absolute;right:0;bottom:42px;width:276px;background:rgba(15,23,42,0.96);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(56,189,248,0.38);border-radius:16px;padding:12px;color:#e2e8f0;box-shadow:0 18px 44px rgba(2,6,23,0.65);}',
      '#loci-cgpu-fab-pop.open{display:block;}',
      '.loci-cgpu-box{margin-top:9px;padding-top:9px;border-top:1px solid rgba(148,163,184,0.2);}',
      '.loci-cgpu-box-title{font-size:11.5px;font-weight:800;color:#7dd3fc;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;}',
      '.loci-cgpu-modes{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-bottom:7px;}',
      '.loci-cgpu-mbtn{padding:6px 4px;border-radius:8px;border:1px solid rgba(148,163,184,0.25);background:rgba(30,41,59,0.75);color:#cbd5e1;font-size:10.5px;font-weight:700;cursor:pointer;text-align:center;}',
      '.loci-cgpu-mbtn.active{background:rgba(14,165,233,0.28);border-color:#38bdf8;color:#fff;}',
      '.loci-cgpu-row{display:flex;gap:5px;margin-bottom:6px;}',
      '.loci-cgpu-inp{flex:1;min-width:0;padding:6px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.9);color:#f8fafc;font-size:11px;outline:none;}',
      '.loci-cgpu-act{padding:6px 9px;border-radius:8px;border:none;background:#0284c7;color:#fff;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;}',
      '.loci-cgpu-stat{font-size:10.5px;color:#94a3b8;line-height:1.4;}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  function ensureStage() {
    injectStageStyles();
    if (state.stageEl && document.body.contains(state.stageEl)) return state.stageEl;
    var stage = document.createElement('div');
    stage.id = 'loci-cloud-gpu-stage';
    var ctx = detectContext();
    stage.innerHTML = [
      '<div id="loci-cgpu-viewport">',
      '  <video id="loci-cgpu-video" autoplay playsinline muted></video>',
      '  <canvas id="loci-cgpu-canvas"></canvas>',
      '  <div id="loci-cgpu-hud">',
      '    <span id="loci-cgpu-meta">Cloud GPU • Đang kết nối...</span>',
      '    <select id="loci-cgpu-lesson" title="Chọn bài học">',
      '      <option value="bai_6"' + (ctx.lesson === 'bai_6' ? ' selected' : '') + '>Bài 6: CMT8 1945</option>',
      '      <option value="bai_7"' + (ctx.lesson === 'bai_7' ? ' selected' : '') + '>Bài 7: Chống Pháp</option>',
      '      <option value="bai_8"' + (ctx.lesson === 'bai_8' ? ' selected' : '') + '>Bài 8: Chống Mỹ</option>',
      '    </select>',
      '    <select id="loci-cgpu-qual" title="Chất lượng stream">',
      '      <option value="auto"' + (state.quality === 'auto' ? ' selected' : '') + '>Tự động (Wi-Fi/4G)</option>',
      '      <option value="4g"' + (state.quality === '4g' ? ' selected' : '') + '>4G Tiết kiệm</option>',
      '      <option value="balanced"' + (state.quality === 'balanced' ? ' selected' : '') + '>Cân bằng (30 FPS)</option>',
      '      <option value="wifi_hd"' + (state.quality === 'wifi_hd' ? ' selected' : '') + '>Wi-Fi HD (50 FPS)</option>',
      '    </select>',
      '    <button type="button" class="danger" id="loci-cgpu-fallback-btn">Chuyển WebGL máy</button>',
      '  </div>',
      '  <div id="loci-cgpu-stations">',
      '    <button type="button" data-st="prev">◄ Trạm trước</button>',
      '    <button type="button" data-st="jump" data-order="1">Trạm 1</button>',
      '    <button type="button" data-st="jump" data-order="5">Trạm 5</button>',
      '    <button type="button" data-st="jump" data-order="9">Trạm 9</button>',
      '    <button type="button" data-st="next">Trạm sau ►</button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(stage);

    state.stageEl = stage;
    state.videoEl = stage.querySelector('#loci-cgpu-video');
    state.canvasEl = stage.querySelector('#loci-cgpu-canvas');
    state.hudMetaEl = stage.querySelector('#loci-cgpu-meta');

    stage.querySelector('#loci-cgpu-fallback-btn').onclick = function () {
      setMode('local');
    };
    stage.querySelector('#loci-cgpu-lesson').onchange = function (e) {
      sendInput({ type: 'lesson', lesson: e.target.value });
    };
    stage.querySelector('#loci-cgpu-qual').onchange = function (e) {
      state.quality = e.target.value;
      setStored(QUAL_KEY, state.quality);
      sendResize();
    };
    stage.querySelectorAll('#loci-cgpu-stations button').forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute('data-st');
        var ord = btn.getAttribute('data-order');
        sendInput({ type: 'station', action: act, order: ord ? Number(ord) : undefined });
      };
    });

    bindViewportInputs(stage.querySelector('#loci-cgpu-viewport'));
    return stage;
  }

  function sendInput(payload, fastOnly) {
    var msgStr = JSON.stringify(payload);
    if (state.dc && state.dc.readyState === 'open') {
      try { state.dc.send(msgStr); return; } catch (_) {}
    }
    if (fastOnly && payload.type === 'pointer' && payload.action === 'move') {
      if (state.ws && state.ws.readyState === 1 && state.ws.bufferedAmount > 8192) return;
    }
    if (state.ws && state.ws.readyState === 1) {
      try { state.ws.send(msgStr); } catch (_) {}
    }
  }

  function sendResize() {
    var effQual = pickAdaptiveQuality();
    sendInput({
      type: 'resize',
      w: Math.max(360, window.innerWidth || 960),
      h: Math.max(240, window.innerHeight || 540),
      quality: effQual
    });
  }

  function bindViewportInputs(vp) {
    if (!vp || vp._lociBound) return;
    vp._lociBound = true;
    var pendingMove = null;
    var moveScheduled = false;

    function normCoords(clientX, clientY) {
      var rect = vp.getBoundingClientRect();
      return {
        nx: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
        ny: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)))
      };
    }
    function isHudTarget(target) {
      return !!(target && target.closest && target.closest('#loci-cgpu-hud, #loci-cgpu-stations'));
    }

    vp.addEventListener('pointerdown', function (e) {
      if (isHudTarget(e.target)) return;
      var c = normCoords(e.clientX, e.clientY);
      sendInput({ type: 'pointer', action: 'down', nx: c.nx, ny: c.ny, button: e.button, buttons: e.buttons || 1 });
    });

    vp.addEventListener('pointermove', function (e) {
      if (isHudTarget(e.target)) return;
      if (!e.buttons && e.pointerType === 'touch') return;
      var c = normCoords(e.clientX, e.clientY);
      pendingMove = { type: 'pointer', action: 'move', nx: c.nx, ny: c.ny, button: e.button, buttons: e.buttons || 0 };
      if (!moveScheduled) {
        moveScheduled = true;
        requestAnimationFrame(function () {
          moveScheduled = false;
          if (pendingMove) {
            sendInput(pendingMove, true);
            pendingMove = null;
          }
        });
      }
    });

    ['pointerup', 'pointercancel'].forEach(function (evName) {
      vp.addEventListener(evName, function (e) {
        if (isHudTarget(e.target)) return;
        var c = normCoords(e.clientX, e.clientY);
        sendInput({ type: 'pointer', action: 'up', nx: c.nx, ny: c.ny, button: e.button, buttons: 0 });
      });
    });

    vp.addEventListener('wheel', function (e) {
      if (isHudTarget(e.target)) return;
      e.preventDefault();
      var c = normCoords(e.clientX, e.clientY);
      sendInput({ type: 'wheel', dx: e.deltaX, dy: e.deltaY, nx: c.nx, ny: c.ny }, true);
    }, { passive: false });

    // Keyboard forwarding when stage is active
    window.addEventListener('keydown', function (e) {
      if (!state.streaming) return;
      var a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
      if (/^(Key[WASDFE]|Arrow|Escape|Space)/.test(e.code || '')) {
        sendInput({ type: 'key', action: 'down', key: e.key, code: e.code });
      }
    });
    window.addEventListener('keyup', function (e) {
      if (!state.streaming) return;
      if (/^(Key[WASDFE]|Arrow|Escape|Space)/.test(e.code || '')) {
        sendInput({ type: 'key', action: 'up', key: e.key, code: e.code });
      }
    });
    window.addEventListener('resize', function () {
      if (state.streaming) sendResize();
    });
  }

  function updateHudMeta() {
    if (!state.hudMetaEl) return;
    var modeTxt = state.transport === 'webrtc' ? 'WebRTC' : (state.transport === 'ws-jpeg' ? 'WS Stream' : 'Đang nối');
    var rttTxt = state.rttMs > 0 ? (state.rttMs + 'ms') : '...';
    state.hudMetaEl.textContent = 'Cloud GPU (' + modeTxt + ') • ' + (state.fps || 0) + ' FPS • ' + rttTxt;
    renderConfigWidget();
  }

  function disconnectStream(fallbackToLocal) {
    state.streaming = false;
    state.connecting = false;
    state.transport = 'none';
    if (state.pingTimer) { clearInterval(state.pingTimer); state.pingTimer = null; }
    if (state.fpsTimer) { clearInterval(state.fpsTimer); state.fpsTimer = null; }
    if (state.pauseWatchTimer) { clearInterval(state.pauseWatchTimer); state.pauseWatchTimer = null; }
    try { if (state.dc) state.dc.close(); } catch (_) {}
    try { if (state.pc) state.pc.close(); } catch (_) {}
    try { if (state.ws) state.ws.close(); } catch (_) {}
    state.dc = null;
    state.pc = null;
    state.ws = null;
    if (state.stageEl) state.stageEl.classList.remove('active');
    if (fallbackToLocal !== false) pauseLocalWebGL(false);
    renderConfigWidget();
  }

  async function startStream(explicitUrl) {
    var base = normalizeServerUrl(explicitUrl || state.serverUrl);
    if (!base) {
      state.lastStatusText = 'Chưa có địa chỉ GPU Server — đang dùng WebGL máy';
      renderConfigWidget();
      return false;
    }
    state.serverUrl = base;
    disconnectStream(false);
    state.connecting = true;
    state.framesReceived = 0;
    state.lastStatusText = 'Đang kết nối tới ' + base + '...';
    ensureStage();
    state.stageEl.classList.add('active');
    renderConfigWidget();

    var ctx = detectContext();
    var wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    var effQual = pickAdaptiveQuality();
    var wsUrl = wsBase + '/ws/stream?space=' + encodeURIComponent(ctx.space) +
      '&lesson=' + encodeURIComponent(ctx.lesson) +
      '&mode=' + encodeURIComponent(ctx.mode) +
      '&w=' + Math.max(360, window.innerWidth || 960) +
      '&h=' + Math.max(240, window.innerHeight || 540) +
      '&quality=' + encodeURIComponent(effQual);

    return new Promise(function (resolve) {
      var settled = false;
      var ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      state.ws = ws;

      var frameWindowCount = 0;
      var canvasCtx = state.canvasEl ? state.canvasEl.getContext('2d') : null;
      var drawingFrame = false;
      var connectTimeout = null;
      var vfcTimer = null;

      function clearHandshakeTimers() {
        if (connectTimeout) { clearTimeout(connectTimeout); connectTimeout = null; }
      }
      function armHandshakeTimeout(ms) {
        clearHandshakeTimers();
        connectTimeout = setTimeout(function () {
          if (!settled) {
            settled = true;
            state.lastStatusText = 'GPU Server phản hồi chậm — đã tự chuyển về WebGL máy';
            disconnectStream(true);
            resolve(false);
          }
        }, ms);
      }
      armHandshakeTimeout(15000);

      ws.onopen = function () {
        armHandshakeTimeout(35000);
        state.connecting = false;
        state.streaming = true;
        state.transport = 'ws-jpeg';
        state.lastStatusText = 'Đang khởi tạo cảnh 3D trên GPU Server...';
        pauseLocalWebGL(true);
        updateHudMeta();

        state.pingTimer = setInterval(function () {
          sendInput({ type: 'ping', t: Date.now() });
        }, 2000);
        state.fpsTimer = setInterval(function () {
          state.fps = frameWindowCount;
          frameWindowCount = 0;
          updateHudMeta();
        }, 1000);
      };

      ws.onmessage = async function (ev) {
        if (ev.data instanceof ArrayBuffer) {
          state.framesReceived++;
          frameWindowCount++;
          if (!settled) {
            settled = true;
            clearHandshakeTimers();
            resolve(true);
          }
          if (state.transport !== 'webrtc') {
            if (state.videoEl) state.videoEl.classList.remove('on');
            if (state.canvasEl) state.canvasEl.classList.add('on');
          }
          if (canvasCtx && !drawingFrame) {
            drawingFrame = true;
            try {
              var blob = new Blob([ev.data], { type: 'image/jpeg' });
              if (typeof createImageBitmap === 'function') {
                var bmp = await createImageBitmap(blob);
                if (state.canvasEl.width !== bmp.width || state.canvasEl.height !== bmp.height) {
                  state.canvasEl.width = bmp.width;
                  state.canvasEl.height = bmp.height;
                }
                canvasCtx.drawImage(bmp, 0, 0);
                if (typeof bmp.close === 'function') bmp.close();
              }
            } catch (_) {} finally {
              drawingFrame = false;
              sendInput({ type: 'ack' });
            }
          } else {
            sendInput({ type: 'ack' });
          }
          return;
        }

        var msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }
        if (msg.type === 'ready') {
          state.gpuBackend = msg.gpuBackend || '';
          if (!settled) {
            settled = true;
            clearHandshakeTimers();
            resolve(true);
          }
          updateHudMeta();
        } else if (msg.type === 'status') {
          if (!settled) armHandshakeTimeout(30000);
          state.lastStatusText = msg.message || 'Đang tải...';
          if (state.hudMetaEl) state.hudMetaEl.textContent = 'Cloud GPU • ' + state.lastStatusText;
        } else if (msg.type === 'pong' && msg.t) {
          state.rttMs = Math.max(1, Date.now() - Number(msg.t));
          updateHudMeta();
        } else if (msg.type === 'error') {
          state.lastStatusText = msg.message || 'Lỗi GPU Server — đang dùng WebGL máy';
          if (!settled) { settled = true; clearHandshakeTimers(); resolve(false); }
          disconnectStream(true);
        } else if (msg.type === 'webrtc_offer' && msg.sdp && typeof RTCPeerConnection !== 'undefined') {
          try {
            var pc = new RTCPeerConnection({ iceServers: CFG.iceServers || [] });
            state.pc = pc;
            pc.ontrack = function (trackEv) {
              if (state.videoEl && trackEv.streams && trackEv.streams[0]) {
                state.videoEl.srcObject = trackEv.streams[0];
                state.videoEl.classList.add('on');
                if (state.canvasEl) state.canvasEl.classList.remove('on');
                state.transport = 'webrtc';
                if (typeof state.videoEl.requestVideoFrameCallback === 'function') {
                  var onVfc = function () {
                    if (!state.streaming || state.transport !== 'webrtc') return;
                    state.framesReceived++;
                    frameWindowCount++;
                    state.videoEl.requestVideoFrameCallback(onVfc);
                  };
                  state.videoEl.requestVideoFrameCallback(onVfc);
                } else if (!vfcTimer) {
                  vfcTimer = setInterval(function () {
                    if (!state.streaming || state.transport !== 'webrtc') { clearInterval(vfcTimer); vfcTimer = null; return; }
                    if (state.videoEl && state.videoEl.readyState >= 2) {
                      state.framesReceived += 15;
                      frameWindowCount += 15;
                    }
                  }, 500);
                }
                updateHudMeta();
              }
            };
            pc.ondatachannel = function (dcEv) {
              state.dc = dcEv.channel;
            };
            pc.onicecandidate = function (iceEv) {
              if (iceEv.candidate) sendInput({ type: 'webrtc_ice', candidate: iceEv.candidate });
            };
            await pc.setRemoteDescription(msg.sdp);
            var ans = await pc.createAnswer();
            await pc.setLocalDescription(ans);
            sendInput({ type: 'webrtc_answer', sdp: pc.localDescription });
          } catch (_) {}
        } else if (msg.type === 'webrtc_ice' && msg.candidate && state.pc) {
          try { await state.pc.addIceCandidate(msg.candidate); } catch (_) {}
        }
      };

      ws.onerror = function () {
        if (!settled) {
          settled = true;
          clearHandshakeTimers();
          state.lastStatusText = 'Không kết nối được GPU Server — chạy WebGL máy';
          disconnectStream(true);
          resolve(false);
        }
      };
      ws.onclose = function () {
        if (vfcTimer) { clearInterval(vfcTimer); vfcTimer = null; }
        if (!settled) {
          settled = true;
          clearHandshakeTimers();
          disconnectStream(true);
          resolve(false);
        } else if (state.streaming) {
          state.lastStatusText = 'Ngắt kết nối GPU Server — đã chuyển về WebGL máy';
          disconnectStream(true);
        }
      };
    });
  }

  async function autoBootCheck() {
    if (state.mode === 'local') {
      state.lastStatusText = 'Đang chọn WebGL trên máy';
      renderConfigWidget();
      return false;
    }
    if (!state.serverUrl) {
      state.lastStatusText = 'Tự động (sẵn sàng khi điền GPU Server URL)';
      renderConfigWidget();
      return false;
    }
    var probe = await probeServer(state.serverUrl);
    if (!probe.ok && probe.reason === 'TIMEOUT') {
      await new Promise(function (r) { setTimeout(r, 400); });
      probe = await probeServer(state.serverUrl);
    }
    if (probe.ok) {
      state.gpuBackend = (probe.data && probe.data.gpuBackend) || '';
      return await startStream(state.serverUrl);
    }
    state.lastStatusText = state.mode === 'cloud'
      ? ('Không kết nối được GPU Server (' + probe.reason + ') — dùng tạm WebGL máy')
      : ('Tự động: máy chủ GPU chưa bật (' + probe.reason + '), đang dùng WebGL máy');
    renderConfigWidget();
    return false;
  }

  function setMode(nextMode) {
    if (nextMode !== 'auto' && nextMode !== 'cloud' && nextMode !== 'local') return;
    state.mode = nextMode;
    setStored(MODE_KEY, nextMode);
    if (nextMode === 'local') {
      disconnectStream(true);
    } else if (nextMode === 'cloud' || nextMode === 'auto') {
      autoBootCheck();
    }
    renderConfigWidget();
  }

  function ensureFallbackFabSlot() {
    var existing = document.getElementById('loci-gfx-cloud-slot');
    if (existing) {
      var fabOld = document.getElementById('loci-cgpu-fab');
      if (fabOld && fabOld.parentNode) fabOld.parentNode.removeChild(fabOld);
      return existing;
    }
    if (!document.body) return null;
    var fab = document.getElementById('loci-cgpu-fab');
    if (!fab) {
      fab = document.createElement('div');
      fab.id = 'loci-cgpu-fab';
      fab.innerHTML = [
        '<div id="loci-cgpu-fab-pop" role="dialog" aria-label="Cấu hình Cloud GPU">',
        '  <div id="loci-cgpu-fab-slot"></div>',
        '</div>',
        '<button type="button" id="loci-cgpu-fab-pill" title="Cấu hình Cloud GPU Render (Tự động / Cloud GPU / WebGL máy)">☁️ Cloud GPU</button>'
      ].join('');
      document.body.appendChild(fab);
      ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(function (ev) {
        fab.addEventListener(ev, function (e) { e.stopPropagation(); });
      });
      var fp = fab.querySelector('#loci-cgpu-fab-pill');
      var pop = fab.querySelector('#loci-cgpu-fab-pop');
      fp.onclick = function () { pop.classList.toggle('open'); };
    }
    var pillBtn = fab.querySelector('#loci-cgpu-fab-pill');
    if (pillBtn) {
      pillBtn.textContent = state.streaming ? ('☁️ Cloud GPU (' + (state.fps || 0) + ' FPS)') : '☁️ Cloud GPU';
    }
    return fab.querySelector('#loci-cgpu-fab-slot');
  }

  function renderConfigWidget() {
    injectStageStyles();
    var slot = ensureFallbackFabSlot();
    if (!slot) return;
    var isStandalone = (slot.id === 'loci-cgpu-fab-slot');
    slot.innerHTML = [
      '<div class="loci-cgpu-box" style="' + (isStandalone ? 'margin-top:0;padding-top:0;border-top:none;' : '') + '">',
      '  <div class="loci-cgpu-box-title">',
      '    <span>☁️ Cloud GPU Render</span>',
      '    <span style="font-size:10px;color:' + (state.streaming ? '#34d399' : '#94a3b8') + ';">' + (state.streaming ? '● ĐANG STREAM' : '○ WebGL máy') + '</span>',
      '  </div>',
      '  <div class="loci-cgpu-modes">',
      '    <button type="button" class="loci-cgpu-mbtn' + (state.mode === 'auto' ? ' active' : '') + '" data-cmode="auto">Tự động</button>',
      '    <button type="button" class="loci-cgpu-mbtn' + (state.mode === 'cloud' ? ' active' : '') + '" data-cmode="cloud">Cloud GPU</button>',
      '    <button type="button" class="loci-cgpu-mbtn' + (state.mode === 'local' ? ' active' : '') + '" data-cmode="local">WebGL máy</button>',
      '  </div>',
      '  <div class="loci-cgpu-row">',
      '    <input type="text" class="loci-cgpu-inp" id="loci-cgpu-url-inp" placeholder="https://gpu.lociedu.com hoặc http://IP:8788" value="' + (state.serverUrl || '').replace(/"/g, '&quot;') + '">',
      '    <button type="button" class="loci-cgpu-act" id="loci-cgpu-connect-btn">Kết nối</button>',
      '  </div>',
      '  <div class="loci-cgpu-stat" id="loci-cgpu-stat">' + state.lastStatusText + (state.streaming ? (' • ' + state.fps + ' FPS • ' + state.rttMs + 'ms') : '') + '</div>',
      '</div>'
    ].join('');

    slot.querySelectorAll('[data-cmode]').forEach(function (b) {
      b.onclick = function () { setMode(b.getAttribute('data-cmode')); };
    });
    var btn = slot.querySelector('#loci-cgpu-connect-btn');
    var inp = slot.querySelector('#loci-cgpu-url-inp');
    if (btn && inp) {
      btn.onclick = function () {
        var u = normalizeServerUrl(inp.value);
        state.serverUrl = u;
        setStored(URL_KEY, u);
        if (u) {
          if (state.mode === 'local') {
            state.mode = 'auto';
            setStored(MODE_KEY, 'auto');
          }
          startStream(u);
        } else {
          disconnectStream(true);
        }
      };
    }
  }

  window.addEventListener('loci-gfx-ui-ready', renderConfigWidget);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      renderConfigWidget();
      autoBootCheck();
    });
  } else {
    renderConfigWidget();
    setTimeout(autoBootCheck, 80);
  }

  window.LociCloudGPU = {
    isWorker: false,
    getMode: function () { return state.mode; },
    setMode: setMode,
    getServerUrl: function () { return state.serverUrl; },
    setServerUrl: function (u) {
      state.serverUrl = normalizeServerUrl(u);
      setStored(URL_KEY, state.serverUrl);
      renderConfigWidget();
    },
    isStreaming: function () { return state.streaming; },
    getStats: function () {
      return {
        mode: state.mode,
        streaming: state.streaming,
        transport: state.transport,
        fps: state.fps,
        rttMs: state.rttMs,
        framesReceived: state.framesReceived,
        gpuBackend: state.gpuBackend
      };
    },
    probeServer: probeServer,
    startStream: startStream,
    stopStream: function () { disconnectStream(true); },
    sendInput: sendInput
  };
})();

/**
 * LOCI EDU - HỆ THỐNG NHẬN DIỆN PHẦN CỨNG & TÙY CHỈNH ĐỒ HỌA 3D THÔNG MINH
 * - Tự động chấm điểm CPU, RAM, GPU WebGL, thiết bị di động & Save-Data để chọn mức đồ họa phù hợp.
 * - Hỗ trợ 4 chế độ: Tự động (Auto) | Thấp (Low) | Trung bình (Medium) | Cao (High).
 * - Áp dụng tức thì PixelRatio, ShadowMap, Shadow Resolution, ToneMapping, Anisotropy & Fog.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.LociGraphics) return;

  var STORAGE_KEY = 'loci_3d_graphics_mode';

  var PRESETS = {
    low: {
      id: 'low',
      label: 'Thấp',
      shortLabel: '⚡ Thấp',
      desc: 'Siêu mượt • Tiết kiệm pin',
      pixelRatioMax: 0.9,
      pixelRatioMobileMax: 0.85,
      shadows: false,
      shadowMapSize: 512,
      shadowAutoUpdate: false,
      antialias: false,
      toneMapping: false,
      anisotropy: 1,
      fogMultiplier: 0.8
    },
    medium: {
      id: 'medium',
      label: 'Trung bình',
      shortLabel: '⚖️ Vừa',
      desc: 'Cân bằng nét & 60 FPS',
      pixelRatioMax: 1.3,
      pixelRatioMobileMax: 1.05,
      shadows: true,
      shadowMapSize: 1024,
      shadowAutoUpdate: false,
      antialias: true,
      toneMapping: true,
      anisotropy: 4,
      fogMultiplier: 1.0
    },
    high: {
      id: 'high',
      label: 'Cao',
      shortLabel: '✨ Cao',
      desc: 'Sắc nét tối đa • Bóng đổ mềm',
      pixelRatioMax: 2.0,
      pixelRatioMobileMax: 1.5,
      shadows: true,
      shadowMapSize: 2048,
      shadowAutoUpdate: true,
      antialias: true,
      toneMapping: true,
      anisotropy: 8,
      fogMultiplier: 1.12
    }
  };

  function detectHardwareProfile() {
    var ua = navigator.userAgent || '';
    var isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
      (('ontouchstart' in window || navigator.maxTouchPoints > 0) && Math.min(window.innerWidth || 9999, window.innerHeight || 9999) <= 640);
    var cores = Number(navigator.hardwareConcurrency || 0) || (isMobile ? 4 : 6);
    var memoryGB = Number(navigator.deviceMemory || 0) || (isMobile ? 4 : 8);
    var dpr = Number(window.devicePixelRatio || 1);
    var saveData = !!(navigator.connection && navigator.connection.saveData);

    var gpuRenderer = 'WebGL Standard';
    var gpuVendor = '';
    var maxTexSize = 4096;
    var hasWebGL2 = false;

    try {
      var canvas = document.createElement('canvas');
      var gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' }) ||
        canvas.getContext('webgl', { powerPreference: 'high-performance' }) ||
        canvas.getContext('experimental-webgl');
      if (gl) {
        hasWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && (gl instanceof WebGL2RenderingContext);
        maxTexSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096);
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          gpuRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || gpuRenderer);
          gpuVendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
        }
        try {
          var loseExt = gl.getExtension('WEBGL_lose_context');
          if (loseExt) loseExt.loseContext();
        } catch (_) {}
      }
    } catch (_) {}

    // Tính điểm phần cứng (0 - 100)
    var score = 50;

    // 1. CPU
    if (cores >= 12) score += 16;
    else if (cores >= 8) score += 10;
    else if (cores >= 6) score += 4;
    else if (cores <= 2) score -= 18;
    else if (cores <= 4) score -= 8;

    // 2. RAM
    if (memoryGB >= 8) score += 12;
    else if (memoryGB >= 6) score += 6;
    else if (memoryGB <= 2) score -= 22;
    else if (memoryGB <= 4) score -= 10;

    // 3. GPU signature
    var gLow = gpuRenderer.toLowerCase();
    var isStrongGPU = /(rtx\s*[2345]0|gtx\s*1[06]|gtx\s*[29]|rx\s*[567]\d{2,3}|radeon\s*pro|apple\s*m[1-9]|apple\s*gpu|adreno\s*\(tm\)\s*[78]\d{2}|mali-g[789]\d|immortalis|arc\s*a\d+)/i.test(gpuRenderer);
    var isSoftwareOrWeakGPU = /(swiftshader|llvmpipe|mesa|software|microsoft basic|mali-4|mali-t[678]|adreno\s*\(tm\)\s*[345]\d{2}|powervr|intel\(r\)\s*hd\s*graphics\s*[2345]\d{2,3}|uhd\s*graphics\s*6\d{2})/i.test(gLow);

    if (isStrongGPU) score += 22;
    else if (isSoftwareOrWeakGPU) score -= 28;
    else if (/intel|iris|radeon|geforce|nvidia|amd/i.test(gLow)) score += 6;

    // 4. WebGL caps & Mobile penalty
    if (!hasWebGL2 || maxTexSize < 4096) score -= 16;
    else if (maxTexSize >= 16384) score += 6;

    if (isMobile) score -= 10;
    if (saveData) score -= 25;

    score = Math.max(0, Math.min(100, Math.round(score)));

    var recommendedTier = 'medium';
    if (score < 44 || saveData) recommendedTier = 'low';
    else if (score >= 70 && !saveData) recommendedTier = 'high';

    // Rút gọn tên GPU hiển thị gọn gàng
    var shortGpu = gpuRenderer
      .replace(/^ANGLE\s*\([^,]*,\s*/i, '')
      .replace(/Direct3D.*$/i, '')
      .replace(/\s*\([^)]*0x[0-9a-f]+\)\s*/gi, '')
      .trim();
    if (shortGpu.length > 34) shortGpu = shortGpu.slice(0, 32) + '…';

    return {
      score: score,
      recommendedTier: recommendedTier,
      isMobile: isMobile,
      cores: cores,
      memoryGB: memoryGB,
      dpr: dpr,
      hasWebGL2: hasWebGL2,
      maxTexSize: maxTexSize,
      gpu: gpuRenderer,
      shortGpu: shortGpu || 'WebGL GPU',
      gpuVendor: gpuVendor,
      saveData: saveData
    };
  }

  var hardware = detectHardwareProfile();
  var savedMode = 'auto';
  try {
    var rawSaved = localStorage.getItem(STORAGE_KEY);
    if (rawSaved === 'auto' || rawSaved === 'low' || rawSaved === 'medium' || rawSaved === 'high') {
      savedMode = rawSaved;
    }
  } catch (_) {}

  var state = {
    mode: savedMode,
    activeTier: savedMode === 'auto' ? hardware.recommendedTier : savedMode,
    fps: 60,
    targets: [],
    listeners: [],
    panelOpen: false,
    autoDowngraded: false
  };

  function getActivePreset() {
    return PRESETS[state.activeTier] || PRESETS.medium;
  }

  function applyPresetToTarget(target, tier) {
    if (!target || !target.renderer) return;
    var preset = PRESETS[tier] || PRESETS.medium;
    var renderer = target.renderer;
    var dpr = window.devicePixelRatio || 1;
    var maxPr = hardware.isMobile ? preset.pixelRatioMobileMax : preset.pixelRatioMax;
    var targetPr = Math.max(0.75, Math.min(dpr, maxPr));

    try {
      renderer.setPixelRatio(targetPr);
      if (target.sizeFn) {
        target.sizeFn(renderer, target.camera);
      } else {
        var parent = renderer.domElement && renderer.domElement.parentElement;
        var useParent = parent && parent !== document.body && parent.clientWidth > 0 && parent.clientHeight > 0;
        var w = useParent ? parent.clientWidth : window.innerWidth;
        var h = useParent ? parent.clientHeight : window.innerHeight;
        if (w > 0 && h > 0) renderer.setSize(w, h, false);
      }
    } catch (_) {}

    // ShadowMap
    if (renderer.shadowMap) {
      var allowShadow = preset.shadows && target.allowShadows !== false;
      renderer.shadowMap.enabled = allowShadow;
      if (allowShadow) {
        renderer.shadowMap.autoUpdate = target.preferStaticShadows ? false : preset.shadowAutoUpdate;
        renderer.shadowMap.needsUpdate = true;
      }
    }

    // ToneMapping
    if (typeof window.THREE !== 'undefined') {
      try {
        renderer.toneMapping = preset.toneMapping
          ? (window.THREE.ACESFilmicToneMapping ?? renderer.toneMapping)
          : (window.THREE.NoToneMapping ?? 0);
      } catch (_) {}
    }

    // Lights shadow resolution
    var lights = [];
    if (target.sunLight) lights.push(target.sunLight);
    if (Array.isArray(target.lights)) lights = lights.concat(target.lights);
    lights.forEach(function (lt) {
      if (!lt) return;
      try {
        if ('castShadow' in lt) {
          var canCast = preset.shadows && target.allowShadows !== false;
          lt.castShadow = canCast;
          if (canCast && lt.shadow && lt.shadow.mapSize) {
            var sz = preset.shadowMapSize;
            if (lt.shadow.mapSize.width !== sz || lt.shadow.mapSize.height !== sz) {
              lt.shadow.mapSize.set(sz, sz);
              if (lt.shadow.map) {
                lt.shadow.map.dispose();
                lt.shadow.map = null;
              }
            }
          }
        }
      } catch (_) {}
    });

    // Scene Fog & Texture Anisotropy
    if (target.scene) {
      if (target.scene.fog && !target.scene.fog.__lociBaseStored) {
        target.scene.fog.__lociBaseStored = true;
        if ('density' in target.scene.fog) target.scene.fog.__baseDensity = target.scene.fog.density;
        if ('near' in target.scene.fog) target.scene.fog.__baseNear = target.scene.fog.near;
        if ('far' in target.scene.fog) target.scene.fog.__baseFar = target.scene.fog.far;
      }
      if (target.scene.fog && target.scene.fog.__lociBaseStored) {
        if ('density' in target.scene.fog && typeof target.scene.fog.__baseDensity === 'number') {
          target.scene.fog.density = target.scene.fog.__baseDensity / preset.fogMultiplier;
        }
        if ('far' in target.scene.fog && typeof target.scene.fog.__baseFar === 'number') {
          target.scene.fog.far = target.scene.fog.__baseFar * preset.fogMultiplier;
        }
      }

      if (typeof target.scene.traverse === 'function') {
        var maxAniso = 1;
        try {
          if (renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function') {
            maxAniso = Math.min(preset.anisotropy, renderer.capabilities.getMaxAnisotropy());
          }
        } catch (_) {}
        target.scene.traverse(function (obj) {
          if (!obj || !obj.material) return;
          var mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (var i = 0; i < mats.length; i++) {
            var mat = mats[i];
            if (!mat) continue;
            if (mat.map && mat.map.anisotropy !== maxAniso) {
              mat.map.anisotropy = maxAniso;
              mat.map.needsUpdate = true;
            }
          }
        });
      }
    }

    if (typeof target.onChange === 'function') {
      try { target.onChange(tier, preset, hardware); } catch (_) {}
    }
  }

  function applyAll() {
    var preset = getActivePreset();
    for (var i = 0; i < state.targets.length; i++) {
      applyPresetToTarget(state.targets[i], state.activeTier);
    }
    for (var j = 0; j < state.listeners.length; j++) {
      try { state.listeners[j](state.activeTier, preset, state.mode, hardware); } catch (_) {}
    }
    updateUI();
    try { window.dispatchEvent(new CustomEvent('loci-gfx-ui-ready')); } catch (_) {}
  }

  function setMode(mode) {
    if (mode !== 'auto' && mode !== 'low' && mode !== 'medium' && mode !== 'high') return;
    state.mode = mode;
    state.autoDowngraded = false;
    state.activeTier = mode === 'auto' ? hardware.recommendedTier : mode;
    try { localStorage.setItem(STORAGE_KEY, mode); } catch (_) {}
    applyAll();
  }

  function register(target) {
    if (!target || !target.renderer) return;
    var exists = state.targets.some(function (t) { return t.renderer === target.renderer; });
    if (!exists) {
      state.targets.push(target);
    }
    applyPresetToTarget(target, state.activeTier);
    ensureUI();
    updateUI();
    try { window.dispatchEvent(new CustomEvent('loci-gfx-ui-ready')); } catch (_) {}
  }

  function getRendererOptions(baseOpts) {
    var preset = getActivePreset();
    var opts = Object.assign({}, baseOpts || {});
    opts.antialias = opts.antialias !== undefined ? (preset.antialias && opts.antialias) : preset.antialias;
    opts.powerPreference = state.activeTier === 'low' ? 'low-power' : 'high-performance';
    return opts;
  }

  // Theo dõi FPS trực tiếp (và tự động hạ đồ họa nếu bật Auto mà FPS quá thấp kéo dài)
  var fpsFrames = 0;
  var fpsLast = performance.now();
  var lowFpsStreak = 0;
  function tickFps(now) {
    fpsFrames++;
    var dt = now - fpsLast;
    if (dt >= 1000) {
      state.fps = Math.round((fpsFrames * 1000) / dt);
      fpsFrames = 0;
      fpsLast = now;

      if (state.mode === 'auto' && !state.autoDowngraded && state.targets.length > 0 && !document.hidden) {
        if (state.fps > 0 && state.fps < 24) {
          lowFpsStreak++;
          if (lowFpsStreak >= 4 && state.activeTier !== 'low') {
            state.activeTier = state.activeTier === 'high' ? 'medium' : 'low';
            state.autoDowngraded = true;
            applyAll();
          }
        } else {
          lowFpsStreak = 0;
        }
      }
      updateStatsOnly();
    }
    requestAnimationFrame(tickFps);
  }
  requestAnimationFrame(tickFps);

  // ---------------- UI PICKER GỌN NHẸ TRONG KHÔNG GIAN 3D ----------------
  var uiRoot = null;

  function shouldShowFloatingUI() {
    if (window.LOCI_HIDE_GFX_WIDGET) return false;
    if (/[?&]cloud_render_worker=1(?:&|$)/i.test((window.location && window.location.search) || '')) return false;
    var p = (window.location && window.location.pathname || '').toLowerCase();
    if (p.indexOf('game_') !== -1) return false;
    return state.targets.length > 0 ||
      p.indexOf('ngoi_nha_3d') !== -1 ||
      p.indexOf('cung_dien_ky_uc') !== -1 ||
      p.indexOf('khong_gian_360') !== -1 ||
      /\/app(\/index\.html|\/)?$/.test(p);
  }

  function injectStyles() {
    if (document.getElementById('loci-gfx-style')) return;
    var st = document.createElement('style');
    st.id = 'loci-gfx-style';
    st.textContent = [
      '#loci-gfx-widget{position:fixed;right:14px;bottom:14px;z-index:2147482000;font-family:"Be Vietnam Pro",system-ui,sans-serif;pointer-events:auto;user-select:none;}',
      'body.has-portal-dock #loci-gfx-widget{bottom:74px;}',
      '@media (max-width:900px), (max-height:540px){#loci-gfx-widget{right:8px;bottom:8px;} #loci-gfx-pill{padding:5px 9px;font-size:10.5px;gap:5px;} #loci-gfx-pill .gfx-fps{font-size:9.5px;padding:1px 5px;}}',
      'html.loci-mobile-device body.bdt-open #loci-gfx-widget{opacity:0;pointer-events:none;}',
      '#loci-gfx-pill{display:flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;background:rgba(15,23,42,0.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#f8fafc;border:1px solid rgba(56,189,248,0.42);box-shadow:0 8px 22px rgba(2,6,23,0.45);cursor:pointer;font-size:12px;font-weight:700;transition:transform .16s,border-color .16s;}',
      '#loci-gfx-pill:hover{transform:translateY(-1px);border-color:rgba(125,211,252,0.8);}',
      '#loci-gfx-pill .gfx-fps{padding:2px 6px;border-radius:999px;font-size:11px;font-weight:800;background:rgba(16,185,129,0.2);color:#34d399;}',
      '#loci-gfx-pill .gfx-fps.warn{background:rgba(245,158,11,0.22);color:#fbbf24;}',
      '#loci-gfx-pill .gfx-fps.low{background:rgba(239,68,68,0.22);color:#f87171;}',
      '#loci-gfx-pop{display:none;position:absolute;right:0;bottom:44px;width:276px;background:rgba(15,23,42,0.95);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(56,189,248,0.38);border-radius:16px;padding:12px;color:#e2e8f0;box-shadow:0 18px 44px rgba(2,6,23,0.65);}',
      '#loci-gfx-pop.open{display:block;}',
      '.loci-gfx-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;}',
      '.loci-gfx-title{font-size:13px;font-weight:800;color:#fff;}',
      '.loci-gfx-close{background:none;border:none;color:#94a3b8;font-size:16px;cursor:pointer;padding:2px 6px;border-radius:6px;}',
      '.loci-gfx-close:hover{background:rgba(148,163,184,0.16);color:#fff;}',
      '.loci-gfx-hw{background:rgba(30,41,59,0.82);border:1px solid rgba(148,163,184,0.18);border-radius:10px;padding:8px 10px;font-size:11px;line-height:1.45;color:#cbd5e1;margin-bottom:9px;}',
      '.loci-gfx-hw b{color:#38bdf8;}',
      '.loci-gfx-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;}',
      '.loci-gfx-btn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:8px 9px;border-radius:10px;background:rgba(30,41,59,0.72);border:1px solid rgba(148,163,184,0.22);color:#e2e8f0;cursor:pointer;text-align:left;transition:all .15s;}',
      '.loci-gfx-btn:hover{border-color:rgba(56,189,248,0.6);background:rgba(30,41,59,0.95);}',
      '.loci-gfx-btn.active{background:linear-gradient(135deg,rgba(14,165,233,0.28),rgba(59,130,246,0.25));border-color:#38bdf8;color:#fff;box-shadow:0 0 0 1px rgba(56,189,248,0.35);}',
      '.loci-gfx-btn strong{font-size:12px;font-weight:800;}',
      '.loci-gfx-btn span{font-size:10px;color:#94a3b8;}',
      '.loci-gfx-btn.active span{color:#bae6fd;}',
      '.loci-gfx-foot{margin-top:8px;padding-top:7px;border-top:1px solid rgba(148,163,184,0.16);font-size:10.5px;color:#94a3b8;display:flex;justify-content:space-between;}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  function stopBubble(el) {
    ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(function (ev) {
      el.addEventListener(ev, function (e) { e.stopPropagation(); });
    });
  }

  function ensureUI() {
    if (uiRoot || !document.body || !shouldShowFloatingUI()) return;
    // Nếu đang nằm gọn trong iframe xem trước nhỏ thì không hiện đè
    if (window.self !== window.top && (window.innerWidth < 480 || /[?&]embed=1/.test(window.location.search || ''))) return;

    injectStyles();
    uiRoot = document.createElement('div');
    uiRoot.id = 'loci-gfx-widget';
    uiRoot.innerHTML = [
      '<div id="loci-gfx-pop" role="dialog" aria-label="Cấu hình đồ họa 3D">',
      '  <div class="loci-gfx-head">',
      '    <span class="loci-gfx-title">🎮 Chất lượng Đồ họa 3D</span>',
      '    <button type="button" class="loci-gfx-close" id="loci-gfx-close" aria-label="Đóng">✕</button>',
      '  </div>',
      '  <div class="loci-gfx-hw" id="loci-gfx-hw"></div>',
      '  <div class="loci-gfx-grid">',
      '    <button type="button" class="loci-gfx-btn" data-mode="auto"><strong>🤖 Tự động</strong><span>Theo cấu hình máy</span></button>',
      '    <button type="button" class="loci-gfx-btn" data-mode="low"><strong>⚡ Thấp</strong><span>Mượt nhất • Tắt bóng</span></button>',
      '    <button type="button" class="loci-gfx-btn" data-mode="medium"><strong>⚖️ Trung bình</strong><span>Cân bằng • Đẹp &amp; mượt</span></button>',
      '    <button type="button" class="loci-gfx-btn" data-mode="high"><strong>✨ Cao</strong><span>Sắc nét 2x • Bóng mềm</span></button>',
      '  </div>',
      '  <div id="loci-gfx-cloud-slot"></div>',
      '  <div class="loci-gfx-foot" id="loci-gfx-foot"></div>',
      '</div>',
      '<button type="button" id="loci-gfx-pill" title="Chọn chế độ đồ họa 3D (Tự động / Thấp / Trung bình / Cao)">',
      '  <span id="loci-gfx-pill-label">⚙️ Đồ họa</span>',
      '  <span class="gfx-fps" id="loci-gfx-fps">60 FPS</span>',
      '</button>'
    ].join('');
    document.body.appendChild(uiRoot);
    stopBubble(uiRoot);

    var pill = document.getElementById('loci-gfx-pill');
    var pop = document.getElementById('loci-gfx-pop');
    var closeBtn = document.getElementById('loci-gfx-close');

    pill.addEventListener('click', function () {
      state.panelOpen = !state.panelOpen;
      pop.classList.toggle('open', state.panelOpen);
      updateUI();
    });
    closeBtn.addEventListener('click', function () {
      state.panelOpen = false;
      pop.classList.remove('open');
    });

    var modeBtns = uiRoot.querySelectorAll('.loci-gfx-btn');
    modeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var m = btn.getAttribute('data-mode');
        setMode(m);
      });
    });

    updateUI();
    try { window.dispatchEvent(new CustomEvent('loci-gfx-ui-ready')); } catch (_) {}
  }

  function updateStatsOnly() {
    if (!uiRoot) return;
    var fpsEl = document.getElementById('loci-gfx-fps');
    if (fpsEl) {
      fpsEl.textContent = state.fps + ' FPS';
      fpsEl.className = 'gfx-fps' + (state.fps < 28 ? ' low' : (state.fps < 45 ? ' warn' : ''));
    }
  }

  function updateUI() {
    if (!uiRoot) return;
    var preset = getActivePreset();
    var pillLabel = document.getElementById('loci-gfx-pill-label');
    if (pillLabel) {
      pillLabel.textContent = state.mode === 'auto'
        ? ('🤖 Tự động (' + preset.label + ')')
        : preset.shortLabel;
    }

    var hwEl = document.getElementById('loci-gfx-hw');
    if (hwEl) {
      var recLabel = (PRESETS[hardware.recommendedTier] || PRESETS.medium).label;
      hwEl.innerHTML =
        '🖥️ <b>' + hardware.shortGpu + '</b><br>' +
        '⚙️ CPU: <b>' + hardware.cores + ' luồng</b> • RAM: <b>~' + hardware.memoryGB + 'GB</b> • Điểm: <b>' + hardware.score + '/100</b><br>' +
        '🎯 Máy đề xuất: <b>' + recLabel + '</b>' + (state.autoDowngraded ? ' (đã tự hạ để mượt hơn)' : '');
    }

    var modeBtns = uiRoot.querySelectorAll('.loci-gfx-btn');
    modeBtns.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === state.mode);
    });

    var footEl = document.getElementById('loci-gfx-foot');
    if (footEl) {
      var maxPr = hardware.isMobile ? preset.pixelRatioMobileMax : preset.pixelRatioMax;
      var effPr = Math.max(0.75, Math.min(window.devicePixelRatio || 1, maxPr)).toFixed(2).replace(/\.00$/, '');
      footEl.innerHTML =
        '<span>Độ phân giải: <b>' + effPr + 'x</b></span>' +
        '<span>Bóng đổ: <b>' + (preset.shadows ? ('Bật (' + preset.shadowMapSize + 'px)') : 'Tắt') + '</b></span>';
    }
    updateStatsOnly();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureUI);
  } else {
    ensureUI();
  }

  window.LociGraphics = {
    PRESETS: PRESETS,
    hardware: hardware,
    getMode: function () { return state.mode; },
    getActiveTier: function () { return state.activeTier; },
    getPreset: getActivePreset,
    getRendererOptions: getRendererOptions,
    setMode: setMode,
    register: register,
    onChange: function (fn) {
      if (typeof fn === 'function') state.listeners.push(fn);
    }
  };
})();

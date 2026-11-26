/**
 * LOCI EDU - MOBILE DESKTOP-MIRROR, AUTO FULLSCREEN & AUTO LANDSCAPE ENGINE
 * - Keeps desktop layout intact on phones (scaled cleanly to fit, zero hidden buttons).
 * - Uses dynamic visualViewport height + safe-area insets so browser bars never cover UI.
 * - Auto-enters Fullscreen + Landscape orientation on first interaction (and PWA/Android).
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__lociMobileExpInit) return;
  window.__lociMobileExpInit = true;

  var ua = navigator.userAgent || '';
  var isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  var isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  var minScreenDim = Math.min(window.screen ? (window.screen.width || 9999) : 9999, window.screen ? (window.screen.height || 9999) : 9999);
  var isMobile = isMobileUA || (isTouch && minScreenDim <= 920);
  var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isInIframe = (window.self !== window.top);

  var pathname = (window.location.pathname || '').toLowerCase();
  var is3DSpaceOrGame =
    pathname.indexOf('/3d') !== -1 ||
    pathname.indexOf('/360') !== -1 ||
    pathname.indexOf('khong_gian_360') !== -1 ||
    pathname.indexOf('cung_dien_ky_uc') !== -1 ||
    pathname.indexOf('game_') !== -1 ||
    (/\/app(\/index\.html|\/)?$/.test(pathname));

  // Ensure PWA & mobile web-app tags + manifest link exist early
  function ensureHeadTags() {
    try {
      var head = document.head || document.getElementsByTagName('head')[0];
      if (!head) return;

      var isInAppFolder = pathname.indexOf('/app/') !== -1;
      if (!document.querySelector('link[rel="manifest"]')) {
        var mf = document.createElement('link');
        mf.rel = 'manifest';
        mf.href = isInAppFolder ? '../manifest.json' : 'manifest.json';
        head.appendChild(mf);
      }

      var metas = [
        ['apple-mobile-web-app-capable', 'yes'],
        ['mobile-web-app-capable', 'yes'],
        ['apple-mobile-web-app-status-bar-style', 'black-translucent'],
        ['theme-color', is3DSpaceOrGame ? '#090d16' : '#0284c7']
      ];
      metas.forEach(function (pair) {
        if (!document.querySelector('meta[name="' + pair[0] + '"]')) {
          var m = document.createElement('meta');
          m.name = pair[0];
          m.content = pair[1];
          head.appendChild(m);
        }
      });
    } catch (_) {}
  }
  ensureHeadTags();

  // Viewport width:
  // - Content / Portal pages on mobile use 1240px desktop viewport scaled down to fit cleanly without hiding buttons
  // - WebGL 3D/360/Game pages keep device-width 1:1 canvas + desktop-scaled HUD CSS
  function applyViewportMeta() {
    if (!isMobile) return;
    try {
      var vp = document.querySelector('meta[name="viewport"]');
      if (!vp) {
        vp = document.createElement('meta');
        vp.name = 'viewport';
        (document.head || document.documentElement).appendChild(vp);
      }

      if (is3DSpaceOrGame) {
        vp.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
      } else if (!isInIframe) {
        var desktopW = 1240;
        var availW = Math.max(window.innerWidth || 0, (window.screen && window.screen.width) || 0, 360);
        // Prefer landscape screen dimension if larger when computing initial overview scale
        var scale = Math.max(0.28, Math.min(1.0, +(availW / desktopW).toFixed(3)));
        vp.setAttribute(
          'content',
          'width=' + desktopW + ', initial-scale=' + scale + ', minimum-scale=0.25, maximum-scale=3.0, user-scalable=yes, viewport-fit=cover'
        );
      }
    } catch (_) {}
  }
  applyViewportMeta();

  // Keep dynamic visual viewport height (--loci-vh) & HUD scale (--loci-hud-scale) accurate
  function updateDynamicMetrics() {
    try {
      var root = document.documentElement;
      var vv = window.visualViewport;
      var h = vv && vv.height ? vv.height : (window.innerHeight || document.documentElement.clientHeight || 600);
      var w = vv && vv.width ? vv.width : (window.innerWidth || document.documentElement.clientWidth || 800);
      root.style.setProperty('--loci-vh', Math.round(h) + 'px');
      root.style.setProperty('--loci-vw', Math.round(w) + 'px');

      if (isMobile) {
        root.classList.add('loci-mobile-device');
        var isLand = w >= h;
        root.classList.toggle('loci-mobile-landscape', isLand);
        root.classList.toggle('loci-mobile-portrait', !isLand);

        // Compute clean desktop-like HUD scale factor based on screen width & height
        var scaleW = w / 1160;
        var scaleH = h / 560;
        var hudScale = Math.max(0.52, Math.min(0.94, Math.min(scaleW, scaleH)));
        root.style.setProperty('--loci-hud-scale', hudScale.toFixed(3));
      }
    } catch (_) {}
  }
  updateDynamicMetrics();

  // Inject CSS for safe areas, preventing browser chrome overlap, and preserving desktop buttons on mobile
  function injectMobileDesktopCSS() {
    if (document.getElementById('loci-mobile-experience-css')) return;
    var css = document.createElement('style');
    css.id = 'loci-mobile-experience-css';
    var rules = [
      ':root { --loci-vh: 100dvh; --loci-hud-scale: 1; }',
      // Always honor dynamic height & safe-area on full-bleed pages
      (is3DSpaceOrGame
        ? 'html, body { height: var(--loci-vh, 100dvh) !important; min-height: var(--loci-vh, 100dvh) !important; width: 100% !important; overflow: hidden !important; }'
        : 'html.loci-mobile-device body { min-height: var(--loci-vh, 100dvh); padding-bottom: env(safe-area-inset-bottom, 0px); }'
      )
    ];

    if (isMobile) {
      if (!is3DSpaceOrGame) {
        // Content/Portal pages: guarantee desktop elements stay visible even if any CSS tries hiding them
        rules.push(
          'html.loci-mobile-device .topbar-brand span,' +
          'html.loci-mobile-device .auth-profile-name,' +
          'html.loci-mobile-device .floating-ai-text,' +
          'html.loci-mobile-device .floating-feedback-text,' +
          'html.loci-mobile-device .hero-gate-center-pills,' +
          'html.loci-mobile-device .vu-mon-khuevancac-art,' +
          'html.loci-mobile-device #overview-loci-section .step-label { display: revert !important; }' +
          'html.loci-mobile-device #loci-floating-ai-mascot { width: auto !important; height: auto !important; border-radius: 99px !important; padding: 6px 14px 6px 8px !important; bottom: calc(16px + env(safe-area-inset-bottom, 0px)) !important; left: calc(16px + env(safe-area-inset-left, 0px)) !important; }' +
          'html.loci-mobile-device #floating-feedback-btn { width: auto !important; border-radius: 99px !important; bottom: calc(16px + env(safe-area-inset-bottom, 0px)) !important; right: calc(16px + env(safe-area-inset-right, 0px)) !important; }' +
          'html.loci-mobile-device .portal-topbar { padding-left: calc(16px + env(safe-area-inset-left, 0px)) !important; padding-right: calc(16px + env(safe-area-inset-right, 0px)) !important; }' +
          'html.loci-mobile-device #view-frame-container { height: calc(var(--loci-vh, 100dvh) - 66px) !important; }'
        );
      } else {
        // 3D / 360 / Game pages: preserve ALL desktop buttons & desktop-style HUD, scaled cleanly into viewport & safe areas
        rules.push(
          'html.loci-mobile-device #top-hud {' +
          '  top: calc(10px + env(safe-area-inset-top, 0px)) !important;' +
          '  left: calc(10px + env(safe-area-inset-left, 0px)) !important;' +
          '  display: flex !important; flex-wrap: nowrap !important; align-items: center !important;' +
          '  transform-origin: top left !important;' +
          '  transform: scale(var(--loci-hud-scale, 0.72)) !important;' +
          '  white-space: nowrap !important;' +
          '}' +
          'html.loci-mobile-device #progress-container {' +
          '  bottom: calc(8px + env(safe-area-inset-bottom, 0px)) !important;' +
          '  left: 50% !important;' +
          '  max-width: none !important;' +
          '  width: max-content !important;' +
          '  overflow: visible !important;' +
          '  transform-origin: bottom center !important;' +
          '  transform: translateX(-50%) scale(var(--loci-hud-scale, 0.72)) !important;' +
          '  padding: 7px 16px !important; gap: 10px !important;' +
          '}' +
          'html.loci-mobile-device #progress-container button, html.loci-mobile-device #progress-container span { display: inline-flex !important; flex-shrink: 0 !important; }' +
          'html.loci-mobile-device #ai-orb-trigger {' +
          '  bottom: calc(8px + env(safe-area-inset-bottom, 0px)) !important;' +
          '  right: calc(10px + env(safe-area-inset-right, 0px)) !important;' +
          '  transform-origin: bottom right !important;' +
          '  transform: scale(var(--loci-hud-scale, 0.74)) !important;' +
          '}' +
          'html.loci-mobile-device #journey-hud {' +
          '  bottom: calc(56px + env(safe-area-inset-bottom, 0px)) !important;' +
          '  transform-origin: bottom center !important;' +
          '  transform: translateX(-50%) scale(var(--loci-hud-scale, 0.72)) !important;' +
          '  max-width: none !important;' +
          '}' +
          'html.loci-mobile-device .loci-model-preview-box {' +
          '  top: calc(52px + env(safe-area-inset-top, 0px)) !important;' +
          '  left: calc(12px + env(safe-area-inset-left, 0px)) !important;' +
          '  width: 195px !important;' +
          '  transform-origin: top left !important;' +
          '  transform: scale(0.84) !important;' +
          '}' +
          // 3D Dual-Tabs in landscape mobile -> match desktop side-by-side layout scaled neatly!
          'html.loci-mobile-landscape #bdt-stage-wrap {' +
          '  left: 50% !important; top: 44% !important; bottom: auto !important;' +
          '  width: min(740px, 92vw) !important; max-height: none !important;' +
          '  transform: translate(-50%, -50%) scale(calc(var(--loci-hud-scale, 0.74) * 1.05)) !important;' +
          '  flex-direction: row !important; align-items: center !important; justify-content: center !important; gap: 14px !important;' +
          '  overflow: visible !important;' +
          '}' +
          'html.loci-mobile-landscape .bdt-pure-photo-wrap { width: 220px !important; height: 155px !important; flex-shrink: 0 !important; order: unset !important; }' +
          'html.loci-mobile-landscape .bdt-step-pill, html.loci-mobile-landscape .bdt-title-pill, html.loci-mobile-landscape .bdt-kw-box { width: 320px !important; order: unset !important; }' +
          'html.loci-mobile-landscape #bdt-action-bar {' +
          '  bottom: calc(12px + env(safe-area-inset-bottom, 0px)) !important; top: auto !important;' +
          '  width: auto !important; max-width: none !important;' +
          '  transform-origin: bottom center !important;' +
          '  transform: translateX(-50%) scale(var(--loci-hud-scale, 0.78)) !important;' +
          '}' +
          // Glass panel desktop style on landscape mobile
          'html.loci-mobile-landscape #loci-glass-panel {' +
          '  top: 0 !important; right: 0 !important; bottom: 0 !important; height: var(--loci-vh, 100dvh) !important;' +
          '  width: auto !important; padding: 12px !important;' +
          '}' +
          'html.loci-mobile-landscape #loci-glass-panel .lg-wrap { flex-direction: row !important; max-height: calc(var(--loci-vh, 100dvh) - 24px) !important; }' +
          'html.loci-mobile-landscape #loci-glass-panel .lg-card { width: min(390px, 48vw) !important; max-height: calc(var(--loci-vh, 100dvh) - 24px) !important; }' +
          // 360 space: keep all desktop bar buttons + labels visible and sidebar panel desktop-style!
          'html.loci-mobile-device .vtop {' +
          '  top: calc(6px + env(safe-area-inset-top, 0px)) !important;' +
          '  left: calc(10px + env(safe-area-inset-left, 0px)) !important;' +
          '  right: calc(10px + env(safe-area-inset-right, 0px)) !important;' +
          '  flex-wrap: nowrap !important; overflow-x: auto !important; scrollbar-width: none !important;' +
          '  gap: 6px !important;' +
          '}' +
          'html.loci-mobile-device .vtop .icon-btn-label { display: inline !important; font-size: 11px !important; }' +
          'html.loci-mobile-device .vtop .icon-btn { width: auto !important; min-width: 32px !important; height: 32px !important; padding: 0 9px !important; font-size: 12px !important; display: inline-flex !important; align-items: center !important; gap: 4px !important; white-space: nowrap !important; flex-shrink: 0 !important; }' +
          'html.loci-mobile-device .vtop .desktop-loci-tools { position: static !important; transform: none !important; display: inline-flex !important; flex-shrink: 0 !important; padding: 2px 6px !important; gap: 4px !important; }' +
          'html.loci-mobile-landscape .panel {' +
          '  left: auto !important; right: calc(10px + env(safe-area-inset-right, 0px)) !important;' +
          '  top: calc(48px + env(safe-area-inset-top, 0px)) !important;' +
          '  bottom: calc(12px + env(safe-area-inset-bottom, 0px)) !important;' +
          '  width: clamp(230px, 32vw, 320px) !important; height: auto !important;' +
          '  max-height: calc(var(--loci-vh, 100dvh) - 64px) !important;' +
          '  border-radius: 18px !important; padding: 12px !important;' +
          '}' +
          'html.loci-mobile-landscape .panel.hide { transform: translateX(120%) !important; }' +
          'html.loci-mobile-landscape #minimap-box { bottom: calc(14px + env(safe-area-inset-bottom, 0px)) !important; left: 50% !important; right: auto !important; transform: translateX(-50%) scale(0.85) !important; }' +
          // Game HUDs on mobile landscape
          'html.loci-mobile-device #loci-game-nav-bar { top: calc(8px + env(safe-area-inset-top, 0px)) !important; left: calc(8px + env(safe-area-inset-left, 0px)) !important; transform-origin: top left; transform: scale(var(--loci-hud-scale, 0.78)); }' +
          'html.loci-mobile-landscape #info, html.loci-mobile-landscape #timer, html.loci-mobile-landscape #mini-map-container { transform: scale(var(--loci-hud-scale, 0.78)); }' +
          'html.loci-mobile-landscape #info { transform-origin: top left; top: calc(44px + env(safe-area-inset-top, 0px)) !important; left: calc(10px + env(safe-area-inset-left, 0px)) !important; width: 230px !important; }' +
          'html.loci-mobile-landscape #timer { transform-origin: top right; top: calc(8px + env(safe-area-inset-top, 0px)) !important; right: calc(10px + env(safe-area-inset-right, 0px)) !important; bottom: auto !important; }' +
          'html.loci-mobile-landscape #mini-map-container { transform-origin: bottom right; bottom: calc(10px + env(safe-area-inset-bottom, 0px)) !important; right: calc(10px + env(safe-area-inset-right, 0px)) !important; }'
        );
      }

      // Orientation & Fullscreen gentle prompt pill styles
      rules.push(
        '#loci-mobile-fs-pill {' +
        '  position: fixed; bottom: calc(14px + env(safe-area-inset-bottom, 0px)); left: 50%; transform: translateX(-50%);' +
        '  z-index: 2147483000; display: none; align-items: center; gap: 10px;' +
        '  background: rgba(15, 23, 42, 0.94); color: #f8fafc; border: 1.5px solid #38bdf8;' +
        '  border-radius: 999px; padding: ' + (is3DSpaceOrGame ? '7px 14px' : '10px 18px') + ';' +
        '  font-family: system-ui, sans-serif; font-size: ' + (is3DSpaceOrGame ? '12px' : '15px') + '; font-weight: 700;' +
        '  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5); white-space: nowrap; backdrop-filter: blur(10px);' +
        '}' +
        '#loci-mobile-fs-pill button.fs-go { background: linear-gradient(135deg, #0284c7, #38bdf8); color: #fff; border: none; border-radius: 99px; padding: ' + (is3DSpaceOrGame ? '4px 10px' : '6px 14px') + '; font-size: ' + (is3DSpaceOrGame ? '11.5px' : '14px') + '; font-weight: 800; cursor: pointer; }' +
        '#loci-mobile-fs-pill button.fs-x { background: transparent; color: #94a3b8; border: none; font-size: ' + (is3DSpaceOrGame ? '14px' : '17px') + '; cursor: pointer; padding: 0 4px; }'
      );
    }

    css.textContent = rules.join('\n');
    (document.head || document.documentElement).appendChild(css);
  }
  injectMobileDesktopCSS();

  // Fix trinh_chieu_loci.html so mobile root fullscreen does not hide slide controls
  function markPresentationRuleSafe() {
    if (pathname.indexOf('trinh_chieu_loci') === -1) return;
    try {
      var st = document.createElement('style');
      st.textContent =
        'html:fullscreen:not(.loci-slide-present) .thumb-dock-wrap,' +
        'html:fullscreen:not(.loci-slide-present) header.slide-header,' +
        'html:fullscreen:not(.loci-slide-present) .slide-controls-bar { display: flex !important; }' +
        'html:fullscreen:not(.loci-slide-present) .thumb-dock-wrap { display: block !important; }';
      (document.head || document.documentElement).appendChild(st);
    } catch (_) {}
  }
  markPresentationRuleSafe();

  // Fullscreen + Landscape Orientation controller
  var userDismissedPill = false;
  var lockInProgress = false;

  function isFullscreenActive() {
    return !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement ||
      (window.navigator && window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    );
  }

  function tryLockLandscape() {
    try {
      if (window.screen && window.screen.orientation && typeof window.screen.orientation.lock === 'function') {
        return window.screen.orientation.lock('landscape').catch(function () {});
      }
      var lockFn = window.screen && (window.screen.lockOrientation || window.screen.mozLockOrientation || window.screen.msLockOrientation);
      if (typeof lockFn === 'function') {
        try { lockFn.call(window.screen, 'landscape'); } catch (_) {}
      }
    } catch (_) {}
    return Promise.resolve();
  }

  function requestFullscreenAndLandscape() {
    if (!isMobile || isInIframe || lockInProgress) return Promise.resolve(false);
    lockInProgress = true;
    var root = document.documentElement;
    var req = root.requestFullscreen || root.webkitRequestFullscreen || root.mozRequestFullScreen || root.msRequestFullscreen;

    var done = function () {
      lockInProgress = false;
      try { tryLockLandscape(); } catch (_) {}
      try { updateDynamicMetrics(); refreshFsPill(); } catch (_) {}
      setTimeout(function () {
        try { updateDynamicMetrics(); refreshFsPill(); } catch (_) {}
      }, 280);
    };

    try {
      if (typeof req === 'function' && !isFullscreenActive()) {
        var ret;
        try {
          ret = req.call(root, { navigationUI: 'hide' });
        } catch (_) {
          ret = req.call(root);
        }
        if (ret && typeof ret.then === 'function') {
          return ret.then(function () { done(); return true; }).catch(function () { done(); return false; });
        }
      }
      if (isIOS && !is3DSpaceOrGame) {
        try { window.scrollTo(0, 1); } catch (_) {}
      }
      done();
      return Promise.resolve(true);
    } catch (_) {
      done();
      return Promise.resolve(false);
    }
  }
  window.lociEnterFullscreenLandscape = requestFullscreenAndLandscape;

  function refreshFsPill() {
    if (!isMobile || isInIframe || userDismissedPill) return;
    var pill = document.getElementById('loci-mobile-fs-pill');
    if (!pill) return;

    var w = window.innerWidth || 0;
    var h = window.innerHeight || 0;
    var isPortrait = h > w + 20;
    var isFs = isFullscreenActive();

    if (isPortrait) {
      pill.style.display = 'flex';
      var txt = pill.querySelector('.fs-txt');
      if (txt) txt.textContent = isIOS ? 'Xoay ngang máy để xem chuẩn máy tính' : 'Xoay ngang & Toàn màn hình';
    } else if (!isFs && !isIOS) {
      // On Android Chrome in landscape before fullscreen, offer subtle 1-tap pill (also triggers on any tap)
      pill.style.display = 'flex';
      var txt2 = pill.querySelector('.fs-txt');
      if (txt2) txt2.textContent = 'Toàn màn hình không thanh trình duyệt';
    } else {
      pill.style.display = 'none';
    }
  }

  function createFsPill() {
    if (!isMobile || isInIframe || !document.body) return;
    if (document.getElementById('loci-mobile-fs-pill')) return;
    var pill = document.createElement('div');
    pill.id = 'loci-mobile-fs-pill';
    pill.innerHTML =
      '<span class="fs-txt">Xoay ngang & Toàn màn hình</span>' +
      '<button type="button" class="fs-go">⛶ Bật ngay</button>' +
      '<button type="button" class="fs-x" aria-label="Đóng">✕</button>';
    pill.querySelector('.fs-go').addEventListener('click', function (e) {
      e.stopPropagation();
      requestFullscreenAndLandscape();
    });
    pill.querySelector('.fs-x').addEventListener('click', function (e) {
      e.stopPropagation();
      userDismissedPill = true;
      pill.style.display = 'none';
    });
    document.body.appendChild(pill);
    refreshFsPill();
  }

  // First-gesture automatic fullscreen + landscape trigger (does not interfere with buttons/3D controls)
  function bindAutoFullscreenOnFirstTouch() {
    if (!isMobile || isInIframe) return;
    var triggered = false;
    var onFirstGesture = function (ev) {
      if (triggered) return;
      if (ev && ev.target && ev.target.closest && ev.target.closest('#loci-mobile-fs-pill .fs-x')) return;
      triggered = true;
      requestFullscreenAndLandscape();
    };
    window.addEventListener('pointerdown', onFirstGesture, { capture: true, once: true, passive: true });
    window.addEventListener('touchstart', onFirstGesture, { capture: true, once: true, passive: true });
    document.addEventListener('fullscreenchange', function () {
      if (isFullscreenActive()) {
        tryLockLandscape();
      }
      setTimeout(function () {
        applyViewportMeta();
        updateDynamicMetrics();
        refreshFsPill();
      }, 150);
    });
  }

  function onReady() {
    applyViewportMeta();
    updateDynamicMetrics();
    createFsPill();
    bindAutoFullscreenOnFirstTouch();

    // Try silent orientation lock / fullscreen on load (works immediately in PWA / TWA / some WebViews)
    if (isMobile && !isInIframe) {
      if (isFullscreenActive()) {
        tryLockLandscape();
      } else if (document.visibilityState === 'visible') {
        requestFullscreenAndLandscape();
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }

  window.addEventListener('resize', function () {
    updateDynamicMetrics();
    applyViewportMeta();
    refreshFsPill();
  });
  window.addEventListener('orientationchange', function () {
    setTimeout(function () {
      updateDynamicMetrics();
      applyViewportMeta();
      refreshFsPill();
      if (isIOS && !is3DSpaceOrGame && !isInIframe) {
        try { window.scrollTo(0, 1); } catch (_) {}
      }
    }, 180);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateDynamicMetrics);
  }
})();

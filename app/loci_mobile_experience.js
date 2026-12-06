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
  var vpW = window.innerWidth || (window.screen ? window.screen.width : 1280);
  var vpH = window.innerHeight || (window.screen ? window.screen.height : 800);
  var minScreenDim = Math.min(vpW || 9999, vpH || 9999);
  var maxScreenDim = Math.max(vpW || 0, vpH || 0);
  var isMobile = isMobileUA || (isTouch && minScreenDim <= 540 && maxScreenDim <= 960);
  var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isEmbedQuery = /[?&]embed=1(?:&|$)/i.test(window.location ? (window.location.search || '') : '');
  var isInIframe = (window.self !== window.top) || isEmbedQuery;

  var pathname = (window.location.pathname || '').toLowerCase();
  var is3DSpaceOrGame =
    pathname.indexOf('/3d') !== -1 ||
    pathname.indexOf('/360') !== -1 ||
    pathname.indexOf('khong_gian_360') !== -1 ||
    pathname.indexOf('cung_dien_ky_uc') !== -1 ||
    pathname.indexOf('ngoi_nha_3d') !== -1 ||
    pathname.indexOf('game_') !== -1 ||
    (/\/app(\/index\.html|\/)?$/.test(pathname));

  var is3DModelSpace =
    pathname.indexOf('/3d') !== -1 ||
    pathname.indexOf('/360') !== -1 ||
    pathname.indexOf('khong_gian_360') !== -1 ||
    pathname.indexOf('cung_dien_ky_uc') !== -1 ||
    pathname.indexOf('ngoi_nha_3d') !== -1 ||
    (/\/app(\/index\.html|\/)?$/.test(pathname));

  // Tự động nạp bộ nhận diện phần cứng & chọn đồ họa 3D cho các không gian mô hình 3D
  try {
    if (!window.LociGraphics && is3DModelSpace) {
      var gfxScript = document.createElement('script');
      gfxScript.src = 'loci_graphics_quality.js';
      gfxScript.async = false;
      (document.head || document.documentElement).appendChild(gfxScript);
    }
  } catch (_) {}

  // Ensure PWA & mobile web-app tags + manifest link exist early
  function ensureHeadTags() {
    try {
      var head = document.head || document.getElementsByTagName('head')[0];
      if (!head) return;

      var isInAppFolder = pathname.indexOf('/app/') !== -1;
      if (!document.querySelector('link[rel="manifest"]')) {
        var mf = document.createElement('link');
        mf.rel = 'manifest';
        mf.href = (window.location && window.location.protocol === 'file:' && isInAppFolder) ? '../manifest.json' : '/manifest.json';
        head.appendChild(mf);
      }

      if (!document.querySelector('link[rel="apple-touch-icon"]')) {
        var ati = document.createElement('link');
        ati.rel = 'apple-touch-icon';
        ati.href = (window.location && window.location.protocol === 'file:' && isInAppFolder) ? '../assets/images/pwa-icon-192.png?v=3' : '/assets/images/pwa-icon-192.png?v=3';
        head.appendChild(ati);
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

  // PWA Service Worker & global install prompt capture (must bind BEFORE DOMContentLoaded)
  var deferredInstallPrompt = null;
  var pwaDockCollapsed = false;
  var pwaShowManualGuide = false;
  var pwaReminderTimer = null;
  var pwaSwReg = null;
  var isHttpContext = !!(window.location && (
    window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  ));

  if (isHttpContext && !isInIframe && 'serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(function (reg) {
        pwaSwReg = reg;
      }).catch(function () {});
    } catch (_) {}
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    try { e.preventDefault(); } catch (_) {}
    deferredInstallPrompt = e;
    pwaShowManualGuide = false;
    if (typeof refreshPwaOnboardingUI === 'function') refreshPwaOnboardingUI();
  });

  window.addEventListener('appinstalled', function () {
    deferredInstallPrompt = null;
    try { localStorage.setItem('loci_pwa_installed', '1'); } catch (_) {}
    if (typeof refreshPwaOnboardingUI === 'function') refreshPwaOnboardingUI();
  });

  // Chế độ Khóa / Mở khóa Phóng to & Thu nhỏ trên điện thoại
  var ZOOM_LOCK_KEY = 'loci_mobile_zoom_locked';
  function getZoomLocked() {
    try {
      var saved = localStorage.getItem(ZOOM_LOCK_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch (_) {}
    return is3DSpaceOrGame; // Mặc định khóa zoom trong phòng 3D/Game, mở tự nhiên hoặc bật/tắt tùy ý
  }

  function applyViewportMeta() {
    if (!isMobile) return;
    if (isInIframe || pathname.indexOf('remote_control') !== -1) return;
    try {
      var vp = document.querySelector('meta[name="viewport"]');
      if (!vp) {
        vp = document.createElement('meta');
        vp.name = 'viewport';
        (document.head || document.documentElement).appendChild(vp);
      }

      var locked = getZoomLocked();
      if (document.documentElement) {
        document.documentElement.classList.toggle('loci-zoom-locked', locked);
        document.documentElement.classList.toggle('loci-zoom-unlocked', !locked);
      }
      if (is3DSpaceOrGame) {
        if (locked) {
          vp.setAttribute('content', 'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
        } else {
          vp.setAttribute('content', 'width=device-width, initial-scale=1.0, minimum-scale=0.5, maximum-scale=4.0, user-scalable=yes, viewport-fit=cover');
        }
      } else {
        var desktopW = 1240;
        var isLandNow = (typeof window.orientation === 'number' && Math.abs(window.orientation) === 90) ||
          (window.matchMedia && window.matchMedia('(orientation: landscape)').matches);
        var sW = (window.screen && window.screen.width) || 390;
        var sH = (window.screen && window.screen.height) || 844;
        var physW = isLandNow ? Math.max(sW, sH) : Math.min(sW, sH);
        var availW = Math.max(320, Math.min(physW, 1240));
        var scale = Math.max(0.25, Math.min(1.0, +(availW / desktopW).toFixed(3)));
        if (locked) {
          vp.setAttribute('content', 'width=' + desktopW + ', initial-scale=' + scale + ', minimum-scale=' + scale + ', maximum-scale=' + scale + ', user-scalable=no, viewport-fit=cover');
        } else {
          var minScale = Math.max(0.22, +(scale * 0.9).toFixed(3));
          vp.setAttribute('content', 'width=' + desktopW + ', initial-scale=' + scale + ', minimum-scale=' + minScale + ', maximum-scale=3.0, user-scalable=yes, viewport-fit=cover');
        }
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
        // Content/Portal pages: giữ bố cục máy tính thu nhỏ sắc nét, không ẩn nút trên điện thoại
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
          // 3D & 360 Dual-Tabs in landscape mobile -> clean 2-column Grid centered harmoniously!
          'html.loci-mobile-device #bdt-svg-overlay { display: none !important; }' +
          'html.loci-mobile-landscape #bdt-stage-wrap {' +
          '  position: fixed !important;' +
          '  left: 50% !important; right: auto !important;' +
          '  top: calc(44px + env(safe-area-inset-top, 0px)) !important;' +
          '  bottom: auto !important;' +
          '  height: calc(var(--loci-vh, 100dvh) - 96px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) !important;' +
          '  max-height: calc(var(--loci-vh, 100dvh) - 96px) !important;' +
          '  transform: translateX(-50%) !important;' +
          '  width: min(760px, calc(100vw - 24px)) !important;' +
          '  max-width: calc(100vw - 24px) !important;' +
          '  display: grid !important;' +
          '  grid-template-columns: minmax(0, 1.5fr) minmax(150px, 0.85fr) !important;' +
          '  grid-template-rows: auto minmax(0, 1fr) auto !important;' +
          '  grid-template-areas: "title photo" "step photo" "kw photo" !important;' +
          '  gap: 5px 10px !important; align-items: stretch !important; align-content: stretch !important;' +
          '  overflow: hidden !important;' +
          '}' +
          'html.loci-mobile-landscape #bdt-title-pill {' +
          '  grid-area: title !important; position: relative !important; inset: auto !important;' +
          '  width: 100% !important; max-width: 100% !important; min-height: 0 !important;' +
          '  padding: 6px 12px !important; border-radius: 12px !important; box-sizing: border-box !important;' +
          '}' +
          'html.loci-mobile-landscape .bdt-title-text { font-size: 12.5px !important; line-height: 1.25 !important; }' +
          'html.loci-mobile-landscape #bdt-step-card,' +
          'html.loci-mobile-landscape .bdt-step-pill {' +
          '  grid-area: step !important; position: relative !important; inset: auto !important;' +
          '  width: 100% !important; max-width: 100% !important; min-height: 0 !important; max-height: 100% !important;' +
          '  overflow-y: auto !important; padding: 9px 12px !important; border-radius: 14px !important;' +
          '  gap: 10px !important; align-items: flex-start !important; box-sizing: border-box !important;' +
          '}' +
          'html.loci-mobile-landscape .bdt-step-badge { width: 24px !important; height: 24px !important; font-size: 12px !important; }' +
          'html.loci-mobile-landscape .bdt-step-text { font-size: 12px !important; line-height: 1.45 !important; max-height: none !important; }' +
          'html.loci-mobile-landscape .bdt-step-icon { display: none !important; }' +
          'html.loci-mobile-landscape #bdt-keyword-box,' +
          'html.loci-mobile-landscape .bdt-kw-box {' +
          '  grid-area: kw !important; position: relative !important; inset: auto !important;' +
          '  width: 100% !important; max-width: 100% !important; padding: 6px 10px !important;' +
          '  border-radius: 12px !important; gap: 4px !important; box-sizing: border-box !important;' +
          '}' +
          'html.loci-mobile-landscape .bdt-kw-input { padding: 5px 8px !important; font-size: 11.5px !important; }' +
          'html.loci-mobile-landscape .bdt-kw-btn-hint,' +
          'html.loci-mobile-landscape .bdt-kw-btn-submit { padding: 5px 9px !important; font-size: 11px !important; }' +
          'html.loci-mobile-landscape .bdt-kw-msg { font-size: 10.5px !important; line-height: 1.25 !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }' +
          'html.loci-mobile-landscape #bdt-pure-photo-wrap,' +
          'html.loci-mobile-landscape .bdt-pure-photo-wrap {' +
          '  grid-area: photo !important; position: relative !important;' +
          '  width: 100% !important; height: 100% !important; min-height: 0 !important; max-height: 100% !important;' +
          '  border-radius: 14px !important;' +
          '}' +
          'html.loci-mobile-landscape #bdt-stage-wrap > .bdt-close-pill {' +
          '  position: absolute !important; top: 6px !important; right: 6px !important;' +
          '  width: 26px !important; height: 26px !important; font-size: 12px !important; z-index: 25 !important;' +
          '}' +
          'html.loci-mobile-landscape #bdt-stage-wrap > #bdt-action-bar {' +
          '  grid-column: 1 / -1 !important; position: relative !important;' +
          '  left: auto !important; bottom: auto !important; top: auto !important; transform: none !important;' +
          '  width: 100% !important; padding: 4px 10px !important; border-radius: 12px !important; justify-content: space-between !important; flex-wrap: nowrap !important;' +
          '}' +
          'html.loci-mobile-landscape #brown-dual-tabs-container > #bdt-action-bar {' +
          '  position: fixed !important; left: 50% !important; top: auto !important;' +
          '  bottom: calc(6px + env(safe-area-inset-bottom, 0px)) !important;' +
          '  transform: translateX(-50%) !important; width: auto !important; max-width: calc(100vw - 20px) !important;' +
          '  padding: 4px 10px !important; gap: 6px !important; border-radius: 99px !important; flex-wrap: nowrap !important; white-space: nowrap !important;' +
          '}' +
          'html.loci-mobile-landscape .bdt-glass-nav-btn,' +
          'html.loci-mobile-landscape .bdt-picker-trigger {' +
          '  padding: 4px 9px !important; font-size: 11px !important; border-radius: 99px !important; white-space: nowrap !important;' +
          '}' +
          // 3D & 360 Dual-Tabs in portrait mobile -> clean vertical stack
          'html.loci-mobile-portrait #bdt-stage-wrap {' +
          '  position: fixed !important; left: 50% !important; right: auto !important;' +
          '  top: auto !important; bottom: calc(58px + env(safe-area-inset-bottom, 0px)) !important;' +
          '  transform: translateX(-50%) !important;' +
          '  width: calc(100vw - 20px) !important; max-width: calc(100vw - 20px) !important;' +
          '  max-height: calc(var(--loci-vh, 100dvh) - 112px) !important;' +
          '  display: flex !important; flex-direction: column !important; align-items: stretch !important;' +
          '  overflow-y: auto !important; gap: 6px !important;' +
          '}' +
          'html.loci-mobile-portrait #bdt-title-pill { order: 1 !important; position: relative !important; inset: auto !important; width: 100% !important; max-width: 100% !important; }' +
          'html.loci-mobile-portrait #bdt-pure-photo-wrap,' +
          'html.loci-mobile-portrait .bdt-pure-photo-wrap { order: 2 !important; width: 100% !important; height: 115px !important; max-height: 115px !important; flex-shrink: 0 !important; }' +
          'html.loci-mobile-portrait #bdt-step-card,' +
          'html.loci-mobile-portrait .bdt-step-pill { order: 3 !important; position: relative !important; inset: auto !important; width: 100% !important; max-width: 100% !important; max-height: 155px !important; overflow-y: auto !important; box-sizing: border-box !important; }' +
          'html.loci-mobile-portrait #bdt-keyword-box,' +
          'html.loci-mobile-portrait .bdt-kw-box { order: 4 !important; position: relative !important; inset: auto !important; width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; }' +
          'html.loci-mobile-portrait #bdt-stage-wrap > .bdt-close-pill { top: 8px !important; right: 8px !important; z-index: 25 !important; }' +
          'html.loci-mobile-portrait #brown-dual-tabs-container > #bdt-action-bar {' +
          '  position: fixed !important; left: 50% !important; top: auto !important;' +
          '  bottom: calc(8px + env(safe-area-inset-bottom, 0px)) !important;' +
          '  transform: translateX(-50%) !important; width: calc(100vw - 20px) !important;' +
          '  padding: 6px 10px !important; justify-content: space-between !important;' +
          '}' +
          // Glass panel desktop style on landscape mobile
          'html.loci-mobile-landscape #loci-glass-panel {' +
          '  top: 0 !important; right: 0 !important; bottom: 0 !important; height: var(--loci-vh, 100dvh) !important;' +
          '  width: auto !important; padding: 12px !important;' +
          '}' +
          'html.loci-mobile-landscape #loci-glass-panel .lg-wrap { flex-direction: row !important; max-height: calc(var(--loci-vh, 100dvh) - 24px) !important; }' +
          'html.loci-mobile-landscape #loci-glass-panel .lg-card { width: min(390px, 48vw) !important; max-height: calc(var(--loci-vh, 100dvh) - 24px) !important; }' +
          // 360 space: clean compact glass pill top toolbar + reserved space for #btn-toggle-clean-ui!
          'html.loci-mobile-device .vtop {' +
          '  top: calc(6px + env(safe-area-inset-top, 0px)) !important;' +
          '  left: calc(8px + env(safe-area-inset-left, 0px)) !important;' +
          '  right: calc(92px + env(safe-area-inset-right, 0px)) !important;' +
          '  padding: 3px 6px !important; border-radius: 99px !important;' +
          '  background: rgba(15, 23, 42, 0.45) !important; border: 1px solid rgba(255, 255, 255, 0.16) !important;' +
          '  backdrop-filter: blur(12px) !important; -webkit-backdrop-filter: blur(12px) !important;' +
          '  flex-wrap: nowrap !important; overflow-x: auto !important; scrollbar-width: none !important;' +
          '  gap: 5px !important; pointer-events: auto !important;' +
          '}' +
          'html.loci-mobile-device .vtop .desktop-loci-tools { display: none !important; }' +
          'html.loci-mobile-device .vtop .icon-btn-label { display: inline !important; font-size: 11px !important; }' +
          'html.loci-mobile-device .vtop .icon-btn { width: auto !important; min-width: 30px !important; height: 30px !important; padding: 0 9px !important; border-radius: 99px !important; font-size: 11px !important; border: none !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 4px !important; white-space: nowrap !important; flex-shrink: 0 !important; }' +
          'html.loci-mobile-device .vtop input#v-name { flex: 0 0 auto !important; width: 108px !important; min-width: 90px !important; max-width: 118px !important; height: 30px !important; padding: 0 10px !important; border-radius: 99px !important; font-size: 11.5px !important; }' +
          'html.loci-mobile-device #v-home { order: 1 !important; }' +
          'html.loci-mobile-device #v-panel-toggle { order: 2 !important; }' +
          'html.loci-mobile-device #v-3d-dock-btn { order: 3 !important; }' +
          'html.loci-mobile-device #v-model-ar { order: 4 !important; }' +
          'html.loci-mobile-device #v-ar-tap { order: 5 !important; }' +
          'html.loci-mobile-device #v-addnode { order: 6 !important; }' +
          'html.loci-mobile-device #v-name { order: 7 !important; }' +
          'html.loci-mobile-device #v-share { order: 8 !important; }' +
          'html.loci-mobile-device #v-walk-mode { order: 9 !important; }' +
          'html.loci-mobile-device #v-sharpen { order: 10 !important; }' +
          'html.loci-mobile-device #v-minimap { order: 11 !important; }' +
          'html.loci-mobile-device #v-ar { order: 12 !important; }' +
          'html.loci-mobile-device #v-gyro { order: 13 !important; }' +
          'html.loci-mobile-device #v-api-key { order: 14 !important; }' +
          'html.loci-mobile-device #btn-toggle-clean-ui { top: calc(8px + env(safe-area-inset-top, 0px)) !important; right: calc(8px + env(safe-area-inset-right, 0px)) !important; height: 32px !important; padding: 0 10px !important; font-size: 11px !important; gap: 4px !important; }' +
          'html.loci-mobile-landscape #lm-root { left: calc(10px + env(safe-area-inset-left, 0px)) !important; top: calc(48px + env(safe-area-inset-top, 0px)) !important; bottom: auto !important; right: auto !important; }' +
          'html.loci-mobile-landscape #lm-avatar { width: 42px !important; height: 42px !important; }' +
          'html.loci-mobile-landscape #lm-avatar .lm-dot { width: 10px !important; height: 10px !important; }' +
          'html.loci-mobile-landscape #joystick { width: 82px !important; height: 82px !important; bottom: calc(12px + env(safe-area-inset-bottom, 0px)) !important; left: calc(12px + env(safe-area-inset-left, 0px)) !important; }' +
          'html.loci-mobile-landscape #joy-knob { width: 34px !important; height: 34px !important; top: 22px !important; left: 22px !important; }' +
          'html.loci-mobile-device #shared-space-banner { top: calc(46px + env(safe-area-inset-top, 0px)) !important; padding: 4px 10px !important; font-size: 11px !important; gap: 6px !important; flex-wrap: nowrap !important; white-space: nowrap !important; border-radius: 99px !important; }' +
          'html.loci-mobile-device body.bdt-open #lm-root,' +
          'html.loci-mobile-device body.bdt-open #joystick,' +
          'html.loci-mobile-device body.bdt-open #loci-gfx-widget,' +
          'html.loci-mobile-device body.bdt-open #loci-mobile-fs-pill,' +
          'html.loci-mobile-device body.bdt-open #shared-space-banner { opacity: 0 !important; pointer-events: none !important; }' +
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
        '#loci-mobile-fs-pill button.fs-x { background: transparent; color: #94a3b8; border: none; font-size: ' + (is3DSpaceOrGame ? '14px' : '17px') + '; cursor: pointer; padding: 0 4px; }' +
        'html.loci-zoom-locked, html.loci-zoom-locked body { touch-action: pan-x pan-y; }' +
        'html.loci-zoom-locked button, html.loci-zoom-locked a, html.loci-zoom-locked input { touch-action: manipulation; }'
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
      if (ev && ev.target && ev.target.closest && ev.target.closest('#loci-mobile-fs-pill .fs-x, #loci-pwa-setup-dock')) return;
      triggered = true;
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('touchstart', onFirstGesture, true);
      requestFullscreenAndLandscape();
    };
    window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', onFirstGesture, { capture: true, passive: true });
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

    // Persistent PWA "Add to Home Screen" + "Allow Notifications" Onboarding Dock
    function isAppInstalled() {
      try {
        if (window.navigator && window.navigator.standalone === true) return true;
        if (window.matchMedia && (
          window.matchMedia('(display-mode: standalone)').matches ||
          window.matchMedia('(display-mode: fullscreen)').matches
        )) return true;
        if (localStorage.getItem('loci_pwa_installed') === '1') return true;
      } catch (_) {}
      return false;
    }

    function getNotiState() {
      if (typeof Notification === 'undefined') return 'unsupported';
      try { return Notification.permission || 'default'; } catch (_) { return 'unsupported'; }
    }

    function isAllOnboardingDone() {
      return isAppInstalled() && getNotiState() === 'granted';
    }

    function injectPwaSetupCSS() {
      if (document.getElementById('loci-pwa-setup-style')) return;
      var s = document.createElement('style');
      s.id = 'loci-pwa-setup-style';
      var isMainAppSpace = /\/app(\/index\.html|\/)?$/.test(pathname) || pathname.indexOf('/3d') !== -1;
      s.textContent =
        '#loci-pwa-setup-dock {' +
        '  position: fixed; z-index: 2147483645;' +
        '  right: calc(14px + env(safe-area-inset-right, 0px));' +
        '  bottom: calc(' + (isMainAppSpace ? '64px' : '16px') + ' + env(safe-area-inset-bottom, 0px));' +
        '  top: auto;' +
        '  width: min(352px, calc(100vw - 24px));' +
        '  font-family: "Be Vietnam Pro", system-ui, -apple-system, sans-serif;' +
        '  color: #f8fafc; pointer-events: auto;' +
        '}' +
        'html.loci-mobile-device #loci-pwa-setup-dock {' +
        '  right: auto; left: 50%; transform: translateX(-50%);' +
        '  top: auto; bottom: calc(60px + env(safe-area-inset-bottom, 0px));' +
        '  width: min(350px, calc(100vw - 24px));' +
        '}' +
        '#loci-pwa-setup-dock .lpwa-glass-bar {' +
        '  width: 100%; display: flex; align-items: center; gap: 10px;' +
        '  background: rgba(15, 23, 42, 0.46);' +
        '  border: 1px solid rgba(255, 255, 255, 0.28);' +
        '  border-radius: 999px; padding: 8px 10px 8px 10px;' +
        '  box-shadow: 0 14px 36px rgba(2, 6, 23, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.28);' +
        '  backdrop-filter: blur(22px) saturate(165%);' +
        '  -webkit-backdrop-filter: blur(22px) saturate(165%);' +
        '  cursor: pointer; text-align: left; color: #f8fafc;' +
        '  transition: transform 0.2s ease, background 0.2s ease, border-color 0.2s ease;' +
        '}' +
        '#loci-pwa-setup-dock .lpwa-glass-bar:hover {' +
        '  background: rgba(15, 23, 42, 0.62); border-color: rgba(125, 211, 252, 0.6); transform: translateY(-1px);' +
        '}' +
        '#loci-pwa-setup-dock .lpwa-glass-bar:active { transform: scale(0.985); }' +
        '#loci-pwa-setup-dock .lpwa-logo { width: 32px; height: 32px; border-radius: 50%; border: 2px solid rgba(56, 189, 248, 0.9); box-shadow: 0 0 0 2px rgba(255,255,255,0.22), 0 4px 12px rgba(2,132,199,0.35); background: #fff; object-fit: contain; padding: 3px; flex-shrink: 0; }' +
        '#loci-pwa-setup-dock .lpwa-text { flex: 1; min-width: 0; font-size: 12.5px; font-weight: 700; color: rgba(248, 250, 252, 0.96); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: -0.01em; }' +
        '#loci-pwa-setup-dock .lpwa-cta {' +
        '  flex-shrink: 0; padding: 6px 12px; border-radius: 999px;' +
        '  font-size: 11.5px; font-weight: 800; color: #fff;' +
        '  background: linear-gradient(135deg, rgba(56, 189, 248, 0.85), rgba(37, 99, 235, 0.9));' +
        '  border: 1px solid rgba(255, 255, 255, 0.35);' +
        '  box-shadow: 0 4px 14px rgba(56, 189, 248, 0.3);' +
        '}' +
        '#loci-pwa-setup-dock .lpwa-hint {' +
        '  margin-top: 7px; padding: 8px 12px; border-radius: 14px;' +
        '  font-size: 11.5px; line-height: 1.45; color: #f1f5f9;' +
        '  background: rgba(15, 23, 42, 0.54);' +
        '  border: 1px solid rgba(255, 255, 255, 0.22);' +
        '  box-shadow: 0 10px 26px rgba(2, 6, 23, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.2);' +
        '  backdrop-filter: blur(20px) saturate(160%); -webkit-backdrop-filter: blur(20px) saturate(160%);' +
        '}' +
        '#loci-pwa-setup-dock .lpwa-dismiss {' +
        '  flex-shrink: 0; width: 24px; height: 24px; border-radius: 50%; border: none;' +
        '  background: rgba(148, 163, 184, 0.24); color: #e2e8f0; font-size: 12px; font-weight: 800;' +
        '  display: inline-flex; align-items: center; justify-content: center; cursor: pointer;' +
        '}' +
        '#loci-pwa-setup-dock .lpwa-done {' +
        '  display: flex; align-items: center; justify-content: center; gap: 8px;' +
        '  padding: 10px 16px; border-radius: 999px; font-size: 12.5px; font-weight: 800; color: #ecfdf5;' +
        '  background: rgba(6, 78, 59, 0.65); border: 1px solid rgba(52, 211, 153, 0.6);' +
        '  backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);' +
        '  box-shadow: 0 12px 30px rgba(2, 6, 23, 0.4);' +
        '}';
      (document.head || document.documentElement).appendChild(s);
    }

    function sendWelcomeNotification() {
      var title = 'LOCI EDU đã bật thông báo';
      var opts = {
        body: 'Hệ thống sẽ nhắc nhở bạn ôn tập Lịch sử 12 theo thuật toán SM-2.',
        icon: '/assets/images/pwa-icon-192.png?v=3',
        badge: '/assets/images/pwa-icon-192.png?v=3',
        tag: 'loci-edu-welcome'
      };
      try {
        if (pwaSwReg && typeof pwaSwReg.showNotification === 'function') {
          pwaSwReg.showNotification(title, opts).catch(function () {});
          return;
        }
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(title, opts);
        }
      } catch (_) {}
    }

    function showDoneToastAndRemoveDock(dock) {
      if (!dock) return;
      dock.innerHTML = '<div class="lpwa-done">✓ Đã thiết lập LOCI EDU xong!</div>';
      if (pwaReminderTimer) { clearInterval(pwaReminderTimer); pwaReminderTimer = null; }
      setTimeout(function () {
        if (dock && dock.parentNode) dock.parentNode.removeChild(dock);
      }, 2200);
    }

    function runOneClickAutoSetup() {
      var installed = isAppInstalled();
      var noti = getNotiState();

      // Ưu tiên 1: Nếu chưa xin quyền thông báo -> gọi DUY NHẤT Notification.requestPermission() ngay trong tick click
      // để trình duyệt/hệ điều hành BẮT BUỘC bật pop-up hỏi quyền ngay lập tức (không bị xung đột với prompt khác)
      if (noti === 'default' && typeof Notification !== 'undefined') {
        try {
          var handlePerm = function (perm) {
            if (perm === 'granted') sendWelcomeNotification();
            refreshPwaOnboardingUI();
            if (!isAppInstalled() && deferredInstallPrompt) {
              try {
                deferredInstallPrompt.prompt();
                deferredInstallPrompt.userChoice.then(function (choice) {
                  if (choice && choice.outcome === 'accepted') {
                    try { localStorage.setItem('loci_pwa_installed', '1'); } catch (_) {}
                  }
                  deferredInstallPrompt = null;
                  refreshPwaOnboardingUI();
                }).catch(function () {});
              } catch (_) {}
            }
          };
          var p = Notification.requestPermission(handlePerm);
          if (p && typeof p.then === 'function') {
            p.then(handlePerm).catch(function () { refreshPwaOnboardingUI(); });
          }
          return;
        } catch (_) {}
      }

      // Ưu tiên 2: Khi đã cấp/xử lý xong quyền thông báo -> bật hộp thoại Thêm vào màn hình chính
      if (!installed && deferredInstallPrompt) {
        try {
          deferredInstallPrompt.prompt();
          deferredInstallPrompt.userChoice.then(function (choice) {
            if (choice && choice.outcome === 'accepted') {
              try { localStorage.setItem('loci_pwa_installed', '1'); } catch (_) {}
            }
            deferredInstallPrompt = null;
            pwaShowManualGuide = false;
            refreshPwaOnboardingUI();
          }).catch(function () {
            pwaShowManualGuide = true;
            refreshPwaOnboardingUI();
          });
          return;
        } catch (_) {}
      }

      // Ưu tiên 3: Safari iPhone / thông báo đã bị chặn -> hiện 1 dòng hướng dẫn gọn
      if (!installed || noti === 'denied' || noti === 'unsupported') {
        pwaShowManualGuide = !pwaShowManualGuide;
        refreshPwaOnboardingUI();
      }
    }

    function refreshPwaOnboardingUI() {
      if (!isHttpContext || isInIframe || !document.body) return;
      var dismissedPwa = false;
      try { dismissedPwa = sessionStorage.getItem('loci_pwa_dock_dismissed') === '1'; } catch (_) {}
      if (is3DSpaceOrGame || dismissedPwa) {
        var oldDock = document.getElementById('loci-pwa-setup-dock');
        if (oldDock && oldDock.parentNode) oldDock.parentNode.removeChild(oldDock);
        return;
      }
      injectPwaSetupCSS();

      var dock = document.getElementById('loci-pwa-setup-dock');
      if (isAllOnboardingDone()) {
        if (dock) showDoneToastAndRemoveDock(dock);
        return;
      }

      if (!dock) {
        dock = document.createElement('div');
        dock.id = 'loci-pwa-setup-dock';
        ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(function (evName) {
          dock.addEventListener(evName, function (e) { e.stopPropagation(); }, false);
        });
        document.body.appendChild(dock);
      }

      var installed = isAppInstalled();
      var noti = getNotiState();
      var notiDone = (noti === 'granted');

      var mainLabel = (!installed && !notiDone)
        ? 'Thêm màn hình chính & Bật thông báo'
        : (!installed ? 'Thêm vào màn hình chính' : 'Bật thông báo ôn tập');
      var ctaLabel = (!installed && !notiDone)
        ? 'Thiết lập'
        : (!installed ? 'Thêm ngay' : 'Bật ngay');

      var hintHtml = '';
      if (pwaShowManualGuide) {
        if (!installed) {
          hintHtml = isIOS
            ? '<div class="lpwa-hint">Trên Safari: chạm <b>Chia sẻ ⬆️</b> → <b>Thêm vào MH chính</b>, rồi mở app để bật thông báo.</div>'
            : '<div class="lpwa-hint">Chạm menu <b>⋮</b> trên trình duyệt → chọn <b>Thêm vào màn hình chính / Cài đặt ứng dụng</b>.</div>';
        } else if (noti === 'denied') {
          hintHtml = '<div class="lpwa-hint">Thông báo đang bị chặn: chạm 🔒 trên thanh địa chỉ → <b>Thông báo</b> → <b>Cho phép</b>.</div>';
        }
      }

      dock.innerHTML =
        '<button type="button" class="lpwa-glass-bar">' +
        '  <img class="lpwa-logo" src="/assets/images/logo_loci_edu.png" alt="LOCI EDU">' +
        '  <span class="lpwa-text">' + mainLabel + '</span>' +
        '  <span class="lpwa-cta">' + ctaLabel + '</span>' +
        '  <span class="lpwa-dismiss" role="button" aria-label="Đóng">✕</span>' +
        '</button>' +
        hintHtml;

      var dismissBtn = dock.querySelector('.lpwa-dismiss');
      if (dismissBtn) {
        dismissBtn.onclick = function (e) {
          e.stopPropagation();
          try { sessionStorage.setItem('loci_pwa_dock_dismissed', '1'); } catch (_) {}
          if (dock && dock.parentNode) dock.parentNode.removeChild(dock);
        };
      }
      var barBtn = dock.querySelector('.lpwa-glass-bar');
      if (barBtn) {
        barBtn.onclick = function () {
          runOneClickAutoSetup();
        };
      }
    }

    function startPwaOnboardingWatcher() {
      if (!isHttpContext || isInIframe || is3DSpaceOrGame) return;
      refreshPwaOnboardingUI();
      if (!pwaReminderTimer && !isAllOnboardingDone()) {
        pwaReminderTimer = setInterval(function () {
          refreshPwaOnboardingUI();
        }, 30000);
      }
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') refreshPwaOnboardingUI();
      });
      window.addEventListener('focus', refreshPwaOnboardingUI);
      try {
        if (window.matchMedia) {
          var mq = window.matchMedia('(display-mode: standalone)');
          if (mq && typeof mq.addEventListener === 'function') {
            mq.addEventListener('change', refreshPwaOnboardingUI);
          }
        }
      } catch (_) {}
    }

  function setZoomLocked(locked) {
    try { localStorage.setItem(ZOOM_LOCK_KEY, locked ? '1' : '0'); } catch (_) {}
    applyViewportMeta();
    updateZoomLockButtonUI();
  }

  function toggleZoomLock() {
    var next = !getZoomLocked();
    setZoomLocked(next);
    return next;
  }

  function updateZoomLockButtonUI() {
    var existing = document.getElementById('loci-zoom-lock-btn');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function createZoomLockControl() {
    updateZoomLockButtonUI();

    if (!window.__lociZoomGuardBound) {
      window.__lociZoomGuardBound = true;
      var guardGesture = function (ev) {
        if (!getZoomLocked()) return;
        try { ev.preventDefault(); } catch (_) {}
      };
      document.addEventListener('gesturestart', guardGesture, { passive: false });
      document.addEventListener('gesturechange', guardGesture, { passive: false });
      document.addEventListener('touchmove', function (ev) {
        if (!getZoomLocked()) return;
        if (ev.touches && ev.touches.length > 1) {
          // Cho phép xoay camera đa điểm bên trong canvas 3D, chỉ chặn zoom trang khi ở ngoài canvas hoặc >1 ngón trên DOM
          if (!ev.target || ev.target.tagName !== 'CANVAS') {
            try { ev.preventDefault(); } catch (_) {}
          }
        }
      }, { passive: false });
    }
  }

  window.LociMobileZoom = {
    isLocked: getZoomLocked,
    setLocked: setZoomLocked,
    toggle: toggleZoomLock
  };

  function onReady() {
    applyViewportMeta();
    updateDynamicMetrics();
    createZoomLockControl();
    if (is3DSpaceOrGame) {
      createFsPill();
      bindAutoFullscreenOnFirstTouch();
    }
    startPwaOnboardingWatcher();

    // Chỉ auto fullscreen/xoay ngang ở không gian 3D/Game, không tự xoay trên trang Portal/nội dung thường
    if (isMobile && is3DSpaceOrGame && !isInIframe) {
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

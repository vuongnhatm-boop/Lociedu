/**
 * LOCI EDU - CHẾ ĐỘ ADMIN BÍ MẬT ("hashadmin")
 * - Nút ẩn góc dưới trái + Lắng nghe gõ từ khóa "hashadmin" ở bất cứ đâu.
 * - Quyền Quản trị:
 *   1. Phát Thông báo toàn hệ thống (ghim Banner trên Cổng) + Thông báo riêng từng học sinh.
 *   2. Theo dõi tiến độ học tập chi tiết (Bài 6, 7, 8, Streak, XP, Luyện đề, Xuất CSV).
 *   3. Quản lý tài khoản & phân quyền (Admin/User, Khóa/Mở đăng bài, Cộng XP, Xóa, mở quan_tri.html).
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.LociHashAdmin) return;

  var SECRET_WORD = 'hashadmin';
  var SESSION_KEY = 'loci_admin_authenticated';
  var MODE_KEY = 'loci_hashadmin_active';
  var ANN_STORAGE_KEY = 'loci_system_announcements_v1';
  var DISMISSED_KEY = 'loci_dismissed_announcements_v1';

  var keyBuffer = '';
  var keyTimer = null;
  var state = {
    isAdmin: (function () {
      try {
        return sessionStorage.getItem(SESSION_KEY) === 'true' || localStorage.getItem(MODE_KEY) === '1';
      } catch (_) { return false; }
    })(),
    activeTab: 'announcements',
    users: [],
    announcements: [],
    searchQuery: '',
    roleFilter: 'all',
    sortBy: 'xp'
  };

  function esc(str) {
    return String(str || '').replace(/[&<>'"]/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[ch];
    });
  }

  function showToast(msg) {
    var toast = document.getElementById('hashadmin-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'hashadmin-toast';
      toast.className = 'ha-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toast.classList.remove('show'); }, 3200);
  }

  function injectStyles() {
    if (document.getElementById('loci-hashadmin-styles')) return;
    var st = document.createElement('style');
    st.id = 'loci-hashadmin-styles';
    st.textContent = [
      /* Nút ẩn tinh tế ở góc dưới trái */
      '#loci-hidden-admin-btn{position:fixed;left:8px;bottom:8px;width:28px;height:28px;border-radius:999px;border:1px solid rgba(148,163,184,0.22);background:rgba(15,23,42,0.45);color:#cbd5e1;font-size:13px;display:grid;place-items:center;cursor:pointer;opacity:0.04;z-index:99990;transition:opacity .22s,transform .2s,background .2s;padding:0;}',
      '#loci-hidden-admin-btn:hover,#loci-hidden-admin-btn:focus-visible{opacity:0.78;transform:scale(1.08);background:rgba(15,23,42,0.88);color:#fbbf24;border-color:rgba(251,191,36,0.55);outline:none;}',
      /* Badge nổi khi đang bật Admin Mode */
      '#ha-active-pill{position:fixed;left:14px;bottom:14px;z-index:99995;display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;background:linear-gradient(135deg,#0f172a,#1e293b);color:#fef3c7;border:1px solid rgba(251,191,36,0.5);box-shadow:0 10px 28px rgba(15,23,42,0.38);font-family:"Plus Jakarta Sans","Be Vietnam Pro",sans-serif;font-size:12px;font-weight:800;cursor:pointer;}',
      '#ha-active-pill.visible{display:inline-flex;}',
      '#ha-active-pill .ha-pill-dot{width:8px;height:8px;border-radius:50%;background:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,0.25);}',
      /* Banner thông báo Admin trên Cổng */
      '#ha-global-banner{max-width:1280px;margin:10px auto 0;padding:0 18px;display:none;}',
      '#ha-global-banner.visible{display:block;}',
      '.ha-banner-card{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:12px 16px;border-radius:16px;border:1px solid #bae6fd;background:linear-gradient(135deg,#f0f9ff,#e0f2fe);color:#0c4a6e;box-shadow:0 6px 20px rgba(2,132,199,0.09);font-family:"Plus Jakarta Sans","Be Vietnam Pro",sans-serif;}',
      '.ha-banner-card.important{background:linear-gradient(135deg,#fffbeb,#fef3c7);border-color:#fde68a;color:#78350f;}',
      '.ha-banner-card.warning{background:linear-gradient(135deg,#fff1f2,#ffe4e6);border-color:#fecdd3;color:#881337;}',
      '.ha-banner-card.success{background:linear-gradient(135deg,#ecfdf5,#d1fae5);border-color:#a7f3d0;color:#064e3b;}',
      '.ha-banner-main{display:flex;gap:10px;align-items:flex-start;flex:1;min-width:0;}',
      '.ha-banner-icon{font-size:20px;line-height:1.2;flex-shrink:0;}',
      '.ha-banner-title{font-size:13.5px;font-weight:800;margin-bottom:2px;}',
      '.ha-banner-body{font-size:12.5px;line-height:1.45;opacity:0.92;white-space:pre-line;}',
      '.ha-banner-meta{font-size:11px;opacity:0.7;margin-top:3px;}',
      '.ha-banner-close{background:rgba(15,23,42,0.08);border:none;border-radius:8px;width:26px;height:26px;cursor:pointer;font-weight:800;color:inherit;flex-shrink:0;}',
      /* Modals */
      '.ha-backdrop{position:fixed;inset:0;background:rgba(15,23,42,0.72);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);z-index:999998;display:none;align-items:center;justify-content:center;padding:16px;font-family:"Plus Jakarta Sans","Be Vietnam Pro",sans-serif;}',
      '.ha-backdrop.open{display:flex;}',
      '.ha-auth-card{background:#fff;border-radius:22px;max-width:410px;width:100%;padding:28px 24px;text-align:center;box-shadow:0 24px 64px rgba(15,23,42,0.36);border:1px solid #e2e8f0;color:#0f172a;}',
      '.ha-auth-card h3{margin:10px 0 6px;font-size:19px;font-weight:800;}',
      '.ha-auth-card p{margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.5;}',
      '.ha-input-row{display:flex;gap:8px;margin-bottom:10px;}',
      '.ha-secret-input{flex:1;padding:11px 14px;border-radius:12px;border:2px solid #cbd5e1;background:#f8fafc;font-size:15px;font-weight:700;text-align:center;letter-spacing:2px;outline:none;}',
      '.ha-secret-input:focus{border-color:#0284c7;background:#fff;}',
      '.ha-btn-primary{background:linear-gradient(135deg,#0284c7,#0369a1);color:#fff;border:none;border-radius:12px;padding:10px 16px;font-weight:700;font-size:13px;cursor:pointer;white-space:nowrap;}',
      '.ha-btn-primary:hover{filter:brightness(1.06);}',
      '.ha-err{display:none;margin-bottom:10px;padding:7px 10px;border-radius:8px;background:#fff1f2;color:#be123c;font-size:12px;font-weight:700;}',
      /* Console Box */
      '.ha-console{background:#fff;border-radius:22px;max-width:1120px;width:100%;max-height:90vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 28px 80px rgba(15,23,42,0.45);border:1px solid #cbd5e1;color:#0f172a;}',
      '.ha-head{padding:16px 22px;background:linear-gradient(135deg,#0f172a,#1e293b);color:#fff;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;}',
      '.ha-head-title{display:flex;align-items:center;gap:12px;}',
      '.ha-head-badge{width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#f59e0b,#d97706);display:grid;place-items:center;font-size:20px;}',
      '.ha-head-title h3{margin:0;font-size:17px;font-weight:800;}',
      '.ha-head-title p{margin:2px 0 0;font-size:11.5px;color:#94a3b8;}',
      '.ha-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
      '.ha-hbtn{background:rgba(255,255,255,0.12);color:#fff;border:1px solid rgba(255,255,255,0.2);border-radius:10px;padding:7px 12px;font-size:12px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:5px;}',
      '.ha-hbtn:hover{background:rgba(255,255,255,0.22);}',
      '.ha-hbtn.danger{background:rgba(225,29,72,0.25);border-color:rgba(251,113,133,0.4);}',
      /* Tabs */
      '.ha-tabs{display:flex;gap:6px;padding:10px 22px;background:#f8fafc;border-bottom:1px solid #e2e8f0;overflow-x:auto;}',
      '.ha-tab{border:1px solid transparent;background:transparent;color:#475569;padding:8px 14px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;}',
      '.ha-tab.active{background:#fff;color:#0284c7;border-color:#bae6fd;box-shadow:0 2px 8px rgba(2,132,199,0.08);}',
      '.ha-body{flex:1;overflow-y:auto;padding:18px 22px;background:#fff;}',
      /* KPI Grid */
      '.ha-kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:16px;}',
      '.ha-kpi{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;}',
      '.ha-kpi .num{font-size:21px;font-weight:800;color:#0f172a;}',
      '.ha-kpi .lbl{font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;margin-top:2px;}',
      /* Form & Cards */
      '.ha-form-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;padding:16px;margin-bottom:16px;}',
      '.ha-form-grid{display:grid;grid-template-columns:1fr 180px;gap:10px;margin-bottom:10px;}',
      '@media(max-width:680px){.ha-form-grid{grid-template-columns:1fr;}}',
      '.ha-field{width:100%;padding:9px 12px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;font:inherit;font-size:13px;color:#0f172a;outline:none;}',
      '.ha-field:focus{border-color:#0284c7;}',
      '.ha-ann-list{display:flex;flex-direction:column;gap:10px;}',
      '.ha-ann-item{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:12px 14px;border:1px solid #e2e8f0;border-radius:14px;background:#fff;}',
      '.ha-toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px;}',
      '.ha-table-wrap{overflow-x:auto;border:1px solid #e2e8f0;border-radius:14px;}',
      '.ha-table{width:100%;border-collapse:collapse;font-size:12.5px;}',
      '.ha-table th{text-align:left;padding:10px 12px;background:#f8fafc;color:#475569;font-size:11px;font-weight:800;text-transform:uppercase;border-bottom:1px solid #e2e8f0;}',
      '.ha-table td{padding:10px 12px;border-bottom:1px solid #f1f5f9;vertical-align:middle;}',
      '.ha-pbar{width:110px;height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden;display:inline-block;vertical-align:middle;}',
      '.ha-pbar > i{display:block;height:100%;background:linear-gradient(90deg,#0284c7,#10b981);}',
      '.ha-mini-btn{padding:5px 9px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;font-size:11.5px;font-weight:700;cursor:pointer;color:#0f172a;}',
      '.ha-mini-btn:hover{background:#f1f5f9;}',
      '.ha-mini-btn.warn{color:#b45309;background:#fffbeb;border-color:#fde68a;}',
      '.ha-mini-btn.danger{color:#e11d48;background:#fff1f2;border-color:#fecdd3;}',
      '.ha-mini-btn.ok{color:#059669;background:#ecfdf5;border-color:#a7f3d0;}',
      '.ha-toast{position:fixed;right:18px;bottom:20px;z-index:1000000;background:#0f172a;color:#fff;padding:11px 16px;border-radius:12px;font-size:13px;font-weight:700;box-shadow:0 12px 32px rgba(15,23,42,0.35);opacity:0;transform:translateY(12px);pointer-events:none;transition:opacity .2s,transform .2s;}',
      '.ha-toast.show{opacity:1;transform:translateY(0);}',
      '.ha-detail-card{margin-top:14px;padding:14px 16px;border-radius:14px;background:#f0f9ff;border:1px solid #bae6fd;}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  function loadLocalUsersMerged() {
    var map = new Map();
    function addU(u) {
      if (!u) return;
      var uid = u.uid || u.id || u.username || u.email || ('u_' + Math.random().toString(36).slice(2, 7));
      var prev = map.get(uid) || {};
      map.set(uid, Object.assign({}, prev, u, { uid: uid }));
    }

    // 1. Local logged-in user
    try {
      var curRaw = localStorage.getItem('loci_local_user');
      if (curRaw) addU(JSON.parse(curRaw));
    } catch (_) {}

    // 2. Local accounts dictionary
    try {
      var accRaw = localStorage.getItem('loci_accounts');
      if (accRaw) {
        var accObj = JSON.parse(accRaw);
        Object.keys(accObj || {}).forEach(function (k) {
          addU(Object.assign({ username: k }, accObj[k]));
        });
      }
    } catch (_) {}

    // 3. LOCI_STUDENTS_DATA (nếu trang có nạp)
    if (Array.isArray(window.LOCI_STUDENTS)) {
      window.LOCI_STUDENTS.forEach(function (s) {
        addU({
          uid: s.id || s.uid || ('st_' + (s.name || 'anon')),
          displayName: s.name || s.displayName,
          email: s.className ? ('Lớp ' + s.className) : (s.email || ''),
          score: s.xp || s.score || 0,
          streak: s.streak || 0,
          progress: s.progress || {
            bai6Pct: s.bai6 || 0,
            bai7Pct: s.bai7 || 0,
            bai8Pct: s.bai8 || 0,
            examBest: s.examScore || 0,
            examCount: s.examsDone || 0
          },
          role: s.role || 'user',
          _source: 'dataset'
        });
      });
    }

    return map;
  }

  async function refreshData() {
    var merged = loadLocalUsersMerged();

    if (window.LociFirebase && typeof window.LociFirebase.getAllUsersProgress === 'function') {
      try {
        var cloudUsers = await window.LociFirebase.getAllUsersProgress();
        if (Array.isArray(cloudUsers)) {
          cloudUsers.forEach(function (u) {
            if (!u || !u.uid) return;
            var prev = merged.get(u.uid) || {};
            merged.set(u.uid, Object.assign({}, prev, u, { _source: 'cloud' }));
          });
        }
      } catch (_) {}
    }

    // Bổ sung tiến độ localStorage hiện tại cho current user nếu thiếu
    var localProfile = null;
    try {
      var pRaw = localStorage.getItem('loci_user_learning_profile_v1');
      if (pRaw) localProfile = JSON.parse(pRaw);
    } catch (_) {}
    var curUid = (window.LociFirebase && window.LociFirebase.currentUser && window.LociFirebase.currentUser.uid) || '';

    state.users = Array.from(merged.values()).map(function (u) {
      var prog = u.progress || {};
      var b6 = Number(prog.bai6Pct ?? u.bai6Pct ?? (u.uid === curUid && localProfile?.lessons?.bai_6?.pct) ?? 0);
      var b7 = Number(prog.bai7Pct ?? u.bai7Pct ?? (u.uid === curUid && localProfile?.lessons?.bai_7?.pct) ?? 0);
      var b8 = Number(prog.bai8Pct ?? u.bai8Pct ?? (u.uid === curUid && localProfile?.lessons?.bai_8?.pct) ?? 0);
      var masteredCount = Number(prog.masteredCount ?? u.masteredCount ?? (Array.isArray(u.masteredLoci) ? u.masteredLoci.length : 0) ?? 0);
      var overallPct = Number(prog.overallPct ?? (b6 || b7 || b8 ? Math.round((b6 + b7 + b8) / 3) : Math.min(100, masteredCount * 4)));
      return Object.assign({}, u, {
        _name: u.displayName || u.name || u.username || 'Đồng Sử LOCI',
        _email: u.email || 'Tài khoản cục bộ',
        _xp: Number(u.xp ?? u.score ?? 0),
        _streak: Number(u.streak ?? 0),
        _b6: b6,
        _b7: b7,
        _b8: b8,
        _pct: Math.max(0, Math.min(100, Math.round(overallPct))),
        _examBest: Number(prog.examBest ?? u.bestExamScore ?? 0),
        _examCount: Number(prog.examCount ?? u.examsCompleted ?? 0),
        _mastered: masteredCount
      });
    });

    if (window.LociFirebase && typeof window.LociFirebase.loadSystemAnnouncements === 'function') {
      state.announcements = await window.LociFirebase.loadSystemAnnouncements(25);
    } else {
      try {
        var r = localStorage.getItem(ANN_STORAGE_KEY);
        state.announcements = r ? JSON.parse(r) : [];
      } catch (_) { state.announcements = []; }
    }
  }

  function getDismissedSet() {
    try {
      var raw = localStorage.getItem(DISMISSED_KEY);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch (_) { return new Set(); }
  }

  function dismissAnnouncement(id) {
    try {
      var s = getDismissedSet();
      s.add(id);
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(s)));
    } catch (_) {}
    renderGlobalBanner();
  }

  async function renderGlobalBanner() {
    var list = [];
    if (window.LociFirebase && typeof window.LociFirebase.loadSystemAnnouncements === 'function') {
      list = await window.LociFirebase.loadSystemAnnouncements(10);
    } else {
      try {
        var raw = localStorage.getItem(ANN_STORAGE_KEY);
        list = raw ? JSON.parse(raw) : [];
      } catch (_) {}
    }

    var dismissed = getDismissedSet();
    var curUid = '';
    try {
      curUid = (window.LociFirebase && window.LociFirebase.currentUser && window.LociFirebase.currentUser.uid) || '';
      if (!curUid) {
        var cachedAcc = localStorage.getItem('loci_current_user');
        if (cachedAcc) { var p = JSON.parse(cachedAcc); curUid = p.uid || p.id || ''; }
      }
    } catch (_) {}
    var visibleList = (list || []).filter(function (a) {
      if (!a || dismissed.has(a.id)) return false;
      if (!a.targetUid || a.targetUid === 'all') return true;
      return Boolean(curUid && a.targetUid === curUid);
    });
    var topAnn = visibleList.find(function (a) { return a && a.pinned; }) || visibleList[0];

    var host = document.getElementById('ha-global-banner');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ha-global-banner';
      var anchor = document.querySelector('.portal-topbar, header, nav');
      if (anchor && anchor.parentNode) {
        anchor.parentNode.insertBefore(host, anchor.nextSibling);
      } else if (document.body) {
        document.body.insertBefore(host, document.body.firstChild);
      }
    }

    if (!topAnn) {
      host.classList.remove('visible');
      host.innerHTML = '';
      return;
    }

    var iconMap = { info: '📢', important: '🔥', warning: '⚠️', success: '🎉' };
    var lvl = topAnn.level || 'info';
    var timeStr = topAnn.createdAt ? new Date(topAnn.createdAt).toLocaleString('vi-VN') : '';
    var targetBadge = (topAnn.targetUid && topAnn.targetUid !== 'all')
      ? ' <span style="font-size:10px;padding:2px 6px;border-radius:99px;background:rgba(14,165,233,0.16);color:#0369a1;margin-left:4px;">🎯 Riêng bạn</span>'
      : ' <span style="font-size:10px;padding:2px 6px;border-radius:99px;background:rgba(16,185,129,0.14);color:#047857;margin-left:4px;">🌐 Toàn hệ thống</span>';
    host.className = 'visible';
    host.innerHTML = [
      '<div class="ha-banner-card ' + esc(lvl) + '">',
      '  <div class="ha-banner-main">',
      '    <span class="ha-banner-icon">' + (iconMap[lvl] || '📢') + '</span>',
      '    <div>',
      '      <div class="ha-banner-title">' + esc(topAnn.title) + (topAnn.pinned ? ' <span style="font-size:10px;padding:2px 6px;border-radius:99px;background:rgba(15,23,42,0.1);margin-left:4px;">📌 GHIM</span>' : '') + targetBadge + '</div>',
      '      <div class="ha-banner-body">' + esc(topAnn.content) + '</div>',
      '      <div class="ha-banner-meta">Từ: ' + esc(topAnn.authorName || 'Ban Quản Trị') + (timeStr ? (' • ' + timeStr) : '') + '</div>',
      '    </div>',
      '  </div>',
      '  <button type="button" class="ha-banner-close" id="ha-banner-dismiss" title="Ẩn thông báo này">✕</button>',
      '</div>'
    ].join('');

    var btn = document.getElementById('ha-banner-dismiss');
    if (btn) btn.addEventListener('click', function () { dismissAnnouncement(topAnn.id); });
  }

  function stripVnAccents(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function getActiveSignedInAccount() {
    if (window.LociFirebase && window.LociFirebase.currentUser) return window.LociFirebase.currentUser;
    try {
      var keys = ['loci_current_user', 'loci_user_profile', 'loci_local_user'];
      for (var i = 0; i < keys.length; i++) {
        var raw = localStorage.getItem(keys[i]);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && (parsed.uid || parsed.email || parsed.displayName || parsed.name || parsed.username)) return parsed;
        }
      }
    } catch (_) {}
    return null;
  }

  function isMinhVuongNhatAccount(u) {
    var acc = u || getActiveSignedInAccount();
    if (!acc) return false;
    var uid = String(acc.uid || '');
    if (!uid || uid === 'guest_local' || uid === 'hashadmin_local' || uid.indexOf('guest_') === 0 || uid.indexOf('loci_khach') === 0) return false;
    var names = [acc.displayName, acc.name, acc.fullName, acc.username].map(stripVnAccents).filter(Boolean);
    var email = stripVnAccents(acc.email);
    return names.some(function (n) {
      return n === 'minh vuong nhat' || n === 'vuong nhat minh' || n === 'minhvuongnhat' || n === 'vuongnhatm';
    }) || email.indexOf('vuongnhatm@') === 0 || email.indexOf('minhvuongnhat@') === 0;
  }

  function applyAdminVisualState() {
    if (state.isAdmin && !isMinhVuongNhatAccount()) {
      state.isAdmin = false;
      try {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(MODE_KEY);
      } catch (_) {}
    }
    var canShowAdmin = isMinhVuongNhatAccount();
    var pill = document.getElementById('ha-active-pill');
    if (pill) pill.classList.toggle('visible', Boolean(state.isAdmin && canShowAdmin));
    var sidebarLink = document.getElementById('sidebar-admin-link');
    if (sidebarLink) sidebarLink.style.display = (state.isAdmin && canShowAdmin) ? 'flex' : 'none';
    var hiddenBtn = document.getElementById('loci-hidden-admin-btn');
    if (hiddenBtn) hiddenBtn.style.display = canShowAdmin ? '' : 'none';
  }

  async function enterAdminMode(openPanel) {
    if (!isMinhVuongNhatAccount()) {
      state.isAdmin = false;
      try {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(MODE_KEY);
      } catch (_) {}
      applyAdminVisualState();
      showToast('⛔ Chế độ Admin chỉ dành riêng cho tài khoản Minh Vương Nhật!');
      return false;
    }
    state.isAdmin = true;
    try {
      sessionStorage.setItem(SESSION_KEY, 'true');
      localStorage.setItem(MODE_KEY, '1');
    } catch (_) {}

    if (window.LociFirebase && window.LociFirebase.currentUser && window.LociFirebase.adminUpdate) {
      try {
        await window.LociFirebase.adminUpdate('users', window.LociFirebase.currentUser.uid, { role: 'admin' });
      } catch (_) {}
    }

    applyAdminVisualState();
    showToast('🛡️ Đã kích hoạt Chế độ Admin (hashadmin)!');
    if (openPanel !== false) {
      openConsole();
    }
  }

  function exitAdminMode() {
    state.isAdmin = false;
    try {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(MODE_KEY);
    } catch (_) {}
    applyAdminVisualState();
    closeConsole();
    showToast('Đã thoát Chế độ Admin.');
  }

  function ensureDOM() {
    if (!document.body) return;
    injectStyles();

    // 1. Nút ẩn ở góc dưới trái
    if (!document.getElementById('loci-hidden-admin-btn')) {
      var hiddenBtn = document.createElement('button');
      hiddenBtn.id = 'loci-hidden-admin-btn';
      hiddenBtn.type = 'button';
      hiddenBtn.title = 'Lối vào Quản trị ẩn (hashadmin)';
      hiddenBtn.setAttribute('aria-label', 'Lối vào Quản trị ẩn');
      hiddenBtn.textContent = '🛡️';
      hiddenBtn.addEventListener('click', function () {
        if (state.isAdmin) openConsole();
        else openAuthModal();
      });
      document.body.appendChild(hiddenBtn);
    }

    // 2. Pill nổi khi đang bật chế độ Admin
    if (!document.getElementById('ha-active-pill')) {
      var pill = document.createElement('button');
      pill.id = 'ha-active-pill';
      pill.type = 'button';
      pill.innerHTML = '<span class="ha-pill-dot"></span><span>🛡️ Chế độ Admin</span>';
      pill.addEventListener('click', openConsole);
      document.body.appendChild(pill);
    }

    // 3. Modal nhập mã hashadmin (khi bấm nút ẩn)
    if (!document.getElementById('hashadmin-auth-modal')) {
      var authModal = document.createElement('div');
      authModal.id = 'hashadmin-auth-modal';
      authModal.className = 'ha-backdrop';
      authModal.innerHTML = [
        '<div class="ha-auth-card">',
        '  <div style="font-size:34px;">🔐</div>',
        '  <h3>Kích hoạt Chế độ Admin</h3>',
        '  <p>Nhập mật mã quản trị để mở quyền phát thông báo, theo dõi tiến độ học sinh và quản lý hệ thống.</p>',
        '  <div class="ha-err" id="ha-auth-err">Mã kích hoạt không đúng!</div>',
        '  <div class="ha-input-row">',
        '    <input type="password" class="ha-secret-input" id="ha-secret-input" placeholder="Nhập mật mã..." autocomplete="off" />',
        '    <button type="button" class="ha-btn-primary" id="ha-secret-submit">Vào Admin ➔</button>',
        '  </div>',
        '  <button type="button" id="ha-auth-cancel" style="background:none;border:none;color:#64748b;font-weight:700;font-size:12.5px;cursor:pointer;padding:6px 12px;">Đóng ✕</button>',
        '</div>'
      ].join('');
      document.body.appendChild(authModal);

      authModal.addEventListener('click', function (e) { if (e.target === authModal) closeAuthModal(); });
      document.getElementById('ha-auth-cancel').addEventListener('click', closeAuthModal);
      var submitAuth = function () {
        var inp = document.getElementById('ha-secret-input');
        var err = document.getElementById('ha-auth-err');
        var v = (inp.value || '').trim().toLowerCase();
        if (v === SECRET_WORD) {
          err.style.display = 'none';
          closeAuthModal();
          enterAdminMode(true);
        } else {
          err.style.display = 'block';
          inp.value = '';
          inp.focus();
        }
      };
      document.getElementById('ha-secret-submit').addEventListener('click', submitAuth);
      document.getElementById('ha-secret-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submitAuth(); }
        if (e.key === 'Escape') closeAuthModal();
      });
    }

    // 4. Console quản trị toàn quyền
    if (!document.getElementById('hashadmin-console-modal')) {
      var consoleModal = document.createElement('div');
      consoleModal.id = 'hashadmin-console-modal';
      consoleModal.className = 'ha-backdrop';
      consoleModal.innerHTML = [
        '<div class="ha-console" id="ha-console-card">',
        '  <div class="ha-head">',
        '    <div class="ha-head-title">',
        '      <div class="ha-head-badge">🛡️</div>',
        '      <div>',
        '        <h3>Bảng Điều Khiển Admin — LOCI EDU</h3>',
        '        <p>Kích hoạt bằng <b>hashadmin</b> • Toàn quyền Thông báo, Theo dõi tiến độ &amp; Tài khoản</p>',
        '      </div>',
        '    </div>',
        '    <div class="ha-head-actions">',
        '      <a href="' + (location.pathname.indexOf('/app/') !== -1 ? '../quan_tri.html?tab=remote' : 'quan_tri.html?tab=remote') + '" target="_blank" class="ha-hbtn">🕹️ Điều khiển từ xa</a>',
        '      <a href="' + (location.pathname.indexOf('/app/') !== -1 ? '../kiem_chung_bai6.html' : 'kiem_chung_bai6.html') + '" target="_blank" class="ha-hbtn">🧪 Kiểm chứng Bài 6 (74+74)</a>',
        '      <a href="' + (location.pathname.indexOf('/app/') !== -1 ? '../quan_tri.html?tab=ai100' : 'quan_tri.html?tab=ai100') + '" target="_blank" class="ha-hbtn">🤖 100 câu Test AI</a>',
        '      <a href="' + (location.pathname.indexOf('/app/') !== -1 ? '../quan_tri.html' : 'quan_tri.html') + '" target="_blank" class="ha-hbtn">↗ Trang quản trị đầy đủ</a>',
        '      <button type="button" class="ha-hbtn danger" id="ha-exit-btn">🚪 Thoát Admin</button>',
        '      <button type="button" class="ha-hbtn" id="ha-close-btn">✕ Đóng</button>',
        '    </div>',
        '  </div>',
        '  <div class="ha-tabs">',
        '    <button type="button" class="ha-tab active" data-tab="announcements">📢 Thông báo hệ thống</button>',
        '    <button type="button" class="ha-tab" data-tab="progress">📊 Theo dõi tiến độ học sinh</button>',
        '    <button type="button" class="ha-tab" data-tab="users">👥 Quản lý tài khoản &amp; Phân quyền</button>',
        '  </div>',
        '  <div class="ha-body" id="ha-console-body"></div>',
        '</div>'
      ].join('');
      document.body.appendChild(consoleModal);

      consoleModal.addEventListener('click', function (e) { if (e.target === consoleModal) closeConsole(); });
      document.getElementById('ha-close-btn').addEventListener('click', closeConsole);
      document.getElementById('ha-exit-btn').addEventListener('click', exitAdminMode);
      consoleModal.querySelectorAll('.ha-tab').forEach(function (t) {
        t.addEventListener('click', function () {
          state.activeTab = t.getAttribute('data-tab');
          consoleModal.querySelectorAll('.ha-tab').forEach(function (x) {
            x.classList.toggle('active', x.getAttribute('data-tab') === state.activeTab);
          });
          renderConsoleBody();
        });
      });
    }

    applyAdminVisualState();
    renderGlobalBanner();
  }

  function openAuthModal() {
    if (!isMinhVuongNhatAccount()) {
      showToast('⛔ Chế độ Admin chỉ dành riêng cho tài khoản Minh Vương Nhật!');
      return;
    }
    ensureDOM();
    var m = document.getElementById('hashadmin-auth-modal');
    var inp = document.getElementById('ha-secret-input');
    var err = document.getElementById('ha-auth-err');
    if (err) err.style.display = 'none';
    if (inp) inp.value = '';
    if (m) {
      m.classList.add('open');
      setTimeout(function () { if (inp) inp.focus(); }, 100);
    }
  }

  function closeAuthModal() {
    var m = document.getElementById('hashadmin-auth-modal');
    if (m) m.classList.remove('open');
  }

  async function openConsole() {
    ensureDOM();
    var m = document.getElementById('hashadmin-console-modal');
    if (m) m.classList.add('open');
    var body = document.getElementById('ha-console-body');
    if (body) body.innerHTML = '<div style="padding:36px;text-align:center;color:#64748b;">⏳ Đang đồng bộ dữ liệu hệ thống &amp; tiến độ học tập...</div>';
    await refreshData();
    renderConsoleBody();
  }

  function closeConsole() {
    var m = document.getElementById('hashadmin-console-modal');
    if (m) m.classList.remove('open');
  }

  function getFilteredUsers() {
    var q = (state.searchQuery || '').toLowerCase().trim();
    var list = state.users.filter(function (u) {
      var matchQ = !q || u._name.toLowerCase().includes(q) || u._email.toLowerCase().includes(q) || String(u.uid).toLowerCase().includes(q);
      if (!matchQ) return false;
      var now = Date.now();
      var until = u.mutedUntil ? (u.mutedUntil.toMillis ? u.mutedUntil.toMillis() : Number(u.mutedUntil)) : 0;
      if (state.roleFilter === 'admin') return u.role === 'admin';
      if (state.roleFilter === 'user') return u.role !== 'admin';
      if (state.roleFilter === 'muted') return until > now;
      return true;
    });
    list.sort(function (a, b) {
      if (state.sortBy === 'pct') return b._pct - a._pct;
      if (state.sortBy === 'streak') return b._streak - a._streak;
      if (state.sortBy === 'name') return a._name.localeCompare(b._name, 'vi');
      return b._xp - a._xp;
    });
    return list;
  }

  function exportProgressCSV() {
    var rows = [['Ho va ten', 'Email / Lop', 'Vai tro', 'Hoan thanh (%)', 'Bai 6 (%)', 'Bai 7 (%)', 'Bai 8 (%)', 'Diem XP', 'Chuoi Streak', 'De thi cao nhat', 'So de da lam']];
    getFilteredUsers().forEach(function (u) {
      rows.push([
        '"' + String(u._name).replace(/"/g, '""') + '"',
        '"' + String(u._email).replace(/"/g, '""') + '"',
        u.role === 'admin' ? 'Admin' : 'Hoc sinh',
        u._pct, u._b6, u._b7, u._b8, u._xp, u._streak, u._examBest, u._examCount
      ]);
    });
    var csv = '\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'bao_cao_tien_do_loci_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('📥 Đã xuất báo cáo tiến độ CSV!');
  }

  function renderConsoleBody() {
    var body = document.getElementById('ha-console-body');
    if (!body) return;

    var users = state.users;
    var avgPct = users.length ? Math.round(users.reduce(function (s, u) { return s + u._pct; }, 0) / users.length) : 0;
    var avgXp = users.length ? Math.round(users.reduce(function (s, u) { return s + u._xp; }, 0) / users.length) : 0;
    var maxStreak = users.reduce(function (m, u) { return Math.max(m, u._streak); }, 0);

    if (state.activeTab === 'announcements') {
      body.innerHTML = [
        '<div class="ha-kpi-grid">',
        '  <div class="ha-kpi"><div class="num">' + state.announcements.length + '</div><div class="lbl">Thông báo đã phát</div></div>',
        '  <div class="ha-kpi"><div class="num" style="color:#0284c7;">' + state.announcements.filter(function (a) { return a.pinned; }).length + '</div><div class="lbl">Đang ghim đầu trang</div></div>',
        '  <div class="ha-kpi"><div class="num" style="color:#059669;">' + users.length + '</div><div class="lbl">Học sinh nhận tin</div></div>',
        '</div>',
        '<div class="ha-form-box">',
        '  <div style="font-weight:800;font-size:14px;margin-bottom:10px;">📢 Soạn &amp; Gửi Thông báo Toàn Hệ Thống</div>',
        '  <div class="ha-form-grid">',
        '    <input type="text" class="ha-field" id="ha-ann-title" placeholder="Tiêu đề thông báo (VD: Lịch ôn tập kiểm tra Bài 7 & Bài 8)" />',
        '    <select class="ha-field" id="ha-ann-level">',
        '      <option value="info">📢 Thông tin</option>',
        '      <option value="important">🔥 Quan trọng</option>',
        '      <option value="success">🎉 Chúc mừng / Khen thưởng</option>',
        '      <option value="warning">⚠️ Nhắc nhở / Cảnh báo</option>',
        '    </select>',
        '  </div>',
        '  <textarea class="ha-field" id="ha-ann-content" rows="3" placeholder="Nội dung thông báo gửi tới tất cả học sinh trên Cổng Loci..." style="margin-bottom:10px;resize:vertical;"></textarea>',
        '  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">',
        '    <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;cursor:pointer;">',
        '      <input type="checkbox" id="ha-ann-pin" checked /> 📌 Ghim nổi bật ở đầu Cổng Portal',
        '    </label>',
        '    <button type="button" class="ha-btn-primary" id="ha-ann-send">🚀 Phát thông báo ngay</button>',
        '  </div>',
        '</div>',
        '<div style="font-weight:800;font-size:13.5px;margin-bottom:8px;">Lịch sử thông báo đã phát (' + state.announcements.length + ')</div>',
        '<div class="ha-ann-list" id="ha-ann-list">' + (
          state.announcements.length ? state.announcements.map(function (a) {
            return [
              '<div class="ha-ann-item">',
              '  <div style="flex:1;min-width:0;">',
              '    <div style="font-weight:800;font-size:13.5px;">' + esc(a.title) + (a.pinned ? ' <span style="font-size:10.5px;background:#fef3c7;color:#92400e;padding:2px 7px;border-radius:99px;">📌 Đang ghim</span>' : '') + '</div>',
              '    <div style="font-size:12.5px;color:#475569;margin:4px 0;white-space:pre-line;">' + esc(a.content) + '</div>',
              '    <div style="font-size:11px;color:#94a3b8;">' + esc(a.createdAt ? new Date(a.createdAt).toLocaleString('vi-VN') : '') + '</div>',
              '  </div>',
              '  <div style="display:flex;gap:6px;flex-shrink:0;">',
              '    <button type="button" class="ha-mini-btn ' + (a.pinned ? 'warn' : 'ok') + '" data-act="pin" data-id="' + esc(a.id) + '" data-pinned="' + (a.pinned ? '1' : '0') + '">' + (a.pinned ? 'Bỏ ghim' : '📌 Ghim') + '</button>',
              '    <button type="button" class="ha-mini-btn danger" data-act="del-ann" data-id="' + esc(a.id) + '">🗑️ Xóa</button>',
              '  </div>',
              '</div>'
            ].join('');
          }).join('') : '<div style="padding:20px;text-align:center;color:#94a3b8;border:1px dashed #cbd5e1;border-radius:12px;">Chưa có thông báo hệ thống nào. Hãy soạn thông báo đầu tiên ở trên!</div>'
        ) + '</div>'
      ].join('');

      document.getElementById('ha-ann-send').addEventListener('click', async function () {
        var title = (document.getElementById('ha-ann-title').value || '').trim();
        var content = (document.getElementById('ha-ann-content').value || '').trim();
        var level = document.getElementById('ha-ann-level').value;
        var pinned = document.getElementById('ha-ann-pin').checked;
        if (!title && !content) { showToast('Vui lòng nhập tiêu đề hoặc nội dung!'); return; }

        if (window.LociFirebase && typeof window.LociFirebase.publishSystemAnnouncement === 'function') {
          await window.LociFirebase.publishSystemAnnouncement({ title: title || 'Thông báo từ Admin', content, level, pinned });
        } else {
          var ann = { id: 'ann_' + Date.now(), title: title || 'Thông báo từ Admin', content, level, pinned, authorName: 'Admin LOCI', createdAt: new Date().toISOString() };
          state.announcements.unshift(ann);
          localStorage.setItem(ANN_STORAGE_KEY, JSON.stringify(state.announcements));
        }
        await refreshData();
        renderGlobalBanner();
        renderConsoleBody();
        showToast('📢 Đã phát thông báo toàn hệ thống!');
      });

      body.querySelectorAll('[data-act="pin"]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var id = btn.getAttribute('data-id');
          var nextPin = btn.getAttribute('data-pinned') !== '1';
          if (window.LociFirebase && window.LociFirebase.toggleAnnouncementPin) {
            await window.LociFirebase.toggleAnnouncementPin(id, nextPin);
          }
          await refreshData();
          renderGlobalBanner();
          renderConsoleBody();
          showToast(nextPin ? '📌 Đã ghim thông báo!' : 'Đã bỏ ghim thông báo.');
        });
      });

      body.querySelectorAll('[data-act="del-ann"]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var id = btn.getAttribute('data-id');
          if (window.LociFirebase && window.LociFirebase.deleteSystemAnnouncement) {
            await window.LociFirebase.deleteSystemAnnouncement(id);
          }
          await refreshData();
          renderGlobalBanner();
          renderConsoleBody();
          showToast('🗑️ Đã xóa thông báo.');
        });
      });
      return;
    }

    if (state.activeTab === 'progress') {
      var list = getFilteredUsers();
      body.innerHTML = [
        '<div class="ha-kpi-grid">',
        '  <div class="ha-kpi"><div class="num">' + users.length + '</div><div class="lbl">Học sinh theo dõi</div></div>',
        '  <div class="ha-kpi"><div class="num" style="color:#0284c7;">' + avgPct + '%</div><div class="lbl">Tiến độ trung bình</div></div>',
        '  <div class="ha-kpi"><div class="num" style="color:#059669;">' + avgXp + ' XP</div><div class="lbl">Điểm XP trung bình</div></div>',
        '  <div class="ha-kpi"><div class="num" style="color:#d97706;">🔥 ' + maxStreak + '</div><div class="lbl">Streak cao nhất</div></div>',
        '</div>',
        '<div class="ha-toolbar">',
        '  <input type="search" class="ha-field" id="ha-prog-search" style="flex:1;min-width:200px;" placeholder="🔍 Tìm học sinh theo tên, lớp, email..." value="' + esc(state.searchQuery) + '" />',
        '  <select class="ha-field" id="ha-prog-sort" style="width:185px;">',
        '    <option value="xp"' + (state.sortBy === 'xp' ? ' selected' : '') + '>Sắp xếp: XP cao nhất</option>',
        '    <option value="pct"' + (state.sortBy === 'pct' ? ' selected' : '') + '>Sắp xếp: % hoàn thành</option>',
        '    <option value="streak"' + (state.sortBy === 'streak' ? ' selected' : '') + '>Sắp xếp: Chuỗi Streak</option>',
        '    <option value="name"' + (state.sortBy === 'name' ? ' selected' : '') + '>Sắp xếp: Tên A → Z</option>',
        '  </select>',
        '  <button type="button" class="ha-mini-btn ok" id="ha-export-csv">📥 Xuất CSV</button>',
        '  <button type="button" class="ha-mini-btn" id="ha-refresh-btn">🔄 Làm mới</button>',
        '</div>',
        '<div class="ha-table-wrap"><table class="ha-table"><thead><tr>',
        '  <th>Học sinh</th><th>Tiến độ tổng</th><th>Bài 6 / 7 / 8</th><th>XP &amp; Streak</th><th>Thi thử</th><th style="text-align:right;">Tác vụ</th>',
        '</tr></thead><tbody>' + (
          list.length ? list.map(function (u) {
            return [
              '<tr>',
              '  <td><b>' + esc(u._name) + '</b><div style="font-size:11px;color:#64748b;">' + esc(u._email) + '</div></td>',
              '  <td><div class="ha-pbar"><i style="width:' + u._pct + '%;"></i></div> <b style="margin-left:6px;">' + u._pct + '%</b></td>',
              '  <td style="font-size:11.5px;font-weight:700;">B6: ' + u._b6 + '% · B7: ' + u._b7 + '% · B8: ' + u._b8 + '%</td>',
              '  <td><b style="color:#0284c7;">⭐ ' + u._xp + ' XP</b> · 🔥 ' + u._streak + ' ngày</td>',
              '  <td>' + (u._examCount > 0 ? ('<b>' + u._examBest + 'đ</b> (' + u._examCount + ' đề)') : '<span style="color:#94a3b8;">Chưa thi</span>') + '</td>',
              '  <td style="text-align:right;white-space:nowrap;">',
              '    <button type="button" class="ha-mini-btn" data-act="detail" data-uid="' + esc(u.uid) + '">👁️ Chi tiết</button>',
              '    <button type="button" class="ha-mini-btn warn" data-act="notice" data-uid="' + esc(u.uid) + '">📢 Nhắc nhở</button>',
              '  </td>',
              '</tr>'
            ].join('');
          }).join('') : '<tr><td colspan="6" style="text-align:center;padding:24px;color:#94a3b8;">Không có học sinh nào khớp tìm kiếm.</td></tr>'
        ) + '</tbody></table></div>',
        '<div id="ha-detail-slot"></div>'
      ].join('');

      document.getElementById('ha-prog-search').addEventListener('input', function (e) {
        state.searchQuery = e.target.value;
        renderConsoleBody();
      });
      document.getElementById('ha-prog-sort').addEventListener('change', function (e) {
        state.sortBy = e.target.value;
        renderConsoleBody();
      });
      document.getElementById('ha-export-csv').addEventListener('click', exportProgressCSV);
      document.getElementById('ha-refresh-btn').addEventListener('click', async function () {
        await refreshData();
        renderConsoleBody();
        showToast('🔄 Đã cập nhật tiến độ mới nhất!');
      });
      bindUserActions(body);
      return;
    }

    // Tab 3: Quản lý tài khoản & phân quyền
    var filtered = getFilteredUsers();
    body.innerHTML = [
      '<div class="ha-toolbar">',
      '  <input type="search" class="ha-field" id="ha-user-search" style="flex:1;min-width:200px;" placeholder="🔍 Tìm theo Tên, Email, UID..." value="' + esc(state.searchQuery) + '" />',
      '  <select class="ha-field" id="ha-user-role" style="width:170px;">',
      '    <option value="all"' + (state.roleFilter === 'all' ? ' selected' : '') + '>Tất cả vai trò</option>',
      '    <option value="admin"' + (state.roleFilter === 'admin' ? ' selected' : '') + '>Quản trị viên (Admin)</option>',
      '    <option value="user"' + (state.roleFilter === 'user' ? ' selected' : '') + '>Học sinh (User)</option>',
      '    <option value="muted"' + (state.roleFilter === 'muted' ? ' selected' : '') + '>Đang bị khóa đăng bài</option>',
      '  </select>',
      '  <button type="button" class="ha-mini-btn ok" id="ha-users-refresh">🔄 Đồng bộ Cloud</button>',
      '</div>',
      '<div class="ha-table-wrap"><table class="ha-table"><thead><tr>',
      '  <th>Tài khoản</th><th>Vai trò</th><th>Trạng thái</th><th>XP / Streak</th><th style="text-align:right;">Quyền quản trị</th>',
      '</tr></thead><tbody>' + filtered.map(function (u) {
        var isAdm = u.role === 'admin';
        var until = u.mutedUntil ? (u.mutedUntil.toMillis ? u.mutedUntil.toMillis() : Number(u.mutedUntil)) : 0;
        var isMuted = until > Date.now();
        return [
          '<tr>',
          '  <td><b>' + esc(u._name) + '</b><div style="font-size:11px;color:#64748b;">' + esc(u._email) + ' · <code>' + esc(String(u.uid).slice(0, 12)) + '</code></div></td>',
          '  <td><span style="padding:3px 8px;border-radius:99px;font-size:11px;font-weight:800;background:' + (isAdm ? '#fef3c7;color:#92400e;' : '#f1f5f9;color:#475569;') + '">' + (isAdm ? '🛡️ Admin' : '🎓 Học sinh') + '</span></td>',
          '  <td><span style="padding:3px 8px;border-radius:99px;font-size:11px;font-weight:800;background:' + (isMuted ? '#fff1f2;color:#be123c;' : '#ecfdf5;color:#047857;') + '">' + (isMuted ? '🔴 Tạm khóa' : '🟢 Hoạt động') + '</span></td>',
          '  <td><b>' + u._xp + ' XP</b> · 🔥 ' + u._streak + '</td>',
          '  <td style="text-align:right;white-space:nowrap;">',
          '    <button type="button" class="ha-mini-btn" data-act="role" data-uid="' + esc(u.uid) + '" data-role="' + (isAdm ? 'admin' : 'user') + '">' + (isAdm ? 'Hạ User' : 'Lên Admin') + '</button>',
          '    <button type="button" class="ha-mini-btn ok" data-act="xp" data-uid="' + esc(u.uid) + '">+100 XP</button>',
          '    <button type="button" class="ha-mini-btn warn" data-act="mute" data-uid="' + esc(u.uid) + '" data-muted="' + (isMuted ? '1' : '0') + '">' + (isMuted ? 'Gỡ khóa' : 'Khóa bài') + '</button>',
          '    <button type="button" class="ha-mini-btn" data-act="notice" data-uid="' + esc(u.uid) + '">📢 Bắn tin</button>',
          '    <button type="button" class="ha-mini-btn danger" data-act="del-user" data-uid="' + esc(u.uid) + '">🗑️</button>',
          '  </td>',
          '</tr>'
        ].join('');
      }).join('') + '</tbody></table></div>'
    ].join('');

    document.getElementById('ha-user-search').addEventListener('input', function (e) {
      state.searchQuery = e.target.value;
      renderConsoleBody();
    });
    document.getElementById('ha-user-role').addEventListener('change', function (e) {
      state.roleFilter = e.target.value;
      renderConsoleBody();
    });
    document.getElementById('ha-users-refresh').addEventListener('click', async function () {
      await refreshData();
      renderConsoleBody();
      showToast('🔄 Đã tải lại danh sách tài khoản!');
    });
    bindUserActions(body);
  }

  function bindUserActions(body) {
    body.querySelectorAll('[data-act="detail"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var uid = btn.getAttribute('data-uid');
        var u = state.users.find(function (x) { return x.uid === uid; });
        var slot = document.getElementById('ha-detail-slot');
        if (!u || !slot) return;
        slot.innerHTML = [
          '<div class="ha-detail-card">',
          '  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">',
          '    <b>📋 Hồ sơ tiến độ chi tiết: ' + esc(u._name) + '</b>',
          '    <button type="button" class="ha-mini-btn" onclick="this.closest(\'.ha-detail-card\').remove()">Đóng</button>',
          '  </div>',
          '  <div style="font-size:12.5px;line-height:1.6;color:#0f172a;">',
          '    • <b>UID:</b> <code>' + esc(u.uid) + '</code> | <b>Email/Lớp:</b> ' + esc(u._email) + '<br>',
          '    • <b>Bài 6 (Cách mạng Tháng Tám):</b> ' + u._b6 + '% | <b>Bài 7 (Điện Biên Phủ):</b> ' + u._b7 + '% | <b>Bài 8 (Đại thắng Mùa Xuân 1975):</b> ' + u._b8 + '%<br>',
          '    • <b>Mốc đã thuộc:</b> ' + u._mastered + ' mốc | <b>Tổng XP:</b> ' + u._xp + ' XP | <b>Streak:</b> ' + u._streak + ' ngày<br>',
          '    • <b>Kết quả luyện đề:</b> Cao nhất ' + u._examBest + ' điểm (' + u._examCount + ' lượt thi)',
          (u.moderationNotice ? ('<br>• <b>Thông báo riêng đang gắn:</b> ' + esc(u.moderationNotice)) : ''),
          '  </div>',
          '</div>'
        ].join('');
      });
    });

    body.querySelectorAll('[data-act="notice"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var uid = btn.getAttribute('data-uid');
        var msg = prompt('Nhập thông báo riêng gửi tới học sinh này:');
        if (!msg || !msg.trim()) return;
        try {
          if (window.LociFirebase && window.LociFirebase.adminUpdate) {
            await window.LociFirebase.adminUpdate('users', uid, { moderationNotice: msg.trim() });
          }
          var target = state.users.find(function (x) { return x.uid === uid; });
          if (target) target.moderationNotice = msg.trim();
          showToast('📢 Đã gửi thông báo riêng tới học sinh!');
          renderConsoleBody();
        } catch (err) {
          alert('Không thể cập nhật trên Cloud: ' + (err?.message || err));
        }
      });
    });

    body.querySelectorAll('[data-act="role"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var uid = btn.getAttribute('data-uid');
        var nextRole = btn.getAttribute('data-role') === 'admin' ? 'user' : 'admin';
        if (!confirm('Đổi quyền tài khoản này thành ' + nextRole.toUpperCase() + '?')) return;
        try {
          if (window.LociFirebase && window.LociFirebase.adminUpdate) {
            await window.LociFirebase.adminUpdate('users', uid, { role: nextRole });
          }
          await refreshData();
          renderConsoleBody();
          showToast('✅ Đã đổi quyền thành ' + nextRole.toUpperCase());
        } catch (err) { alert('Lỗi: ' + (err?.message || err)); }
      });
    });

    body.querySelectorAll('[data-act="xp"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var uid = btn.getAttribute('data-uid');
        var u = state.users.find(function (x) { return x.uid === uid; });
        var nextXp = (u ? u._xp : 0) + 100;
        try {
          if (window.LociFirebase && window.LociFirebase.adminUpdate) {
            await window.LociFirebase.adminUpdate('users', uid, { score: nextXp, xp: nextXp });
          }
          if (u) u._xp = nextXp;
          renderConsoleBody();
          showToast('⭐ Đã cộng +100 XP cho ' + (u ? u._name : uid));
        } catch (err) { alert('Lỗi: ' + (err?.message || err)); }
      });
    });

    body.querySelectorAll('[data-act="mute"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var uid = btn.getAttribute('data-uid');
        var isMuted = btn.getAttribute('data-muted') === '1';
        var patch = isMuted ? { mutedUntil: 0, moderationNotice: '' } : { mutedUntil: Date.now() + 3 * 86400000, moderationNotice: 'Tài khoản tạm khóa đăng bài 3 ngày bởi Quản trị viên.' };
        try {
          if (window.LociFirebase && window.LociFirebase.adminUpdate) {
            await window.LociFirebase.adminUpdate('users', uid, patch);
          }
          await refreshData();
          renderConsoleBody();
          showToast(isMuted ? '🟢 Đã gỡ khóa!' : '🚫 Đã tạm khóa 3 ngày.');
        } catch (err) { alert('Lỗi: ' + (err?.message || err)); }
      });
    });

    body.querySelectorAll('[data-act="del-user"]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var uid = btn.getAttribute('data-uid');
        if (!confirm('Xóa tài khoản này khỏi hệ thống Cloud Firestore?')) return;
        try {
          if (window.LociFirebase && window.LociFirebase.adminDelete) {
            await window.LociFirebase.adminDelete('users', uid);
          }
          await refreshData();
          renderConsoleBody();
          showToast('🗑️ Đã xóa tài khoản.');
        } catch (err) { alert('Lỗi xóa: ' + (err?.message || err)); }
      });
    });
  }

  // Lắng nghe gõ từ khóa bí mật "hashadmin" toàn cục (ngoài ô input/textarea)
  window.addEventListener('keydown', function (e) {
    if (!e || !e.key || e.key.length !== 1) return;
    if (document.activeElement) {
      var tag = document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement.isContentEditable) return;
    }
    keyBuffer = (keyBuffer + e.key.toLowerCase()).slice(-SECRET_WORD.length);
    clearTimeout(keyTimer);
    keyTimer = setTimeout(function () { keyBuffer = ''; }, 3500);
    if (keyBuffer === SECRET_WORD) {
      keyBuffer = '';
      clearTimeout(keyTimer);
      enterAdminMode(true);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureDOM);
  } else {
    ensureDOM();
  }

  window.LociHashAdmin = {
    openAuth: openAuthModal,
    openConsole: openConsole,
    enterAdminMode: enterAdminMode,
    exitAdminMode: exitAdminMode,
    refreshBanner: renderGlobalBanner,
    isAdmin: function () { return state.isAdmin; }
  };
})();

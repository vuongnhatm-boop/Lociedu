/**
 * ============================================================================
 * LOCI EDU - UNIFIED ACCOUNT & PROGRESS MANAGER (BACKEND CORE)
 * Quản lý đồng bộ tập trung: Tài khoản, Căn cước học sinh, Tiến độ học, XP,
 * Cấp bậc Loci, Thống kê làm bài, Avatar ngẫu nhiên từ bộ 45 ảnh và Trạng thái xác thực.
 * Hoạt động mượt mà cả Offline (Local) và Real-time Cloud (Firestore).
 * ============================================================================
 */

(function (global) {
  'use strict';

  const STORAGE_KEYS = {
    SESSION: 'loci_auth_session',
    PROFILE: 'loci_user_profile',
    LOCAL_USER: 'loci_local_user',
    CURRENT_USER: 'loci_current_user',
    ACTIVE_UID: 'loci_active_student_uid',
    ACCOUNTS: 'loci_accounts',
    TOKEN: 'loci_auth_token'
  };

  // Bộ 18 ảnh Avatar Chubby / Chibi sinh động độc quyền trong bộ sưu tập của bạn
  const LOCI_AVATAR_FILES = [
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp',
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_2.webp',
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_3.webp',
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_4.webp',
    'assets/images/avatars/02-tap-4-avatar-cute_1.webp',
    'assets/images/avatars/02-tap-4-avatar-cute_2.webp',
    'assets/images/avatars/02-tap-4-avatar-cute_3.webp',
    'assets/images/avatars/02-tap-4-avatar-cute_4.webp',
    'assets/images/avatars/04-hai-ba-trung.webp',
    'assets/images/avatars/05-vua-ly.webp',
    'assets/images/avatars/06-bach-dang.webp',
    'assets/images/avatars/07-le-hoi-dan-gian.webp',
    'assets/images/avatars/avatar_chibi_redstar.jpg',
    'assets/images/avatars/avatar_cotco_nhandan.jpg',
    'assets/images/avatar_thaolinh.jpg',
    'assets/images/avatar_hamy.jpg',
    'assets/images/avatar_quangminh.jpg',
    'assets/images/avatar_baoanh.jpg'
  ];

  const LOCI_AVATAR_SET = new Set(LOCI_AVATAR_FILES);

  const LOCI_AVATAR_META = {
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp': { name: 'Hùng Vương Chibi', tag: 'Chubby' },
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_2.webp': { name: 'Trần Hưng Đạo Chibi', tag: 'Chubby' },
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_3.webp': { name: 'Nhà Sử Học Chibi', tag: 'Chubby' },
    'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_4.webp': { name: 'Sử Học Hiện Đại', tag: 'Chubby' },
    'assets/images/avatars/02-tap-4-avatar-cute_1.webp': { name: 'Thời Hùng Vương', tag: 'Dễ Thương' },
    'assets/images/avatars/02-tap-4-avatar-cute_2.webp': { name: 'Đại Anh Hùng', tag: 'Dễ Thương' },
    'assets/images/avatars/02-tap-4-avatar-cute_3.webp': { name: 'Sử Gia Thế Kỷ 19', tag: 'Dễ Thương' },
    'assets/images/avatars/02-tap-4-avatar-cute_4.webp': { name: 'Nghiên Cứu Sinh', tag: 'Dễ Thương' },
    'assets/images/avatars/04-hai-ba-trung.webp': { name: 'Hai Bà Trưng Chibi', tag: 'Anh Hùng' },
    'assets/images/avatars/05-vua-ly.webp': { name: 'Vua Lý Thái Tổ Chibi', tag: 'Lịch Sử' },
    'assets/images/avatars/06-bach-dang.webp': { name: 'Ngô Quyền Bạch Đằng', tag: 'Anh Hùng' },
    'assets/images/avatars/07-le-hoi-dan-gian.webp': { name: 'Lễ Hội Dân Gian', tag: 'Văn Hóa' },
    'assets/images/avatars/avatar_chibi_redstar.jpg': { name: 'Chibi Ngôi Sao Đỏ', tag: 'Sinh Động' },
    'assets/images/avatars/avatar_cotco_nhandan.jpg': { name: 'Cột Cờ Đại Đoàn Kết', tag: 'Sinh Động' },
    'assets/images/avatar_thaolinh.jpg': { name: 'Mochi Bộ Đội Chibi', tag: 'Chubby' },
    'assets/images/avatar_hamy.jpg': { name: 'Cô Bé Sao Vàng', tag: 'Chubby' },
    'assets/images/avatar_quangminh.jpg': { name: 'Cậu Bé Nón Lá', tag: 'Chubby' },
    'assets/images/avatar_baoanh.jpg': { name: 'Ngôi Sao Thống Nhất', tag: 'Sinh Động' }
  };

  function pickRandomAvatar(excludePath) {
    if (!LOCI_AVATAR_FILES.length) return '';
    let pool = LOCI_AVATAR_FILES;
    if (excludePath && pool.length > 1) {
      const filtered = pool.filter(p => p !== excludePath);
      if (filtered.length) pool = filtered;
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function isUploadedExternalOrDataAvatar(url) {
    if (!url || typeof url !== 'string') return false;
    const s = url.trim();
    return s.startsWith('data:image/') || s.includes('ibb.co') || s.includes('googleusercontent.com') || s.includes('firebasestorage');
  }

  function isChubbyAvatar(url) {
    if (!url || typeof url !== 'string') return false;
    const clean = url.trim().replace(/^(\.\.\/|\.\/|\/)+/, '').split('?')[0];
    return LOCI_AVATAR_SET.has(clean);
  }

  function isValidLocalImagePath(url) {
    if (!url || typeof url !== 'string') return false;
    const clean = url.trim().replace(/^(\.\.\/|\.\/|\/)+/, '').split('?')[0];
    if (!clean || clean === 'assets/images/loci_avatar.jpg') return false;
    return /^assets\/images\/.+\.(webp|png|jpe?g|gif|svg|avif)$/i.test(clean);
  }

  function isValidAvatarFile(url) {
    if (!url || typeof url !== 'string') return false;
    const s = url.trim();
    if (!s) return false;
    return isUploadedExternalOrDataAvatar(s) || isChubbyAvatar(s) || isValidLocalImagePath(s);
  }

  const WORKSPACE_KEYS = [
    'loci_study_progression',
    'loci_sm2_progress',
    'loci_mentor_v1',
    'loci_reminder_137_cycles',
    'loci_learned_lessons',
    'loci_review_stats',
    'loci_user_streak'
  ];

  const DEFAULT_SEED_ACCOUNTS = {
    "admin": {
      uid: "loci_admin_bgk",
      username: "admin",
      displayName: "Ban Giám Khảo Loci",
      email: "bengiamkhao@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('admin123') : 'admin123'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Hội Đồng Ban Giám Khảo Loci",
      role: "admin",
      isAdmin: true,
      xp: 99999,
      level: 5,
      streak: 99,
      honorRole: "Ban Giám Khảo Đặc Quyền Toàn Không Gian",
      petName: "Kỳ Lân Hoàng Kim",
      petTier: 5,
      lociCups: 99,
      registeredAt: "2026-10-10T07:00:00.000+07:00"
    },
    "dangthuyduong": {
      uid: "loci_dangthuyduong",
      username: "dangthuyduong",
      displayName: "Đặng Thùy Dương (12C1)",
      email: "thuyduong.12c1@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12C1",
      xp: 3920,
      level: 5,
      streak: 28,
      honorRole: "Quán quân Top 1 Toàn khóa · 3,920 pts",
      petName: "Cửu Vĩ Linh Hồ",
      petTier: 4,
      registeredAt: "2026-10-10T08:30:00.000+07:00"
    },
    "hoanghuyentran": {
      uid: "loci_hoanghuyentran",
      username: "hoanghuyentran",
      displayName: "Hoàng Huyền Trân (12A1)",
      email: "huyentran.12a1@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12A1",
      xp: 3740,
      level: 5,
      streak: 24,
      honorRole: "Á quân Top 2 · 3,740 pts",
      petName: "Phượng Hoàng Lửa",
      petTier: 4,
      registeredAt: "2026-10-11T09:15:00.000+07:00"
    },
    "phankimdung": {
      uid: "loci_phankimdung",
      username: "phankimdung",
      displayName: "Phàn Thị Kim Dung (12C1)",
      email: "kimdung.12c1@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12C1",
      xp: 3580,
      level: 5,
      streak: 21,
      honorRole: "Top 3 Xuất sắc · 3,580 pts",
      petName: "Huyền Vũ Lam Thủy",
      petTier: 3,
      registeredAt: "2026-10-12T14:20:00.000+07:00"
    },
    "lyvandoan": {
      uid: "loci_lyvandoan",
      username: "lyvandoan",
      displayName: "Lý Văn Đoàn (12C1)",
      email: "vandoan.12c1@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12C1",
      xp: 3510,
      level: 4,
      streak: 18,
      honorRole: "Cao thủ Cúp Loci · 3,510 pts",
      petName: "Bạch Hổ Thần Tốc",
      petTier: 3,
      registeredAt: "2026-10-13T11:00:00.000+07:00"
    },
    "sungthihoa": {
      uid: "loci_sungthihoa",
      username: "sungthihoa",
      displayName: "Sùng Thị Hoa (12A2)",
      email: "thihoa.12a2@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12A2",
      xp: 3340,
      level: 4,
      streak: 15,
      honorRole: "Chiến binh Trí nhớ · 3,340 pts",
      petName: "Thanh Long Mộc Diệp",
      petTier: 3,
      registeredAt: "2026-10-14T16:45:00.000+07:00"
    },
    "chaominhquan": {
      uid: "loci_chaominhquan",
      username: "chaominhquan",
      displayName: "Chảo Minh Quân (12C1)",
      email: "minhquan.12c1@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12C1",
      xp: 3120,
      level: 4,
      streak: 14,
      honorRole: "Học sinh Tích cực · 3,120 pts",
      petName: "Kỳ Lân Trí Tuệ",
      petTier: 2,
      registeredAt: "2026-10-15T10:10:00.000+07:00"
    },
    "mathidua": {
      uid: "loci_mathidua",
      username: "mathidua",
      displayName: "Má Thị Dua (12A2)",
      email: "thidua.12a2@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12A2",
      xp: 2980,
      level: 4,
      streak: 12,
      honorRole: "Kiện tướng Đấu Trường · 2,980 pts",
      petName: "Bạch Hổ Thần Tốc",
      petTier: 2,
      registeredAt: "2026-10-16T07:45:00.000+07:00"
    },
    "lakhanhlinh": {
      uid: "loci_lakhanhlinh",
      username: "lakhanhlinh",
      displayName: "La Khánh Linh (12C1)",
      email: "khanhlinh.12c1@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12C1",
      xp: 2850,
      level: 3,
      streak: 10,
      honorRole: "Học sinh Tiên tiến · 2,850 pts",
      petName: "Cửu Vĩ Linh Hồ",
      petTier: 2,
      registeredAt: "2026-10-17T13:20:00.000+07:00"
    },
    "luthinhu": {
      uid: "loci_luthinhu",
      username: "luthinhu",
      displayName: "Lù Thị Như (12C1)",
      email: "thinhu.12c1@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12C1",
      xp: 2680,
      level: 3,
      streak: 8,
      honorRole: "Học viên Chăm chỉ · 2,680 pts",
      petName: "Huyền Vũ Lam Thủy",
      petTier: 1,
      registeredAt: "2026-10-18T15:30:00.000+07:00"
    },
    "hoangthanhvan": {
      uid: "loci_hoangthanhvan",
      username: "hoangthanhvan",
      displayName: "Hoàng Thanh Vân (12C2)",
      email: "thanhvan.12c2@loci.edu.vn",
      password: (typeof global.btoa === 'function' ? global.btoa('loci123456') : 'loci123456'),
      photoURL: pickRandomAvatar(),
      avatar: pickRandomAvatar(),
      school: "Lớp 12C2",
      xp: 2540,
      level: 3,
      streak: 7,
      honorRole: "Học sinh Triển vọng · 2,540 pts",
      petName: "Kỳ Lân Trí Tuệ",
      petTier: 1,
      registeredAt: "2026-10-19T18:00:00.000+07:00"
    }
  };

  Object.keys(DEFAULT_SEED_ACCOUNTS).forEach(k => {
    const av = DEFAULT_SEED_ACCOUNTS[k].photoURL || pickRandomAvatar();
    DEFAULT_SEED_ACCOUNTS[k].photoURL = av;
    DEFAULT_SEED_ACCOUNTS[k].avatar = av;
    DEFAULT_SEED_ACCOUNTS[k].avatarUrl = av;
  });

  const TIERS = [
    { level: 1, name: 'Tập sự Loci', minXp: 0, nextXp: 150 },
    { level: 2, name: 'Khám phá Không gian', minXp: 150, nextXp: 400 },
    { level: 3, name: 'Chiến binh Trí nhớ', minXp: 400, nextXp: 800 },
    { level: 4, name: 'Bậc thầy Cung điện', minXp: 800, nextXp: 1500 },
    { level: 5, name: 'Huyền thoại Trí tuệ', minXp: 1500, nextXp: null }
  ];

  function calcLevel(xp) {
    const curXp = Math.max(0, parseInt(xp || 0, 10));
    let tier = TIERS[0];
    for (let i = TIERS.length - 1; i >= 0; i--) {
      if (curXp >= TIERS[i].minXp) {
        tier = TIERS[i];
        break;
      }
    }
    let pct = 100;
    let needed = 0;
    if (tier.nextXp) {
      const range = tier.nextXp - tier.minXp;
      const inTier = curXp - tier.minXp;
      pct = Math.min(100, Math.max(0, Math.round((inTier / range) * 100)));
      needed = tier.nextXp - curXp;
    }
    return {
      xp: curXp,
      level: tier.level,
      tierName: tier.name,
      progressPct: pct,
      xpNeeded: needed
    };
  }

  function setCookie(name, value, days = 365) {
    try {
      if (typeof document === 'undefined') return;
      const d = new Date();
      d.setTime(d.getTime() + (days * 24 * 60 * 60 * 1000));
      const expires = "expires=" + d.toUTCString();
      document.cookie = name + "=" + encodeURIComponent(value) + ";" + expires + ";path=/;SameSite=Lax";
    } catch (_) {}
  }

  function getCookie(name) {
    try {
      if (typeof document === 'undefined') return "";
      const cname = name + "=";
      const decodedCookie = decodeURIComponent(document.cookie);
      const ca = decodedCookie.split(';');
      for (let i = 0; i < ca.length; i++) {
        let c = ca[i];
        while (c.charAt(0) === ' ') c = c.substring(1);
        if (c.indexOf(cname) === 0) return c.substring(cname.length, c.length);
      }
    } catch (_) {}
    return "";
  }

  function deleteCookie(name) {
    try {
      if (typeof document === 'undefined') return;
      document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; SameSite=Lax";
    } catch (_) {}
  }

  const LociAccountManager = {
    _currentUser: null,
    _listeners: [],
    AVATAR_FILES: LOCI_AVATAR_FILES,

    getAllAvatars() {
      return LOCI_AVATAR_FILES.slice();
    },

    isChubbyAvatar(url) {
      return isChubbyAvatar(url);
    },

    isValidAvatarFile(url) {
      return isValidAvatarFile(url);
    },

    getAvatarMeta(filePath, idx) {
      const clean = String(filePath || '').trim().replace(/^(\.\.\/|\.\/|\/)+/, '').split('?')[0];
      if (LOCI_AVATAR_META[clean]) return LOCI_AVATAR_META[clean];
      return { name: 'Chubby Loci ' + ((idx || 0) + 1), tag: 'Chubby' };
    },

    getRandomAvatar(excludePath) {
      return pickRandomAvatar(excludePath);
    },

    init() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.ACCOUNTS);
        const accs = raw ? JSON.parse(raw) : {};
        let updated = false;
        Object.keys(DEFAULT_SEED_ACCOUNTS).forEach(k => {
          if (!accs[k]) {
            accs[k] = DEFAULT_SEED_ACCOUNTS[k];
            updated = true;
          }
        });

        // Chỉ thay thế các ảnh hỏng/không tồn tại; giữ nguyên toàn bộ avatar hợp lệ người dùng đã chọn hoặc tải lên
        const migratedKey = 'loci_all_avatars_randomized_v3';
        const needFullPass = !localStorage.getItem(migratedKey);
        Object.keys(accs).forEach(k => {
          const acc = accs[k];
          if (acc && typeof acc === 'object') {
            const curAv = acc.avatarUrl || acc.photoURL || acc.avatar || '';
            if (!isValidAvatarFile(curAv)) {
              const newAv = pickRandomAvatar(curAv);
              acc.avatarUrl = newAv;
              acc.photoURL = newAv;
              acc.avatar = newAv;
              if (acc.uid) {
                try {
                  localStorage.setItem('loci_user_avatar_' + acc.uid, newAv);
                  localStorage.setItem('loci_avatar_' + acc.uid, newAv);
                } catch (_) {}
              }
              updated = true;
            } else if (acc.uid && isValidAvatarFile(curAv)) {
              try {
                const storedU = localStorage.getItem('loci_user_avatar_' + acc.uid) || '';
                if (storedU && !isValidAvatarFile(storedU)) {
                  localStorage.setItem('loci_user_avatar_' + acc.uid, curAv);
                  localStorage.setItem('loci_avatar_' + acc.uid, curAv);
                }
              } catch (_) {}
            }
          }
        });
        if (needFullPass) {
          localStorage.setItem(migratedKey, 'done');
        }

        // Đồng bộ cho custom avatar & profile đang đăng nhập (giữ mọi ảnh hợp lệ người dùng đã chọn/tải lên)
        const curCustom = localStorage.getItem('loci_user_custom_avatar') || '';
        if (curCustom && !isValidAvatarFile(curCustom)) {
          localStorage.removeItem('loci_user_custom_avatar');
        }
        try {
          const activeUid = localStorage.getItem(STORAGE_KEYS.ACTIVE_UID) || '';
          if (activeUid) {
            const activeStoredAv = localStorage.getItem('loci_user_avatar_' + activeUid) || localStorage.getItem('loci_avatar_' + activeUid) || '';
            if (activeStoredAv && !isValidAvatarFile(activeStoredAv)) {
              const fallbackAv = pickRandomAvatar();
              localStorage.setItem('loci_user_avatar_' + activeUid, fallbackAv);
              localStorage.setItem('loci_avatar_' + activeUid, fallbackAv);
            }
          }
        } catch (_) {}
        [STORAGE_KEYS.PROFILE, STORAGE_KEYS.LOCAL_USER, STORAGE_KEYS.CURRENT_USER].forEach(sKey => {
          try {
            const sRaw = localStorage.getItem(sKey);
            if (sRaw) {
              const parsed = JSON.parse(sRaw);
              const curAv = parsed.avatarUrl || parsed.photoURL || (typeof parsed.avatar === 'string' && parsed.avatar.includes('/') ? parsed.avatar : '') || '';
              if (curAv && !isValidAvatarFile(curAv)) {
                const uname = (parsed.username || '').toLowerCase();
                const accAv = (uname && accs[uname] && isValidAvatarFile(accs[uname].avatarUrl)) ? accs[uname].avatarUrl : '';
                const freshAv = accAv || pickRandomAvatar(curAv);
                parsed.avatarUrl = freshAv;
                parsed.photoURL = freshAv;
                parsed.avatar = freshAv;
                localStorage.setItem(sKey, JSON.stringify(parsed));
              }
            }
          } catch (_) {}
        });

        if (updated || !raw) {
          localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accs));
        }
      } catch (_) {}

      this.loadSession();
      if (typeof window !== 'undefined') {
        window.addEventListener('storage', (e) => {
          if (e.key === STORAGE_KEYS.SESSION || e.key === STORAGE_KEYS.PROFILE) {
            this.loadSession();
          }
        });
      }
    },

    _saveWorkspaceSnapshot(username) {
      if (!username || typeof localStorage === 'undefined') return;
      try {
        const snap = {};
        WORKSPACE_KEYS.forEach(k => {
          const val = localStorage.getItem(k);
          if (val !== null) snap[k] = val;
        });
        localStorage.setItem('loci_workspace_' + username, JSON.stringify(snap));
        if (snap.loci_study_progression) localStorage.setItem('loci_prog_' + username, snap.loci_study_progression);
        if (snap.loci_sm2_progress) localStorage.setItem('loci_sm2_' + username, snap.loci_sm2_progress);
      } catch (_) {}
    },

    _restoreWorkspaceSnapshot(username, resetIfMissing) {
      if (!username || typeof localStorage === 'undefined') return;
      try {
        const rawSnap = localStorage.getItem('loci_workspace_' + username);
        if (rawSnap) {
          const snap = JSON.parse(rawSnap);
          WORKSPACE_KEYS.forEach(k => {
            if (snap[k] !== undefined && snap[k] !== null) {
              localStorage.setItem(k, snap[k]);
            } else if (resetIfMissing) {
              localStorage.removeItem(k);
            }
          });
          return;
        }
        const savedProg = localStorage.getItem('loci_prog_' + username);
        const savedSm2 = localStorage.getItem('loci_sm2_' + username);
        if (resetIfMissing) {
          WORKSPACE_KEYS.forEach(k => localStorage.removeItem(k));
        }
        if (savedProg) localStorage.setItem('loci_study_progression', savedProg);
        if (savedSm2) localStorage.setItem('loci_sm2_progress', savedSm2);
      } catch (_) {}
    },

    loadSession(opts) {
      const silent = !!(opts && opts.silent);
      const prevUid = this._currentUser ? (this._currentUser.uid || this._currentUser.username || '') : null;
      try {
        let sessionActive = false;
        if (typeof localStorage !== 'undefined') {
          sessionActive = localStorage.getItem(STORAGE_KEYS.SESSION) === 'active' || localStorage.getItem(STORAGE_KEYS.SESSION) === 'true';
        }

        const cookieSession = getCookie('loci_auth_session');
        const cookieUser = getCookie('loci_active_user');
        if (cookieSession === 'active' && cookieUser) {
          sessionActive = true;
          try {
            localStorage.setItem(STORAGE_KEYS.SESSION, 'active');
            localStorage.setItem('loci_last_login_user', cookieUser);
          } catch (_) {}
        }

        if (!sessionActive) {
          this._currentUser = null;
          if (!silent && prevUid !== null) this._notify(null);
          return null;
        }

        let raw = null;
        try {
          raw = localStorage.getItem(STORAGE_KEYS.PROFILE) ||
                localStorage.getItem(STORAGE_KEYS.LOCAL_USER) ||
                localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
        } catch (_) {}

        if (!raw && cookieUser) {
          try {
            const accounts = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACCOUNTS) || '{}');
            const target = accounts[cookieUser] || DEFAULT_SEED_ACCOUNTS[cookieUser];
            if (target) {
              this._restoreWorkspaceSnapshot(cookieUser, false);
              const restoredProfile = this._normalizeProfile(target);
              this._currentUser = restoredProfile;
              this._persistAll(restoredProfile);
              if (!silent && prevUid !== (restoredProfile.uid || restoredProfile.username || '')) this._notify(restoredProfile);
              return restoredProfile;
            }
          } catch (_) {}
        }

        if (!raw) {
          this._currentUser = null;
          if (!silent && prevUid !== null) this._notify(null);
          return null;
        }

        const parsed = JSON.parse(raw);
        if (parsed && (parsed.uid || parsed.username || parsed.displayName)) {
          this._currentUser = this._normalizeProfile(parsed);
          this._persistAll(this._currentUser);
          const nextUid = this._currentUser.uid || this._currentUser.username || '';
          if (!silent && prevUid !== nextUid) this._notify(this._currentUser);
          return this._currentUser;
        }
      } catch (err) {
        console.warn('[LociAccountManager] Lỗi đọc session:', err);
      }
      this._currentUser = null;
      return null;
    },

    _normalizeProfile(src) {
      const uname = src.username || (src.email ? src.email.split('@')[0] : 'hocsinh');
      const cleanUname = String(uname).replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'hocsinh';
      const isAdminUser = cleanUname === 'admin' || src.role === 'admin' || !!src.isAdmin;
      const dname = src.displayName || (isAdminUser ? 'Ban Giám Khảo Loci' : uname) || 'Học sinh Loci';
      const uid = src.uid || ('loci_' + cleanUname);
      const email = src.email || (cleanUname + '@loci.edu.vn');
      const xp = isAdminUser ? 99999 : parseInt(src.xp || (src.stats && src.stats.xp) || 50, 10);
      const lvlInfo = calcLevel(xp);

      let storedUidAvatar = '';
      try {
        storedUidAvatar = localStorage.getItem('loci_user_avatar_' + uid) || localStorage.getItem('loci_avatar_' + uid) || '';
      } catch (_) {}

      const srcAvatar = src.avatarUrl || src.photoURL || (typeof src.avatar === 'string' && src.avatar.includes('/') ? src.avatar : '') || '';
      let resolvedAvatar = (!src._preferSrcAvatar && isValidAvatarFile(storedUidAvatar))
        ? storedUidAvatar
        : (isValidAvatarFile(srcAvatar) ? srcAvatar : storedUidAvatar);
      if (!isValidAvatarFile(resolvedAvatar)) {
        resolvedAvatar = pickRandomAvatar();
      }
      try {
        localStorage.setItem('loci_user_avatar_' + uid, resolvedAvatar);
        localStorage.setItem('loci_avatar_' + uid, resolvedAvatar);
      } catch (_) {}

      return {
        uid: uid,
        username: cleanUname,
        displayName: dname,
        email: email,
        role: isAdminUser ? 'admin' : (src.role || 'student'),
        isAdmin: isAdminUser,
        isGuest: !!src.isGuest || cleanUname === 'khach',
        avatarUrl: resolvedAvatar,
        photoURL: resolvedAvatar,
        avatar: resolvedAvatar,
        avatarFrame: isAdminUser ? 'tier5_legendary' : (src.avatarFrame || 'bronze'),
        xp: lvlInfo.xp,
        level: lvlInfo.level,
        tierName: isAdminUser ? 'Ban Giám Khảo Loci' : lvlInfo.tierName,
        progressPct: lvlInfo.progressPct,
        xpNeeded: lvlInfo.xpNeeded,
        streak: isAdminUser ? 99 : parseInt(src.streak || (src.stats && src.stats.streak) || 1, 10),
        hasCustomNickname: !!(src.hasCustomNickname),
        lastNicknameChangeDate: src.lastNicknameChangeDate || null,
        lociCups: parseInt(src.lociCups || (isAdminUser ? 99 : 0), 10),
        studyMinutes: parseInt(src.studyMinutes || 0, 10),
        stats: {
          answered: parseInt((src.stats && src.stats.answered) || 0, 10),
          correct: parseInt((src.stats && src.stats.correct) || 0, 10),
          accuracy: (src.stats && typeof src.stats.accuracy === 'number') ? src.stats.accuracy : null,
          weeklyMinutes: parseInt((src.stats && src.stats.weeklyMinutes) || 0, 10),
          weakPoints: (src.stats && Array.isArray(src.stats.weakPoints)) ? src.stats.weakPoints : []
        },
        completedStations: src.completedStations || { bai_6: [], bai_7: [], bai_8: [] },
        completedLessons: Array.isArray(src.completedLessons) ? src.completedLessons : (isAdminUser ? ['bai_6', 'bai_7', 'bai_8'] : []),
        badges: Array.isArray(src.badges) ? src.badges : (isAdminUser ? ['dai_su_loci', 'kien_truc_su', 'sieu_ky_uc', 'than_nho_loci', 'khoi_dau_loci'] : ['khoi_dau_loci']),
        studyProgression: src.studyProgression || null,
        updatedAt: new Date().toISOString()
      };
    },

    _persistAll(profile) {
      try {
        try {
          const progRaw = localStorage.getItem('loci_study_progression');
          if (progRaw) profile.studyProgression = JSON.parse(progRaw);
        } catch (_) {}

        const json = JSON.stringify(profile);
        localStorage.setItem(STORAGE_KEYS.PROFILE, json);
        localStorage.setItem(STORAGE_KEYS.LOCAL_USER, json);
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER, json);
        localStorage.setItem(STORAGE_KEYS.ACTIVE_UID, profile.uid);
        localStorage.setItem(STORAGE_KEYS.SESSION, 'active');
        localStorage.setItem('loci_last_login_user', profile.username);

        if (profile.avatarUrl) {
          localStorage.setItem('loci_user_avatar_' + profile.uid, profile.avatarUrl);
          localStorage.setItem('loci_avatar_' + profile.uid, profile.avatarUrl);
        }

        setCookie('loci_auth_session', 'active', 365);
        setCookie('loci_active_user', profile.username, 365);
        setCookie('loci_user_uid', profile.uid, 365);
        setCookie('loci_user_display', profile.displayName, 365);

        const accounts = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACCOUNTS) || '{}');
        const prevAcc = accounts[profile.username] || {};
        accounts[profile.username] = {
          ...prevAcc,
          ...profile,
          password: prevAcc.password || profile.password || '',
          hasCustomNickname: profile.hasCustomNickname !== undefined ? profile.hasCustomNickname : (prevAcc.hasCustomNickname !== undefined ? prevAcc.hasCustomNickname : true),
          lastNicknameChangeDate: profile.lastNicknameChangeDate || prevAcc.lastNicknameChangeDate || null,
          updatedAt: profile.updatedAt
        };
        localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accounts));

        this._saveWorkspaceSnapshot(profile.username);
      } catch (err) {
        console.warn('[LociAccountManager] Lỗi lưu LocalStorage:', err);
      }

      this._syncToFirestore(profile);
    },

    async _syncToFirestore(profile) {
      if (!profile || !profile.uid || profile.isGuest || profile.username === 'khach') return;
      try {
        if (global.LociFirebase && global.LociFirebase.db) {
          const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");
          const userRef = doc(global.LociFirebase.db, 'users', profile.uid);
          const safePayload = { ...profile };
          delete safePayload.password;
          await setDoc(userRef, safePayload, { merge: true });
        }
      } catch (_) {}
    },

    async restoreFromCloud(profileOrUid) {
      const uid = typeof profileOrUid === 'string' ? profileOrUid : (profileOrUid && profileOrUid.uid);
      if (!uid || uid.startsWith('guest_')) return null;
      try {
        if (!global.LociFirebase || !global.LociFirebase.db) return null;
        const { doc, getDoc } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");
        const snap = await getDoc(doc(global.LociFirebase.db, 'users', uid));
        if (!snap.exists()) return null;
        return this.mergeCloudProfile(snap.data());
      } catch (_) {
        return null;
      }
    },

    mergeCloudProfile(cloudData) {
      if (!cloudData || typeof cloudData !== 'object') return this._currentUser;
      const cur = this.getUser();
      if (!cur) return null;
      if (cloudData.uid && cur.uid && cloudData.uid !== cur.uid) return cur;

      let changed = false;
      const merged = { ...cur };

      const cloudXp = parseInt(cloudData.xp || 0, 10);
      if (cloudXp > (merged.xp || 0)) {
        merged.xp = cloudXp;
        const lvlInfo = calcLevel(cloudXp);
        merged.level = lvlInfo.level;
        merged.tierName = merged.isAdmin ? 'Ban Giám Khảo Loci' : lvlInfo.tierName;
        merged.progressPct = lvlInfo.progressPct;
        merged.xpNeeded = lvlInfo.xpNeeded;
        changed = true;
      }

      if (parseInt(cloudData.streak || 0, 10) > (merged.streak || 0)) {
        merged.streak = parseInt(cloudData.streak, 10);
        changed = true;
      }
      if (parseInt(cloudData.studyMinutes || 0, 10) > (merged.studyMinutes || 0)) {
        merged.studyMinutes = parseInt(cloudData.studyMinutes, 10);
        changed = true;
      }
      if (parseInt(cloudData.lociCups || 0, 10) > (merged.lociCups || 0)) {
        merged.lociCups = parseInt(cloudData.lociCups, 10);
        changed = true;
      }

      if (cloudData.stats) {
        const cs = cloudData.stats;
        merged.stats = merged.stats || { answered: 0, correct: 0, accuracy: null, weeklyMinutes: 0, weakPoints: [] };
        if ((cs.answered || 0) > (merged.stats.answered || 0)) {
          merged.stats.answered = cs.answered;
          merged.stats.correct = Math.max(merged.stats.correct || 0, cs.correct || 0);
          if (typeof cs.accuracy === 'number') merged.stats.accuracy = cs.accuracy;
          changed = true;
        }
        if ((cs.weeklyMinutes || 0) > (merged.stats.weeklyMinutes || 0)) {
          merged.stats.weeklyMinutes = cs.weeklyMinutes;
          changed = true;
        }
      }

      if (Array.isArray(cloudData.completedLessons)) {
        const setL = new Set([...(merged.completedLessons || []), ...cloudData.completedLessons]);
        if (setL.size > (merged.completedLessons || []).length) {
          merged.completedLessons = Array.from(setL);
          changed = true;
        }
      }

      if (cloudData.completedStations && typeof cloudData.completedStations === 'object') {
        merged.completedStations = merged.completedStations || { bai_6: [], bai_7: [], bai_8: [] };
        Object.keys(cloudData.completedStations).forEach(lid => {
          const curArr = Array.isArray(merged.completedStations[lid]) ? merged.completedStations[lid] : [];
          const cloudArr = Array.isArray(cloudData.completedStations[lid]) ? cloudData.completedStations[lid] : [];
          const union = Array.from(new Set([...curArr, ...cloudArr]));
          if (union.length > curArr.length) {
            merged.completedStations[lid] = union;
            changed = true;
          }
        });
      }

      if (Array.isArray(cloudData.badges)) {
        const setB = new Set([...(merged.badges || []), ...cloudData.badges]);
        if (setB.size > (merged.badges || []).length) {
          merged.badges = Array.from(setB);
          changed = true;
        }
      }

      if (cloudData.studyProgression && typeof cloudData.studyProgression === 'object') {
        try {
          const localProg = JSON.parse(localStorage.getItem('loci_study_progression') || '{}');
          ['bai_6', 'bai_7', 'bai_8'].forEach(lid => {
            const cp = cloudData.studyProgression[lid] || {};
            const lp = localProg[lid] || {};
            const visited = Array.from(new Set([...(lp.stationsVisited || []), ...(cp.stationsVisited || [])]));
            localProg[lid] = {
              unlocked: !!(lp.unlocked || cp.unlocked || lid === 'bai_6'),
              stationsVisited: visited,
              flashcardsReviewed: !!(lp.flashcardsReviewed || cp.flashcardsReviewed),
              quizScore: Math.max(lp.quizScore || 0, cp.quizScore || 0) || null,
              quizPassed: !!(lp.quizPassed || cp.quizPassed),
              completed: !!(lp.completed || cp.completed)
            };
          });
          localStorage.setItem('loci_study_progression', JSON.stringify(localProg));
          merged.studyProgression = localProg;
          changed = true;
        } catch (_) {}
      }

      if (changed) {
        this._currentUser = merged;
        this._persistAll(merged);
        this._notify(merged);
      }
      return merged;
    },

    setAvatar(avatarUrl) {
      if (!avatarUrl || typeof avatarUrl !== 'string') return null;
      const cleanAv = avatarUrl.trim();
      if (!isValidAvatarFile(cleanAv) && !cleanAv.startsWith('data:image/') && !cleanAv.startsWith('http')) {
        return null;
      }
      const u = this.getUser();
      if (u) {
        u.avatarUrl = cleanAv;
        u.photoURL = cleanAv;
        u.avatar = cleanAv;
        u.updatedAt = new Date().toISOString();
        try {
          localStorage.setItem('loci_user_custom_avatar', cleanAv);
          localStorage.setItem('loci_user_avatar_' + u.uid, cleanAv);
          localStorage.setItem('loci_avatar_' + u.uid, cleanAv);
        } catch (_) {}
        this._persistAll(u);
        this._notify(u);
      } else {
        try {
          localStorage.setItem('loci_user_custom_avatar', cleanAv);
          const activeUid = localStorage.getItem(STORAGE_KEYS.ACTIVE_UID);
          if (activeUid) {
            localStorage.setItem('loci_user_avatar_' + activeUid, cleanAv);
            localStorage.setItem('loci_avatar_' + activeUid, cleanAv);
          }
        } catch (_) {}
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('loci:avatar:change', { detail: { avatar: cleanAv, uid: u ? u.uid : null } }));
      }
      return cleanAv;
    },

    randomizeUserAvatar() {
      const u = this.getUser();
      const newAv = pickRandomAvatar(u ? u.avatarUrl : null);
      return this.setAvatar(newAv) || newAv;
    },

    syncProgressionSnapshot(prog) {
      if (!this.isLoggedIn() || !prog) return;
      const u = this.getUser();
      if (!u) return;
      u.studyProgression = prog;
      u.completedStations = u.completedStations || { bai_6: [], bai_7: [], bai_8: [] };
      u.completedLessons = Array.isArray(u.completedLessons) ? u.completedLessons : [];
      ['bai_6', 'bai_7', 'bai_8'].forEach(lid => {
        const item = prog[lid];
        if (!item) return;
        if (Array.isArray(item.stationsVisited)) {
          u.completedStations[lid] = Array.from(new Set([...(u.completedStations[lid] || []), ...item.stationsVisited]));
        }
        if (item.completed && !u.completedLessons.includes(lid)) {
          u.completedLessons.push(lid);
        }
      });
      u.updatedAt = new Date().toISOString();
      this._persistAll(u);
    },

    isLoggedIn() {
      if (this._currentUser) return true;
      const user = this.loadSession({ silent: true });
      return !!(user && user.uid);
    },

    getUser() {
      if (!this._currentUser) {
        this.loadSession({ silent: true });
      }
      return this._currentUser;
    },

    getCurrentUser() {
      return this.getUser();
    },

    register(usernameOrEmail, password, displayName, selectedAvatar) {
      const prevUser = this._currentUser;
      if (prevUser && prevUser.username) {
        this._saveWorkspaceSnapshot(prevUser.username);
      }

      const username = usernameOrEmail.includes('@') ? usernameOrEmail.split('@')[0] : usernameOrEmail.trim();
      const cleanName = username.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'hocsinh';
      const realDisplayName = (displayName && displayName.trim()) ? displayName.trim() : username;
      const uid = 'loci_' + cleanName;
      const avatar = isValidAvatarFile(selectedAvatar) ? selectedAvatar : pickRandomAvatar();

      const accounts = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACCOUNTS) || '{}');
      accounts[cleanName] = {
        uid: uid,
        username: cleanName,
        displayName: realDisplayName,
        email: cleanName + '@loci.edu.vn',
        password: password ? (typeof global.btoa === 'function' ? global.btoa(password) : password) : '',
        avatarUrl: avatar,
        photoURL: avatar,
        avatar: avatar,
        hasCustomNickname: false,
        lastNicknameChangeDate: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      try {
        localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accounts));
        localStorage.setItem('loci_user_avatar_' + uid, avatar);
        localStorage.setItem('loci_avatar_' + uid, avatar);
        localStorage.setItem('loci_user_custom_avatar', avatar);
      } catch (_) {}

      this._restoreWorkspaceSnapshot(cleanName, true);

      const profile = this._normalizeProfile({
        uid: uid,
        username: cleanName,
        displayName: realDisplayName,
        email: cleanName + '@loci.edu.vn',
        avatarUrl: avatar,
        photoURL: avatar,
        avatar: avatar,
        _preferSrcAvatar: true,
        hasCustomNickname: false,
        lastNicknameChangeDate: null,
        xp: 50,
        level: 1,
        tierName: 'Tập sự Loci'
      });

      this._currentUser = profile;
      this._persistAll(profile);
      try { localStorage.setItem('loci_last_login_user', cleanName); } catch (_) {}
      this._notify(profile);

      return profile;
    },

    linkGoogle(googleUser) {
      if (!this._currentUser) return null;
      if (!googleUser) return this._currentUser;

      const email = googleUser.email || (this._currentUser.username + '@loci.edu.vn');
      const googleUid = googleUser.uid;
      const photoURL = googleUser.photoURL || this._currentUser.avatarUrl;

      this._currentUser.googleLinked = true;
      this._currentUser.googleEmail = email;
      this._currentUser.googleUid = googleUid;
      if (photoURL && !this._currentUser.avatarUrl) {
        this._currentUser.avatarUrl = photoURL;
        this._currentUser.photoURL = photoURL;
      }
      this._currentUser.updatedAt = new Date().toISOString();

      try {
        const accounts = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACCOUNTS) || '{}');
        if (accounts[this._currentUser.username]) {
          accounts[this._currentUser.username].googleLinked = true;
          accounts[this._currentUser.username].googleEmail = email;
          accounts[this._currentUser.username].googleUid = googleUid;
          accounts[this._currentUser.username].updatedAt = this._currentUser.updatedAt;
          localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accounts));
        }
      } catch (_) {}

      this._persistAll(this._currentUser);
      this._notify(this._currentUser);

      return this._currentUser;
    },

    exportBackupData() {
      const u = this.getUser();
      if (!u) return null;
      return JSON.stringify({
        version: 'LOCI_EDU_V2',
        exportedAt: new Date().toISOString(),
        student: u,
        progression: JSON.parse(localStorage.getItem('loci_study_progression') || 'null'),
        sm2: JSON.parse(localStorage.getItem('loci_sm2_progress') || '{}'),
        spaces: JSON.parse(localStorage.getItem('loci360_spaces_meta_v2') || '[]'),
        accounts: JSON.parse(localStorage.getItem(STORAGE_KEYS.ACCOUNTS) || '{}')
      }, null, 2);
    },

    downloadBackupFile() {
      const jsonStr = this.exportBackupData();
      if (!jsonStr) throw new Error('Chưa đăng nhập để tải sao lưu.');
      const u = this.getUser();
      const filename = `loci_can_cuoc_${u ? u.username : 'hocsinh'}_${new Date().toISOString().slice(0, 10)}.json`;
      if (typeof Blob !== 'undefined' && typeof document !== 'undefined') {
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
      return filename;
    },

    login(usernameOrEmail, password, displayName) {
      const prevUser = this._currentUser;
      const username = usernameOrEmail.includes('@') ? usernameOrEmail.split('@')[0] : usernameOrEmail.trim();
      const cleanName = username.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'hocsinh';
      const realDisplayName = displayName || username;
      const uid = 'loci_' + cleanName;

      if (prevUser && prevUser.username && prevUser.username !== cleanName) {
        this._saveWorkspaceSnapshot(prevUser.username);
      }

      let prevProfile = null;
      try {
        const accounts = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACCOUNTS) || '{}');
        if (cleanName === 'admin' && !accounts['admin']) {
          accounts['admin'] = DEFAULT_SEED_ACCOUNTS['admin'];
          localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accounts));
        }
        if (accounts[cleanName]) {
          prevProfile = accounts[cleanName];
        }
      } catch (_) {}

      const isSwitchingUser = !prevUser || prevUser.username !== cleanName;
      if (isSwitchingUser) {
        this._restoreWorkspaceSnapshot(cleanName, !prevProfile);
      }

      const profile = this._normalizeProfile({
        uid: uid,
        username: cleanName,
        displayName: realDisplayName,
        email: cleanName + '@loci.edu.vn',
        ...(prevProfile || {})
      });

      this._currentUser = profile;
      this._persistAll(profile);
      try { localStorage.setItem('loci_last_login_user', cleanName); } catch (_) {}
      this._notify(profile);

      // Đồng bộ ngầm từ Cloud Firestore để gộp tiến trình trên các thiết bị khác (nếu có)
      this.restoreFromCloud(profile).catch(() => {});

      return profile;
    },

    logout() {
      if (this._currentUser && this._currentUser.username) {
        this._saveWorkspaceSnapshot(this._currentUser.username);
      }
      try {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        localStorage.removeItem(STORAGE_KEYS.PROFILE);
        localStorage.removeItem(STORAGE_KEYS.LOCAL_USER);
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_UID);
        localStorage.removeItem('loci_user_custom_avatar');
        WORKSPACE_KEYS.forEach(k => localStorage.removeItem(k));

        deleteCookie('loci_auth_session');
        deleteCookie('loci_active_user');
        deleteCookie('loci_user_uid');
        deleteCookie('loci_user_display');
      } catch (_) {}

      this._currentUser = null;
      try { this._notify(null); } catch (_) {}

      if (!global._isLoggingOut && global.LociFirebase && typeof global.LociFirebase.logout === 'function') {
        try { global.LociFirebase.logout(); } catch (_) {}
      }
    },

    canChangeNickname() {
      const u = this.getUser();
      if (!u) return { canChange: false, reason: 'Chưa đăng nhập' };
      if (!u.hasCustomNickname || !u.lastNicknameChangeDate) {
        return {
          canChange: true,
          isFirstTime: true,
          daysRemaining: 0,
          nextEligibleDate: null
        };
      }
      const lastChange = new Date(u.lastNicknameChangeDate).getTime();
      const now = Date.now();
      const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
      const diffMs = now - lastChange;
      if (diffMs >= fourteenDaysMs) {
        return {
          canChange: true,
          isFirstTime: false,
          daysRemaining: 0,
          nextEligibleDate: null
        };
      }
      const remainingMs = fourteenDaysMs - diffMs;
      const daysRemaining = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
      const nextEligibleDate = new Date(lastChange + fourteenDaysMs);
      return {
        canChange: false,
        isFirstTime: false,
        daysRemaining: daysRemaining,
        nextEligibleDate: nextEligibleDate
      };
    },

    changeNickname(newNickname) {
      if (!this.isLoggedIn()) {
        throw new Error('Vui lòng đăng nhập để thực hiện đổi tên.');
      }
      const check = this.canChangeNickname();
      if (!check.canChange) {
        const dateStr = check.nextEligibleDate ? check.nextEligibleDate.toLocaleDateString('vi-VN') : '';
        throw new Error(`Quy định học thuật: Mỗi tài khoản chỉ được đổi tên 14 ngày một lần. Vui lòng quay lại sau ${check.daysRemaining} ngày nữa (sau ngày ${dateStr}).`);
      }

      const clean = String(newNickname || '').trim().replace(/<[^>]*>/g, '');
      if (!clean || clean.length < 2 || clean.length > 32) {
        throw new Error('Biệt danh phải có độ dài từ 2 đến 32 ký tự.');
      }

      const u = this.getUser();
      u.displayName = clean;
      u.hasCustomNickname = true;
      u.lastNicknameChangeDate = new Date().toISOString();
      u.updatedAt = new Date().toISOString();

      this._persistAll(u);
      this._notify(u);

      return {
        success: true,
        displayName: clean,
        nextEligibleDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      };
    },

    addXP(amount, reason) {
      if (!this.isLoggedIn()) return;
      const u = this.getUser();
      const added = parseInt(amount, 10) || 0;
      u.xp += added;
      const lvlInfo = calcLevel(u.xp);
      const oldLevel = u.level;
      u.level = lvlInfo.level;
      u.tierName = u.isAdmin ? 'Ban Giám Khảo Loci' : lvlInfo.tierName;
      u.progressPct = lvlInfo.progressPct;
      u.xpNeeded = lvlInfo.xpNeeded;
      u.updatedAt = new Date().toISOString();

      this._persistAll(u);
      this._notify(u);

      if (typeof global.showToast === 'function') {
        const title = reason ? `+${added} XP: ${reason}` : `+${added} XP`;
        global.showToast(title, 'success', 3000);
      }

      if (u.level > oldLevel && typeof global.showToast === 'function') {
        setTimeout(() => {
          global.showToast(`Chúc mừng! Bạn đã thăng cấp: Cấp ${u.level} - ${u.tierName}!`, 'success', 5000);
        }, 800);
      }

      return u;
    },

    recordQuizAnswer(isCorrect) {
      if (!this.isLoggedIn()) return;
      const u = this.getUser();
      u.stats = u.stats || { answered: 0, correct: 0, accuracy: null, weeklyMinutes: 0, weakPoints: [] };
      u.stats.answered += 1;
      if (isCorrect) {
        u.stats.correct += 1;
      }
      u.stats.accuracy = Math.round((u.stats.correct / u.stats.answered) * 100);
      this.addXP(isCorrect ? 10 : 2, isCorrect ? 'Trả lời chính xác' : 'Ôn luyện ghi nhớ');
      this._persistAll(u);
    },

    completeStation(lessonId, stationOrder) {
      if (!this.isLoggedIn()) return;
      const u = this.getUser();
      u.completedStations = u.completedStations || { bai_6: [], bai_7: [], bai_8: [] };
      if (!u.completedStations[lessonId]) {
        u.completedStations[lessonId] = [];
      }
      if (!u.completedStations[lessonId].includes(stationOrder)) {
        u.completedStations[lessonId].push(stationOrder);
        this.addXP(25, `Hoàn thành Trạm 3D số ${stationOrder}`);
      } else {
        this._persistAll(u);
      }
    },

    awardLociCup(rank, xpBonus, score) {
      if (!this.isLoggedIn()) return;
      const u = this.getUser();
      if (!u) return;
      if (rank === 1) {
        u.lociCups = (u.lociCups || 0) + 1;
        this.addBadge('quan_quan_cup_loci');
      }
      const xp = xpBonus || (rank === 1 ? 250 : (rank === 2 ? 150 : (rank === 3 ? 100 : 50)));
      this.addXP(xp, `Thành tích Cúp Loci (Hạng ${rank})`);
      this._persistAll(u);
      this._notify(u);
      return u;
    },

    addBadge(badgeId) {
      if (!this.isLoggedIn()) return;
      const u = this.getUser();
      if (!u) return;
      if (!Array.isArray(u.badges)) u.badges = [];
      if (!u.badges.includes(badgeId)) {
        u.badges.push(badgeId);
        this._persistAll(u);
        this._notify(u);
      }
    },

    recordLessonCompletion(lessonId) {
      if (!this.isLoggedIn()) return;
      const u = this.getUser();
      if (!u) return;
      if (!Array.isArray(u.completedLessons)) u.completedLessons = [];
      if (!u.completedLessons.includes(lessonId)) {
        u.completedLessons.push(lessonId);
        this.addXP(150, `Tốt nghiệp bài học ${lessonId.toUpperCase()}`);
        this.checkAllLessonsCompleted();
        this._persistAll(u);
        this._notify(u);
      }
    },

    checkAllLessonsCompleted() {
      if (!this.isLoggedIn()) return false;
      const u = this.getUser();
      if (!u) return false;
      if (u.isAdmin) return true;

      const c = u.completedLessons || [];
      const hasAll = ['bai_6', 'bai_7', 'bai_8'].every(k => c.includes(k));
      if (hasAll) {
        const allGoldBadges = ['dai_su_loci', 'kien_truc_su', 'sieu_ky_uc', 'than_nho_loci', 'master_cung_dien'];
        let updated = false;
        allGoldBadges.forEach(b => {
          if (!u.badges.includes(b)) {
            u.badges.push(b);
            updated = true;
          }
        });
        u.avatarFrame = 'tier5_legendary';
        if (updated) {
          this.addXP(500, 'Đại sứ Hoàn Thành Tất Cả Bài Học Loci!');
          this._persistAll(u);
          this._notify(u);
          if (typeof global.showToast === 'function') {
            global.showToast('🎉 Vinh danh: Bạn đã hoàn thành tất cả bài học và mở khóa toàn bộ thành tích vàng!', 'success', 6000);
          }
        }
        return true;
      }
      return false;
    },

    recordActiveMinutes(minutes) {
      if (!this.isLoggedIn()) return;
      const u = this.getUser();
      if (!u) return;
      u.studyMinutes = (u.studyMinutes || 0) + (parseInt(minutes, 10) || 1);
      this._persistAll(u);
      this._notify(u);
    },

    onAuthChange(fn) {
      if (typeof fn === 'function') {
        this._listeners.push(fn);
        if (this._currentUser) {
          try { fn(this._currentUser); } catch (_) {}
        }
      }
    },

    _notify(user) {
      if (this._isNotifying) return;
      this._isNotifying = true;
      try {
        this._listeners.forEach(fn => {
          try { fn(user); } catch (e) { console.error(e); }
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('loci:auth:change', { detail: { user } }));
        }
      } finally {
        this._isNotifying = false;
      }
    }
  };

  LociAccountManager.init();
  global.LociAccountManager = LociAccountManager;

})(typeof window !== 'undefined' ? window : this);

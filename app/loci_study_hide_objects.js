/**
 * LOCI EDU - CƠ CHẾ ẨN MODEL 3D VÀO ĐỒ VẬT THỰC TRONG KHÔNG GIAN HỌC TẬP
 * - Khi vào Chế độ Gốc Học Tập (Big Room / Mersus Office / Low Poly Village):
 *   1. Toàn bộ cụm model 3D trạm Loci mặc định ĐƯỢC ẨN HẾT, chỉ hiển thị không gian kiến trúc & đồ vật thật.
 *   2. Tác giả/người dùng có thể bấm [📌 Gắn mốc] rồi chạm vào BẤT KỲ đồ vật nào (ghế, bàn, kệ, tủ, nhà...) để gắn mốc vào đồ vật đó.
 *   3. Khi người học ấn vào đồ vật chứa mốc -> Model 3D lịch sử tại trạm đó mới bật hiện ra kèm hiệu ứng pop-in và mở nội dung kiến thức!
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var FRIENDLY_NAMES = [
    [/sofa/i, '🛋️ Ghế Sofa'],
    [/brownchair|chair/i, '🪑 Ghế ngồi'],
    [/swivlchair/i, '💺 Ghế xoay văn phòng'],
    [/dondolo/i, '🪑 Ghế bập bênh'],
    [/sgabellotto/i, '🪑 Ghế đẩu'],
    [/coffetable/i, '🪵 Bàn trà'],
    [/meetingtable/i, '🏢 Bàn họp lớn'],
    [/bigwhitetable/i, '🖥️ Bàn làm việc trắng'],
    [/woodendesk|desk/i, '🪵 Bàn làm việc gỗ'],
    [/roundtable/i, '⭕ Bàn tròn'],
    [/tablelong/i, '🪑 Bàn dài'],
    [/comictable/i, '📚 Bàn đọc sách'],
    [/desktop|computer/i, '💻 Máy tính bàn'],
    [/scaffalelibri|shelving/i, '📚 Kệ sách / Tài liệu'],
    [/libri/i, '📖 Chồng sách'],
    [/standlamp|lamp/i, '💡 Đèn cây đứng'],
    [/frridge|fridge/i, '🧊 Tủ lạnh'],
    [/cucinino/i, '🍳 Quầy bếp'],
    [/como\b/i, '🗄️ Tủ ngăn kéo'],
    [/bici\b/i, '🚲 Xe đạp'],
    [/cornixpictures|picture/i, '🖼️ Khung tranh treo tường'],
    [/curtain/i, '🪟 Rèm cửa'],
    [/door/i, '🚪 Cửa gỗ'],
    [/gamlagialla|gamla_tonda/i, '🏺 Chậu cây / Bình trang trí']
  ];

  function humanizeName(raw, fallbackIdx) {
    var s = String(raw || '').trim();
    for (var i = 0; i < FRIENDLY_NAMES.length; i++) {
      if (FRIENDLY_NAMES[i][0].test(s)) return FRIENDLY_NAMES[i][1];
    }
    if (!s || /^object_\d+$/i.test(s) || /^mesh_\d+$/i.test(s)) {
      return '🏠 Vật thể #' + (fallbackIdx || 1);
    }
    return '📦 ' + s.replace(/[_.-]+/g, ' ').replace(/\b0\b/g, '').trim().slice(0, 28);
  }

  function isLikelyStructuralShell(name) {
    return /floor|ceiling|wall|room_dirt|condotto|sky|ground|terrain|road|palettematerial001/i.test(String(name || ''));
  }

  function isLociAdminUser() {
    try {
      if (typeof window !== 'undefined' && window.__lociFirebaseIsAdmin === true) return true;
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('loci_admin_authenticated') === 'true') return true;
      if (typeof localStorage !== 'undefined') {
        if (localStorage.getItem('loci_is_admin_role') === 'true') return true;
        var normAdm = function (s) {
          return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
        };
        var keys = ['loci_local_user', 'loci_user_profile', 'loci_current_user'];
        for (var i = 0; i < keys.length; i++) {
          var raw = localStorage.getItem(keys[i]);
          if (!raw) continue;
          try {
            var u = JSON.parse(raw);
            if (!u) continue;
            var names = [u.displayName, u.name, u.fullName, u.username].map(normAdm).filter(Boolean);
            var email = normAdm(u.email);
            if (
              String(u.role || '').toLowerCase() === 'admin' ||
              u.isAdmin === true ||
              u.uid === 'loci_admin_bgk' ||
              names.some(function (n) { return n === 'admin' || n === 'minh vuong nhat' || n === 'vuong nhat minh' || n === 'minhvuongnhat' || n === 'vuongnhatm'; }) ||
              email.indexOf('vuongnhatm@') === 0 ||
              email.indexOf('minhvuongnhat@') === 0
            ) {
              return true;
            }
          } catch (_) {}
        }
      }
    } catch (_) {}
    return false;
  }
  if (typeof window !== 'undefined') {
    window.isLociAdminUser = isLociAdminUser;
  }

  var state = {
    active: false,
    ctx: null,
    storageKey: '',
    presetKey: '',
    bindings: {},      // { [locusId]: { locusId, order, title, meshUuid, meshName, label, pos:[x,y,z], radius } }
    revealed: new Set(),
    studied: new Set(),
    completed: new Set(),
    focusedLocusId: null,
    maxUnlockedOrder: 1,
    adminUnlockAll: true,
    showAllOverride: false,
    editingUnlocked: false,
    assigningLocusId: null,
    drawerOpen: false,
    scannerGroup: null,
    scannerTimer: null,
    popAnimations: []  // [{ obj, start, dur }]
  };

  function loadBindings() {
    var presetRoot = (typeof window !== 'undefined' && window.LOCI_STUDY_BINDINGS_PRESET) || {};
    var presetData = state.presetKey ? presetRoot[state.presetKey] : null;
    var presetMap = presetData && presetData.bindings ? presetData.bindings : (presetData && typeof presetData === 'object' && !presetData._meta ? presetData : null);
    var presetTs = Number((presetData && presetData._updatedAt) || 0);

    var localMap = null;
    var localTs = 0;
    try {
      var raw = localStorage.getItem(state.storageKey);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed._bindings) {
          localMap = parsed._bindings;
          localTs = Number(parsed._updatedAt || 0);
        } else if (parsed && typeof parsed === 'object') {
          localMap = parsed;
        }
      }
    } catch (_) {}

    if (presetMap && Object.keys(presetMap).length > 0 && (!localMap || presetTs > localTs)) {
      return JSON.parse(JSON.stringify(presetMap));
    }
    if (localMap && Object.keys(localMap).length > 0) {
      return localMap;
    }
    if (presetMap && Object.keys(presetMap).length > 0) {
      return JSON.parse(JSON.stringify(presetMap));
    }
    return null;
  }

  function saveBindings(syncToServer) {
    try {
      localStorage.setItem(state.storageKey, JSON.stringify({
        _updatedAt: Date.now(),
        _bindings: state.bindings
      }));
    } catch (_) {}
    if (syncToServer !== false) {
      syncBindingsToLocalServer(false);
    }
  }

  function syncBindingsToLocalServer(showNotice) {
    try {
      var h = (window.location && window.location.hostname) || '';
      if (!window.location || !/^(localhost|127\.0\.0\.1)$/i.test(h)) {
        if (showNotice && state.ctx && typeof state.ctx.showToast === 'function') {
          state.ctx.showToast('ℹ️ Chỉ lưu trực tiếp ra file khi đang mở qua localhost!', 'info', 2500);
        }
        return Promise.resolve(false);
      }
      if (!showNotice) return Promise.resolve(false);
      return fetch('/__save_study_bindings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetKey: state.presetKey,
          lessonKey: state.ctx ? state.ctx.lessonKey : '',
          roomFile: state.ctx ? state.ctx.roomFile : '',
          updatedAt: Date.now(),
          bindings: state.bindings
        })
      }).then(function (r) {
        if (r.ok && showNotice && state.ctx && typeof state.ctx.showToast === 'function') {
          state.ctx.showToast('💾 Đã ghi nhớ vị trí mốc vào file code để sẵn sàng đẩy Git!', 'success', 3000);
        }
        return r.ok;
      }).catch(function () { return false; });
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function getMeshHitName(mesh) {
    if (!mesh) return '';
    if (mesh.name && !/^mesh/i.test(mesh.name)) return mesh.name;
    var mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (var i = 0; i < mats.length; i++) {
      if (mats[i] && mats[i].name) return mats[i].name;
    }
    return mesh.name || (mesh.parent && mesh.parent.name) || '';
  }

  function collectRoomCandidates() {
    var ctx = state.ctx;
    if (!ctx || !ctx.roomMesh || !ctx.THREE) return [];
    var THREE = ctx.THREE;
    ctx.roomMesh.updateMatrixWorld(true);
    var roomBox = new THREE.Box3().setFromObject(ctx.roomMesh);
    var roomSize = roomBox.getSize(new THREE.Vector3());
    var roomArea = Math.max(1, roomSize.x * roomSize.z);

    var furniture = [];
    var allOther = [];
    var idx = 0;

    ctx.roomMesh.traverse(function (ch) {
      if (!ch.isMesh || !ch.visible) return;
      idx++;
      var nm = getMeshHitName(ch);
      var box = new THREE.Box3().setFromObject(ch);
      var sz = box.getSize(new THREE.Vector3());
      var center = box.getCenter(new THREE.Vector3());
      var area = sz.x * sz.z;

      var entry = {
        mesh: ch,
        uuid: ch.uuid,
        name: nm,
        label: humanizeName(nm, idx),
        center: center,
        size: sz,
        radius: Math.max(1.3, Math.min(3.5, Math.max(sz.x, sz.z) * 0.55)),
        isShell: isLikelyStructuralShell(nm) || area > roomArea * 0.45 || sz.x > roomSize.x * 0.72
      };
      if (!entry.isShell) furniture.push(entry);
      else allOther.push(entry);
    });

    return furniture.length >= 3 ? furniture : furniture.concat(allOther);
  }

  function autoBindDefaults(forceReset) {
    var ctx = state.ctx;
    if (!ctx || !Array.isArray(ctx.lociList) || ctx.lociList.length === 0) return;

    var existing = forceReset ? null : loadBindings();
    if (existing && Object.keys(existing).length > 0 && !forceReset) {
      state.bindings = existing;
      syncStationPositionsFromBindings();
      return;
    }

    var candidates = collectRoomCandidates();
    if (candidates.length === 0) return;

    // Ưu tiên chọn các đồ vật phân bố cách đều nhau trong phòng
    var picked = [];
    var usedUuid = new Set();
    var minGap = 2.0;

    for (var pass = 0; pass < 3 && picked.length < ctx.lociList.length; pass++) {
      var gap = pass === 0 ? minGap : (pass === 1 ? 0.9 : 0);
      for (var c = 0; c < candidates.length && picked.length < ctx.lociList.length; c++) {
        var cand = candidates[c];
        if (usedUuid.has(cand.uuid)) continue;
        var tooClose = gap > 0 && picked.some(function (p) {
          return Math.hypot(p.center.x - cand.center.x, p.center.z - cand.center.z) < gap;
        });
        if (tooClose) continue;
        usedUuid.add(cand.uuid);
        picked.push(cand);
      }
    }

    var nextMap = {};
    ctx.lociList.forEach(function (locus, i) {
      var cand = picked[i % picked.length];
      if (!cand) return;
      var px = parseFloat(cand.center.x.toFixed(2));
      var pz = parseFloat(cand.center.z.toFixed(2));
      nextMap[locus.id] = {
        locusId: locus.id,
        order: locus.order || (i + 1),
        title: locus.name || ('Trạm ' + (i + 1)),
        meshUuid: cand.uuid,
        meshName: cand.name || ('obj_' + i),
        label: cand.label,
        pos: [px, 0, pz],
        beaconY: parseFloat(Math.max(0.8, Math.min(3.0, cand.center.y + cand.size.y * 0.45)).toFixed(2)),
        radius: parseFloat(cand.radius.toFixed(2))
      };
    });

    state.bindings = nextMap;
    saveBindings();
    syncStationPositionsFromBindings();
  }

  function syncStationPositionsFromBindings() {
    var ctx = state.ctx;
    if (!ctx) return;
    (ctx.lociList || []).forEach(function (locus) {
      var b = state.bindings[locus.id];
      if (b && Array.isArray(b.pos)) {
        locus.pos = b.pos.slice();
        locus.position = { x: b.pos[0], y: b.pos[1], z: b.pos[2] };
      }
    });
    (ctx.marker3DObjects || []).forEach(function (m) {
      var id = m && m.userData && m.userData.id;
      var b = id ? state.bindings[id] : null;
      if (b && Array.isArray(b.pos)) {
        m.position.set(b.pos[0], b.pos[1], b.pos[2]);
        if (m.userData) {
          m.userData._fixedPos = new ctx.THREE.Vector3(b.pos[0], 0, b.pos[2]);
          if (m.userData.numberBadge && b.beaconY) {
            m.userData.numberBadge.position.y = Math.max(0.95, Math.min(1.55, Number(b.beaconY) || 1.15));
          }
        }
      }
    });
  }

  function computeSideOffset(marker) {
    var ctx = state.ctx;
    if (!ctx || !marker) return { x: 0.9, z: 0 };
    var mx = marker.position.x || 0;
    var mz = marker.position.z || 0;
    var b = ctx.roomBounds || { minX: -12, maxX: 12, minZ: -12, maxZ: 12 };
    var cx = (b.minX + b.maxX) * 0.5;
    var cz = (b.minZ + b.maxZ) * 0.5;
    var fx = (ctx.camera && ctx.camera.position ? ctx.camera.position.x : cx) - mx;
    var fz = (ctx.camera && ctx.camera.position ? ctx.camera.position.z : cz) - mz;
    var fLen = Math.hypot(fx, fz);
    if (fLen < 0.05) { fx = cx - mx; fz = cz - mz; fLen = Math.hypot(fx, fz) || 1; }
    fx /= fLen; fz /= fLen;
    var cand1 = { x: (-fz * 0.95) + fx * 0.25, z: (fx * 0.95) + fz * 0.25 };
    var cand2 = { x: (fz * 0.95) + fx * 0.25, z: (-fx * 0.95) + fz * 0.25 };
    function marginScore(c) {
      var wx = mx + c.x, wz = mz + c.z;
      return Math.min(wx - b.minX, b.maxX - wx, wz - b.minZ, b.maxZ - wz);
    }
    var chosen = marginScore(cand1) >= marginScore(cand2) ? cand1 : cand2;
    var pad = 0.65;
    var clampedX = Math.max(b.minX + pad, Math.min(b.maxX - pad, mx + chosen.x)) - mx;
    var clampedZ = Math.max(b.minZ + pad, Math.min(b.maxZ - pad, mz + chosen.z)) - mz;
    return { x: parseFloat(clampedX.toFixed(2)), z: parseFloat(clampedZ.toFixed(2)) };
  }

  function isOrderUnlocked(order) {
    if (state.editingUnlocked || state.showAllOverride) return true;
    if (isLociAdminUser() && state.adminUnlockAll) return true;
    var o = Number(order) || 1;
    return o <= (state.maxUnlockedOrder || 1);
  }

  function getActiveAccountUid() {
    try {
      if (typeof window !== 'undefined') {
        if (window.LociAccountManager && typeof window.LociAccountManager.getUser === 'function') {
          var amu = window.LociAccountManager.getUser();
          if (amu && (amu.uid || amu.username)) return String(amu.uid || amu.username);
        }
        if (window.LociFirebase && window.LociFirebase.currentUser && window.LociFirebase.currentUser.uid) {
          return String(window.LociFirebase.currentUser.uid);
        }
      }
      if (typeof localStorage !== 'undefined') {
        var keys = ['loci_user_profile', 'loci_local_user', 'loci_current_user'];
        for (var i = 0; i < keys.length; i++) {
          var raw = localStorage.getItem(keys[i]);
          if (!raw) continue;
          try {
            var u = JSON.parse(raw);
            if (u && (u.uid || u.username)) return String(u.uid || u.username);
          } catch (_) {}
        }
      }
    } catch (_) {}
    return 'guest_local';
  }

  function getProgressStorageKey() {
    return 'loci_space_progress_v1_' + getActiveAccountUid() + '_' + (state.presetKey || 'default');
  }

  function saveProgressState() {
    if (!state.presetKey) return;
    try {
      localStorage.setItem(getProgressStorageKey(), JSON.stringify({
        completed: Array.from(state.completed),
        revealed: Array.from(state.revealed),
        maxUnlockedOrder: Number(state.maxUnlockedOrder) || 1,
        updatedAt: Date.now()
      }));
    } catch (_) {}
  }

  function loadProgressState() {
    if (!state.presetKey) return null;
    try {
      var raw = localStorage.getItem(getProgressStorageKey());
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function unlockAllForAdmin() {
    if (!isLociAdminUser()) return false;
    state.adminUnlockAll = true;
    state.maxUnlockedOrder = 999;
    saveProgressState();
    if (state.active) applyVisibility();
    return true;
  }

  function setAdminUnlockAll(v) {
    state.adminUnlockAll = Boolean(v);
    if (state.adminUnlockAll && isLociAdminUser()) {
      state.maxUnlockedOrder = 999;
    }
    if (state.active) applyVisibility();
  }

  function applyVisibility() {
    var ctx = state.ctx;
    if (!ctx || !state.active) return;

    var hasFocus = !state.editingUnlocked && !state.showAllOverride && Boolean(state.focusedLocusId);

    (ctx.marker3DObjects || []).forEach(function (m) {
      if (!m || !m.userData) return;
      var id = m.userData.id;
      var order = m.userData.order || 1;

      // Vẫn luôn giữ tất cả các số mốc (1..9) hiển thị để người học biết vị trí từng mốc;
      // nhưng khi đang mở 1 mốc thì ẩn toàn bộ model 3D của các mốc khác để giảm render,
      // và các mốc sau khi chưa hoàn thành sẽ bị khóa (không ấn mở được).
      var isOtherWhileFocused = hasFocus && id !== state.focusedLocusId;
      var isShown = state.showAllOverride || (!isOtherWhileFocused && (state.editingUnlocked ? (state.focusedLocusId === id) : state.revealed.has(id)));
      var off = (isShown && m.userData._studySideOffset) ? m.userData._studySideOffset : { x: 0, z: 0 };
      var unlocked = isOrderUnlocked(order);

      m.visible = true;
      if (isShown && !m.userData.stationRoot && typeof window.ensureStudyStationBuilt === 'function') {
        try { window.ensureStudyStationBuilt(m); } catch (_) {}
      }
      if (m.userData.stationRoot) {
        m.userData.stationRoot.visible = isShown;
        m.userData.stationRoot.position.set(off.x, 0, off.z);
      }
      if (m.userData.modelsGroup) {
        m.userData.modelsGroup.visible = isShown;
      }
      if (m.userData.modelHitbox) {
        m.userData.modelHitbox.visible = isShown;
        m.userData.modelHitbox.position.set(off.x, 1.25, off.z);
      }
      if (m.userData.numberBadge) {
        m.userData.numberBadge.visible = true;
        var sc = isShown ? 0.42 : 0.52;
        m.userData.numberBadge.scale.set(sc, sc, 1);
        if (m.userData.numberBadge.material) {
          m.userData.numberBadge.material.opacity = unlocked ? 1.0 : 0.45;
        }
      }
      m.traverse(function (ch) {
        if (ch.name && ch.name.indexOf('station_hitbox_') === 0) {
          ch.visible = true;
        }
      });
    });

    if (ctx.journeyPathGroup) {
      ctx.journeyPathGroup.visible = state.editingUnlocked || state.showAllOverride;
    }
    updateUI();
  }

  function spawnRingBurst(pos, colorHex) {
    var ctx = state.ctx;
    if (!ctx || !ctx.scene || !ctx.THREE) return;
    var THREE = ctx.THREE;
    var geo = new THREE.RingGeometry(0.25, 0.45, 32);
    var mat = new THREE.MeshBasicMaterial({
      color: colorHex || 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false
    });
    var ring = new THREE.Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos[0], (pos[1] || 0) + 0.12, pos[2]);
    ctx.scene.add(ring);
    var t0 = performance.now();
    function step(now) {
      var k = Math.min(1, (now - t0) / 650);
      var sc = 1 + k * 4.5;
      ring.scale.set(sc, sc, 1);
      mat.opacity = 0.95 * (1 - k);
      if (k < 1) requestAnimationFrame(step);
      else {
        ctx.scene.remove(ring);
        geo.dispose();
        mat.dispose();
      }
    }
    requestAnimationFrame(step);
  }

  function animatePopIn(markerObj) {
    if (!markerObj) return;
    markerObj.scale.setScalar(0.06);
    var t0 = performance.now();
    function tick(now) {
      var p = Math.min(1, (now - t0) / 420);
      // easeOutBack
      var c1 = 1.70158, c3 = c1 + 1;
      var s = Math.max(0.05, 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2));
      markerObj.scale.setScalar(p >= 1 ? 1 : s);
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function revealStationById(locusId, binding) {
    var ctx = state.ctx;
    if (!ctx) return;
    var locus = (ctx.lociList || []).find(function (l) { return l.id === locusId; });
    var marker = (ctx.marker3DObjects || []).find(function (m) { return m.userData && m.userData.id === locusId; });
    if (!locus) return;

    state.revealed.add(locusId);
    state.focusedLocusId = locusId;
    saveProgressState();
    if (marker && typeof window.ensureStudyStationBuilt === 'function') {
      try { window.ensureStudyStationBuilt(marker); } catch (_) {}
    }
    if (binding && Array.isArray(binding.pos) && marker) {
      marker.position.set(binding.pos[0], binding.pos[1], binding.pos[2]);
      if (marker.userData) marker.userData._fixedPos = new ctx.THREE.Vector3(binding.pos[0], 0, binding.pos[2]);
    }
    var offset = marker ? computeSideOffset(marker) : { x: 0.9, z: 0 };
    if (marker && marker.userData) {
      marker.userData._studySideOffset = offset;
    }
    applyVisibility();
    if (typeof ctx.updateStationLODAndCulling === 'function') {
      ctx.updateStationLODAndCulling();
    }
    var popTarget = (marker && marker.userData && marker.userData.stationRoot) || marker;
    if (popTarget) animatePopIn(popTarget);
    var burstPos = marker
      ? [marker.position.x + offset.x, marker.position.y, marker.position.z + offset.z]
      : (binding && binding.pos ? [binding.pos[0] + offset.x, binding.pos[1] || 0, binding.pos[2] + offset.z] : null);
    if (burstPos) spawnRingBurst(burstPos, 0x10b981);
  }

  function retractStationById(locusId) {
    var ctx = state.ctx;
    if (!ctx) return;
    var locus = (ctx.lociList || []).find(function (l) { return l.id === locusId; });
    var marker = (ctx.marker3DObjects || []).find(function (m) { return m.userData && m.userData.id === locusId; });
    var prevOffset = (marker && marker.userData && marker.userData._studySideOffset) || { x: 0, z: 0 };

    state.revealed.delete(locusId);
    state.studied.delete(locusId);
    if (state.focusedLocusId === locusId) {
      state.focusedLocusId = null;
    }
    if (marker && marker.userData) {
      if (marker.userData.stationRoot && marker.userData.stationRoot.scale) {
        marker.userData.stationRoot.scale.setScalar(1);
      }
      delete marker.userData._studySideOffset;
    }
    applyVisibility();
    if (typeof ctx.updateStationLODAndCulling === 'function') {
      ctx.updateStationLODAndCulling();
    }
    var burstPos = marker
      ? [marker.position.x + prevOffset.x, marker.position.y, marker.position.z + prevOffset.z]
      : null;
    if (burstPos) spawnRingBurst(burstPos, 0x38bdf8);
  }

  function markStationCompleted(locusId, order) {
    if (!locusId) return;
    state.completed.add(locusId);
    var ord = Number(order) || 1;
    if (ord >= (state.maxUnlockedOrder || 1)) {
      state.maxUnlockedOrder = ord + 1;
    }
    saveProgressState();
    applyVisibility();
  }

  function clearFocusIfCompleted(locusId) {
    if (!locusId) return;
    if (state.completed.has(locusId)) {
      state.revealed.delete(locusId);
      state.studied.delete(locusId);
      if (state.focusedLocusId === locusId) state.focusedLocusId = null;
      applyVisibility();
      if (state.ctx && typeof state.ctx.updateStationLODAndCulling === 'function') {
        state.ctx.updateStationLODAndCulling();
      }
    }
  }

  function revealOnMarkerClick(locus) {
    var ctx = state.ctx;
    if (!ctx || !locus) return;
    var id = locus.id;
    var order = locus.order || 1;
    if (state.editingUnlocked) {
      state.revealed.add(id);
      state.focusedLocusId = id;
      applyVisibility();
      if (typeof ctx.updateStationLODAndCulling === 'function') ctx.updateStationLODAndCulling();
      if (typeof ctx.openLocusModal === 'function') ctx.openLocusModal(locus);
      return;
    }
    // Bắt buộc hoàn thành gõ từ khóa & kiểm tra xong mốc trước mới được qua mốc tiếp theo
    if (!isOrderUnlocked(order)) {
      if (typeof ctx.showToast === 'function') {
        ctx.showToast('🔒 Phải gõ từ khóa & kiểm tra xong Mốc #' + Math.max(1, order - 1) + ' trước mới được qua Mốc #' + order + '!', 'warning', 3200);
      }
      return;
    }
    // Lần 3: Đã hiện model & đã ấn mở bài học rồi -> Ấn lại mốc 1 lần nữa để thu model về!
    if (state.revealed.has(id) && state.studied.has(id)) {
      retractStationById(id);
      return;
    }
    // Lần 2: Model đã hiện -> Ấn tiếp để mở nội dung bài học (giữ focus mốc này)
    if (state.revealed.has(id)) {
      state.studied.add(id);
      state.focusedLocusId = id;
      applyVisibility();
      if (typeof ctx.updateStationLODAndCulling === 'function') ctx.updateStationLODAndCulling();
      if (typeof ctx.openLocusModal === 'function') ctx.openLocusModal(locus);
      return;
    }
    // Lần 1: Chưa hiện model -> Hiện model 3D hoàn chỉnh ở bên cạnh & ẩn các mốc khác để giảm render
    state.studied.delete(id);
    revealStationById(id, state.bindings[id] || null);
  }

  function toggleScannerBeacons() {
    var ctx = state.ctx;
    if (!ctx || !ctx.scene || !ctx.THREE) return;
    var THREE = ctx.THREE;

    if (state.scannerGroup) {
      try { ctx.scene.remove(state.scannerGroup); } catch (_) {}
      state.scannerGroup = null;
      clearTimeout(state.scannerTimer);
      if (typeof ctx.showToast === 'function') ctx.showToast('🔦 Đã tắt Kính soi gợi ý.', 'info', 1600);
      return;
    }

    var grp = new THREE.Group();
    var unrevealedCount = 0;
    (ctx.lociList || []).forEach(function (locus) {
      if (state.revealed.has(locus.id)) return;
      var b = state.bindings[locus.id];
      if (!b || !Array.isArray(b.pos)) return;
      unrevealedCount++;

      var orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 0),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.9 })
      );
      orb.position.set(b.pos[0], (b.beaconY || 1.2) + 0.35, b.pos[2]);
      grp.add(orb);

      var ring = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.58, 28),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(b.pos[0], 0.08, b.pos[2]);
      grp.add(ring);
    });

    if (unrevealedCount === 0) {
      if (typeof ctx.showToast === 'function') ctx.showToast('✅ Bạn đã mở hết toàn bộ các mốc trong phòng!', 'success', 2400);
      return;
    }

    state.scannerGroup = grp;
    ctx.scene.add(grp);
    if (typeof ctx.showToast === 'function') ctx.showToast('🔦 Kính soi đang đánh dấu ' + unrevealedCount + ' đồ vật giấu mốc (6 giây)!', 'info', 3000);
    state.scannerTimer = setTimeout(function () {
      if (state.scannerGroup && ctx.scene) {
        ctx.scene.remove(state.scannerGroup);
        state.scannerGroup = null;
      }
    }, 6000);
  }

  function handleCanvasClick(event, raycaster, camera) {
    var ctx = state.ctx;
    if (!state.active || !ctx || !ctx.roomMesh || !ctx.renderer || !raycaster || !camera) return false;

    var rect = ctx.renderer.domElement.getBoundingClientRect();
    var ndc = new ctx.THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObjects([ctx.roomMesh], true);
    if (!hits || hits.length === 0) return false;

    var first = hits[0];
    var hitObj = first.object;
    var hitName = getMeshHitName(hitObj);
    var pt = first.point;

    // 1. CHẾ ĐỘ ĐANG GẮN MỐC VÀO ĐỒ VẬT
    if (state.assigningLocusId) {
      var targetLocus = (ctx.lociList || []).find(function (l) { return l.id === state.assigningLocusId; });
      if (!targetLocus) {
        state.assigningLocusId = null;
        updateUI();
        return false;
      }
      var objBox = new ctx.THREE.Box3().setFromObject(hitObj);
      var objSize = objBox.getSize(new ctx.THREE.Vector3());
      var objCenter = objBox.getCenter(new ctx.THREE.Vector3());
      var friendly = humanizeName(hitName, targetLocus.order || 1);
      var posX = parseFloat(pt.x.toFixed(2));
      var posZ = parseFloat(pt.z.toFixed(2));
      var radius = parseFloat(Math.max(1.4, Math.min(3.5, Math.max(objSize.x, objSize.z) * 0.55)).toFixed(2));

      state.bindings[targetLocus.id] = {
        locusId: targetLocus.id,
        order: targetLocus.order || 1,
        title: targetLocus.name || ('Trạm ' + (targetLocus.order || 1)),
        meshUuid: hitObj.uuid,
        meshName: hitName || 'custom_obj',
        label: friendly,
        pos: [posX, 0, posZ],
        beaconY: parseFloat(Math.max(0.8, Math.min(3.0, objCenter.y + objSize.y * 0.45)).toFixed(2)),
        radius: radius
      };
      saveBindings();
      syncStationPositionsFromBindings();
      spawnRingBurst([posX, 0, posZ], 0xfbbf24);

      state.assigningLocusId = null;
      syncBindingsToLocalServer(true);
      updateUI();
      return true;
    }

    // 2. CHẾ ĐỘ KHÁM PHÁ: BẤM VÀO ĐỒ VẬT ĐANG GIẤU MỐC
    var matchedBinding = null;
    var bestDist = Infinity;

    Object.keys(state.bindings).forEach(function (id) {
      if (state.revealed.has(id)) return;
      var b = state.bindings[id];
      if (!b || !Array.isArray(b.pos)) return;

      var exactMesh = (b.meshUuid && b.meshUuid === hitObj.uuid) ||
                      (b.meshName && hitName && b.meshName === hitName && !isLikelyStructuralShell(hitName));
      var dist = Math.hypot(pt.x - b.pos[0], pt.z - b.pos[2]);

      if (exactMesh && dist <= Math.max(4.5, (b.radius || 2.0) * 1.8)) {
        if (dist < bestDist) {
          bestDist = dist;
          matchedBinding = b;
        }
      } else if (dist <= Math.max(1.85, b.radius || 1.85)) {
        if (dist < bestDist) {
          bestDist = dist;
          matchedBinding = b;
        }
      }
    });

    if (matchedBinding) {
      if (!isOrderUnlocked(matchedBinding.order || 1)) {
        if (typeof ctx.showToast === 'function') {
          ctx.showToast('🔒 Phải hoàn thành Mốc #' + Math.max(1, (matchedBinding.order || 2) - 1) + ' trước mới qua được Mốc #' + (matchedBinding.order || '') + '!', 'warning', 3000);
        }
        return true;
      }
      revealStationById(matchedBinding.locusId, matchedBinding);
      return true;
    }
    return false;
  }

  function injectUI() {
    if (document.getElementById('loci-study-obj-styles')) return;
    var st = document.createElement('style');
    st.id = 'loci-study-obj-styles';
    st.textContent = [
      '#loci-study-obj-bar{position:fixed;left:14px;bottom:14px;z-index:2147480000;display:none;align-items:center;gap:6px;flex-wrap:wrap;max-width:calc(100vw - 28px);padding:6px 10px;border-radius:16px;background:rgba(15,23,42,0.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(56,189,248,0.4);box-shadow:0 10px 28px rgba(2,6,23,0.45);font-family:"Be Vietnam Pro",system-ui,sans-serif;color:#f8fafc;pointer-events:auto;}',
      '#loci-study-obj-bar.visible{display:flex;}',
      '.lso-pill{padding:5px 10px;border-radius:999px;font-size:12px;font-weight:800;background:rgba(16,185,129,0.2);color:#34d399;border:1px solid rgba(52,211,153,0.35);white-space:nowrap;}',
      '.lso-btn{padding:6px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.28);background:rgba(30,41,59,0.86);color:#f8fafc;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;transition:all .15s;}',
      '.lso-btn:hover{border-color:#38bdf8;background:rgba(56,189,248,0.18);}',
      '.lso-btn.active{background:linear-gradient(135deg,#f59e0b,#d97706);border-color:#fbbf24;color:#fff;}',
      '#loci-study-assign-banner{position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:2147480100;display:none;align-items:center;gap:10px;padding:8px 16px;border-radius:999px;background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;font-weight:800;font-size:13px;box-shadow:0 10px 30px rgba(217,119,6,0.45);}',
      '#loci-study-assign-banner.visible{display:flex;}',
      '#loci-study-drawer{position:fixed;left:14px;bottom:64px;width:min(360px,calc(100vw - 28px));max-height:66vh;display:none;flex-direction:column;z-index:2147480050;background:rgba(15,23,42,0.95);backdrop-filter:blur(14px);border:1px solid rgba(56,189,248,0.4);border-radius:18px;overflow:hidden;color:#f8fafc;box-shadow:0 20px 50px rgba(2,6,23,0.65);font-family:"Be Vietnam Pro",system-ui,sans-serif;}',
      '#loci-study-drawer.open{display:flex;}',
      '.lso-d-head{padding:11px 14px;background:rgba(30,41,59,0.9);border-bottom:1px solid rgba(148,163,184,0.2);display:flex;justify-content:space-between;align-items:center;}',
      '.lso-d-body{flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px;}',
      '.lso-row{padding:9px 10px;border-radius:12px;background:rgba(30,41,59,0.68);border:1px solid rgba(148,163,184,0.2);display:flex;justify-content:space-between;align-items:center;gap:8px;}',
      '.lso-row.revealed{border-color:rgba(16,185,129,0.5);background:rgba(6,78,59,0.35);}',
      '.lso-d-foot{padding:9px 12px;border-top:1px solid rgba(148,163,184,0.2);display:flex;gap:6px;flex-wrap:wrap;}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);

    var curLsn = (state.ctx && state.ctx.lessonKey) || 'bai_6';
    var bar = document.createElement('div');
    bar.id = 'loci-study-obj-bar';
    bar.innerHTML = [
      '<span class="lso-pill" id="lso-count-pill">🔍 Đã mở: 0/0</span>',
      '<button type="button" class="lso-btn ' + (curLsn === 'bai_6' ? 'active' : '') + '" data-switch-lesson="bai_6">📚 Bài 6</button>',
      '<button type="button" class="lso-btn ' + (curLsn === 'bai_7' ? 'active' : '') + '" data-switch-lesson="bai_7">📚 Bài 7</button>',
      '<button type="button" class="lso-btn ' + (curLsn === 'bai_8' ? 'active' : '') + '" data-switch-lesson="bai_8">📚 Bài 8</button>',
      '<button type="button" class="lso-btn" id="lso-btn-scan">🔦 Kính soi</button>',
      '<button type="button" class="lso-btn" id="lso-btn-drawer">📌 Gắn mốc</button>',
      '<button type="button" class="lso-btn" id="lso-btn-toggle-all">👁️ Hiện tất cả</button>'
    ].join('');
    document.body.appendChild(bar);
    bar.querySelectorAll('[data-switch-lesson]').forEach(function (sw) {
      sw.addEventListener('click', function () {
        var lKey = sw.getAttribute('data-switch-lesson');
        var modelMap = {
          bai_6: 'big_room_study.glb',
          bai_7: 'mersus_office_study.glb',
          bai_8: 'low_poly_village_study.glb'
        };
        var nameMap = {
          bai_6: 'Không gian Bài 6 (Cách mạng Tháng Tám)',
          bai_7: 'Không gian Bài 7 (Kháng chiến chống Pháp)',
          bai_8: 'Không gian Bài 8 (Kháng chiến chống Mỹ)'
        };
        var targetUrl = 'index.html?model=' + encodeURIComponent(modelMap[lKey] || 'big_room_study.glb') + '&name=' + encodeURIComponent(nameMap[lKey] || 'Không gian học tập') + '&lesson=' + encodeURIComponent(lKey) + '&skip_start=1&direct=1';
        window.location.href = targetUrl;
      });
    });

    var banner = document.createElement('div');
    banner.id = 'loci-study-assign-banner';
    banner.innerHTML = '<span id="lso-assign-text">👆 Bấm vào 1 đồ vật trong phòng 3D để giấu mốc</span><button type="button" id="lso-assign-cancel" style="background:rgba(0,0,0,0.25);border:none;color:#fff;border-radius:999px;padding:3px 9px;cursor:pointer;font-weight:800;">Hủy</button>';
    document.body.appendChild(banner);

    var drawer = document.createElement('div');
    drawer.id = 'loci-study-drawer';
    drawer.innerHTML = [
      '<div class="lso-d-head">',
      '  <b style="font-size:13px;">📌 Gắn Mốc Kiến Thức Vào Đồ Vật</b>',
      '  <button type="button" id="lso-drawer-close" style="background:none;border:none;color:#94a3b8;font-size:16px;cursor:pointer;">✕</button>',
      '</div>',
      '<div class="lso-d-body" id="lso-drawer-body"></div>',
      '<div class="lso-d-foot">',
      '  <button type="button" class="lso-btn" id="lso-save-preset" style="background:rgba(16,185,129,0.22);border-color:#34d399;color:#6ee7b7;">💾 Lưu cố định (Git)</button>',
      '  <button type="button" class="lso-btn" id="lso-reset-auto">🔄 Tự động chia lại</button>',
      '  <button type="button" class="lso-btn" id="lso-copy-json">📋 Copy JSON</button>',
      '</div>'
    ].join('');
    document.body.appendChild(drawer);

    [bar, banner, drawer].forEach(function (el) {
      ['pointerdown', 'mousedown', 'touchstart'].forEach(function (ev) {
        el.addEventListener(ev, function (e) { e.stopPropagation(); });
      });
    });

    document.getElementById('lso-btn-scan').addEventListener('click', toggleScannerBeacons);
    document.getElementById('lso-btn-drawer').addEventListener('click', function () {
      state.drawerOpen = !state.drawerOpen;
      drawer.classList.toggle('open', state.drawerOpen);
      updateUI();
    });
    document.getElementById('lso-drawer-close').addEventListener('click', function () {
      state.drawerOpen = false;
      drawer.classList.remove('open');
    });
    document.getElementById('lso-btn-toggle-all').addEventListener('click', function () {
      state.showAllOverride = !state.showAllOverride;
      applyVisibility();
      if (state.ctx && typeof ctxShowToast() === 'function') {
        ctxShowToast()(state.showAllOverride ? '👁️ Đang tạm hiện toàn bộ Model 3D!' : '🥷 Đã ẩn lại các Model chưa khám phá vào đồ vật!', 'info', 2200);
      }
    });
    document.getElementById('lso-assign-cancel').addEventListener('click', function () {
      state.assigningLocusId = null;
      updateUI();
    });
    document.getElementById('lso-save-preset').addEventListener('click', function () {
      syncBindingsToLocalServer(true);
    });
    document.getElementById('lso-reset-auto').addEventListener('click', function () {
      autoBindDefaults(true);
      state.revealed.clear();
      state.showAllOverride = false;
      applyVisibility();
      if (state.ctx && typeof state.ctx.showToast === 'function') {
        state.ctx.showToast('🔄 Đã tự động gắn lại toàn bộ mốc vào các đồ vật trong phòng!', 'success', 2600);
      }
    });
    document.getElementById('lso-copy-json').addEventListener('click', function () {
      var json = JSON.stringify(state.bindings, null, 2);
      if (navigator.clipboard) navigator.clipboard.writeText(json).catch(function () {});
      if (state.ctx && typeof state.ctx.showToast === 'function') {
        state.ctx.showToast('📋 Đã copy cấu hình gắn mốc (JSON)!', 'success', 2200);
      }
    });
  }

  function ctxShowToast() {
    return state.ctx && state.ctx.showToast;
  }

  function bindFromMarkerDrop(locus, posVec, hitMesh) {
    if (!state.active || !locus || !posVec) return;
    var ctx = state.ctx;
    var px = parseFloat(Number(posVec.x || 0).toFixed(2));
    var pz = parseFloat(Number(posVec.z || 0).toFixed(2));
    var hitName = hitMesh ? getMeshHitName(hitMesh) : '';
    var label = hitMesh ? humanizeName(hitName, locus.order || 1) : ('📍 Vị trí X:' + px + ' Z:' + pz);
    var radius = 2.0;
    var beaconY = 1.25;
    if (hitMesh && ctx && ctx.THREE) {
      try {
        var b = new ctx.THREE.Box3().setFromObject(hitMesh);
        var sz = b.getSize(new ctx.THREE.Vector3());
        var ctr = b.getCenter(new ctx.THREE.Vector3());
        radius = parseFloat(Math.max(1.4, Math.min(3.5, Math.max(sz.x, sz.z) * 0.55)).toFixed(2));
        beaconY = parseFloat(Math.max(0.8, Math.min(3.0, ctr.y + sz.y * 0.45)).toFixed(2));
      } catch (_) {}
    }

    state.bindings[locus.id] = {
      locusId: locus.id,
      order: locus.order || 1,
      title: locus.name || ('Trạm ' + (locus.order || 1)),
      meshUuid: hitMesh ? hitMesh.uuid : '',
      meshName: hitName || 'custom_drop',
      label: label,
      pos: [px, 0, pz],
      beaconY: beaconY,
      radius: radius
    };
    saveBindings(true);
    syncStationPositionsFromBindings();
    spawnRingBurst([px, 0, pz], 0xfbbf24);
    updateUI();
  }

  function setEditingUnlocked(unlocked) {
    state.editingUnlocked = Boolean(unlocked);
    if (!state.editingUnlocked) {
      state.assigningLocusId = null;
      state.drawerOpen = false;
      state.showAllOverride = false;
      state.revealed.clear();
      state.studied.clear();
      state.focusedLocusId = null;
      var drawer = document.getElementById('loci-study-drawer');
      if (drawer) drawer.classList.remove('open');
      saveBindings(true);
    }
    applyVisibility();
  }

  function updateUI() {
    var bar = document.getElementById('loci-study-obj-bar');
    if (!bar) return;
    // Khi đang KHÓA MỐC (Chế độ Ôn tập), ẩn toàn bộ thanh công cụ — chỉ giữ duy nhất nút Khóa mốc [K]!
    bar.classList.toggle('visible', state.active && state.editingUnlocked);
    if (!state.editingUnlocked) {
      var dr = document.getElementById('loci-study-drawer');
      if (dr) dr.classList.remove('open');
    }

    var ctx = state.ctx;
    var total = (ctx && Array.isArray(ctx.lociList)) ? ctx.lociList.length : 0;
    var countPill = document.getElementById('lso-count-pill');
    var doneCount = Math.max(state.completed.size, state.revealed.size);
    if (countPill) countPill.textContent = '🔍 Đã mở: ' + doneCount + '/' + total;

    var toggleBtn = document.getElementById('lso-btn-toggle-all');
    if (toggleBtn) {
      toggleBtn.textContent = state.showAllOverride ? '🥷 Ẩn hết Model' : '👁️ Hiện tất cả';
      toggleBtn.classList.toggle('active', state.showAllOverride);
    }

    var banner = document.getElementById('loci-study-assign-banner');
    var assignTxt = document.getElementById('lso-assign-text');
    if (banner) banner.classList.toggle('visible', Boolean(state.assigningLocusId));
    if (assignTxt && state.assigningLocusId && ctx) {
      var loc = (ctx.lociList || []).find(function (l) { return l.id === state.assigningLocusId; });
      assignTxt.textContent = '👆 Bấm vào 1 đồ vật 3D trong phòng để giấu Mốc #' + ((loc && loc.order) || '') + (loc ? (' (' + loc.name.slice(0, 28) + ')') : '');
    }

    var body = document.getElementById('lso-drawer-body');
    if (!body || !ctx) return;
    body.innerHTML = (ctx.lociList || []).map(function (l, i) {
      var b = state.bindings[l.id];
      var isRev = state.revealed.has(l.id);
      var isAssigning = state.assigningLocusId === l.id;
      var ord = l.order || (i + 1);
      return [
        '<div class="lso-row ' + (isRev ? 'revealed' : '') + '">',
        '  <div style="flex:1;min-width:0;">',
        '    <div style="font-size:12px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">#' + ord + '. ' + String(l.name || '').replace(/^\d+\.\s*/, '') + '</div>',
        '    <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Ẩn trong: <b style="color:#38bdf8;">' + (b ? b.label : 'Chưa gắn') + '</b> ' + (isRev ? '• ✅ Đã mở' : '• 🥷 Đang ẩn') + '</div>',
        '  </div>',
        '  <button type="button" class="lso-btn ' + (isAssigning ? 'active' : '') + '" data-bind-id="' + l.id + '">' + (isAssigning ? 'Đang chọn...' : '📌 Gắn') + '</button>',
        '</div>'
      ].join('');
    }).join('');

    body.querySelectorAll('[data-bind-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-bind-id');
        state.assigningLocusId = (state.assigningLocusId === id) ? null : id;
        if (state.assigningLocusId && state.ctx && typeof state.ctx.showToast === 'function') {
          state.ctx.showToast('👆 Hãy bấm trực tiếp lên 1 đồ vật 3D (ghế, bàn, tủ, nhà...) trong không gian!', 'info', 3000);
        }
        updateUI();
      });
    });
  }

  function init(ctx) {
    state.ctx = ctx;
    state.active = Boolean(ctx && !ctx.isTourMode);
    if (!state.active) {
      updateUI();
      return;
    }
    var roomTag = String(ctx.roomFile || 'study').replace(/[^a-z0-9]/gi, '_').toLowerCase();
    state.presetKey = roomTag + '_' + (ctx.lessonKey || 'bai_6');
    state.storageKey = 'loci_obj_hide_map_v1_' + state.presetKey;
    state.revealed.clear();
    state.studied.clear();
    state.completed.clear();
    state.focusedLocusId = null;
    var savedProg = loadProgressState();
    if (savedProg) {
      if (Array.isArray(savedProg.completed)) savedProg.completed.forEach(function (cid) { state.completed.add(cid); });
      if (Array.isArray(savedProg.revealed)) savedProg.revealed.forEach(function (rid) { state.revealed.add(rid); });
    }
    var baseOrder = (savedProg && Number(savedProg.maxUnlockedOrder) > 1) ? Number(savedProg.maxUnlockedOrder) : 1;
    state.maxUnlockedOrder = (isLociAdminUser() && state.adminUnlockAll) ? Math.max(999, baseOrder) : baseOrder;
    state.showAllOverride = false;
    state.assigningLocusId = null;
    state.editingUnlocked = Boolean(typeof window.isAnchorsLocked === 'function' ? !window.isAnchorsLocked() : false);

    injectUI();
    autoBindDefaults(false);
    applyVisibility();
  }

  window.LociStudyObjects = {
    init: init,
    applyVisibility: applyVisibility,
    handleCanvasClick: handleCanvasClick,
    revealOnMarkerClick: revealOnMarkerClick,
    bindFromMarkerDrop: bindFromMarkerDrop,
    setEditingUnlocked: setEditingUnlocked,
    savePresetNow: function () { return syncBindingsToLocalServer(true); },
    isActive: function () { return state.active; },
    isRevealed: function (id) { return state.editingUnlocked || state.showAllOverride || state.revealed.has(id); },
    isOrderUnlocked: isOrderUnlocked,
    unlockAllForAdmin: unlockAllForAdmin,
    setAdminUnlockAll: setAdminUnlockAll,
    isAdminUnlockAll: function () { return isLociAdminUser() && state.adminUnlockAll; },
    isCompleted: function (id) { return state.completed.has(id); },
    markStationCompleted: markStationCompleted,
    clearFocusIfCompleted: clearFocusIfCompleted,
    getStationStage: function (id) { return !state.revealed.has(id) ? 0 : (state.studied.has(id) ? 2 : 1); },
    toggleAll: function () { state.showAllOverride = !state.showAllOverride; applyVisibility(); }
  };
})();

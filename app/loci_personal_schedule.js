/**
 * LOCI EDU - LIVE PER-ACCOUNT SM-2 PERSONAL SCHEDULE ENGINE
 * - Tracks each student account independently under localStorage['loci_personal_schedules_v1'].
 * - Implements exact SuperMemo-2 math:
 *   EF' = max(1.3, EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
 *   I(1) = 1 day, I(2) = 3 days, I(n) = round(I(n-1) * EF')
 * - Updates continuously across tabs via BroadcastChannel('loci_schedule_live_v1'),
 *   CustomEvent('loci:schedule-updated'), and window 'storage' events.
 */
(function (global) {
  'use strict';

  if (global.LociPersonalSchedule) return;

  const STORAGE_KEY = 'loci_personal_schedules_v1';
  const SM2_STATS_KEY = 'loci_sm2_account_stats_v1';
  const CHANNEL_NAME = 'loci_schedule_live_v1';
  const DAY_MS = 86400000;

  const LESSONS = {
    bai_6: {
      key: 'bai_6',
      shortTitle: 'Bài 6',
      title: 'Bài 6: Cách mạng tháng Tám năm 1945',
      totalStations: 9,
      topics: ['6/8 Hi-rô-si-ma & 9/8 Na-ga-xa-ki', '13–17/8 Tân Trào & Quân lệnh số 1', '18/8–28/8 Tổng khởi nghĩa toàn quốc', '2/9/1945 Tuyên ngôn Độc lập']
    },
    bai_7: {
      key: 'bai_7',
      shortTitle: 'Bài 7',
      title: 'Bài 7: Kháng chiến chống thực dân Pháp (1945–1954)',
      totalStations: 9,
      topics: ['23/9/1945 & Toàn quốc kháng chiến 19/12/1946', 'Việt Bắc 1947 & Biên giới 1950', '56 ngày đêm Điện Biên Phủ (1954)', 'Hiệp định Giơ-ne-vơ 21/7/1954']
    },
    bai_8: {
      key: 'bai_8',
      shortTitle: 'Bài 8',
      title: 'Bài 8: Kháng chiến chống Mỹ, cứu nước (1954–1975)',
      totalStations: 9,
      topics: ['Đồng khởi Bến Tre 17/1/1960', 'Chiến tranh đặc biệt & Cục bộ', 'Điện Biên Phủ trên không 12/1972 & Paris 1973', 'Tổng tiến công Xuân 1975 & 30/4/1975']
    }
  };

  let bc = null;
  try {
    if (typeof BroadcastChannel === 'function') {
      bc = new BroadcastChannel(CHANNEL_NAME);
    }
  } catch (_) {}

  function hashUid(str) {
    const s = String(str || 'guest_local');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function safeParse(raw, fallback) {
    try {
      const val = raw ? JSON.parse(raw) : fallback;
      return val && typeof val === 'object' ? val : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function loadAllSchedules() {
    return safeParse(localStorage.getItem(STORAGE_KEY), {});
  }

  function saveAllSchedules(all) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch (_) {}
  }

  function getActiveAccount() {
    try {
      if (global.LociAccountManager && typeof global.LociAccountManager.getUser === 'function') {
        const u = global.LociAccountManager.getUser();
        if (u && (u.uid || u.username || u._id)) {
          return {
            uid: String(u.uid || u._id || u.username),
            displayName: u.displayName || u.name || u.username || 'Học sinh LOCI',
            email: u.email || '',
            cls: u.class || u.cls || '12A1',
            group: u.group || 'Thực nghiệm (LOCI 3D)'
          };
        }
      }
      if (global.LociFirebase && global.LociFirebase.currentUser && global.LociFirebase.currentUser.uid) {
        const fu = global.LociFirebase.currentUser;
        return {
          uid: String(fu.uid),
          displayName: fu.displayName || fu.email || 'Học sinh LOCI',
          email: fu.email || '',
          cls: fu.class || '12A1',
          group: fu.group || 'Thực nghiệm (LOCI 3D)'
        };
      }
      for (const k of ['loci_current_user', 'loci_user_profile', 'loci_local_user']) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const p = safeParse(raw, null);
        if (p && (p.uid || p._id || p.username || p.displayName || p.name)) {
          return {
            uid: String(p.uid || p._id || p.username || 'guest_local'),
            displayName: p.displayName || p.name || p.username || 'Học sinh LOCI',
            email: p.email || '',
            cls: p.class || p.cls || '12A1',
            group: p.group || 'Thực nghiệm (LOCI 3D)'
          };
        }
      }
    } catch (_) {}
    return {
      uid: 'guest_local',
      displayName: 'Học sinh Khách',
      email: '',
      cls: '12A1',
      group: 'Hệ thống'
    };
  }

  function inferLessonKey(lessonKey, metaText) {
    const raw = String(lessonKey || metaText || '').toLowerCase();
    if (raw.includes('bai_7') || raw.includes('bài 7') || raw.includes('b7') || raw.includes('pháp') || raw.includes('điện biên phủ')) return 'bai_7';
    if (raw.includes('bai_8') || raw.includes('bài 8') || raw.includes('b8') || raw.includes('mỹ') || raw.includes('1975') || raw.includes('hồ chí minh')) return 'bai_8';
    return 'bai_6';
  }

  function createBaselineForUid(account) {
    const uid = String(account.uid || 'guest_local');
    const rng = makeRng(hashUid(uid));
    const now = Date.now();
    const lessons = {};

    Object.keys(LESSONS).forEach((lKey) => {
      const ok = 2 + Math.floor(rng() * 8);
      const forget = Math.floor(rng() * 5);
      const ef = +(Math.max(1.55, Math.min(2.65, 2.05 + (ok - forget) * 0.06 + (rng() - 0.5) * 0.35))).toFixed(2);
      const rep = ok > forget + 2 ? 3 : (ok >= forget ? 2 : 1);
      const intervalDays = rep <= 1 ? 1 : (rep === 2 ? 3 : Math.max(4, Math.min(14, Math.round(3 * ef))));
      const stationsDone = Math.min(9, 2 + Math.floor(rng() * 7));
      const examAvg = +(Math.max(4.8, Math.min(9.5, 6.2 + (ef - 1.8) * 3.1 + (rng() - 0.5) * 1.1))).toFixed(1);
      const dueOffsetHours = Math.round((rng() - 0.35) * 48);

      lessons[lKey] = {
        ef,
        rep,
        intervalDays,
        lastQuality: forget > ok ? 2 : (ef > 2.25 ? 5 : 4),
        ok,
        forget,
        stationsDone,
        examAvg,
        examAttempts: 1 + Math.floor(rng() * 3),
        aiTurns: Math.floor(rng() * 6),
        duelMatches: 1 + Math.floor(rng() * 4),
        duelWins: Math.floor(rng() * 3),
        nextReviewAt: now + dueOffsetHours * 3600000,
        lastInteractionAt: now - Math.round((1 + rng() * 36) * 3600000)
      };
    });

    return {
      uid,
      displayName: account.displayName || 'Học sinh LOCI',
      email: account.email || '',
      cls: account.cls || '12A1',
      group: account.group || 'Thực nghiệm (LOCI 3D)',
      createdAt: now,
      updatedAt: now,
      lessons,
      interactions: []
    };
  }

  function ensureAccountState(accountOrUid) {
    let acc;
    if (typeof accountOrUid === 'string') {
      const active = getActiveAccount();
      acc = active.uid === accountOrUid ? active : { uid: accountOrUid, displayName: accountOrUid, email: '', cls: '12A1', group: 'Hệ thống' };
    } else if (accountOrUid && accountOrUid.uid) {
      acc = accountOrUid;
    } else {
      acc = getActiveAccount();
    }

    const all = loadAllSchedules();
    if (!all[acc.uid] || !all[acc.uid].lessons) {
      all[acc.uid] = createBaselineForUid(acc);
      // Merge existing live SM-2 stats if available
      const liveSm2 = safeParse(localStorage.getItem(SM2_STATS_KEY), {})[acc.uid];
      if (liveSm2 && liveSm2.byLesson) {
        Object.keys(LESSONS).forEach((k) => {
          const bl = liveSm2.byLesson[k];
          if (bl) {
            all[acc.uid].lessons[k].ok += Number(bl.ok || 0);
            all[acc.uid].lessons[k].forget += Number(bl.forget || 0);
          }
        });
      }
      saveAllSchedules(all);
    } else if (acc.displayName && acc.displayName !== acc.uid) {
      all[acc.uid].displayName = acc.displayName;
      if (acc.email) all[acc.uid].email = acc.email;
      saveAllSchedules(all);
    }
    return all[acc.uid];
  }

  function stepSM2(state, q) {
    const quality = Math.max(1, Math.min(5, Math.round(Number(q) || 3)));
    const prevEf = Number(state.ef) || 2.5;
    const nextEf = Math.max(1.3, +(prevEf + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))).toFixed(2));
    let rep = Number(state.rep) || 0;
    let intervalDays = Number(state.intervalDays) || 1;

    if (quality < 3) {
      rep = 0;
      intervalDays = 1;
    } else {
      rep += 1;
      if (rep === 1) intervalDays = 1;
      else if (rep === 2) intervalDays = 3;
      else intervalDays = Math.max(1, Math.min(60, Math.round(intervalDays * nextEf)));
    }

    state.ef = nextEf;
    state.rep = rep;
    state.intervalDays = intervalDays;
    state.lastQuality = quality;
    return { ef: nextEf, rep, intervalDays, quality };
  }

  function syncToLegacySm2Stats(rec) {
    try {
      const all = safeParse(localStorage.getItem(SM2_STATS_KEY), {});
      let totalOk = 0;
      let totalForget = 0;
      const byLesson = {};
      Object.keys(LESSONS).forEach((k) => {
        const l = rec.lessons[k];
        totalOk += Number(l.ok || 0);
        totalForget += Number(l.forget || 0);
        byLesson[k] = { ok: l.ok, forget: l.forget, ef: l.ef, intervalDays: l.intervalDays, lastAt: l.lastInteractionAt || Date.now() };
      });
      all[rec.uid] = {
        ...(all[rec.uid] || {}),
        uid: rec.uid,
        displayName: rec.displayName,
        email: rec.email,
        totalReviews: totalOk + totalForget,
        rememberedCount: totalOk,
        forgottenCount: totalForget,
        byLesson,
        lastUpdated: rec.updatedAt
      };
      localStorage.setItem(SM2_STATS_KEY, JSON.stringify(all));
    } catch (_) {}
  }

  function emitLiveUpdate(rec, reason) {
    const payload = { uid: rec.uid, updatedAt: rec.updatedAt, reason: reason || 'interaction' };
    try {
      if (bc) bc.postMessage({ type: 'schedule_updated', ...payload });
    } catch (_) {}
    try {
      global.dispatchEvent(new CustomEvent('loci:schedule-updated', { detail: { ...payload, record: rec } }));
    } catch (_) {}
  }

  function recordInteraction(ev) {
    const e = ev || {};
    const active = getActiveAccount();
    const uid = String(e.uid || active.uid || 'guest_local');
    const accObj = uid === active.uid ? active : { uid, displayName: e.displayName || uid, email: e.email || '', cls: e.cls || '12A1', group: e.group || 'Hệ thống' };

    const all = loadAllSchedules();
    if (!all[uid] || !all[uid].lessons) {
      all[uid] = createBaselineForUid(accObj);
    }
    const rec = all[uid];
    if (accObj.displayName && accObj.displayName !== uid) rec.displayName = accObj.displayName;
    if (accObj.email) rec.email = accObj.email;

    const lKey = inferLessonKey(e.lessonKey || e.lesson, e.label || e.station || '');
    const ls = rec.lessons[lKey] || rec.lessons.bai_6;
    const now = Date.now();
    const type = e.type || 'sm2_review';

    let quality = Number(e.quality);
    if (!Number.isFinite(quality) || quality < 1 || quality > 5) {
      if (type === 'exam') {
        const sc = Number(e.score);
        quality = sc >= 8.5 ? 5 : (sc >= 6.5 ? 4 : (sc >= 5 ? 3 : 1));
      } else if (type === 'duel') {
        quality = e.won ? 5 : 2;
      } else if (type === 'spatial_3d' || type === 'spatial_360') {
        quality = 4;
      } else if (type === 'ai_chat') {
        quality = 3;
      } else {
        quality = 4;
      }
    }

    const sm2Res = stepSM2(ls, quality);
    if (quality >= 4) ls.ok = (ls.ok || 0) + 1;
    else if (quality <= 2) ls.forget = (ls.forget || 0) + 1;
    else ls.ok = (ls.ok || 0) + 1;

    if (type === 'exam' && Number.isFinite(Number(e.score))) {
      const prevAvg = Number(ls.examAvg || 6.5);
      const att = Number(ls.examAttempts || 0);
      ls.examAttempts = att + 1;
      ls.examAvg = +(((prevAvg * att) + Number(e.score)) / (att + 1)).toFixed(2);
    } else if (type === 'spatial_3d' || type === 'spatial_360') {
      ls.stationsDone = Math.min(9, Math.max(ls.stationsDone || 0, Number(e.stationsDone || (ls.stationsDone || 0) + 1)));
    } else if (type === 'ai_chat') {
      ls.aiTurns = (ls.aiTurns || 0) + 1;
    } else if (type === 'duel') {
      ls.duelMatches = (ls.duelMatches || 0) + 1;
      if (e.won) ls.duelWins = (ls.duelWins || 0) + 1;
    }

    ls.lastInteractionAt = now;
    ls.nextReviewAt = quality < 3 ? (now + 15 * 60000) : (now + sm2Res.intervalDays * DAY_MS);
    rec.updatedAt = now;

    const typeLabels = {
      sm2_review: 'Ôn thẻ SM-2',
      flashcard: 'Flashcard',
      exam: 'Thi thử / Kiểm tra',
      spatial_3d: 'Không gian 3D',
      spatial_360: 'Không gian 360°',
      ai_chat: 'Gia sư AI',
      duel: 'Giao đấu Lịch sử'
    };

    rec.interactions = Array.isArray(rec.interactions) ? rec.interactions : [];
    rec.interactions.unshift({
      id: 'ix_' + now + '_' + Math.floor(Math.random() * 1000),
      type,
      typeLabel: typeLabels[type] || type,
      lessonKey: lKey,
      lessonShort: LESSONS[lKey].shortTitle,
      quality: sm2Res.quality,
      efAfter: sm2Res.ef,
      intervalAfter: sm2Res.intervalDays,
      label: e.label || LESSONS[lKey].title,
      at: now
    });
    rec.interactions = rec.interactions.slice(0, 100);

    all[uid] = rec;
    saveAllSchedules(all);
    syncToLegacySm2Stats(rec);
    emitLiveUpdate(rec, type);
    return computeSchedule(uid);
  }

  function formatRelativeDue(ts, now) {
    const diffMs = ts - now;
    if (diffMs <= 0) return 'Đến hạn ngay hôm nay';
    const hrs = Math.round(diffMs / 3600000);
    if (hrs < 24) return 'Trong ' + Math.max(1, hrs) + ' giờ tới';
    const days = Math.round(diffMs / DAY_MS);
    if (days === 1) return 'Ngày mai';
    return 'Sau ' + days + ' ngày';
  }

  function formatDateSlot(ts, now) {
    const d = new Date(ts);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    if (ts <= now + 3600000) return 'Hôm nay • ' + hh + ':' + mi;
    return dd + '/' + mm + ' • ' + hh + ':' + mi;
  }

  function computeSchedule(accountOrUid) {
    const rec = ensureAccountState(accountOrUid);
    const now = Date.now();
    const lessonsArr = Object.keys(LESSONS).map((k) => {
      const meta = LESSONS[k];
      const st = rec.lessons[k];
      const total = Math.max(1, (st.ok || 0) + (st.forget || 0));
      const masteryPct = Math.round(((st.ok || 0) / total) * 100);
      const isDue = st.nextReviewAt <= now + 6 * 3600000;
      let statusLabel = 'Ổn định';
      let statusCls = 'ok';
      if (st.lastQuality < 3 || st.ef < 1.85 || isDue) {
        statusLabel = st.lastQuality < 3 ? 'Cần ôn lại sau 15 phút' : 'Đến hạn ôn tập';
        statusCls = st.lastQuality < 3 ? 'bad' : 'warn';
      }
      return {
        key: k,
        shortTitle: meta.shortTitle,
        title: meta.title,
        topics: meta.topics,
        ef: Number(st.ef || 2.5),
        rep: Number(st.rep || 0),
        intervalDays: Number(st.intervalDays || 1),
        lastQuality: Number(st.lastQuality || 4),
        ok: Number(st.ok || 0),
        forget: Number(st.forget || 0),
        masteryPct,
        stationsDone: Number(st.stationsDone || 0),
        totalStations: meta.totalStations,
        examAvg: Number(st.examAvg || 6.5),
        examAttempts: Number(st.examAttempts || 0),
        aiTurns: Number(st.aiTurns || 0),
        duelMatches: Number(st.duelMatches || 0),
        duelWins: Number(st.duelWins || 0),
        nextReviewAt: Number(st.nextReviewAt || now),
        dueText: formatRelativeDue(Number(st.nextReviewAt || now), now),
        dueSlot: formatDateSlot(Number(st.nextReviewAt || now), now),
        isDue,
        statusLabel,
        statusCls
      };
    });

    const sortedByUrgency = [...lessonsArr].sort((a, b) => (a.ef - b.ef) || (a.nextReviewAt - b.nextReviewAt));
    const weakest = sortedByUrgency[0];
    const overallEF = +(lessonsArr.reduce((s, l) => s + l.ef, 0) / lessonsArr.length).toFixed(2);
    const totalOk = lessonsArr.reduce((s, l) => s + l.ok, 0);
    const totalForget = lessonsArr.reduce((s, l) => s + l.forget, 0);
    const dueCount = lessonsArr.filter((l) => l.isDue).length;

    let priority = 'maintain';
    let priorityLabel = 'Duy trì';
    let badgeCls = 'ok';
    if (overallEF < 1.95 || dueCount >= 2 || weakest.lastQuality < 3) {
      priority = 'urgent';
      priorityLabel = 'Khẩn cấp';
      badgeCls = 'bad';
    } else if (overallEF < 2.3 || dueCount === 1) {
      priority = 'reinforce';
      priorityLabel = 'Cần củng cố';
      badgeCls = 'warn';
    }

    const weeklyPlan = [];
    sortedByUrgency.forEach((ls, idx) => {
      const targetTs = Math.max(now + idx * 12 * 3600000, ls.nextReviewAt);
      const dayLabel = idx === 0
        ? ('Ưu tiên 1 • ' + formatDateSlot(targetTs, now) + ' (Chu kỳ I=' + ls.intervalDays + ' ngày)')
        : ('Ưu tiên ' + (idx + 1) + ' • ' + formatDateSlot(targetTs, now) + ' (Chu kỳ I=' + ls.intervalDays + ' ngày)');
      const channel = ls.stationsDone < 7
        ? 'Không gian 3D / 360° + Thẻ SM-2'
        : (ls.examAvg < 7.5 ? 'Đề thi thử THPT + Gia sư AI' : 'Thẻ Gõ đáp án SM-2 (q=5)');
      const weakTopic = ls.topics[ls.forget % ls.topics.length];
      const task = 'Ôn ' + ls.title + ' (EF=' + ls.ef.toFixed(2) + ', độ vững ' + ls.masteryPct + '%). Trọng tâm: ' + weakTopic + '. Hoàn thành ' + Math.max(3, 9 - ls.stationsDone) + ' lượt truy hồi chủ động.';
      weeklyPlan.push({ day: dayLabel, channel, task, lessonKey: ls.key, ef: ls.ef, intervalDays: ls.intervalDays });
    });

    weeklyPlan.push({
      day: 'Tổng kết chu kỳ • +' + Math.max(3, Math.round(weakest.intervalDays * weakest.ef)) + ' ngày',
      channel: 'Đề tổng hợp Chủ đề 3 & Cúp Loci',
      task: 'Kiểm tra lại toàn bộ Bài 6–7–8 sau giãn cách SM-2 (mục tiêu giữ EF >= 2.30 và tỷ lệ nhớ >= 85%).',
      lessonKey: weakest.key,
      ef: overallEF,
      intervalDays: Math.max(3, Math.round(weakest.intervalDays * weakest.ef))
    });

    return {
      uid: rec.uid,
      displayName: rec.displayName,
      email: rec.email,
      cls: rec.cls || '12A1',
      group: rec.group || 'Thực nghiệm (LOCI 3D)',
      overallEF,
      priority,
      priorityLabel,
      badgeCls,
      dueCount,
      weakestLesson: weakest,
      nextSlot: weakest.dueSlot,
      totalOk,
      totalForget,
      totalInteractions: (rec.interactions || []).length,
      lessons: lessonsArr,
      sortedLessons: sortedByUrgency,
      weeklyPlan,
      recentInteractions: rec.interactions || [],
      updatedAt: rec.updatedAt || now
    };
  }

  function getAllTrackedAccounts() {
    const all = loadAllSchedules();
    const sm2All = safeParse(localStorage.getItem(SM2_STATS_KEY), {});
    const map = {};
    Object.keys(all).forEach((uid) => {
      if (all[uid]) map[uid] = all[uid];
    });
    Object.keys(sm2All).forEach((uid) => {
      if (!map[uid] && sm2All[uid]) {
        const s = sm2All[uid];
        map[uid] = ensureAccountState({
          uid,
          displayName: s.displayName || uid,
          email: s.email || ''
        });
      }
    });
    return Object.keys(map).map((uid) => computeSchedule(uid)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function patchReviewEngine() {
    if (!global.ReviewEngine || !global.ReviewEngine.prototype) return false;
    const proto = global.ReviewEngine.prototype;
    if (proto.__lociSchedulePatched) return true;
    const orig = proto.recordAccountSM2;
    if (typeof orig !== 'function') return false;
    proto.recordAccountSM2 = function (questionId, quality, meta) {
      const res = orig.apply(this, arguments);
      try {
        recordInteraction({
          type: 'sm2_review',
          lessonKey: (meta && meta.lessonKey) || inferLessonKey('', questionId),
          quality: Number(quality),
          label: String(questionId || 'Thẻ SM-2')
        });
      } catch (_) {}
      return res;
    };
    proto.__lociSchedulePatched = true;
    return true;
  }

  patchReviewEngine();
  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
      patchReviewEngine();
      // Ensure active account has an initialized schedule record
      ensureAccountState(getActiveAccount());
    });
  }

  global.addEventListener('loci:interaction', (ev) => {
    if (ev && ev.detail) recordInteraction(ev.detail);
  });
  global.addEventListener('loci:exam-submitted', (ev) => {
    if (ev && ev.detail) recordInteraction({ type: 'exam', ...ev.detail });
  });
  global.addEventListener('loci:station-completed', (ev) => {
    if (ev && ev.detail) recordInteraction({ type: 'spatial_3d', ...ev.detail });
  });

  if (bc) {
    bc.onmessage = (ev) => {
      if (ev && ev.data && ev.data.type === 'schedule_updated') {
        try {
          global.dispatchEvent(new CustomEvent('loci:schedule-updated', { detail: ev.data }));
        } catch (_) {}
      }
    };
  }
  global.addEventListener('storage', (ev) => {
    if (ev && (ev.key === STORAGE_KEY || ev.key === SM2_STATS_KEY)) {
      try {
        global.dispatchEvent(new CustomEvent('loci:schedule-updated', { detail: { uid: getActiveAccount().uid, reason: 'storage' } }));
      } catch (_) {}
    }
  });

  global.LociPersonalSchedule = {
    LESSONS,
    stepSM2,
    getActiveAccount,
    ensureAccountState,
    recordInteraction,
    computeSchedule,
    getAllTrackedAccounts,
    patchReviewEngine,
    clearAccountSchedule(uid) {
      const target = String(uid || getActiveAccount().uid);
      const all = loadAllSchedules();
      delete all[target];
      saveAllSchedules(all);
      const next = computeSchedule(target);
      emitLiveUpdate(ensureAccountState(target), 'reset');
      return next;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

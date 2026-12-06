// review_engine.js - Hệ thống Sinh bài tập AI & Ôn tập ngắt quãng (SM-2)

class ReviewEngine {
    constructor() {
        this.storageKey = 'loci_sm2_progress';
        this.accountStatsKey = 'loci_sm2_account_stats_v1';
        this.progressData = JSON.parse(localStorage.getItem(this.storageKey)) || {};
    }

    getCurrentAccountInfo() {
        try {
            if (window.LociAccountManager && typeof window.LociAccountManager.getUser === 'function') {
                const u = window.LociAccountManager.getUser();
                if (u && (u.uid || u.username)) {
                    return { uid: u.uid || u.username, displayName: u.displayName || u.name || u.username || 'Học sinh', email: u.email || '' };
                }
            }
            if (window.LociFirebase && window.LociFirebase.currentUser && window.LociFirebase.currentUser.uid) {
                const fu = window.LociFirebase.currentUser;
                return { uid: fu.uid, displayName: fu.displayName || fu.email || 'Học sinh', email: fu.email || '' };
            }
            for (const k of ['loci_user_profile', 'loci_local_user', 'loci_current_user']) {
                const raw = localStorage.getItem(k);
                if (!raw) continue;
                const u = JSON.parse(raw);
                if (u && (u.uid || u.username || u.displayName)) {
                    return { uid: u.uid || u.username || 'guest_local', displayName: u.displayName || u.name || u.username || 'Học sinh', email: u.email || '' };
                }
            }
        } catch (_) {}
        return { uid: 'guest_local', displayName: 'Học sinh Khách', email: '' };
    }

    _inferLessonKey(questionId, meta) {
        if (meta && meta.lessonKey) return meta.lessonKey;
        const id = String(questionId || '').toLowerCase();
        if (id.includes('bai_7') || id.includes('b7_') || id.includes('b7m') || id.includes('kháng chiến chống pháp')) return 'bai_7';
        if (id.includes('bai_8') || id.includes('b8_') || id.includes('b8m') || id.includes('kháng chiến chống mỹ')) return 'bai_8';
        return 'bai_6';
    }

    recordAccountSM2(questionId, quality, meta = {}) {
        try {
            const acc = this.getCurrentAccountInfo();
            const uid = acc.uid || 'guest_local';
            const all = JSON.parse(localStorage.getItem(this.accountStatsKey) || '{}');
            const cur = all[uid] || {
                uid,
                displayName: acc.displayName,
                email: acc.email,
                totalReviews: 0,
                rememberedCount: 0,
                forgottenCount: 0,
                selfClaimRemembered: 0,
                selfClaimForgotten: 0,
                byLesson: {
                    bai_6: { ok: 0, forget: 0, lastAt: 0 },
                    bai_7: { ok: 0, forget: 0, lastAt: 0 },
                    bai_8: { ok: 0, forget: 0, lastAt: 0 }
                },
                history: []
            };
            cur.displayName = acc.displayName || cur.displayName;
            if (acc.email) cur.email = acc.email;
            cur.totalReviews = (cur.totalReviews || 0) + 1;
            const isRemembered = Number(quality) >= 4;
            if (isRemembered) cur.rememberedCount = (cur.rememberedCount || 0) + 1;
            else cur.forgottenCount = (cur.forgottenCount || 0) + 1;

            if (meta && meta.selfChoice === 'remembered') cur.selfClaimRemembered = (cur.selfClaimRemembered || 0) + 1;
            if (meta && meta.selfChoice === 'forgotten') cur.selfClaimForgotten = (cur.selfClaimForgotten || 0) + 1;

            const lKey = this._inferLessonKey(questionId, meta);
            cur.byLesson = cur.byLesson || {};
            cur.byLesson[lKey] = cur.byLesson[lKey] || { ok: 0, forget: 0, lastAt: 0 };
            if (isRemembered) cur.byLesson[lKey].ok += 1;
            else cur.byLesson[lKey].forget += 1;
            cur.byLesson[lKey].lastAt = Date.now();
            cur.lastUpdated = Date.now();

            cur.history = Array.isArray(cur.history) ? cur.history : [];
            cur.history.unshift({
                id: questionId,
                lessonKey: lKey,
                quality: Number(quality),
                selfChoice: (meta && meta.selfChoice) || '',
                at: Date.now()
            });
            cur.history = cur.history.slice(0, 60);

            all[uid] = cur;
            localStorage.setItem(this.accountStatsKey, JSON.stringify(all));
            return cur;
        } catch (_) {
            return null;
        }
    }

    getAccountSM2Stats(uid) {
        try {
            const targetUid = uid || this.getCurrentAccountInfo().uid;
            const all = JSON.parse(localStorage.getItem(this.accountStatsKey) || '{}');
            return all[targetUid] || null;
        } catch (_) {
            return null;
        }
    }

    getStudyGuidance(uid) {
        const st = this.getAccountSM2Stats(uid);
        if (!st || !st.totalReviews) {
            return {
                level: 'start',
                rate: 0,
                title: 'Bắt đầu tích lũy trí nhớ SM-2',
                advice: 'Hãy luyện các mốc Bài 6 trong Không gian 3D và trả lời các thẻ SM-2 để hệ thống đo nhịp nhớ của bạn.'
            };
        }
        const rate = Math.round((st.rememberedCount / Math.max(1, st.totalReviews)) * 100);
        const lessonNames = { bai_6: 'Bài 6 (CMT8 1945)', bai_7: 'Bài 7 (Chống Pháp)', bai_8: 'Bài 8 (Chống Mỹ)' };
        let weakest = 'bai_6', maxForget = -1;
        Object.keys(st.byLesson || {}).forEach(k => {
            const b = st.byLesson[k];
            if (b && b.forget > maxForget) {
                maxForget = b.forget;
                weakest = k;
            }
        });
        if (rate < 60 || st.forgottenCount > st.rememberedCount) {
            return {
                level: 'reinforce',
                rate,
                weakest,
                title: `Cần củng cố gấp ${lessonNames[weakest] || 'kiến thức nền'}`,
                advice: `Tài khoản ${st.displayName} đã ôn ${st.totalReviews} lượt (${st.rememberedCount} nhớ / ${st.forgottenCount} chưa nhớ — ${rate}%). Nên quay lại Không gian 3D ${lessonNames[weakest]} xem lại hình ảnh các trạm rồi luyện thẻ Điền khuyết & Gõ đáp án.`
            };
        }
        if (rate < 82) {
            return {
                level: 'steady',
                rate,
                weakest,
                title: `Đang tiến bộ ổn định — giữ nhịp ôn ${lessonNames[weakest]}`,
                advice: `Tài khoản ${st.displayName} đã tích lũy ${st.totalReviews} lượt (${st.rememberedCount} nhớ / ${st.forgottenCount} chưa nhớ — ${rate}%). Tiếp tục chọn "Đã nhớ → Gõ kiểm chứng" và làm 1 đề thi thử THPT để chốt mốc ngày.`
            };
        }
        return {
            level: 'master',
            rate,
            weakest,
            title: 'Ghi nhớ vững vàng — sẵn sàng thi thử & giao đấu',
            advice: `Xuất sắc! Tài khoản ${st.displayName} đạt ${rate}% nhớ (${st.rememberedCount}/${st.totalReviews} lượt). Duy trì giãn cách SM-2 (3–7 ngày) và luyện Đề tổng hợp / Đấu trường Loci.`
        };
    }

    saveProgress() {
        localStorage.setItem(this.storageKey, JSON.stringify(this.progressData));
    }

    getApiKey() {
        return localStorage.getItem('loci_gemini_api_key') || '';
    }

    getModel() {
        const stale = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-flash-latest'];
        const cur = localStorage.getItem('loci_gemini_model');
        if (!cur || stale.includes(cur)) {
            try { localStorage.setItem('loci_gemini_model', 'gemini-3.5-flash-lite'); } catch (_) {}
            return 'gemini-3.5-flash-lite';
        }
        return cur;
    }

    // --- SINH BÀI TẬP QUA AI ---
    async generateExercises(locusData) {
        const apiKey = this.getApiKey();
        const model = this.getModel();
        const contentContext = `
Tiêu đề: ${locusData.name}
Tóm tắt: ${locusData.summary || locusData.details}
Chi tiết: ${locusData.detailContent || ''}
        `.trim();

        const prompt = `
Dựa vào nội dung bài học dưới đây, hãy tạo ra một bộ bài tập ôn tập. 
TUYỆT ĐỐI KHÔNG BỊA ĐẶT nội dung ngoài ngữ cảnh này.
Trích xuất dữ liệu trả về DƯỚI DẠNG ĐÚNG CHUẨN JSON (không bọc trong markdown \`\`\`json ... \`\`\`).
JSON schema:
{
    "flashcards": [
        { "front": "Câu hỏi ngắn", "back": "Đáp án ngắn" }
    ],
    "quizzes": [
        { 
            "question": "Câu hỏi trắc nghiệm?",
            "options": ["A. Sai", "B. Sai", "C. Đúng", "D. Sai"],
            "correct": 2, 
            "explanation": "Giải thích ngắn gọn tại sao C đúng."
        }
    ],
    "fillInBlanks": [
        {
            "sentence": "Sự kiện [BLANK] đánh dấu sự kết thúc của...",
            "answer": "tên sự kiện"
        }
    ]
}

Nội dung:
${contentContext}
        `;

        try {
            let aiReplyText = "";
            const isOpenRouter = apiKey && apiKey.startsWith('sk-');
            const canUseProxy = typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:';

            if (canUseProxy) {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 12000);
                try {
                    const response = await fetch('/api/ai-chat', {
                        method: 'POST',
                        signal: ctrl.signal,
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            contents: [{ role: 'user', parts: [{ text: prompt }] }],
                            generationConfig: { temperature: 0.4, maxOutputTokens: 2400, responseMimeType: "application/json" },
                            model: model,
                            userKey: apiKey || undefined,
                            stream: false
                        })
                    });
                    if (response.ok) {
                        const data = await response.json();
                        if (data && data.ok && data.text) aiReplyText = data.text;
                    }
                } finally {
                    clearTimeout(timer);
                }
            }

            if (!aiReplyText && apiKey) {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 10000);
                try {
                    if (isOpenRouter) {
                        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                            method: 'POST',
                            signal: ctrl.signal,
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${apiKey}`,
                                'HTTP-Referer': window.location.origin
                            },
                            body: JSON.stringify({
                                model: model.includes('/') ? model : 'google/gemini-2.5-flash',
                                messages: [{ role: 'user', content: prompt }],
                                response_format: { type: 'json_object' }
                            })
                        });
                        const data = await response.json();
                        aiReplyText = data.choices?.[0]?.message?.content || "{}";
                    } else {
                        const fallbackModels = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'];
                        for (const gm of fallbackModels) {
                            const genCfg = { temperature: 0.4, maxOutputTokens: 2400, responseMimeType: "application/json" };
                            if (gm === 'gemini-3.5-flash') genCfg.thinkingConfig = { thinkingBudget: 0 };
                            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent?key=${apiKey}`, {
                                method: 'POST',
                                signal: ctrl.signal,
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                                    generationConfig: genCfg
                                })
                            });
                            if (response.ok) {
                                const data = await response.json();
                                const parts = data.candidates?.[0]?.content?.parts || [];
                                aiReplyText = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
                                if (aiReplyText) break;
                            }
                        }
                    }
                } finally {
                    clearTimeout(timer);
                }
            }

            if (!aiReplyText) {
                return { flashcards: locusData.flashcards || [], quizzes: locusData.quizzes || [] };
            }

            // Dọn dẹp markdown nếu API lỡ trả về
            aiReplyText = aiReplyText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
            const parsed = JSON.parse(aiReplyText);

            return {
                flashcards: parsed.flashcards || locusData.flashcards || [],
                quizzes: parsed.quizzes || locusData.quizzes || [],
                fillInBlanks: parsed.fillInBlanks || []
            };

        } catch (e) {
            console.error("Lỗi khi sinh bài tập AI:", e);
            return { flashcards: locusData.flashcards || [], quizzes: locusData.quizzes || [], fillInBlanks: [] };
        }
    }

    // --- SM-2 ALGORITHM ĐIỀU CHỈNH THEO YÊU CẦU ---
    // quality:
    //   1-2: Chưa nhớ / Quên sạch -> reset repetition, interval 0 (15 phút), xuất hiện lại nhiều lần
    //   3: Đã gỡ bỏ, chỉ giữ Chưa nhớ và Nhớ rõ
    //   4-5: Đã nhớ / Nhớ hoàn hảo -> giãn cách nhanh (3 -> 8 -> 21 ngày...), không ôn lại nhiều nữa
    // --- ĐỘNG CƠ THUẬT TOÁN SM-2 CHUẨN XÁC THEO BÁO CÁO NCKH ---
    // EF' = EF + [0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)], EF >= 1.3
    // I(1) = 1 ngày; I(2) = 3 ngày; I(n) = round(I(n-1) * EF) -> chuỗi 1, 3, 7,... ngày
    processReview(questionId, quality, meta = {}) {
        if (!this.progressData[questionId]) {
            this.progressData[questionId] = {
                repetitions: 0,
                interval: 0, // days
                easinessFactor: 2.5,
                nextReviewDate: Date.now(),
                lastReviewDate: Date.now(),
                lastQuality: null
            };
        }

        let item = this.progressData[questionId];
        const q = Math.max(0, Math.min(5, Number(quality) || 0));
        item.lastQuality = q;
        item.lastReviewDate = Date.now();
        item.totalAttempts = (item.totalAttempts || 0) + 1;

        // Cập nhật hệ số dễ nhớ EF theo chuẩn Piotr Woźniak
        const deltaEF = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
        item.easinessFactor = Math.max(1.3, Math.min(3.5, (item.easinessFactor || 2.5) + deltaEF));

        if (q >= 4) {
            // Đã nhớ rõ (q=5): Lập lịch tự động 1 -> 3 -> 7,... ngày
            if (item.repetitions === 0) {
                item.interval = 1; // I(1) = 1 ngày
            } else if (item.repetitions === 1) {
                item.interval = 3; // I(2) = 3 ngày
            } else {
                // I(n) = I(n-1) * EF -> Với EF = 2.5: 3 * 2.5 = 7.5 ~ 7 ngày (Khớp chuỗi 1-3-7)
                item.interval = Math.max(item.interval + 1, Math.round(item.interval * item.easinessFactor));
            }
            item.repetitions += 1;
            item.nextReviewDate = Date.now() + item.interval * 24 * 60 * 60 * 1000;
            item.correctCount = (item.correctCount || 0) + 1;
            item.status = 'mastered';
        } else {
            // Chưa nhớ (q=1): Chuỗi bị reset, nhắc ôn lại ngày hôm sau và sau 15 phút trong phiên
            item.repetitions = 0;
            item.interval = 1; // Yêu cầu lặp lại ngày hôm sau
            item.nextReviewDate = Date.now() + 15 * 60 * 1000; // Ôn lại sau 15 phút
            item.status = 'forgotten';
        }

        this.saveProgress();
        this.recordAccountSM2(questionId, q, meta);
        return item;
    }

    // Xác định trạng thái ghi nhớ & trọng số xuất hiện bất chợt cho từng thẻ:
    // 1. Chưa làm: weight = 5.0 (tần suất nhiều nhất)
    // 2. Chưa nhớ: weight = 4.0 (tần suất cao để lặp lại)
    // 3. Đã nhớ: weight = 0 (trong hạn không xuất hiện lại; nếu quá hạn nhiều ngày chỉ 0.25 để nhắc nhẹ)
    getCardRecallState(questionId) {
        const item = this.progressData[questionId];
        if (!item || item.totalAttempts === 0 || item.lastQuality === null) {
            return {
                status: 'unattempted',
                weight: 5.0,
                label: 'Chưa làm',
                badgeText: 'Chưa làm · Ưu tiên cao nhất',
                interval: 0,
                repetitions: 0
            };
        }

        const now = Date.now();
        const isPastDue = now >= item.nextReviewDate;

        if (item.lastQuality >= 4) {
            // Đã nhớ: Nếu chưa đến hạn thì trọng số = 0 (tuyệt đối không làm phiền)
            // Nếu đã quá hạn hơn 7 ngày thì trọng số nhỏ 0.25
            const overdueDays = (now - item.nextReviewDate) / (24 * 60 * 60 * 1000);
            const weight = (isPastDue && overdueDays > 7) ? 0.25 : 0;
            return {
                status: 'mastered',
                weight: weight,
                label: 'Đã nhớ vững',
                badgeText: weight > 0 ? 'Đã nhớ · Nhắc nhẹ' : 'Đã nhớ · Giãn cách dài',
                interval: item.interval,
                repetitions: item.repetitions
            };
        }

        

        // Chưa nhớ (lastQuality < 3)
        // Trọng số 4.0, tần suất cao
        return {
            status: 'forgotten',
            weight: 4.0,
            label: 'Chưa nhớ',
            badgeText: 'Chưa nhớ · Lặp lại ngay',
            interval: item.interval,
            repetitions: item.repetitions
        };
    }

    isDue(questionId) {
        if (!this.progressData[questionId]) return true; // Chưa làm bao giờ
        return Date.now() >= this.progressData[questionId].nextReviewDate;
    }

    getStats(questionId) {
        return this.progressData[questionId] || null;
    }

    // --- RENDER UI THẺ ÔN TẬP ---
    openReviewUI(exercises, locusTitle) {
        // Collect all questions
        let allQuestions = [];
        if (exercises.flashcards) {
            exercises.flashcards.forEach((f, i) => allQuestions.push({ type: 'flashcard', data: f, id: `fc_${locusTitle}_${i}` }));
        }
        if (exercises.quizzes) {
            exercises.quizzes.forEach((q, i) => allQuestions.push({ type: 'quiz', data: q, id: `qz_${locusTitle}_${i}` }));
        }
        if (exercises.fillInBlanks) {
            exercises.fillInBlanks.forEach((b, i) => allQuestions.push({ type: 'blank', data: b, id: `fb_${locusTitle}_${i}` }));
        }
        if (exercises.typeins) {
            exercises.typeins.forEach((t, i) => allQuestions.push({ type: 'typein', data: t, id: `ti_${locusTitle}_${i}` }));
        }

        if (allQuestions.length === 0) {
            alert("Không tìm thấy bài tập nào cho mốc này.");
            return;
        }

        // Create overlay if not exists
        let overlay = document.getElementById('loci-review-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'loci-review-overlay';
            Object.assign(overlay.style, {
                position: 'fixed', top: '0', left: '0', width: '100vw', height: '100vh',
                backgroundColor: 'rgba(15, 23, 42, 0.85)', backdropFilter: 'blur(10px)',
                zIndex: '10000', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: "'Inter', sans-serif", color: '#fff'
            });
            document.body.appendChild(overlay);
        }

        let currentIndex = 0;

        const renderCurrentQuestion = () => {
            if (currentIndex >= allQuestions.length) {
                overlay.innerHTML = `
                    <div style="background: rgba(255,255,255,0.1); padding: 40px; border-radius: 20px; text-align: center; border: 1px solid rgba(255,255,255,0.2);">
                        <h2 style="font-size: 24px; color: #4ade80; margin-bottom: 20px;">🎉 Hoàn thành xuất sắc!</h2>
                        <h2 style="font-size: 24px; color: #10b981; margin-bottom: 20px;">Hoàn thành xuất sắc!</h2>
                        <p style="margin-bottom: 30px;">Bạn đã ôn tập xong các mốc kiến thức này.</p>
                        <button id="rv-close-btn" style="padding: 12px 24px; border-radius: 99px; border: none; background: #3b82f6; color: white; cursor: pointer; font-weight: bold;">Đóng</button>
                    </div>
                `;
                document.getElementById('rv-close-btn').onclick = () => overlay.remove();
                return;
            }

            const q = allQuestions[currentIndex];
            const stats = this.getStats(q.id);
            const streak = stats ? stats.correctCount : 0;
            const repInfo = stats && stats.repetitions > 0 ? `<div style="font-size:12px; opacity:0.6; margin-bottom: 10px;">Đã ôn: ${stats.repetitions} lần | Mức nhớ: ${stats.easinessFactor.toFixed(1)}</div>` : '';

            let contentHTML = '';

            if (q.type === 'flashcard') {
                contentHTML = `
                    <div id="rv-fc-card" style="perspective: 1000px; width: 100%; min-height: 210px; cursor: pointer; margin-bottom: 16px;">
                        <div id="rv-fc-inner" style="width: 100%; min-height: 210px; transition: transform 0.55s; transform-style: preserve-3d; position: relative;">
                            <!-- Mặt trước -->
                            <div style="position: absolute; inset: 0; backface-visibility: hidden; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.2); border-radius: 16px; display: flex; align-items: center; justify-content: center; padding: 20px; text-align: center; font-size: 19px;">
                                <div>
                                    <div style="font-size: 12px; opacity: 0.6; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 1px;">Thẻ SM-2 · Bạn đã nhớ câu này chưa?</div>
                                    ${q.data.front}
                                </div>
                            </div>
                            <!-- Mặt sau (Ôn lại nhanh) -->
                            <div style="position: absolute; inset: 0; backface-visibility: hidden; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 16px; display: flex; align-items: center; justify-content: center; padding: 20px; text-align: center; font-size: 17px; transform: rotateY(180deg);">
                                <div>
                                    <div style="font-size: 12px; color:#fbbf24; font-weight:700; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 1px;">📖 Ôn lại nhanh trước khi gõ</div>
                                    ${q.data.back}
                                </div>
                            </div>
                        </div>
                    </div>
                    <div id="rv-fc-choice" style="display: flex; gap: 10px; justify-content: center; margin-bottom: 12px;">
                        <button type="button" id="rv-fc-remembered-btn" style="flex:1; background:#10b981; border:none; padding:11px 14px; border-radius:10px; color:white; font-weight:700; cursor:pointer;">✅ Đã nhớ — Cho gõ luôn</button>
                        <button type="button" id="rv-fc-forgot-btn" style="flex:1; background:#ef4444; border:none; padding:11px 14px; border-radius:10px; color:white; font-weight:700; cursor:pointer;">🔄 Chưa nhớ — Ôn lại &amp; gõ</button>
                    </div>
                    <div id="rv-fc-type-box" style="display:none;">
                        <input type="text" id="rv-fc-typein" style="width:100%; box-sizing:border-box; padding:11px 14px; border-radius:10px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.28); color:#fff; font-size:15px; margin-bottom:10px; outline:none;" placeholder="Gõ lại kiến thức/từ khóa chính rồi Enter..." />
                        <button type="button" id="rv-fc-check-btn" style="padding: 11px 20px; border-radius: 99px; border: none; background: #3b82f6; color: white; cursor: pointer; font-weight: bold; width: 100%;">Kiểm tra &amp; Lưu lượt SM-2</button>
                        <div id="rv-fc-result" style="display:none; margin-top:10px; padding:10px 12px; border-radius:10px; background:rgba(255,255,255,0.08); font-size:13.5px;"></div>
                        <button type="button" id="rv-next-btn" style="display:none; margin-top:10px; padding:11px 20px; border-radius:99px; border:none; background:#10b981; color:white; cursor:pointer; font-weight:bold; width:100%;">Tiếp tục ➔</button>
                    </div>
                `;
            } else if (q.type === 'quiz') {
                let optionsHtml = '';
                q.data.options.forEach((opt, idx) => {
                    optionsHtml += `<button class="rv-quiz-opt" data-idx="${idx}" style="display:block; width:100%; padding:15px; margin-bottom:10px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.2); border-radius:12px; color:white; text-align:left; cursor:pointer; transition: 0.2s;">${opt}</button>`;
                });

                contentHTML = `
                    <div style="font-size: 14px; opacity: 0.5; margin-bottom: 15px; text-transform: uppercase; letter-spacing: 1px;">Trắc nghiệm</div>
                    <div style="font-size: 20px; margin-bottom: 25px;">${q.data.question}</div>
                    <div>${optionsHtml}</div>
                    <div id="rv-explanation" style="display:none; margin-top: 20px; padding: 15px; background: rgba(59, 130, 246, 0.15); border-radius: 12px; border: 1px solid rgba(59, 130, 246, 0.4); font-size: 15px;">
                        ${q.data.explanation || 'Không có giải thích chi tiết.'}
                    </div>
                    <button id="rv-next-btn" style="display:none; margin-top: 20px; padding: 12px 24px; border-radius: 99px; border: none; background: #3b82f6; color: white; cursor: pointer; font-weight: bold; width: 100%;">Tiếp tục ➔</button>
                `;
            } else if (q.type === 'blank') {
                // Điền từ vào chỗ trống
                contentHTML = `
                    <div style="font-size: 14px; opacity: 0.5; margin-bottom: 15px; text-transform: uppercase; letter-spacing: 1px;">Điền từ</div>
                    <div style="font-size: 20px; margin-bottom: 25px; line-height: 1.6;">
                        ${q.data.sentence.replace(/\[BLANK\]/g, '<input type="text" id="rv-blank-input" style="background:transparent; border:none; border-bottom: 2px solid #3b82f6; color:#60a5fa; font-size:20px; outline:none; text-align:center; width: 150px; margin: 0 5px;" placeholder="...">')}
                    </div>
                    <button id="rv-check-blank-btn" style="padding: 12px 24px; border-radius: 99px; border: none; background: #3b82f6; color: white; cursor: pointer; font-weight: bold; width: 100%;">Kiểm tra</button>
                    <div id="rv-blank-result" style="display:none; margin-top: 20px; font-size: 18px;"></div>
                    <button id="rv-next-btn" style="display:none; margin-top: 20px; padding: 12px 24px; border-radius: 99px; border: none; background: #3b82f6; color: white; cursor: pointer; font-weight: bold; width: 100%;">Tiếp tục ➔</button>
                `;
            } else if (q.type === 'typein') {
                // Gõ đáp án chính xác
                contentHTML = `
                    <div style="font-size: 14px; opacity: 0.5; margin-bottom: 15px; text-transform: uppercase; letter-spacing: 1px;">Gõ đáp án</div>
                    <div style="font-size: 20px; margin-bottom: 20px;">${q.data.prompt || q.data.question}</div>
                    <input type="text" id="rv-typein-input" style="width:100%; box-sizing:border-box; padding:12px 16px; border-radius:12px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.3); color:#fff; font-size:16px; margin-bottom:15px; outline:none;" placeholder="Gõ câu trả lời..." />
                    <button id="rv-check-typein-btn" style="padding: 12px 24px; border-radius: 99px; border: none; background: #3b82f6; color: white; cursor: pointer; font-weight: bold; width: 100%;">Kiểm tra</button>
                    <div id="rv-typein-result" style="display:none; margin-top: 15px; padding: 14px; border-radius: 12px; background: rgba(255,255,255,0.06); font-size: 15px;"></div>
                    <button id="rv-next-btn" style="display:none; margin-top: 20px; padding: 12px 24px; border-radius: 99px; border: none; background: #3b82f6; color: white; cursor: pointer; font-weight: bold; width: 100%;">Tiếp tục ➔</button>
                `;
            }

            overlay.innerHTML = `
                <div style="background: rgba(30, 41, 59, 0.95); width: 90%; max-width: 500px; padding: 35px; border-radius: 24px; border: 1px solid rgba(255,255,255,0.15); position: relative; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);">
                    <button id="rv-close-top" style="position: absolute; top: 15px; right: 20px; background: transparent; border: none; color: white; font-size: 24px; cursor: pointer; opacity: 0.5;">✕</button>
                    <div style="margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 15px;">
                        <span style="font-weight: bold; color: #60a5fa;">Ôn Tập: ${locusTitle}</span>
                        <span style="font-size: 14px; opacity: 0.6;">Câu ${currentIndex + 1}/${allQuestions.length}</span>
                    </div>
                    ${repInfo}
                    ${contentHTML}
                </div>
            `;

            document.getElementById('rv-close-top').onclick = () => overlay.remove();

            // Handle Interactions
            if (q.type === 'flashcard') {
                const fcInner = document.getElementById('rv-fc-inner');
                const choiceDiv = document.getElementById('rv-fc-choice');
                const typeBox = document.getElementById('rv-fc-type-box');
                const typeInput = document.getElementById('rv-fc-typein');
                const checkBtn = document.getElementById('rv-fc-check-btn');
                const resDiv = document.getElementById('rv-fc-result');
                const nextBtn = document.getElementById('rv-next-btn');
                let selfChoice = 'remembered';

                const openTypeBox = (choice) => {
                    selfChoice = choice;
                    if (choice === 'forgotten') {
                        fcInner.style.transform = 'rotateY(180deg)';
                    }
                    choiceDiv.style.display = 'none';
                    typeBox.style.display = 'block';
                    setTimeout(() => { if (typeInput) typeInput.focus(); }, 120);
                };

                document.getElementById('rv-fc-remembered-btn').onclick = () => openTypeBox('remembered');
                document.getElementById('rv-fc-forgot-btn').onclick = () => openTypeBox('forgotten');

                const normTxt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
                const evaluateFc = () => {
                    const typed = normTxt(typeInput.value);
                    const target = normTxt(q.data.back);
                    const words = target.split(' ').filter(w => w.length >= 2);
                    const hit = words.filter(w => typed.includes(w)).length;
                    const ratio = words.length ? hit / words.length : 0;
                    const isPass = typed.length >= 2 && (target.includes(typed) || ratio >= 0.45);
                    const qScore = (selfChoice === 'remembered' && isPass) ? 5 : (isPass ? 3 : 1);
                    this.processReview(q.id, qScore, { selfChoice });
                    fcInner.style.transform = 'rotateY(180deg)';
                    typeInput.disabled = true;
                    checkBtn.style.display = 'none';
                    const guide = this.getStudyGuidance();
                    resDiv.style.display = 'block';
                    resDiv.innerHTML = `<div style="font-weight:700;color:${qScore >= 4 ? '#4ade80' : '#fbbf24'};margin-bottom:4px;">${qScore >= 4 ? '✅ Đã nhớ vững!' : '📌 Đã ghi nhận lượt ôn lại!'}</div>
                        <div>Đáp án: <b>${q.data.back}</b></div>
                        <div style="margin-top:6px;font-size:12px;color:#cbd5e1;">🧭 <b>Định hướng (${guide.rate}% nhớ):</b> ${guide.title}</div>`;
                    nextBtn.style.display = 'block';
                };
                checkBtn.onclick = evaluateFc;
                typeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); evaluateFc(); } });
                nextBtn.onclick = () => { currentIndex++; renderCurrentQuestion(); };
            } else if (q.type === 'quiz') {
                const nextBtn = document.getElementById('rv-next-btn');
                const expl = document.getElementById('rv-explanation');
                let answered = false;

                document.querySelectorAll('.rv-quiz-opt').forEach(btn => {
                    btn.onclick = (e) => {
                        if (answered) return;
                        answered = true;
                        const selectedIdx = parseInt(e.currentTarget.dataset.idx);
                        const isCorrect = selectedIdx === q.data.correct;

                        if (isCorrect) {
                            e.currentTarget.style.background = 'rgba(16, 185, 129, 0.2)';
                            e.currentTarget.style.borderColor = '#10b981';
                            this.processReview(q.id, 5); // perfect
                            // Cộng +0.5 XP cho câu trả lời đúng
                            try {
                                const raw = localStorage.getItem('loci_user_profile');
                                if (raw) {
                                    const u = JSON.parse(raw);
                                    u.xp = (u.xp || 0) + 0.5;
                                    localStorage.setItem('loci_user_profile', JSON.stringify(u));
                                    if (typeof window.dispatchEvent === 'function') {
                                        window.dispatchEvent(new CustomEvent('loci_user_updated', { detail: u }));
                                    }
                                }
                                if (window.LociPet && typeof window.LociPet.addExp === 'function') {
                                    window.LociPet.addExp(0.5, 'Trả lời đúng câu hỏi ôn tập Loci');
                                }
                            } catch (_) {}
                        } else {
                            e.currentTarget.style.background = 'rgba(239, 68, 68, 0.2)';
                            e.currentTarget.style.borderColor = '#ef4444';
                            // Show correct one
                            document.querySelector(`.rv-quiz-opt[data-idx="${q.data.correct}"]`).style.borderColor = '#10b981';
                            this.processReview(q.id, 1); // wrong
                        }

                        expl.style.display = 'block';
                        nextBtn.style.display = 'block';
                    };
                });

                nextBtn.onclick = () => {
                    currentIndex++;
                    renderCurrentQuestion();
                };
            } else if (q.type === 'blank') {
                const checkBtn = document.getElementById('rv-check-blank-btn');
                const nextBtn = document.getElementById('rv-next-btn');
                const resultDiv = document.getElementById('rv-blank-result');
                const input = document.getElementById('rv-blank-input');

                if (input) input.focus();

                checkBtn.onclick = () => {
                    const userAns = input.value.trim().toLowerCase();
                    const correctAns = q.data.answer.toLowerCase();

                    if (userAns === correctAns || correctAns.includes(userAns) && userAns.length > 2) {
                        resultDiv.innerHTML = '<span style="color:#10b981;">✅ Chính xác!</span> (' + q.data.answer + ')';
                        resultDiv.innerHTML = '<span style="color:#10b981; font-weight:700;">Chính xác!</span> (' + q.data.answer + ')';
                        this.processReview(q.id, 5);
                    } else {
                        resultDiv.innerHTML = '<span style="color:#ef4444;">❌ Sai.</span> Đáp án đúng: <b>' + q.data.answer + '</b>';
                        resultDiv.innerHTML = '<span style="color:#ef4444; font-weight:700;">Sai.</span> Đáp án đúng: <b>' + q.data.answer + '</b>';
                        this.processReview(q.id, 1);
                    }

                    resultDiv.style.display = 'block';
                    checkBtn.style.display = 'none';
                    nextBtn.style.display = 'block';
                    input.disabled = true;
                };

                input.addEventListener('keypress', (e) => {
                    if (e.key === 'Enter') checkBtn.click();
                });

                nextBtn.onclick = () => {
                    currentIndex++;
                    renderCurrentQuestion();
                };
            } else if (q.type === 'typein') {
                const checkBtn = document.getElementById('rv-check-typein-btn');
                const nextBtn = document.getElementById('rv-next-btn');
                const resultDiv = document.getElementById('rv-typein-result');
                const input = document.getElementById('rv-typein-input');

                if (input) input.focus();

                checkBtn.onclick = () => {
                    const typed = input.value.trim();
                    const checker = window.LociFlashcardFormats?.checkTypeInAnswer;
                    const res = checker
                        ? checker(typed, q.data.answer, q.data.accepted || [])
                        : { score: 100, status: 'exact', title: 'Hoàn tất', target: q.data.answer, recommendedGrade: 5 };

                    const isOk = res.score >= 50;
                    this.processReview(q.id, res.recommendedGrade || (isOk ? 5 : 1));

                    resultDiv.innerHTML = `
                        <div style="font-weight:bold; color:${res.status === 'exact' ? '#4ade80' : res.status === 'close' ? '#facc15' : '#f87171'}; margin-bottom:6px;">
                            ${res.title}
                        </div>
                        <div style="opacity:0.8; margin-bottom:4px;">Bạn đã gõ: <i>${typed || '(Trống)'}</i></div>
                        <div>Đáp án chuẩn: <b style="color:#60a5fa;">${q.data.answer}</b></div>
                    `;

                    resultDiv.style.display = 'block';
                    checkBtn.style.display = 'none';
                    nextBtn.style.display = 'block';
                    input.disabled = true;
                };

                input.addEventListener('keypress', (e) => {
                    if (e.key === 'Enter') checkBtn.click();
                });

                nextBtn.onclick = () => {
                    currentIndex++;
                    renderCurrentQuestion();
                };
            }
        };

        renderCurrentQuestion();
    }
}

// Instantiate globally to avoid module import headaches in non-module scripts
window.reviewEngine = new ReviewEngine();

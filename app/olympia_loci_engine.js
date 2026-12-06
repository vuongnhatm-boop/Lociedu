/**
 * LOCI EDU - CÚP LOCI (4-PLAYER OLYMPIA DUEL ENGINE)
 * ============================================================================
 * Chuẩn format 4 Vòng thi Đường Lên Đỉnh Olympia:
 * 1. KHỞI ĐỘNG (60 giây câu hỏi nhanh dồn dập, +10 điểm/câu)
 * 2. VƯỢT CHƯỚNG NGẠI VẬT (4 hàng ngang hé lộ góc ảnh + Bấm chuông đoán CNV)
 * 3. TĂNG TỐC (4 câu 10s - 20s - 30s - 40s, tính điểm theo tốc độ +40, +30, +20, +10)
 * 4. VỀ ĐÍCH (Gói 20đ - 30đ + Đặt Ngôi Sao Hy Vọng x2 điểm + Bấm chuông cướp điểm)
 * 5. LỄ TRAO VÒNG NGUYỆT QUẾ HOÀNG QUANG
 * ============================================================================
 */

(function (global) {
    'use strict';

    // ÂM THANH TỰ NHẬN DIỆN WEB AUDIO SYNTHESIZER
    const OlympiaAudio = {
        ctx: null,
        
        isExamLockActive: false,

        // ÂM THANH CHUẨN CÚP LOCI & NHẠC SẢNH CHỜ
        lobbyBgm: null,
        playLobbyTheme() {
            try {
                if (!this.lobbyBgm) {
                    this.lobbyBgm = new Audio('assets/audio/lobby_theme.mp3');
                    this.lobbyBgm.loop = true;
                    this.lobbyBgm.volume = 0.5;
                }
                this.lobbyBgm.currentTime = 0;
                this.lobbyBgm.play().catch(() => {});
            } catch (_) {}
        },
        stopLobbyTheme() {
            try {
                if (this.lobbyBgm) {
                    this.lobbyBgm.pause();
                    this.lobbyBgm.currentTime = 0;
                }
            } catch (_) {}
        },
        playCorrectSound() {
            try {
                const s = new Audio('assets/audio/correct.mp3');
                s.volume = 0.9;
                s.play().catch(() => {});
            } catch (_) {}
        },
        playWrongSound() {
            try {
                const s = new Audio('assets/audio/wrong.mp3');
                s.volume = 0.9;
                s.play().catch(() => {});
            } catch (_) {}
        },
        awardXp(amount, reason) {
            try {
                const raw = localStorage.getItem('loci_user_profile');
                if (raw) {
                    const u = JSON.parse(raw);
                    u.xp = (u.xp || 0) + amount;
                    localStorage.setItem('loci_user_profile', JSON.stringify(u));
                    if (typeof window.dispatchEvent === 'function') {
                        window.dispatchEvent(new CustomEvent('loci_user_updated', { detail: u }));
                    }
                }
                if (window.LociPet && typeof window.LociPet.addExp === 'function') {
                    window.LociPet.addExp(amount, reason);
                }
            } catch (_) {}
        },

        _antiCheatBound: false,

        bindAntiCheatLock() {
            if (this._antiCheatBound) return;
            this._antiCheatBound = true;

            this._onVisibilityChange = () => {
                if (this.isExamLockActive && document.hidden) {
                    this.triggerAntiCheatForfeit('Đồng Sử đã chuyển sang tab hoặc ứng dụng khác trong giờ thi đấu!');
                }
            };
            this._onBlur = () => {
                if (this.isExamLockActive) {
                    setTimeout(() => {
                        if (this.isExamLockActive && !document.hasFocus()) {
                            this.triggerAntiCheatForfeit('Đồng Sử đã rời khỏi màn hình thi đấu Cúp Loci!');
                        }
                    }, 400);
                }
            };
            document.addEventListener('visibilitychange', this._onVisibilityChange);
            window.addEventListener('blur', this._onBlur);
        },

        triggerAntiCheatForfeit(reason) {
            this.clearTimer();
            this.isExamLockActive = false;
            OlympiaAudio.buzzer();

            const me = this.players.find(p => p.isUser);
            if (me) me.score = 0;

            // Phạt vi phạm quy chế phòng thi: -20 XP và ghi nhận cảnh cáo
            try {
                const raw = localStorage.getItem('loci_user_profile');
                if (raw) {
                    const u = JSON.parse(raw);
                    u.xp = Math.max(0, (u.xp || 0) - 20);
                    u.violationCount = (u.violationCount || 0) + 1;
                    localStorage.setItem('loci_user_profile', JSON.stringify(u));
                    if (typeof window.dispatchEvent === 'function') {
                        window.dispatchEvent(new CustomEvent('loci_user_updated', { detail: u }));
                    }
                }
            } catch (_) {}


            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;

            stage.innerHTML = `
                <div style="text-align: center; max-width: 620px; margin: 30px auto; padding: 36px 24px; background: rgba(239, 68, 68, 0.12); border: 2px solid #ef4444; border-radius: 24px; box-shadow: 0 0 40px rgba(239, 68, 68, 0.3);">
                    <div style="font-size: 64px; margin-bottom: 12px;">🚫</div>
                    <h2 style="font-size: 26px; font-weight: 900; color: #ef4444; margin: 0 0 10px;">VI PHẠM QUY CHẾ PHÒNG THI</h2>
                    <p style="font-size: 15px; font-weight: 700; color: #fca5a5; margin: 0 0 8px;">BẠN ĐÃ BỊ XỬ THUA TRONG CUỘC THI CÚP LOCI!</p>
                    <p style="font-size: 13.5px; color: #cbd5e1; line-height: 1.5; margin: 0 0 24px;">
                        Lý do: <em>${reason || 'Đồng Sử đã rời khỏi màn hình hoặc chuyển tab khi trận đấu đang diễn ra.'}</em><br>
                        Hệ thống đã khóa kết quả trận đấu này để bảo đảm tính công bằng tuyệt đối.
                    </p>
                    <button type="button" onclick="window.OlympiaLociEngine.renderLobby()"
                        style="background: #ef4444; color: #fff; border: none; padding: 12px 28px; border-radius: 99px; font-weight: 800; font-size: 14.5px; cursor: pointer; box-shadow: 0 4px 16px rgba(239, 68, 68, 0.4);">
                        Quay Về Sảnh Chờ ➔
                    </button>
                </div>
            `;
            this.renderPodium();
        },

        init() {
            if (!this.ctx) {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                if (AudioContext) this.ctx = new AudioContext();
            }
        },
        playTone(freq, type, duration, delay = 0) {
            try {
                this.init();
                if (!this.ctx) return;
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = type;
                osc.frequency.setValueAtTime(freq, this.ctx.currentTime + delay);
                gain.gain.setValueAtTime(0.18, this.ctx.currentTime + delay);
                gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + delay + duration);
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                osc.start(this.ctx.currentTime + delay);
                osc.stop(this.ctx.currentTime + delay + duration);
            } catch (e) {}
        },
        tick() { this.playTone(880, 'sine', 0.04); },
        bell() {
            this.playTone(523.25, 'triangle', 0.6);
            this.playTone(659.25, 'triangle', 0.6, 0.08);
            this.playTone(783.99, 'sine', 0.8, 0.16);
        },
        buzzer() {
            this.playTone(180, 'sawtooth', 0.4);
            this.playTone(160, 'sawtooth', 0.4, 0.1);
        },
        correct() {
            this.playTone(523.25, 'sine', 0.18);
            this.playTone(659.25, 'sine', 0.18, 0.1);
            this.playTone(783.99, 'sine', 0.25, 0.2);
            this.playTone(1046.50, 'sine', 0.35, 0.3);
        },
        wrong() {
            this.playTone(220, 'square', 0.25);
            this.playTone(196, 'square', 0.3, 0.2);
        },
        hopeStar() {
            [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98].forEach((f, i) => {
                this.playTone(f, 'sine', 0.25, i * 0.08);
            });
        },
        fanfare() {
            [523.25, 523.25, 523.25, 659.25, 783.99, 1046.50].forEach((f, i) => {
                this.playTone(f, 'triangle', 0.35, i * 0.12);
            });
        }
    };

    // BỘ DỮ LIỆU CÂU HỎI OLYMPIA CHUYÊN SÂU LỊCH SỬ THPT & CUNG ĐIỆN LOCI
    const OLYMPIA_DATA = {
        // Vòng 1: Làm nóng (20 câu hỏi nhanh)
        warmup: [
            { q: "Cây đa Tân Trào (Tuyên Quang) là nơi làm lễ xuất quân của đơn vị vũ trang nào vào chiều 16/8/1945?", a: "Việt Nam Giải phóng quân", opts: ["Việt Nam Giải phóng quân", "Cứu quốc quân", "Việt Nam Tuyên truyền Giải phóng quân", "Vệ quốc đoàn"] },
            { q: "Vào ngày 19/8/1945, cuộc mít tinh khổng lồ biến thành khởi nghĩa giành chính quyền ở Hà Nội diễn ra tại đâu?", a: "Nhà hát Lớn Hà Nội", opts: ["Nhà hát Lớn Hà Nội", "Quảng trường Ba Đình", "Cột Cờ Hà Nội", "Bắc Bộ Phủ"] },
            { q: "Sự kiện nào đánh dấu sự sụp đổ hoàn toàn của chế độ phong kiến Việt Nam vào ngày 30/8/1945?", a: "Vua Bảo Đại thoái vị tại Huế", opts: ["Vua Bảo Đại thoái vị tại Huế", "Tuyên ngôn Độc lập", "Tổng khởi nghĩa Hà Nội", "Hội nghị Quốc dân Tân Trào"] },
            { q: "Tuyên ngôn Độc lập khai sinh nước VNDCCH được Bác Hồ đọc vào thời gian nào?", a: "2/9/1945", opts: ["2/9/1945", "19/8/1945", "25/8/1945", "16/8/1945"] },
            { q: "Chiến dịch quyết chiến chiến lược kết thúc thắng lợi cuộc kháng chiến chống Pháp năm 1954 là gì?", a: "Chiến dịch Điện Biên Phủ", opts: ["Chiến dịch Điện Biên Phủ", "Chiến dịch Biên giới", "Chiến dịch Tây Bắc", "Chiến dịch Việt Bắc"] },
            { q: "Trận tiến công tiêu diệt sân bay quân sự Pháp ngày 7/3/1954 tại Hải Phòng diễn ra ở đâu?", a: "Sân bay Cát Bi", opts: ["Sân bay Cát Bi", "Sân bay Gia Lâm", "Sân bay Bạch Mai", "Sân bay Kiến An"] },
            { q: "Hiệp định quốc tế buộc Pháp công nhận độc lập, chủ quyền, thống nhất và toàn vẹn lãnh thổ của Việt Nam là hiệp định nào?", a: "Hiệp định Giơ-ne-vơ 1954", opts: ["Hiệp định Giơ-ne-vơ 1954", "Hiệp định Paris 1973", "Hiệp định Sơ bộ 1946", "Tạm ước 14/9"] },
            { q: "Năm 1973, hiệp định nào buộc đế quốc Mỹ phải rút hết quân đội về nước, tôn trọng độc lập của Việt Nam?", a: "Hiệp định Paris 1973", opts: ["Hiệp định Paris 1973", "Hiệp định Giơ-ne-vơ 1954", "Hội nghị Genève", "Hiệp ước Vientiane"] },
            { q: "Chiến dịch mở màn cho cuộc Tổng tiến công và nổi dậy mùa Xuân 1975 là chiến dịch nào?", a: "Chiến dịch Tây Nguyên", opts: ["Chiến dịch Tây Nguyên", "Chiến dịch Huế - Đà Nẵng", "Chiến dịch Hồ Chí Minh", "Chiến dịch Đường 14 - Phước Long"] },
            { q: "Chiếc xe tăng mang số hiệu bao nhiêu đã húc đổ cổng chính Dinh Độc Lập trưa 30/4/1975?", a: "Xe tăng 390", opts: ["Xe tăng 390", "Xe tăng 843", "Xe tăng 380", "Xe tăng 846"] },
            { q: "Trong phương pháp Cung điện Ký ức (Method of Loci), thông tin trừu tượng được gắn kết vào đâu?", a: "Tọa độ đồ vật trong không gian 3D", opts: ["Tọa độ đồ vật trong không gian 3D", "Trang sách in đậm", "Bảng chữ cái tuần tự", "Âm thanh lặp đi lặp lại"] },
            { q: "Phương pháp chu kỳ ôn tập ngắt quãng (Spaced Repetition) phổ biến dựa trên thuật toán nào?", a: "Thuật toán SM-2", opts: ["Thuật toán SM-2", "Thuật toán Dijkstra", "Thuật toán Huffman", "Thuật toán A*"] }
        ],

        // Vòng 2: Giải mã ô chữ (Gói hoàn chỉnh)
                obstacles: [
            {
                id: "cmt8",
                keyword: "CÁCH MẠNG THÁNG TÁM",
                charCount: "16 CHỮ CÁI",
                hintImg: "assets/images/bai6/tram5_nha_hat_lon_hanoi.jpg",
                imageCaption: "Mít tinh ngày 19/8/1945 tại Quảng trường Nhà hát Lớn Hà Nội",
                rows: [
                    { id: 1, q: "Hàng ngang 1 (7 chữ cái): Căn cứ địa tại Tuyên Quang nơi Bác Hồ triệu tập Quốc dân Đại hội tháng 8/1945?", answer: "TÂN TRÀO", clue: "Gợi ý: Cây đa lịch sử, mái đình Tân Trào." },
                    { id: 2, q: "Hàng ngang 2 (5 chữ cái): Trung tâm đầu não giành chính quyền thắng lợi rực rỡ vào ngày 19/8/1945?", answer: "HÀ NỘI", clue: "Gợi ý: Thủ đô ngàn năm văn hiến." },
                    { id: 3, q: "Hàng ngang 3 (8 chữ cái): Mặt trận dân tộc thống nhất do Đảng thành lập năm 1941 lãnh đạo quần chúng?", answer: "VIỆT MINH", clue: "Gợi ý: Việt Nam Độc lập Đồng minh." },
                    { id: 4, q: "Hàng ngang 4 (4 chữ cái): Năm dương lịch khai sinh ra nước Việt Nam Dân chủ Cộng hòa?", answer: "1945", clue: "Gợi ý: Mốc son chói lọi thế kỷ 20." }
                ]
            },
            {
                id: "dbp",
                keyword: "ĐIỆN BIÊN PHỦ",
                charCount: "12 CHỮ CÁI",
                hintImg: "assets/images/post_dienbienphu.jpg",
                imageCaption: "Lá cờ Quyết chiến Quyết thắng tung bay trên nóc hầm Đờ Cát chiều 7/5/1954",
                rows: [
                    { id: 1, q: "Hàng ngang 1 (6 chữ cái): Cứ điểm mở màn bị tiêu diệt ngày 13/3/1954 trong đợt tiến công thứ nhất?", answer: "HIM LAM", clue: "Gợi ý: Phân khu Bắc của tập đoàn cứ điểm." },
                    { id: 2, q: "Hàng ngang 2 (5 chữ cái): Điểm cao phía Đông nơi diễn ra cuộc giao tranh công kiên ác liệt nhất?", answer: "ĐỒI A1", clue: "Gợi ý: Khối bộc phá ngàn cân nổ rền vang." },
                    { id: 3, q: "Hàng ngang 3 (5 chữ cái): Tướng chỉ huy tập đoàn cứ điểm Pháp bị bắt sống tại căn hầm chỉ huy?", answer: "ĐỜ CÁT", clue: "Gợi ý: Christian de Castries." },
                    { id: 4, q: "Hàng ngang 4 (10 chữ cái): Thời gian diễn ra chiến dịch Điện Biên Phủ từ 13/3 đến 7/5/1954?", answer: "56 NGÀY ĐÊM", clue: "Gợi ý: 'Năm mươi sáu ngày đêm khoét núi, ngủ hầm...'" }
                ]
            },
            {
                id: "dtmx",
                keyword: "ĐẠI THẮNG MÙA XUÂN",
                charCount: "16 CHỮ CÁI",
                hintImg: "assets/images/post_xetang_1975.jpg",
                imageCaption: "Xe tăng 390 húc đổ cổng Dinh Độc Lập trưa ngày 30/4/1975",
                rows: [
                    { id: 1, q: "Hàng ngang 1 (9 chữ cái): Địa bàn chiến lược miền Trung mở màn cuộc Tổng tiến công tháng 3/1975?", answer: "TÂY NGUYÊN", clue: "Gợi ý: Đòn điểm huyệt Buôn Ma Thuột rung chuyển." },
                    { id: 2, q: "Hàng ngang 2 (11 chữ cái): Chiến dịch giải phóng Sài Gòn mang tên vị lãnh tụ vĩ đại của dân tộc?", answer: "HỒ CHÍ MINH", clue: "Gợi ý: Chiến dịch quyết chiến chiến lược cuối cùng." },
                    { id: 3, q: "Hàng ngang 3 (10 chữ cái): Biểu tượng cơ quan đầu não chính quyền Sài Gòn bị giải phóng trưa 30/4?", answer: "DINH ĐỘC LẬP", clue: "Gợi ý: Tọa độ cắm cờ chiến thắng." },
                    { id: 4, q: "Hàng ngang 4 (7 chữ cái): Phương tiện cơ giới dẫn đầu húc đổ cánh cổng sắt Dinh Độc Lập?", answer: "XE TĂNG", clue: "Gợi ý: Thiết giáp thép số hiệu 390 và 843." }
                ]
            },
            {
                id: "tndl",
                keyword: "TUYÊN NGÔN ĐỘC LẬP",
                charCount: "16 CHỮ CÁI",
                hintImg: "assets/images/post_tuyenngondoclap.jpg",
                imageCaption: "Chủ tịch Hồ Chí Minh đọc bản Tuyên ngôn Độc lập tại Quảng trường Ba Đình (2/9/1945)",
                rows: [
                    { id: 1, q: "Hàng ngang 1 (6 chữ cái): Tên quảng trường lịch sử nơi hàng vạn đồng bào lắng nghe Tuyên ngôn Độc lập?", answer: "BA ĐÌNH", clue: "Gợi ý: Trái tim của thủ đô Hà Nội." },
                    { id: 2, q: "Hàng ngang 2 (11 chữ cái): Người soạn thảo và đọc bản Tuyên ngôn Độc lập ngày 2/9/1945?", answer: "HỒ CHÍ MINH", clue: "Gợi ý: Vị cha già kính yêu của dân tộc." },
                    { id: 3, q: "Hàng ngang 3 (4 chữ cái): Giá trị thiêng liêng gắn liền với Độc lập trong tiêu ngữ Quốc gia?", answer: "TỰ DO", clue: "Gợi ý: 'Không có gì quý hơn Độc lập,...'" },
                    { id: 4, q: "Hàng ngang 4 (5 chữ cái): Thủ đô ngàn năm văn hiến nơi sự kiện lịch sử 2/9 diễn ra?", answer: "HÀ NỘI", clue: "Gợi ý: Trung tâm chính trị, văn hóa của cả nước." }
                ]
            },
            {
                id: "truongson",
                keyword: "ĐƯỜNG TRƯỜNG SƠN",
                charCount: "14 CHỮ CÁI",
                hintImg: "assets/images/post_duongtruongson.jpg",
                imageCaption: "Tuyến vận tải chiến lược huyền thoại mang tên Bác chi viện cho chiến trường miền Nam",
                rows: [
                    { id: 1, q: "Hàng ngang 1 (7 chữ cái): Đơn vị bộ đội đặc biệt thành lập tháng 5/1959 chịu trách nhiệm mở đường Trường Sơn?", answer: "ĐOÀN 559", clue: "Gợi ý: Đoàn vận tải quân sự chiến lược." },
                    { id: 2, q: "Hàng ngang 2 (5 chữ cái): Hai từ mở đầu câu thơ nổi tiếng: '... Trường Sơn đi cứu nước mà lòng phơi phới dậy tương lai'?", answer: "XẺ DỌC", clue: "Gợi ý: Thơ Tố Hữu." },
                    { id: 3, q: "Hàng ngang 3 (6 chữ cái): Phương tiện cơ giới băng đạn bom tiếp tế vũ khí, lương thực cho tiền tuyến?", answer: "XE TẢI", clue: "Gợi ý: 'Tiểu đội xe không kính' của Phạm Tiến Duật." },
                    { id: 4, q: "Hàng ngang 4 (7 chữ cái): Mục tiêu chiến lược huyết mạch nhằm đưa sức người, sức của từ Bắc vào Nam?", answer: "CHI VIỆN", clue: "Gợi ý: Tiếp sức không ngừng nghỉ cho tiền tuyến lớn." }
                ]
            },
            {
                id: "paris",
                keyword: "HIỆP ĐỊNH PARIS",
                charCount: "13 CHỮ CÁI",
                hintImg: "Ảnh/Hiệp định Paris.jpg",
                imageCaption: "Lễ ký kết Hiệp định Paris chấm dứt chiến tranh lập lại hòa bình ở Việt Nam (27/1/1973)",
                rows: [
                    { id: 1, q: "Hàng ngang 1 (4 chữ cái): Năm ký kết chính thức Hiệp định Paris buộc quân đội Mỹ rút về nước?", answer: "1973", clue: "Gợi ý: Sau thất bại Điện Biên Phủ trên không 1972 của Mỹ." },
                    { id: 2, q: "Hàng ngang 2 (7 chữ cái): Nghĩa vụ quân sự then chốt mà quân Mỹ phải hoàn thành trong 60 ngày sau ký kết?", answer: "RÚT QUÂN", clue: "Gợi ý: Rút toàn bộ quân đội và căn cứ về nước." },
                    { id: 3, q: "Hàng ngang 3 (9 chữ cái): Cố vấn đặc biệt của phái đoàn Việt Nam Dân chủ Cộng hòa tại đàm phán Paris?", answer: "LÊ ĐỨC THỌ", clue: "Gợi ý: Nhà ngoại giao kiệt xuất đàm phán trực tiếp với Kissinger." },
                    { id: 4, q: "Hàng ngang 4 (7 chữ cái): Mục tiêu cao đẹp mà nhân dân ta kiên cường đấu tranh để lập lại trên đất nước?", answer: "HOÀ BÌNH", clue: "Gợi ý: Chấm dứt chiến tranh, lập lại..." }
                ]
            }
        ],

        // Vòng 3: Siêu tư duy (4 câu hỏi chia mốc 10s, 20s, 30s, 40s)
        speedup: [
            {
                id: 1,
                time: 10,
                scoreBase: [40, 30, 20, 10],
                q: "Câu 1 (10s): Hãy sắp xếp 4 sự kiện sau theo thứ tự thời gian xảy ra trước - sau: (A) Tuyên ngôn Độc lập; (B) Khởi nghĩa ở Hà Nội; (C) Vua Bảo Đại thoái vị; (D) Hội nghị Quân sự Bắc Kỳ.",
                correct: "D-B-C-A",
                explain: "Thứ tự đúng: (D) Hội nghị Quân sự Bắc Kỳ (4/1945) -> (B) Hà Nội khởi nghĩa (19/8) -> (C) Bảo Đại thoái vị (30/8) -> (A) Tuyên ngôn Độc lập (2/9/1945).",
                opts: ["D-B-C-A", "B-D-C-A", "D-C-B-A", "B-A-C-D"]
            },
            {
                id: 2,
                time: 20,
                scoreBase: [40, 30, 20, 10],
                q: "Câu 2 (20s): Đồ vật nào trong Cung điện Loci đại diện cho tinh thần thần tốc 'khoét núi, ngủ hầm, mưa dầm, cơm vắt' tiếp tế hàng vạn tấn lương thực lên Điện Biên Phủ 1954?",
                correct: "Xe đạp thồ",
                explain: "Xe đạp thồ là 'vũ khí đặc biệt' của dân công hỏa tuyến tiếp tế cho chiến dịch Điện Biên Phủ.",
                opts: ["Xe đạp thồ", "Bao cát công sự", "Pháo cao xạ", "Mũ cối gắn cành lá"]
            },
            {
                id: 3,
                time: 30,
                scoreBase: [40, 30, 20, 10],
                q: "Câu 3 (30s): Điền cụm từ còn thiếu vào lời kêu gọi của Đại tướng Võ Nguyên Giáp tháng 4/1975: 'Thần tốc, thần tốc hơn nữa; Táo bạo, táo bạo hơn nữa; Tranh thủ từng giờ, từng phút; Xốc tới mặt trận, giải phóng...!'",
                correct: "miền Nam",
                explain: "Bức điện mật lịch sử ngày 7/4/1975: '...Xốc tới mặt trận, giải phóng miền Nam! Quyết chiến và toàn thắng!'.",
                opts: ["miền Nam", "Tây Nguyên", "Sài Gòn", "Tổ quốc"]
            },
            {
                id: 4,
                time: 40,
                scoreBase: [40, 30, 20, 10],
                q: "Câu 4 (40s): Trong trận Điện Biên Phủ trên không tháng 12/1972, pháo đài bay B-52 của đế quốc Mỹ đã bị lực lượng phòng không - không quân Việt Nam bắn rơi tổng cộng bao nhiêu chiếc?",
                correct: "34 chiếc",
                explain: "Quân dân ta đã bắn rơi 81 máy bay Mỹ, trong đó có 34 pháo đài bay B-52, lập nên kỳ tích 'Hà Nội - Điện Biên Phủ trên không'.",
                opts: ["34 chiếc", "25 chiếc", "42 chiếc", "18 chiếc"]
            }
        ],

        // Vòng 4: Lấy cúp (Gói câu hỏi 20 và 30 điểm)
        finish: [
            {
                points: 20,
                q: "Ý nghĩa bước ngoặt to lớn nhất của thắng lợi Chiến dịch Điện Biên Phủ 1954 đối với phong trào giải phóng dân tộc trên toàn thế giới là gì?",
                a: "Đập tan pháo đài bất khả xâm phạm của chủ nghĩa thực dân cũ",
                opts: [
                    "Đập tan pháo đài bất khả xâm phạm của chủ nghĩa thực dân cũ",
                    "Buộc Mỹ phải ký hiệp định Paris ngay lập tức",
                    "Hoàn thành triệt để cuộc cách mạng ruộng đất",
                    "Giải phóng toàn bộ bán đảo Đông Dương thành một liên bang"
                ]
            },
            {
                points: 20,
                q: "Trong Hiệp định Paris 1973, điều khoản mang tính quyết định tạo so sánh lực lượng có lợi tuyệt đối cho cách mạng miền Nam là gì?",
                a: "Hoa Kỳ rút hết quân viễn chinh nhưng quân đội miền Bắc ở lại miền Nam",
                opts: [
                    "Hoa Kỳ rút hết quân viễn chinh nhưng quân đội miền Bắc ở lại miền Nam",
                    "Hai bên lập tức sáp nhập quân đội thành một khối duy nhất",
                    "Mỹ bồi thường ngay lập tức toàn bộ chiến phí",
                    "Tổng tuyển cử tự do dưới sự giám sát độc quyền của Liên Hợp Quốc"
                ]
            },
            {
                points: 30,
                q: "Phân tích nghệ thuật quân sự: Tại sao Bộ Chính trị quyết định chọn Tây Nguyên làm hướng tiến công chiến lược mở đầu cho cuộc Tổng tiến công mùa Xuân 1975?",
                a: "Địa bàn chiến lược hiểm yếu nhưng địch bố phòng sơ hở, có thể tạo thế chẻ tre",
                opts: [
                    "Địa bàn chiến lược hiểm yếu nhưng địch bố phòng sơ hở, có thể tạo thế chẻ tre",
                    "Là nơi tập trung quân đông nhất của toàn bộ quân đội ngụy Sài Gòn",
                    "Được sự hỗ trợ trực tiếp của hải quân đồng minh quốc tế",
                    "Là thủ phủ chính trị của chính quyền Việt Nam Cộng Hòa"
                ]
            },
            {
                points: 30,
                q: "Phương pháp Cung điện Ký ức (Method of Loci) phát huy tác dụng ghi nhớ vượt trội trong học Lịch sử nhờ kích hoạt đồng thời 2 vùng chức năng nào của não bộ?",
                a: "Hồi hải mã (Hippocampus) và Vỏ não định vị thị giác không gian",
                opts: [
                    "Hồi hải mã (Hippocampus) và Vỏ não định vị thị giác không gian",
                    "Tiểu não vận động và Hạch hạnh nhân sợ hãi",
                    "Vùng Broca ngôn ngữ và Thùy trán kiểm soát cảm xúc",
                    "Thân não sinh tồn và Vùng Wernicke tiếp nhận thính giác"
                ]
            }
        ]
    };

    // CLASS OLYMPIA DUEL ENGINE QUẢN LÝ TRẬN ĐẤU 4 THÍ SINH
    const OlympiaLociEngine = {
        active: false,
        partyMode: false, // true nếu chơi 4 người thật trên cùng 1 máy
        currentRoundIndex: 1, // 1: Khởi động, 2: VCNV, 3: Tăng tốc, 4: Về đích, 5: Trao giải
        timerInterval: null,
        roundSeconds: 60,

        // 4 Đồng Sử
        players: [
            { id: 'p1', name: 'Bạn', school: 'Đồng Sử Loci', score: 0, avatar: 'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp', isUser: true, hopeStarUsed: false },
            { id: 'p2', name: 'Hoàng Huyền Trân', school: 'Lớp 12A1', score: 0, avatar: 'assets/images/avatars/04-hai-ba-trung.webp', isUser: false, hopeStarUsed: false },
            { id: 'p3', name: 'Trần Đức Toàn', school: 'Lớp 12A3', score: 0, avatar: 'assets/images/avatars/02-tap-4-avatar-cute_2.webp', isUser: false, hopeStarUsed: false },
            { id: 'p4', name: 'Má Thị Dua', school: 'Lớp 12A2', score: 0, avatar: 'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_4.webp', isUser: false, hopeStarUsed: false }
        ],

        // Trạng thái các vòng thi
        state: {
            warmupQuestionIdx: 0,
            warmupAnswered: 0,
            warmupCorrect: 0,
            obstacle: null,
            obstacleRowsSolved: [],
            obstacleBuzzerLocked: false,
            speedupQuestionIdx: 0,
            finishTurnPlayerIdx: 0,
            finishQuestionIdx: 0,
            hopeStarActive: false,
            stealChanceActive: false
        },

        
        isExamLockActive: false,

        // ÂM THANH CHUẨN CÚP LOCI & NHẠC SẢNH CHỜ
        lobbyBgm: null,
        playLobbyTheme() {
            try {
                if (!this.lobbyBgm) {
                    this.lobbyBgm = new Audio('assets/audio/lobby_theme.mp3');
                    this.lobbyBgm.loop = true;
                    this.lobbyBgm.volume = 0.5;
                }
                this.lobbyBgm.currentTime = 0;
                this.lobbyBgm.play().catch(() => {});
            } catch (_) {}
        },
        stopLobbyTheme() {
            try {
                if (this.lobbyBgm) {
                    this.lobbyBgm.pause();
                    this.lobbyBgm.currentTime = 0;
                }
            } catch (_) {}
        },
        playCorrectSound() {
            try {
                const s = new Audio('assets/audio/correct.mp3');
                s.volume = 0.9;
                s.play().catch(() => {});
            } catch (_) {}
        },
        playWrongSound() {
            try {
                const s = new Audio('assets/audio/wrong.mp3');
                s.volume = 0.9;
                s.play().catch(() => {});
            } catch (_) {}
        },
        awardXp(amount, reason) {
            try {
                const raw = localStorage.getItem('loci_user_profile');
                if (raw) {
                    const u = JSON.parse(raw);
                    u.xp = (u.xp || 0) + amount;
                    localStorage.setItem('loci_user_profile', JSON.stringify(u));
                    if (typeof window.dispatchEvent === 'function') {
                        window.dispatchEvent(new CustomEvent('loci_user_updated', { detail: u }));
                    }
                }
                if (window.LociPet && typeof window.LociPet.addExp === 'function') {
                    window.LociPet.addExp(amount, reason);
                }
            } catch (_) {}
        },

        _antiCheatBound: false,

        bindAntiCheatLock() {
            if (this._antiCheatBound) return;
            this._antiCheatBound = true;

            this._onVisibilityChange = () => {
                if (this.isExamLockActive && document.hidden) {
                    this.triggerAntiCheatForfeit('Đồng Sử đã chuyển sang tab hoặc ứng dụng khác trong giờ thi đấu!');
                }
            };
            this._onBlur = () => {
                if (this.isExamLockActive) {
                    setTimeout(() => {
                        if (this.isExamLockActive && !document.hasFocus()) {
                            this.triggerAntiCheatForfeit('Đồng Sử đã rời khỏi màn hình thi đấu Cúp Loci!');
                        }
                    }, 400);
                }
            };
            document.addEventListener('visibilitychange', this._onVisibilityChange);
            window.addEventListener('blur', this._onBlur);
        },

        triggerAntiCheatForfeit(reason) {
            this.clearTimer();
            this.setExamGuard(false);
            OlympiaAudio.buzzer();

            const me = this.players.find(p => p.isUser);
            if (me) me.score = 0;

            // Phạt vi phạm quy chế phòng thi: -20 XP và ghi nhận cảnh cáo
            try {
                const raw = localStorage.getItem('loci_user_profile');
                if (raw) {
                    const u = JSON.parse(raw);
                    u.xp = Math.max(0, (u.xp || 0) - 20);
                    u.violationCount = (u.violationCount || 0) + 1;
                    localStorage.setItem('loci_user_profile', JSON.stringify(u));
                    if (typeof window.dispatchEvent === 'function') {
                        window.dispatchEvent(new CustomEvent('loci_user_updated', { detail: u }));
                    }
                }
            } catch (_) {}


            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;

            stage.innerHTML = `
                <div style="text-align: center; max-width: 620px; margin: 30px auto; padding: 36px 24px; background: rgba(239, 68, 68, 0.12); border: 2px solid #ef4444; border-radius: 24px; box-shadow: 0 0 40px rgba(239, 68, 68, 0.3);">
                    <div style="font-size: 64px; margin-bottom: 12px;">🚫</div>
                    <h2 style="font-size: 26px; font-weight: 900; color: #ef4444; margin: 0 0 10px;">VI PHẠM QUY CHẾ PHÒNG THI</h2>
                    <p style="font-size: 15px; font-weight: 700; color: #fca5a5; margin: 0 0 8px;">BẠN ĐÃ BỊ XỬ THUA TRONG CUỘC THI CÚP LOCI!</p>
                    <p style="font-size: 13.5px; color: #cbd5e1; line-height: 1.5; margin: 0 0 24px;">
                        Lý do: <em>${reason || 'Đồng Sử đã rời khỏi màn hình hoặc chuyển tab khi trận đấu đang diễn ra.'}</em><br>
                        Hệ thống đã khóa kết quả trận đấu này để bảo đảm tính công bằng tuyệt đối.
                    </p>
                    <button type="button" onclick="window.OlympiaLociEngine.renderLobby()"
                        style="background: #ef4444; color: #fff; border: none; padding: 12px 28px; border-radius: 99px; font-weight: 800; font-size: 14.5px; cursor: pointer; box-shadow: 0 4px 16px rgba(239, 68, 68, 0.4);">
                        Quay Về Sảnh Chờ ➔
                    </button>
                </div>
            `;
            this.renderPodium();
        },

        _avatarListenersBound: false,

        setExamGuard(active) {
            const on = !!active;
            this.isExamLockActive = on;
            try {
                const otherExam = (global.ArenaDuelEngine && global.ArenaDuelEngine.isExamLockActive)
                    || (global.activePortalTab === 'exam')
                    || (global.localStorage && global.localStorage.getItem('loci_exam_in_progress') === 'true');
                const effective = on || !!otherExam;
                global._lociExamActive = effective;
                global.__LOCI_EXAM_ACTIVE = effective;
                if (typeof document !== 'undefined' && document.documentElement) {
                    if (effective) document.documentElement.setAttribute('data-loci-exam-active', 'true');
                    else document.documentElement.removeAttribute('data-loci-exam-active');
                }
                if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                    window.dispatchEvent(new CustomEvent(on ? 'loci:exam-started' : 'loci:exam-ended', { detail: { source: 'olympia' } }));
                }
            } catch (_) {}
        },

        async _dialogAlert(message, title, type = 'info') {
            if (typeof global.showCustomDialog === 'function') {
                return global.showCustomDialog({
                    type,
                    title: title || 'Thông Báo Cúp Loci',
                    message,
                    showCancel: false,
                    confirmText: 'Tiếp tục',
                    allowDuringExam: true
                });
            }
            return alert(message);
        },

        async _dialogPrompt(message, defaultValue = '', title = 'Trả Lời Câu Hỏi') {
            if (typeof global.showCustomDialog === 'function') {
                return global.showCustomDialog({
                    type: 'info',
                    title,
                    message,
                    input: true,
                    inputValue: defaultValue,
                    showCancel: true,
                    confirmText: 'Xác nhận',
                    cancelText: 'Hủy',
                    allowDuringExam: true
                });
            }
            return prompt(message, defaultValue);
        },

        _normalizeAssetPath(url) {
            if (!url || typeof url !== 'string') return '';
            const s = url.trim();
            if (!s) return '';
            if (s.startsWith('data:') || s.startsWith('http://') || s.startsWith('https://') || s.startsWith('blob:')) return s;
            let clean = s.replace(/^\.\//, '');
            const inApp = typeof window !== 'undefined' && window.location && window.location.pathname.indexOf('/app/') !== -1;
            if (inApp) {
                if (clean.startsWith('/app/')) clean = clean.slice(5);
                else if (clean.startsWith('app/')) clean = clean.slice(4);
                else if (clean.startsWith('/assets/')) clean = clean.slice(1);
                if (clean === 'assets/images/loci_avatar.jpg') {
                    clean = 'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp';
                }
            } else {
                if (clean.startsWith('../assets/')) clean = clean.slice(3);
                else if (clean.startsWith('/assets/')) clean = clean.slice(1);
                else if (clean.startsWith('app/assets/')) clean = clean.slice(4);
            }
            return clean;
        },

        _isAcceptableAvatar(url) {
            if (!url || typeof url !== 'string') return false;
            const s = url.trim();
            if (!s || s === 'none') return false;
            if (s.startsWith('data:image/') || s.startsWith('http://') || s.startsWith('https://') || s.startsWith('blob:')) return true;
            const clean = this._normalizeAssetPath(s).split('?')[0];
            if (!clean || clean === 'assets/images/loci_avatar.jpg' || clean.endsWith('/loci_avatar.jpg')) {
                return false;
            }
            if (global.LociAccountManager && typeof global.LociAccountManager.isValidAvatarFile === 'function') {
                return global.LociAccountManager.isValidAvatarFile(clean);
            }
            return clean.includes('/') && /\.(webp|png|jpe?g|gif|svg|avif)$/i.test(clean);
        },

        _getDomAvatarUrl() {
            try {
                if (typeof document === 'undefined') return null;
                for (const id of ['user-avatar', 'head-user-avatar', 'modal-user-avatar']) {
                    const el = document.getElementById(id);
                    if (!el) continue;
                    const bg = el.style && el.style.backgroundImage ? el.style.backgroundImage : '';
                    const m = bg.match(/^url\((['"]?)(.*?)\1\)$/i);
                    if (m && m[2] && this._isAcceptableAvatar(m[2])) {
                        return m[2];
                    }
                    const img = el.querySelector && el.querySelector('img');
                    if (img && img.getAttribute('src') && this._isAcceptableAvatar(img.getAttribute('src'))) {
                        return img.getAttribute('src');
                    }
                }
            } catch (_) {}
            return null;
        },

        _bindAvatarSyncListeners() {
            if (this._avatarListenersBound || typeof window === 'undefined') return;
            this._avatarListenersBound = true;
            const refresh = () => {
                if (this._isRefreshingAvatar) return;
                this._isRefreshingAvatar = true;
                try {
                    this.syncMyUser();
                    const modal = document.getElementById('olympia-modal-overlay');
                    if (modal && modal.classList.contains('open')) {
                        this.renderPodium();
                        const matchAv = document.getElementById('olympia-match-my-avatar');
                        if (matchAv) matchAv.src = this.players[0].avatar;
                        const matchName = document.getElementById('olympia-match-my-name');
                        if (matchName) matchName.textContent = this.players[0].name;
                    }
                } finally {
                    this._isRefreshingAvatar = false;
                }
            };
            window.addEventListener('loci:avatar:change', refresh);
            window.addEventListener('loci:auth:change', refresh);
            window.addEventListener('loci_user_updated', refresh);
            window.addEventListener('storage', (e) => {
                if (!e || !e.key || /^(loci_user_avatar_|loci_avatar_|loci_user_custom_avatar|loci_user_profile|loci_current_user|loci_local_user|loci_active_student_uid|loci_user_custom_name)/.test(e.key)) {
                    refresh();
                }
            });
        },

        init() {
            this.injectStyles();
            this.ensureModal();
            this._bindAvatarSyncListeners();
            this.syncMyUser();
        },

                // NHẢY NHANH ĐẾN VÒNG THI (HỖ TRỢ TEST & PHÍM TẮT Q1, Q2, Q3, Q4)
        jumpToRound(roundNum) {
            this.stopLobbyTheme();
            this.syncMyUser();
            this.setExamGuard(true);
            this.bindAntiCheatLock();
            this.clearTimer();
            if (this.currentRoundIndex === 0) {
                // Đảm bảo đối thủ đã nạp
                if (window.LociStudentBotEngine && typeof window.LociStudentBotEngine.getOlympiaOpponents === 'function') {
                    const opponents = window.LociStudentBotEngine.getOlympiaOpponents(3);
                    for (let i = 0; i < 3; i++) {
                        this.players[i + 1] = opponents[i];
                    }
                }
                if (OLYMPIA_DATA.obstacles && OLYMPIA_DATA.obstacles.length > 0) {
                    const randObs = OLYMPIA_DATA.obstacles[Math.floor(Math.random() * OLYMPIA_DATA.obstacles.length)];
                    this.state.obstacle = JSON.parse(JSON.stringify(randObs));
                }
            }

            if (roundNum === 1) {
                this.startRound1Warmup();
            } else if (roundNum === 2) {
                this.startRound2Obstacle();
            } else if (roundNum === 3) {
                this.startRound3Speedup();
            } else if (roundNum === 4) {
                this.startRound4Finish();
            }
        },

        bindTestShortcuts() {
            if (this._hasBoundShortcuts) return;
            this._hasBoundShortcuts = true;
            let keyBuf = '';
            let keyTimer = null;

            window.addEventListener('keydown', (e) => {
                const modal = document.getElementById('olympia-modal-overlay');
                if (!modal || !modal.classList.contains('open')) return;
                if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

                const k = e.key.toLowerCase();
                keyBuf += k;
                clearTimeout(keyTimer);
                keyTimer = setTimeout(() => { keyBuf = ''; }, 900);

                if (keyBuf.endsWith('q1')) { keyBuf = ''; this.jumpToRound(1); }
                else if (keyBuf.endsWith('q2')) { keyBuf = ''; this.jumpToRound(2); }
                else if (keyBuf.endsWith('q3')) { keyBuf = ''; this.jumpToRound(3); }
                else if (keyBuf.endsWith('q4')) { keyBuf = ''; this.jumpToRound(4); }
            });
        },

        open() {
            this.bindTestShortcuts();
            OlympiaAudio.init();
            this.init();
            this.active = true;
            this.syncMyUser();
            const modal = document.getElementById('olympia-modal-overlay');
            if (modal) {
                modal.classList.add('open');
                this.renderLobby();
            }
        },

        close() {
            this.stopLobbyTheme();
            this.clearTimer();
            this.setExamGuard(false);
            const modal = document.getElementById('olympia-modal-overlay');
            if (modal) modal.classList.remove('open');
            this.active = false;
        },

        syncMyUser() {
            try {
                const defaultFallback = 'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp';
                const randAv = (window.LociAccountManager && typeof window.LociAccountManager.getRandomAvatar === 'function')
                    ? window.LociAccountManager.getRandomAvatar()
                    : defaultFallback;
                const mgrU = window.LociAccountManager && (
                    (typeof window.LociAccountManager.getUser === 'function' && window.LociAccountManager.getUser()) ||
                    (typeof window.LociAccountManager.getCurrentUser === 'function' && window.LociAccountManager.getCurrentUser())
                );
                const fbU = (window.LociFirebase && window.LociFirebase.currentUser) || null;
                const safeParse = (k) => {
                    try {
                        const raw = localStorage.getItem(k);
                        return raw ? JSON.parse(raw) : null;
                    } catch (_) { return null; }
                };
                const profU = safeParse('loci_user_profile');
                const curU = safeParse('loci_current_user');
                const locU = safeParse('loci_local_user') || window._lociLocalUser || null;

                const activeUid = (fbU && fbU.uid)
                    || (locU && locU.uid)
                    || (mgrU && mgrU.uid)
                    || (curU && curU.uid)
                    || (profU && profU.uid)
                    || localStorage.getItem('loci_active_student_uid')
                    || '';

                const nameCandidates = [
                    localStorage.getItem('loci_user_custom_name'),
                    mgrU && (mgrU.displayName || mgrU.username),
                    fbU && fbU.displayName,
                    curU && (curU.displayName || curU.username),
                    profU && (profU.displayName || profU.nickname || profU.username || profU.name),
                    locU && (locU.displayName || locU.username || locU.name)
                ];
                let name = 'Bạn';
                for (const n of nameCandidates) {
                    if (n && typeof n === 'string' && n.trim()) {
                        name = n.trim();
                        break;
                    }
                }

                const domAvatar = this._getDomAvatarUrl();
                const avatarCandidates = [
                    domAvatar,
                    localStorage.getItem('loci_user_custom_avatar'),
                    activeUid ? localStorage.getItem('loci_user_avatar_' + activeUid) : null,
                    activeUid ? localStorage.getItem('loci_avatar_' + activeUid) : null,
                    mgrU && (mgrU.avatarUrl || mgrU.photoURL || mgrU.avatar),
                    fbU && fbU.photoURL,
                    curU && (curU.photoURL || curU.avatarUrl || curU.avatar),
                    profU && (profU.avatarUrl || profU.photoURL || profU.avatar),
                    locU && (locU.avatarUrl || locU.photoURL || locU.avatar)
                ];
                let avatar = '';
                for (const cand of avatarCandidates) {
                    if (this._isAcceptableAvatar(cand)) {
                        avatar = this._normalizeAssetPath(cand);
                        break;
                    }
                }
                if (!avatar) {
                    avatar = this._normalizeAssetPath(randAv || defaultFallback);
                }

                this.players[0].name = name;
                this.players[0].avatar = avatar;
            } catch (e) {}
        },

        injectStyles() {
            if (document.getElementById('olympia-loci-styles')) return;
            const style = document.createElement('style');
            style.id = 'olympia-loci-styles';
            style.textContent = `
                /* SÂN KHẤU OLYMPIA TRƯỜNG QUAY S9 ĐẲNG CẤP */
                .olympia-overlay {
                    position: fixed;
                    inset: 0;
                    z-index: 1000000;
                    background: radial-gradient(circle at 50% 20%, #0b1a30 0%, #060d18 60%, #02050a 100%);
                    backdrop-filter: blur(20px);
                    -webkit-backdrop-filter: blur(20px);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    padding: 12px;
                    opacity: 0;
                    visibility: hidden;
                    transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
                    font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
                    color: #ffffff;
                }
                .olympia-overlay.open {
                    opacity: 1;
                    visibility: visible;
                }
                .olympia-arena-box {
                    width: 100%;
                    max-width: 1060px;
                    max-height: 94vh;
                    background: linear-gradient(180deg, rgba(15, 23, 42, 0.95) 0%, rgba(10, 15, 29, 0.98) 100%);
                    border-radius: 28px;
                    border: 2px solid #38bdf8;
                    box-shadow: 0 0 50px rgba(56, 189, 248, 0.25), 0 25px 70px rgba(0, 0, 0, 0.8);
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    position: relative;
                }
                .olympia-topbar {
                    padding: 16px 24px;
                    background: linear-gradient(90deg, #0369a1 0%, #0284c7 50%, #0f766e 100%);
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    border-bottom: 2px solid rgba(255, 255, 255, 0.15);
                }
                .olympia-brand {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                }
                .olympia-logo-badge {
                    width: 38px;
                    height: 38px;
                    border-radius: 10px;
                    background: #fde047;
                    color: #854d0e;
                    display: grid;
                    place-items: center;
                    font-size: 20px;
                    box-shadow: 0 0 15px rgba(253, 224, 71, 0.6);
                }
                .olympia-title {
                    font-size: 20px;
                    font-weight: 800;
                    letter-spacing: -0.3px;
                    text-shadow: 0 2px 8px rgba(0,0,0,0.4);
                }

                /* HÀNG BỤC 4 THÍ SINH */
                .olympia-podium-row {
                    display: grid;
                    grid-template-columns: repeat(4, 1fr);
                    gap: 12px;
                    padding: 14px 20px;
                    background: rgba(15, 23, 42, 0.8);
                    border-bottom: 1.5px solid rgba(56, 189, 248, 0.2);
                }
                .player-podium-card {
                    background: rgba(30, 41, 59, 0.7);
                    border: 1.5px solid rgba(148, 163, 184, 0.25);
                    border-radius: 16px;
                    padding: 10px;
                    text-align: center;
                    position: relative;
                    transition: all 0.25s;
                }
                .player-podium-card.active-turn {
                    border-color: #facc15;
                    box-shadow: 0 0 20px rgba(250, 204, 21, 0.4);
                    background: rgba(250, 204, 21, 0.1);
                    transform: translateY(-2px);
                }
                .player-podium-card.is-me {
                    border-color: #38bdf8;
                }
                .podium-avatar-wrap {
                    width: 44px;
                    height: 44px;
                    border-radius: 50%;
                    margin: 0 auto 6px;
                    position: relative;
                    border: 2px solid #bae6fd;
                    overflow: hidden;
                }
                .podium-avatar-img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                }
                .podium-pname {
                    font-size: 13px;
                    font-weight: 800;
                    color: #f8fafc;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .podium-pschool {
                    font-size: 10px;
                    color: #94a3b8;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    margin-bottom: 4px;
                }
                .podium-pscore-box {
                    background: #020617;
                    border: 1.5px solid #0284c7;
                    border-radius: 8px;
                    padding: 3px 0;
                    font-size: 18px;
                    font-weight: 900;
                    color: #38bdf8;
                    letter-spacing: 0.5px;
                    font-family: monospace;
                    text-shadow: 0 0 10px rgba(56, 189, 248, 0.6);
                }
                .player-podium-card.active-turn .podium-pscore-box {
                    border-color: #facc15;
                    color: #fde047;
                    text-shadow: 0 0 12px rgba(250, 204, 21, 0.8);
                }

                /* MAIN ARENA STAGE BODY */
                .olympia-body {
                    padding: 22px 28px;
                    overflow-y: auto;
                    flex: 1;
                }

                /* ROUND SELECTOR & STAGE TABS */
                .olympia-round-track {
                    display: flex;
                    gap: 8px;
                    margin-bottom: 20px;
                    border-bottom: 1.5px solid rgba(255, 255, 255, 0.1);
                    padding-bottom: 10px;
                    overflow-x: auto;
                    white-space: nowrap;
                }
                .round-step-btn {
                    background: rgba(255, 255, 255, 0.06);
                    border: 1px solid rgba(255, 255, 255, 0.12);
                    padding: 7px 14px;
                    border-radius: 99px;
                    color: #94a3b8;
                    font-size: 12.5px;
                    font-weight: 700;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                }
                .round-step-btn.active {
                    background: #0284c7;
                    color: #ffffff;
                    border-color: #38bdf8;
                    box-shadow: 0 0 14px rgba(2, 132, 199, 0.5);
                }

                /* QUESTION CARD & COUNTDOWN */
                .olympia-q-card {
                    background: rgba(15, 23, 42, 0.75);
                    border: 1.5px solid rgba(56, 189, 248, 0.4);
                    border-radius: 20px;
                    padding: 24px;
                    margin-bottom: 20px;
                    box-shadow: 0 12px 30px rgba(0,0,0,0.3);
                }
                .olympia-timer-bar {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    margin-bottom: 16px;
                }
                .olympia-clock-badge {
                    display: inline-flex;
                    align-items: center;
                    gap: 8px;
                    background: #020617;
                    border: 2px solid #e11d48;
                    color: #fda4af;
                    padding: 6px 16px;
                    border-radius: 99px;
                    font-size: 20px;
                    font-weight: 900;
                    font-family: monospace;
                    box-shadow: 0 0 16px rgba(225, 29, 72, 0.5);
                }
                .olympia-q-text {
                    font-size: 18.5px;
                    font-weight: 700;
                    color: #ffffff;
                    line-height: 1.5;
                    margin-bottom: 20px;
                }
                .olympia-options-grid {
                    display: grid;
                    grid-template-columns: repeat(2, 1fr);
                    gap: 12px;
                }
                .olympia-opt-btn {
                    background: rgba(30, 41, 59, 0.85);
                    border: 1.5px solid rgba(148, 163, 184, 0.3);
                    border-radius: 14px;
                    padding: 14px 18px;
                    color: #f1f5f9;
                    font-size: 14.5px;
                    font-weight: 600;
                    text-align: left;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    transition: all 0.15s;
                }
                .olympia-opt-btn:hover:not(:disabled) {
                    border-color: #38bdf8;
                    background: rgba(2, 132, 199, 0.2);
                    transform: translateY(-2px);
                }
                .olympia-opt-btn.correct {
                    background: #065f46 !important;
                    border-color: #10b981 !important;
                    color: #ffffff !important;
                    box-shadow: 0 0 20px rgba(16, 185, 129, 0.4);
                }
                .olympia-opt-btn.wrong {
                    background: #7f1d1d !important;
                    border-color: #ef4444 !important;
                    color: #ffffff !important;
                }
                .olympia-opt-tag {
                    width: 28px;
                    height: 28px;
                    border-radius: 8px;
                    background: rgba(255, 255, 255, 0.1);
                    display: grid;
                    place-items: center;
                    font-size: 12px;
                    font-weight: 800;
                    color: #facc15;
                }

                /* CHƯỚNG NGẠI VẬT PIECES */
                .cnv-image-frame {
                    position: relative;
                    width: 100%;
                    max-width: 460px;
                    height: 260px;
                    border-radius: 18px;
                    overflow: hidden;
                    border: 2px solid #fde047;
                    margin: 0 auto 20px;
                    box-shadow: 0 10px 30px rgba(0,0,0,0.5);
                    background: #000;
                }
                .cnv-bg-img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                }
                .cnv-tile {
                    position: absolute;
                    background: #0f172a;
                    border: 1px solid rgba(253, 224, 71, 0.4);
                    display: grid;
                    place-items: center;
                    font-size: 26px;
                    font-weight: 900;
                    color: #fde047;
                    transition: opacity 0.5s ease;
                }
                .cnv-tile.revealed {
                    opacity: 0;
                    pointer-events: none;
                }
                .cnv-tile-1 { top: 0; left: 0; width: 50%; height: 50%; }
                .cnv-tile-2 { top: 0; right: 0; width: 50%; height: 50%; }
                .cnv-tile-3 { bottom: 0; left: 0; width: 50%; height: 50%; }
                .cnv-tile-4 { bottom: 0; right: 0; width: 50%; height: 50%; }

                /* CHUÔNG BẤM OLYMPIA */
                .olympia-buzzer-btn {
                    background: radial-gradient(circle, #ef4444 0%, #991b1b 100%);
                    color: #ffffff;
                    border: 3px solid #fecdd3;
                    border-radius: 99px;
                    padding: 14px 28px;
                    font-size: 16px;
                    font-weight: 900;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 10px;
                    box-shadow: 0 0 25px rgba(239, 68, 68, 0.6), inset 0 2px 4px rgba(255,255,255,0.4);
                    transition: all 0.2s;
                }
                .olympia-buzzer-btn:hover {
                    transform: scale(1.05);
                    box-shadow: 0 0 35px rgba(239, 68, 68, 0.85);
                }

                /* NGÔI SAO HY VỌNG */
                .hope-star-btn {
                    background: linear-gradient(135deg, #f59e0b, #d97706);
                    color: #fff;
                    border: 2px solid #fef08a;
                    border-radius: 99px;
                    padding: 10px 20px;
                    font-size: 14px;
                    font-weight: 800;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 8px;
                    box-shadow: 0 0 20px rgba(245, 158, 11, 0.5);
                    animation: starGlow 1.5s infinite alternate;
                }
                @keyframes starGlow {
                    from { box-shadow: 0 0 10px rgba(245, 158, 11, 0.4); }
                    to { box-shadow: 0 0 25px rgba(245, 158, 11, 0.9); }
                }

                /* RESPONSIVE MOBILE STYLES */
                @media (max-width: 768px) {
                    .olympia-arena-box {
                        border-radius: 20px;
                        max-height: 98vh;
                    }
                    .olympia-topbar {
                        padding: 12px 16px;
                    }
                    .olympia-podium-row {
                        grid-template-columns: repeat(4, 1fr);
                        padding: 8px;
                        gap: 6px;
                    }
                    .podium-avatar-wrap {
                        width: 34px;
                        height: 34px;
                    }
                    .podium-pname {
                        font-size: 11px;
                    }
                    .podium-pschool {
                        display: none;
                    }
                    .podium-pscore-box {
                        font-size: 14px;
                        padding: 2px 0;
                    }
                    .olympia-body {
                        padding: 14px 14px 24px 14px;
                    }
                    .olympia-q-text {
                        font-size: 15px;
                    }
                    .olympia-options-grid {
                        grid-template-columns: 1fr;
                        gap: 8px;
                    }
                    .olympia-opt-btn {
                        padding: 11px 14px;
                        font-size: 13.5px;
                    }
                    .cnv-image-frame {
                        height: 180px;
                    }
                }
            `;
            document.head.appendChild(style);
        },

        ensureModal() {
            if (document.getElementById('olympia-modal-overlay')) return;
            const overlay = document.createElement('div');
            overlay.id = 'olympia-modal-overlay';
            overlay.className = 'olympia-overlay';
            overlay.innerHTML = `
                <div class="olympia-arena-box" onclick="event.stopPropagation()">
                    <!-- TOPBAR SÂN KHẤU -->
                    <div class="olympia-topbar">
                        <div class="olympia-brand">
                            <div class="olympia-logo-badge">🌿</div>
                            <div>
                                <div class="olympia-title">CÚP LOCI</div>
                                <div style="font-size: 11px; color: #bae6fd; font-weight: 600;">Đấu Trường Lịch Sử 4 Thí Sinh · Chuẩn Format Olympia</div>
                            </div>
                        </div>
                        <button type="button" onclick="window.OlympiaLociEngine.close()"
                            style="background: rgba(255,255,255,0.15); border: none; width: 34px; height: 34px; border-radius: 50%; color: #fff; font-size: 16px; cursor: pointer; display: grid; place-items: center;">✕</button>
                    </div>

                    <!-- HÀNG BỤC 4 THÍ SINH CỐ ĐỊNH -->
                    <div class="olympia-podium-row" id="olympia-podium-slot">
                        <!-- Rendered by JS -->
                    </div>

                    <!-- THÂN SÂN KHẤU THI ĐẤU -->
                    <div class="olympia-body" id="olympia-main-stage">
                        <!-- Rendered by Stage state -->
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);
        },

        renderPodium() {
            const slot = document.getElementById('olympia-podium-slot');
            if (!slot) return;
            const fallbackAv = this._normalizeAssetPath('assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp');
            slot.innerHTML = this.players.map((p, idx) => `
                <div class="player-podium-card ${idx === this.state.finishTurnPlayerIdx && this.currentRoundIndex === 4 ? 'active-turn' : ''} ${p.isUser ? 'is-me' : ''}" id="podium-card-${p.id}">
                    <div class="podium-avatar-wrap">
                        <img src="${this._normalizeAssetPath(p.avatar) || fallbackAv}" alt="${p.name}" class="podium-avatar-img" onerror="this.onerror=null;this.src='${fallbackAv}'">
                    </div>
                    <div class="podium-pname" title="${p.name}">${p.isUser ? '⭐ ' : ''}${p.name}</div>
                    <div class="podium-pschool" title="Đồng Sử Loci">Đồng Sử Loci</div>
                    <div class="podium-pscore-box" id="podium-score-${p.id}">${p.score}</div>
                </div>
            `).join('');
        },

        // 1. PHÒNG CHỜ (LOBBY): CHỌN CHẾ ĐỘ THI ĐẤU 4 NGƯỜI
        renderLobby() {
        this.setExamGuard(false);
        this.syncMyUser();
        this.playLobbyTheme();
            this.currentRoundIndex = 0;
            this.players.forEach(p => p.score = 0);

            // Nạp 3 đối thủ thủ khoa từ pool 120 học sinh thật toàn quốc
            if (window.LociStudentBotEngine && typeof window.LociStudentBotEngine.getOlympiaOpponents === 'function') {
                const opponents = window.LociStudentBotEngine.getOlympiaOpponents(3);
                for (let i = 0; i < 3; i++) {
                    this.players[i + 1] = opponents[i];
                }
            }

            // Chọn ngẫu nhiên 1 bộ Chướng Ngại Vật phong phú
            if (OLYMPIA_DATA.obstacles && OLYMPIA_DATA.obstacles.length > 0) {
                const randObs = OLYMPIA_DATA.obstacles[Math.floor(Math.random() * OLYMPIA_DATA.obstacles.length)];
                this.state.obstacle = JSON.parse(JSON.stringify(randObs));
            }

            this.renderPodium();
            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;

            stage.innerHTML = `
                <div style="text-align: center; max-width: 700px; margin: 10px auto;">
                    <div style="font-size: 54px; margin-bottom: 12px; animation: starGlow 2s infinite alternate;">🏛️</div>
                    <h2 style="font-size: 26px; font-weight: 900; color: #fde047; margin: 0 0 8px 0; text-shadow: 0 0 20px rgba(253, 224, 71, 0.5);">
                        CHÀO MỪNG ĐẾN VỚI CÚP LOCI!
                    </h2>
                    <p style="font-size: 14.5px; color: #cbd5e1; line-height: 1.5; margin: 0 0 24px 0;">
                        Cuộc so tài trí tuệ đỉnh cao của 4 nhà leo núi chinh phục Cung Điện Ký Ức Lịch Sử qua 4 vòng thi đầy kịch tính: 
                        <b style="color:#38bdf8;">Làm Nóng</b> ➔ <b style="color:#34d399;">Giải Mã Ô Chữ</b> ➔ <b style="color:#f59e0b;">Siêu Tư Duy</b> ➔ <b style="color:#f43f5e;">Lấy Cúp Vàng Loci</b>!
                    </p>

                    <!-- THANH HƯỚNG DẪN TEST NHANH VÒNG THI (Q1 - Q4) -->
                    <div style="display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 24px; flex-wrap: wrap;">
                        <span style="font-size: 12px; color: #94a3b8; font-weight: 700;">Nhảy nhanh vòng test:</span>
                        <button type="button" onclick="window.OlympiaLociEngine.jumpToRound(1)" style="background: rgba(56, 189, 248, 0.15); border: 1px solid #38bdf8; color: #38bdf8; padding: 4px 12px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;">Q1: Làm Nóng</button>
                        <button type="button" onclick="window.OlympiaLociEngine.jumpToRound(2)" style="background: rgba(52, 211, 153, 0.15); border: 1px solid #34d399; color: #34d399; padding: 4px 12px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;">Q2: Giải Mã Ô Chữ</button>
                        <button type="button" onclick="window.OlympiaLociEngine.jumpToRound(3)" style="background: rgba(245, 158, 11, 0.15); border: 1px solid #f59e0b; color: #f59e0b; padding: 4px 12px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;">Q3: Siêu Tư Duy</button>
                        <button type="button" onclick="window.OlympiaLociEngine.jumpToRound(4)" style="background: rgba(244, 63, 94, 0.15); border: 1px solid #f43f5e; color: #f43f5e; padding: 4px 12px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;">Q4: Lấy Cúp</button>
                    </div>

                    <!-- NÚT BẮT ĐẦU GHÉP TRẬN -->
                    <button type="button" onclick="window.OlympiaLociEngine.startMatchmaking()"
                        style="background: linear-gradient(135deg, #0284c7, #0369a1); border: 2px solid #38bdf8; border-radius: 99px; padding: 14px 44px; font-size: 17px; font-weight: 900; color: #ffffff; cursor: pointer; box-shadow: 0 0 30px rgba(56, 189, 248, 0.5); letter-spacing: 0.5px; transition: all 0.2s;">
                        BƯỚC VÀO TRẬN ĐẤU (GHÉP TRẬN 4 NGƯỜI) ➔
                    </button>
                </div>
            `;
        },

        startMatchmaking() {
            this.stopLobbyTheme();
            this.syncMyUser();
            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;

            const fallbackAv = this._normalizeAssetPath('assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp');
            // Nạp 3 đối thủ ảo từ danh sách học sinh
            let opponents = [];
            if (window.LociStudentBotEngine && typeof window.LociStudentBotEngine.getOlympiaOpponents === 'function') {
                opponents = window.LociStudentBotEngine.getOlympiaOpponents(3);
            } else if (typeof window.getRandomBotStudents === 'function') {
                const randList = window.getRandomBotStudents(3);
                opponents = randList.map((b, i) => ({
                    id: b.id || ('bot_' + i),
                    name: 'Đồng Sử ' + b.name,
                    school: 'Đồng Sử Loci',
                    avatar: this._normalizeAssetPath(b.avatar) || fallbackAv,
                    score: 0,
                    isUser: false,
                    speed: 2.0,
                    accuracy: 0.75
                }));
            }
            if (!opponents || opponents.length < 3) {
                opponents = [
                    { id: 'bot_1', name: 'Đồng Sử Hoàng Huyền Trân', school: 'Đồng Sử Loci', avatar: 'assets/images/avatars/04-hai-ba-trung.webp', score: 0, isUser: false, speed: 2.2, accuracy: 0.8 },
                    { id: 'bot_2', name: 'Đồng Sử Đặng Thùy Dương', school: 'Đồng Sử Loci', avatar: 'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_4.webp', score: 0, isUser: false, speed: 2.5, accuracy: 0.75 },
                    { id: 'bot_3', name: 'Đồng Sử Lý Văn Đoàn', school: 'Đồng Sử Loci', avatar: 'assets/images/avatars/02-tap-4-avatar-cute_2.webp', score: 0, isUser: false, speed: 2.8, accuracy: 0.7 }
                ];
            }

            stage.innerHTML = `
                <div style="text-align: center; max-width: 650px; margin: 20px auto; padding: 24px; background: rgba(15, 23, 42, 0.7); border-radius: 20px; border: 1.5px solid rgba(56, 189, 248, 0.35); backdrop-filter: blur(16px);">
                    <div style="font-size: 42px; margin-bottom: 12px; animation: starGlow 1.5s infinite alternate;">📡</div>
                    <h3 style="font-size: 22px; font-weight: 900; color: #fde047; margin: 0 0 8px 0; text-shadow: 0 0 16px rgba(253, 224, 71, 0.4);">
                        Đang Tìm Kiếm 3 Đồng Sử Tranh Cúp Loci...
                    </h3>
                    <p style="font-size: 13.5px; color: #cbd5e1; margin: 0 0 24px 0;">Hệ thống đang quét phòng thi đấu trực tuyến trên toàn mạng lưới học sinh ôn thi Sử...</p>

                    <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px;">
                        <div style="background: rgba(2, 132, 199, 0.25); border: 2px solid #38bdf8; border-radius: 16px; padding: 14px 6px; text-align: center;">
                            <img id="olympia-match-my-avatar" src="${this._normalizeAssetPath(this.players[0].avatar) || fallbackAv}" style="width: 52px; height: 52px; border-radius: 50%; object-fit: cover; margin-bottom: 8px; border: 2px solid #38bdf8;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                            <div id="olympia-match-my-name" style="font-size: 13px; font-weight: 800; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${this.players[0].name}</div>
                            <div style="font-size: 11px; color: #38bdf8; font-weight: 700;">(Bạn - Sẵn sàng)</div>
                        </div>
                        <div id="match-slot-1" style="background: rgba(255, 255, 255, 0.05); border: 1.5px dashed rgba(255, 255, 255, 0.25); border-radius: 16px; padding: 14px 6px; text-align: center;">
                            <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(255,255,255,0.1); display: grid; place-items: center; margin: 0 auto 8px; font-size: 20px;">⏳</div>
                            <div style="font-size: 12px; color: #94a3b8;">Đang tìm...</div>
                        </div>
                        <div id="match-slot-2" style="background: rgba(255, 255, 255, 0.05); border: 1.5px dashed rgba(255, 255, 255, 0.25); border-radius: 16px; padding: 14px 6px; text-align: center;">
                            <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(255,255,255,0.1); display: grid; place-items: center; margin: 0 auto 8px; font-size: 20px;">⏳</div>
                            <div style="font-size: 12px; color: #94a3b8;">Đang tìm...</div>
                        </div>
                        <div id="match-slot-3" style="background: rgba(255, 255, 255, 0.05); border: 1.5px dashed rgba(255, 255, 255, 0.25); border-radius: 16px; padding: 14px 6px; text-align: center;">
                            <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(255,255,255,0.1); display: grid; place-items: center; margin: 0 auto 8px; font-size: 20px;">⏳</div>
                            <div style="font-size: 12px; color: #94a3b8;">Đang tìm...</div>
                        </div>
                    </div>

                    <div id="match-status-msg" style="font-size: 14px; font-weight: 700; color: #38bdf8; margin-bottom: 18px;">
                        ⏳ Đang tìm kiếm đối thủ xứng tầm trong mạng lưới...
                    </div>

                    <button type="button" onclick="window.OlympiaLociEngine.renderLobby()"
                        style="background: transparent; border: 1.5px solid rgba(255,255,255,0.3); color: #cbd5e1; border-radius: 99px; padding: 8px 24px; font-size: 13px; font-weight: 700; cursor: pointer;">
                        Hủy ghép trận
                    </button>
                </div>
            `;

            setTimeout(() => {
                const s1 = document.getElementById('match-slot-1');
                if (s1 && opponents[0]) {
                    this.players[1] = opponents[0];
                    s1.style.borderColor = '#10b981';
                    s1.style.background = 'rgba(16, 185, 129, 0.15)';
                    s1.innerHTML = `
                        <img src="${this._normalizeAssetPath(opponents[0].avatar) || fallbackAv}" style="width: 52px; height: 52px; border-radius: 50%; object-fit: cover; margin-bottom: 8px; border: 2px solid #10b981;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                        <div style="font-size: 13px; font-weight: 800; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${opponents[0].name}</div>
                        <div style="font-size: 11px; color: #10b981; font-weight: 700;">✓ Đã vào phòng</div>
                    `;
                    this.renderPodium();
                }
            }, 800);

            setTimeout(() => {
                const s2 = document.getElementById('match-slot-2');
                if (s2 && opponents[1]) {
                    this.players[2] = opponents[1];
                    s2.style.borderColor = '#10b981';
                    s2.style.background = 'rgba(16, 185, 129, 0.15)';
                    s2.innerHTML = `
                        <img src="${this._normalizeAssetPath(opponents[1].avatar) || fallbackAv}" style="width: 52px; height: 52px; border-radius: 50%; object-fit: cover; margin-bottom: 8px; border: 2px solid #10b981;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                        <div style="font-size: 13px; font-weight: 800; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${opponents[1].name}</div>
                        <div style="font-size: 11px; color: #10b981; font-weight: 700;">✓ Đã vào phòng</div>
                    `;
                    this.renderPodium();
                }
            }, 1600);

            setTimeout(() => {
                const s3 = document.getElementById('match-slot-3');
                const msg = document.getElementById('match-status-msg');
                if (s3 && opponents[2]) {
                    this.players[3] = opponents[2];
                    s3.style.borderColor = '#10b981';
                    s3.style.background = 'rgba(16, 185, 129, 0.15)';
                    s3.innerHTML = `
                        <img src="${this._normalizeAssetPath(opponents[2].avatar) || fallbackAv}" style="width: 52px; height: 52px; border-radius: 50%; object-fit: cover; margin-bottom: 8px; border: 2px solid #10b981;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                        <div style="font-size: 13px; font-weight: 800; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${opponents[2].name}</div>
                        <div style="font-size: 11px; color: #10b981; font-weight: 700;">✓ Đã vào phòng</div>
                    `;
                    this.renderPodium();
                    if (msg) msg.innerHTML = '🎉 <b style="color:#10b981;">ĐÃ ĐỦ 4 ĐỒNG SỬ! VÀO VÒNG 1: LÀM NÓNG SAU 1.5 GIÂY...</b>';
                    setTimeout(() => {
                        this.startRound1Warmup();
                    }, 1500);
                }
            }, 2400);
        },

        async setMode(isParty) {
            this.partyMode = isParty;
            const bAi = document.getElementById('mode-opt-ai');
            const bParty = document.getElementById('mode-opt-party');
            if (bAi && bParty) {
                bAi.style.borderColor = isParty ? 'rgba(148, 163, 184, 0.3)' : '#38bdf8';
                bParty.style.borderColor = isParty ? '#38bdf8' : 'rgba(148, 163, 184, 0.3)';
            }
            if (isParty) {
                const n1 = (await this._dialogPrompt('Nhập tên Đồng Sử 1 (Bạn):', this.players[0].name, 'Thiết Lập Tên')) || this.players[0].name;
                const n2 = (await this._dialogPrompt('Nhập tên Đồng Sử 2:', this.players[1].name, 'Thiết Lập Tên')) || this.players[1].name;
                const n3 = (await this._dialogPrompt('Nhập tên Đồng Sử 3:', this.players[2].name, 'Thiết Lập Tên')) || this.players[2].name;
                const n4 = (await this._dialogPrompt('Nhập tên Đồng Sử 4:', this.players[3].name, 'Thiết Lập Tên')) || this.players[3].name;
                this.players[0].name = n1;
                this.players[1].name = n2;
                this.players[2].name = n3;
                this.players[3].name = n4;
                this.renderPodium();
            }
        },

        // =========================================================================
        // VÒNG 1: LÀM NÓNG (60 GIÂY - CÂU HỎI NHANH DỒN DẬP)
        // =========================================================================
        startRound1Warmup() {
            this.stopLobbyTheme();
            this.setExamGuard(true);
            this.bindAntiCheatLock();
            if (typeof showToast === 'function') {
                showToast('🔒 Phòng thi đã được khóa màn hình! Không thoát tab cho đến khi kết thúc.', 'warning', 4500);
            }
            this.currentRoundIndex = 1;
            this.state.warmupQuestionIdx = 0;
            this.state.warmupAnswered = 0;
            this.state.warmupCorrect = 0;
            this.roundSeconds = 60;
            OlympiaAudio.bell();
            this.renderRound1();

            // Đếm ngược 60s
            this.clearTimer();
            this.timerInterval = setInterval(() => {
                this.roundSeconds--;
                if (this.roundSeconds <= 10 && this.roundSeconds > 0) OlympiaAudio.tick();
                const clock = document.getElementById('warmup-clock');
                if (clock) clock.textContent = this.roundSeconds + 's';
                if (this.roundSeconds <= 0) {
                    this.clearTimer();
                    OlympiaAudio.buzzer();
                    this.finishRound1();
                }
            }, 1000);
        },

        renderRound1() {
            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;
            const q = OLYMPIA_DATA.warmup[this.state.warmupQuestionIdx % OLYMPIA_DATA.warmup.length];

            stage.innerHTML = `
                <div class="olympia-round-track">
                    <span class="round-step-btn active" onclick="window.OlympiaLociEngine.jumpToRound(1)" style="cursor:pointer;" title="Phím tắt: Q1">VÒNG 1: LÀM NÓNG (Q1)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(2)" style="cursor:pointer;" title="Phím tắt: Q2">VÒNG 2: GIẢI MÃ Ô CHỮ (Q2)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(3)" style="cursor:pointer;" title="Phím tắt: Q3">VÒNG 3: SIÊU TƯ DUY (Q3)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(4)" style="cursor:pointer;" title="Phím tắt: Q4">VÒNG 4: LẤY CÚP (Q4)</span>
                </div>

                <div class="olympia-q-card">
                    <div class="olympia-timer-bar">
                        <div style="font-size: 13.5px; font-weight: 800; color: #38bdf8;">
                            LƯỢT LÀM NÓNG CỦA BẠN (CÂU ${this.state.warmupQuestionIdx + 1}) · +10 ĐIỂM/CÂU ĐÚNG
                        </div>
                        <div class="olympia-clock-badge" id="warmup-clock">${this.roundSeconds}s</div>
                    </div>

                    <div class="olympia-q-text">${q.q}</div>

                    <div class="olympia-options-grid">
                        ${(() => {
                            if (!q.shuffledOpts || q._shuffleKey !== ('w_' + this.state.warmupQuestionIdx)) {
                                q._shuffleKey = 'w_' + this.state.warmupQuestionIdx;
                                q.shuffledOpts = [...q.opts].sort(() => Math.random() - 0.5);
                            }
                            return q.shuffledOpts.map((opt, i) => `
                                <button type="button" class="olympia-opt-btn" onclick="window.OlympiaLociEngine.answerRound1('${this.escapeHtml(opt)}', '${this.escapeHtml(q.a)}', this)">
                                    <span class="olympia-opt-tag">${String.fromCharCode(65 + i)}</span>
                                    <span>${opt}</span>
                                </button>
                            `).join('');
                        })()}
                    </div>
                </div>
            `;
        },

        answerRound1(chosen, correct, btn) {
            const isCorrect = chosen === correct;
            if (isCorrect) {
                OlympiaAudio.correct();
                btn.classList.add('correct');
                this.players[0].score += 10;
                this.state.warmupCorrect++;
            } else {
                OlympiaAudio.wrong();
                btn.classList.add('wrong');
            }
            this.state.warmupAnswered++;
            this.renderPodium();

            setTimeout(() => {
                this.state.warmupQuestionIdx++;
                this.renderRound1();
            }, 350);
        },

        finishRound1() {
            // Giả lập điểm số 3 đối thủ trường chuyên
            if (!this.partyMode) {
                this.players[1].score = Math.floor(Math.random() * 3 + 3) * 10; // 30-50đ
                this.players[2].score = Math.floor(Math.random() * 3 + 4) * 10; // 40-60đ
                this.players[3].score = Math.floor(Math.random() * 3 + 3) * 10; // 30-50đ
            }
            this.renderPodium();

            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;
            stage.innerHTML = `
                <div style="text-align: center; padding: 20px 0;">
                    <div style="font-size: 48px; margin-bottom: 8px;">🔔 HẾT THỜI GIAN LÀM NÓNG!</div>
                    <h3 style="font-size: 22px; font-weight: 800; color: #fde047; margin: 0 0 10px;">KẾT THÚC VÒNG 1: LÀM NÓNG</h3>
                    <p style="font-size: 15px; color: #cbd5e1; margin: 0 0 24px;">Bạn đã trả lời đúng <b>${this.state.warmupCorrect}</b> câu và đạt <b>${this.players[0].score} điểm</b>!</p>

                    <div style="background: rgba(30, 41, 59, 0.7); border: 1.5px solid #38bdf8; border-radius: 18px; padding: 16px; max-width: 480px; margin: 0 auto 24px; text-align: left;">
                        <div style="font-size: 12px; font-weight: 800; color: #38bdf8; text-transform: uppercase; margin-bottom: 8px;">Bảng Điểm Sau Vòng 1:</div>
                        ${this.players.map(p => `
                            <div style="display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 14px;">
                                <span>${p.name} (${p.school}):</span>
                                <b style="color: #fde047;">${p.score} điểm</b>
                            </div>
                        `).join('')}
                    </div>

                    <button type="button" onclick="window.OlympiaLociEngine.startRound2Obstacle()"
                        style="background: linear-gradient(135deg, #10b981, #059669); border: none; border-radius: 99px; padding: 14px 40px; font-size: 16px; font-weight: 800; color: #fff; cursor: pointer; box-shadow: 0 0 24px rgba(16, 185, 129, 0.5);">
                        TIẾP TỤC VÀO VÒNG 2: GIẢI MÃ Ô CHỮ ➔
                    </button>
                </div>
            `;
        },

        // =========================================================================
        // VÒNG 2: GIẢI MÃ Ô CHỮ (4 HÀNG NGANG + BẤM CHUÔNG ĐOÁN TỪ KHÓA)
        // =========================================================================
        startRound2Obstacle() {
            this.currentRoundIndex = 2;
            this.state.obstacle = OLYMPIA_DATA.obstacles[Math.floor(Math.random() * OLYMPIA_DATA.obstacles.length)];
            this.state.obstacleRowsSolved = [];
            this.state.obstacleBuzzerLocked = false;
            OlympiaAudio.bell();
            this.renderRound2();
        },

        renderRound2() {
            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;
            const obs = this.state.obstacle;

            stage.innerHTML = `
                <div class="olympia-round-track">
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(1)" style="cursor:pointer;" title="Phím tắt: Q1">VÒNG 1: LÀM NÓNG (Q1)</span>
                    <span class="round-step-btn active" onclick="window.OlympiaLociEngine.jumpToRound(2)" style="cursor:pointer;" title="Phím tắt: Q2">VÒNG 2: GIẢI MÃ Ô CHỮ (Q2)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(3)" style="cursor:pointer;" title="Phím tắt: Q3">VÒNG 3: SIÊU TƯ DUY (Q3)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(4)" style="cursor:pointer;" title="Phím tắt: Q4">VÒNG 4: LẤY CÚP (Q4)</span>
                </div>

                <div style="display: grid; grid-template-columns: 1fr 1.15fr; gap: 24px; align-items: start;">
                    <!-- Cột Trái: Bức tranh Chướng ngại vật & Chuông bấm -->
                    <div style="text-align: center;">
                        <div class="cnv-image-frame">
                            <img src="${obs.hintImg}" alt="Chướng ngại vật" class="cnv-bg-img" onerror="this.src='assets/images/loci_avatar.jpg'">
                            <div class="cnv-tile cnv-tile-1 ${this.state.obstacleRowsSolved.includes(1) ? 'revealed' : ''}">1</div>
                            <div class="cnv-tile cnv-tile-2 ${this.state.obstacleRowsSolved.includes(2) ? 'revealed' : ''}">2</div>
                            <div class="cnv-tile cnv-tile-3 ${this.state.obstacleRowsSolved.includes(3) ? 'revealed' : ''}">3</div>
                            <div class="cnv-tile cnv-tile-4 ${this.state.obstacleRowsSolved.includes(4) ? 'revealed' : ''}">4</div>
                        </div>

                        <div style="background: rgba(30,41,59,0.7); border: 1.5px solid rgba(253,224,71,0.4); border-radius: 14px; padding: 10px 14px; margin-bottom: 16px;">
                            <span style="font-size: 11px; font-weight: 800; color: #fde047; text-transform: uppercase;">TỪ KHÓA BÍ MẬT GỒM:</span>
                            <div style="font-size: 16px; font-weight: 900; color: #fff; letter-spacing: 2px;">${obs.charCount}</div>
                        </div>

                        <!-- CHUÔNG BẤM GIÀNH QUYỀN ĐOÁN CNV -->
                        <button type="button" class="olympia-buzzer-btn" onclick="window.OlympiaLociEngine.promptGuessCNV()" ${this.state.obstacleBuzzerLocked ? 'disabled style="opacity:0.5; filter:grayscale(1);"' : ''}>
                            <span style="font-size: 20px;">🔔</span>
                            <span>BẤM CHUÔNG ĐOÁN CHƯỚNG NGẠI VẬT</span>
                        </button>
                    </div>

                    <!-- Cột Phải: 4 Hàng Ngang -->
                    <div>
                        <h4 style="font-size: 16px; font-weight: 800; color: #38bdf8; margin: 0 0 12px 0;">CHỌN HÀNG NGANG ĐỂ GIẢI MÃ (+10đ/câu):</h4>
                        <div style="display: flex; flex-direction: column; gap: 10px;">
                            ${obs.rows.map(row => {
                                const solved = this.state.obstacleRowsSolved.includes(row.id);
                                return `
                                    <div style="background: rgba(30, 41, 59, 0.85); border: 1.5px solid ${solved ? '#10b981' : 'rgba(148, 163, 184, 0.3)'}; border-radius: 14px; padding: 12px 16px;">
                                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                                            <b style="color: ${solved ? '#34d399' : '#fde047'}; font-size: 13.5px;">HÀNG NGANG ${row.id}</b>
                                            <span style="font-size: 11.5px; font-weight: 700; color: ${solved ? '#10b981' : '#94a3b8'};">
                                                ${solved ? '✓ ĐÃ MỞ: ' + row.answer : 'Chưa mở'}
                                            </span>
                                        </div>
                                        <p style="font-size: 13px; color: #e2e8f0; margin: 0 0 8px 0;">${row.q}</p>
                                        ${!solved ? `
                                            <button type="button" onclick="window.OlympiaLociEngine.solveRow(${row.id})"
                                                style="background: #0284c7; color: #fff; border: none; padding: 6px 14px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer;">
                                                Trả lời hàng ngang này ➔
                                            </button>
                                        ` : ''}
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                </div>
            `;
        },

        async solveRow(rowId) {
            const obs = this.state.obstacle;
            const row = obs.rows.find(r => r.id === rowId);
            if (!row) return;

            const ans = await this._dialogPrompt(`${row.q}\n(${row.clue})\nNhập câu trả lời của bạn:`, '', `Giải Mã Hàng Ngang ${rowId}`);
            if (!ans || typeof ans !== 'string') return;

            const cleanAns = ans.trim().toUpperCase();
            const correctAns = row.answer.toUpperCase();

            if (cleanAns === correctAns || cleanAns.replace(/[- ]/g, '') === correctAns.replace(/[- ]/g, '')) {
                OlympiaAudio.correct();
                await this._dialogAlert(`CHÍNH XÁC! Bạn nhận được +10 điểm và mở miếng ghép số ${rowId}!`, 'Chính Xác', 'success');
                this.players[0].score += 10;
                this.state.obstacleRowsSolved.push(rowId);
            } else {
                OlympiaAudio.wrong();
                await this._dialogAlert(`Chưa chính xác! Đáp án đúng là: ${row.answer}. Miếng ghép số ${rowId} được hé mở.`, 'Chưa Chính Xác', 'warning');
                this.state.obstacleRowsSolved.push(rowId);
            }
            this.renderPodium();
            this.renderRound2();

            // AI Đồng Sử có thể bấm chuông sau khi 2-3 hàng ngang đã mở
            if (!this.partyMode && this.state.obstacleRowsSolved.length >= 2 && Math.random() < 0.45) {
                setTimeout(async () => {
                    const aiIdx = Math.floor(Math.random() * 3 + 1);
                    OlympiaAudio.bell();
                    await this._dialogAlert(`🔔 THÍ SINH ${this.players[aiIdx].name} (${this.players[aiIdx].school}) ĐÃ BẤM CHUÔNG XIN TRẢ LỜI CHƯỚNG NGẠI VẬT!`, 'Tín Hiệu Chuông', 'info');
                    await this._dialogAlert(`Đồng Sử ${this.players[aiIdx].name} đưa ra đáp án: "${obs.keyword}" và CHÍNH XÁC TUYỆT ĐỐI!`, 'Kết Quả Chướng Ngại Vật', 'info');
                    this.players[aiIdx].score += 60;
                    this.finishRound2(this.players[aiIdx].name);
                }, 800);
            }
        },

        async promptGuessCNV() {
            OlympiaAudio.bell();
            const obs = this.state.obstacle;
            const ans = await this._dialogPrompt(`BẠN ĐÃ BẤM CHUÔNG! Hãy nhập từ khóa Chướng ngại vật (${obs.charCount}):`, '', 'Giải Mã Chướng Ngại Vật');
            if (!ans || typeof ans !== 'string') return;

            const cleanAns = ans.trim().toUpperCase().replace(/[- ]/g, '');
            const correctAns = obs.keyword.toUpperCase().replace(/[- ]/g, '');

            if (cleanAns === correctAns) {
                OlympiaAudio.fanfare();
                const bonus = 80 - (this.state.obstacleRowsSolved.length * 15);
                await this._dialogAlert(`XUẤT SẮC! BẠN ĐÃ GIẢI ĐƯỢC CHƯỚNG NGẠI VẬT: "${obs.keyword}"!\nBạn nhận được +${bonus} điểm!`, 'Giải Mã Thành Công', 'success');
                this.players[0].score += bonus;
                this.finishRound2(this.players[0].name);
            } else {
                OlympiaAudio.buzzer();
                await this._dialogAlert(`RẤT TIẾC! Câu trả lời "${ans}" chưa chính xác. Bạn bị khóa chuông trong phần thi Vượt chướng ngại vật!`, 'Khóa Chuông', 'error');
                this.state.obstacleBuzzerLocked = true;
                this.renderRound2();
            }
        },

        finishRound2(winnerName) {
            this.renderPodium();
            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;
            const obs = this.state.obstacle;
            const fallbackAv = this._normalizeAssetPath('assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp');

            stage.innerHTML = `
                <div style="text-align: center; padding: 20px 0;">
                    <div style="font-size: 48px; margin-bottom: 8px;">🏆 CHƯỚNG NGẠI VẬT ĐÃ ĐƯỢC GIẢI MÃ!</div>
                    <h3 style="font-size: 24px; font-weight: 800; color: #fde047; margin: 0 0 6px;">TỪ KHÓA: ${obs.keyword}</h3>
                    <p style="font-size: 14px; color: #94a3b8; margin: 0 0 20px;">${obs.imageCaption}</p>

                    <div style="max-width: 440px; margin: 0 auto 24px; border-radius: 18px; overflow: hidden; border: 2px solid #10b981; box-shadow: 0 10px 30px rgba(0,0,0,0.5);">
                        <img src="${this._normalizeAssetPath(obs.hintImg)}" alt="${obs.keyword}" style="width: 100%; display: block;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                    </div>

                    <button type="button" onclick="window.OlympiaLociEngine.startRound3Speedup()"
                        style="background: linear-gradient(135deg, #f59e0b, #d97706); border: none; border-radius: 99px; padding: 14px 44px; font-size: 16px; font-weight: 800; color: #fff; cursor: pointer; box-shadow: 0 0 24px rgba(245, 158, 11, 0.5);">
                        BƯỚC VÀO VÒNG 3: SIÊU TƯ DUY ➔
                    </button>
                </div>
            `;
        },

        // =========================================================================
        // VÒNG 3: SIÊU TƯ DUY (4 CÂU HỎI THỜI GIAN 10s - 20s - 30s - 40s)
        // =========================================================================
        startRound3Speedup() {
            this.currentRoundIndex = 3;
            this.state.speedupQuestionIdx = 0;
            OlympiaAudio.bell();
            this.renderRound3();
        },

        renderRound3() {
            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;
            const q = OLYMPIA_DATA.speedup[this.state.speedupQuestionIdx];

            this.roundSeconds = q.time;
            this.clearTimer();
            this.timerInterval = setInterval(() => {
                this.roundSeconds--;
                const clock = document.getElementById('speedup-clock');
                if (clock) clock.textContent = this.roundSeconds + 's';
                if (this.roundSeconds <= 0) {
                    this.clearTimer();
                    OlympiaAudio.buzzer();
                    this.resolveSpeedupQuestion(null, 99);
                }
            }, 1000);

            stage.innerHTML = `
                <div class="olympia-round-track">
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(1)" style="cursor:pointer;" title="Phím tắt: Q1">VÒNG 1: LÀM NÓNG (Q1)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(2)" style="cursor:pointer;" title="Phím tắt: Q2">VÒNG 2: GIẢI MÃ Ô CHỮ (Q2)</span>
                    <span class="round-step-btn active" onclick="window.OlympiaLociEngine.jumpToRound(3)" style="cursor:pointer;" title="Phím tắt: Q3">VÒNG 3: SIÊU TƯ DUY (Q3 - ${this.state.speedupQuestionIdx + 1}/4)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(4)" style="cursor:pointer;" title="Phím tắt: Q4">VÒNG 4: LẤY CÚP (Q4)</span>
                </div>

                <div class="olympia-q-card">
                    <div class="olympia-timer-bar">
                        <div style="font-size: 13.5px; font-weight: 800; color: #f59e0b;">
                            CÂU HỎI TĂNG TỐC SỐ ${this.state.speedupQuestionIdx + 1} · THỜI GIAN ${q.time}S · ĐIỂM THƯỞNG: 40 - 30 - 20 - 10
                        </div>
                        <div class="olympia-clock-badge" id="speedup-clock" style="border-color: #f59e0b; color: #fde047;">${this.roundSeconds}s</div>
                    </div>

                    <div class="olympia-q-text">${q.q}</div>

                    <div class="olympia-options-grid">
                        ${(() => {
                            if (!q.shuffledOpts || q._shuffleKey !== ('s_' + this.state.speedupQuestionIdx)) {
                                q._shuffleKey = 's_' + this.state.speedupQuestionIdx;
                                q.shuffledOpts = [...q.opts].sort(() => Math.random() - 0.5);
                            }
                            return q.shuffledOpts.map((opt, i) => `
                                <button type="button" class="olympia-opt-btn" onclick="window.OlympiaLociEngine.selectSpeedupAnswer('${this.escapeHtml(opt)}')">
                                    <span class="olympia-opt-tag">${String.fromCharCode(65 + i)}</span>
                                    <span>${opt}</span>
                                </button>
                            `).join('');
                        })()}
                    </div>
                </div>
            `;
        },

        selectSpeedupAnswer(chosen) {
            this.clearTimer();
            const q = OLYMPIA_DATA.speedup[this.state.speedupQuestionIdx];
            const timeUsed = (q.time - this.roundSeconds) + (Math.random() * 0.8);
            this.resolveSpeedupQuestion(chosen, timeUsed);
        },

        resolveSpeedupQuestion(chosen, timeUsed) {
            const q = OLYMPIA_DATA.speedup[this.state.speedupQuestionIdx];
            const isUserCorrect = chosen === q.correct;

            // Giả lập thời gian và độ chính xác của 3 Đồng Sử AI
            const results = [
                { player: this.players[0], correct: isUserCorrect, time: isUserCorrect ? timeUsed : 99 }
            ];
            for (let i = 1; i <= 3; i++) {
                const aiCorrect = Math.random() < 0.75;
                const aiTime = aiCorrect ? (Math.random() * (q.time - 2) + 1.8) : 99;
                results.push({ player: this.players[i], correct: aiCorrect, time: aiTime });
            }

            // Sắp xếp các Đồng Sử trả lời đúng theo thời gian
            const correctOrder = results.filter(r => r.correct).sort((a, b) => a.time - b.time);
            const scoreTiers = [40, 30, 20, 10];
            correctOrder.forEach((r, idx) => {
                const pts = scoreTiers[idx] || 10;
                r.pointsAdded = pts;
                r.player.score += pts;
            });

            this.renderPodium();
            if (isUserCorrect) OlympiaAudio.correct(); else OlympiaAudio.wrong();

            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;

            stage.innerHTML = `
                <div class="olympia-q-card" style="text-align: center;">
                    <div style="font-size: 36px; margin-bottom: 6px;">${isUserCorrect ? '🎯 CHÍNH XÁC!' : '❌ CHƯA CHÍNH XÁC!'}</div>
                    <div style="font-size: 16px; color: #fde047; font-weight: 800; margin-bottom: 12px;">Đáp án đúng: ${q.correct}</div>
                    <p style="font-size: 13.5px; color: #cbd5e1; margin-bottom: 20px;">${q.explain}</p>

                    <div style="background: rgba(15, 23, 42, 0.8); border: 1.5px solid rgba(56,189,248,0.3); border-radius: 16px; padding: 14px; max-width: 500px; margin: 0 auto 20px; text-align: left;">
                        <div style="font-size: 12px; font-weight: 800; color: #38bdf8; text-transform: uppercase; margin-bottom: 8px;">KẾT QUẢ TĂNG TỐC CÂU ${this.state.speedupQuestionIdx + 1}:</div>
                        ${results.map(r => `
                            <div style="display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 13.5px;">
                                <span>${r.player.name}:</span>
                                <b>${r.correct ? `<span style="color:#10b981;">✓ ${r.time.toFixed(2)}s (+${r.pointsAdded}đ)</span>` : '<span style="color:#ef4444;">Sai (0đ)</span>'}</b>
                            </div>
                        `).join('')}
                    </div>

                    ${this.state.speedupQuestionIdx < 3 ? `
                        <button type="button" onclick="window.OlympiaLociEngine.nextSpeedupQuestion()"
                            style="background: #0284c7; color: #fff; border: none; padding: 12px 32px; border-radius: 99px; font-weight: 800; font-size: 15px; cursor: pointer;">
                            Sang câu Tăng tốc tiếp theo (${this.state.speedupQuestionIdx + 2}/4) ➔
                        </button>
                    ` : `
                        <button type="button" onclick="window.OlympiaLociEngine.startRound4Finish()"
                            style="background: linear-gradient(135deg, #e11d48, #be123c); color: #fff; border: none; padding: 14px 40px; border-radius: 99px; font-weight: 900; font-size: 16px; cursor: pointer; box-shadow: 0 0 25px rgba(225, 29, 72, 0.6);">
                            BƯỚC VÀO VÒNG 4: LẤY CÚP QUYẾT ĐỊNH ➔
                        </button>
                    `}
                </div>
            `;
        },

        nextSpeedupQuestion() {
            this.state.speedupQuestionIdx++;
            this.renderRound3();
        },

        // =========================================================================
        // VÒNG 4: LẤY CÚP (GÓI 20-30đ + NGÔI SAO HY VỌNG + BẤM CHUÔNG CƯỚP ĐIỂM)
        // =========================================================================
        startRound4Finish() {
            this.currentRoundIndex = 4;
            this.state.finishTurnPlayerIdx = 0; // Bắt đầu lượt của bạn
            this.state.finishQuestionIdx = 0;
            this.state.hopeStarActive = false;
            OlympiaAudio.bell();
            this.renderRound4();
        },

        renderRound4() {
            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;
            this.renderPodium();

            const p = this.players[this.state.finishTurnPlayerIdx];
            const q = OLYMPIA_DATA.finish[this.state.finishQuestionIdx % OLYMPIA_DATA.finish.length];

            stage.innerHTML = `
                <div class="olympia-round-track">
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(1)" style="cursor:pointer;" title="Phím tắt: Q1">VÒNG 1: LÀM NÓNG (Q1)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(2)" style="cursor:pointer;" title="Phím tắt: Q2">VÒNG 2: GIẢI MÃ Ô CHỮ (Q2)</span>
                    <span class="round-step-btn" onclick="window.OlympiaLociEngine.jumpToRound(3)" style="cursor:pointer;" title="Phím tắt: Q3">VÒNG 3: SIÊU TƯ DUY (Q3)</span>
                    <span class="round-step-btn active" onclick="window.OlympiaLociEngine.jumpToRound(4)" style="cursor:pointer;" title="Phím tắt: Q4">VÒNG 4: LẤY CÚP (Q4 - ${p.name})</span>
                </div>

                <div class="olympia-q-card">
                    <div class="olympia-timer-bar">
                        <div style="font-size: 13.5px; font-weight: 800; color: #f43f5e;">
                            LƯỢT VỀ ĐÍCH: <b>${p.name.toUpperCase()}</b> · CÂU HỎI ${q.points} ĐIỂM
                        </div>
                        ${!p.hopeStarUsed && p.isUser ? `
                            <button type="button" class="hope-star-btn" onclick="window.OlympiaLociEngine.toggleHopeStar(this)" id="btn-hope-star">
                                <span>⭐</span>
                                <span>ĐẶT NGÔI SAO HY VỌNG (x2 ĐIỂM)</span>
                            </button>
                        ` : (this.state.hopeStarActive ? '<span style="color:#fde047; font-weight:900;">⭐ ĐANG BẬT NGÔI SAO HY VỌNG!</span>' : '')}
                    </div>

                    <div class="olympia-q-text">${q.q}</div>

                    <div class="olympia-options-grid">
                        ${(() => {
                            if (!q.shuffledOpts || q._shuffleKey !== ('f_' + this.state.finishQuestionIdx)) {
                                q._shuffleKey = 'f_' + this.state.finishQuestionIdx;
                                q.shuffledOpts = [...q.opts].sort(() => Math.random() - 0.5);
                            }
                            return q.shuffledOpts.map((opt, i) => `
                                <button type="button" class="olympia-opt-btn" onclick="window.OlympiaLociEngine.answerRound4('${this.escapeHtml(opt)}', '${this.escapeHtml(q.a)}', ${q.points})">
                                    <span class="olympia-opt-tag">${String.fromCharCode(65 + i)}</span>
                                    <span>${opt}</span>
                                </button>
                            `).join('');
                        })()}
                    </div>
                </div>
            `;
        },

        toggleHopeStar(btn) {
            OlympiaAudio.hopeStar();
            this.state.hopeStarActive = true;
            this.players[0].hopeStarUsed = true;
            btn.style.background = '#15803d';
            btn.style.borderColor = '#4ade80';
            btn.innerHTML = '<span>⭐ ĐÃ ĐẶT NGÔI SAO HY VỌNG (x2)!</span>';
        },

        async answerRound4(chosen, correct, pts) {
            const p = this.players[this.state.finishTurnPlayerIdx];
            const isCorrect = chosen === correct;
            const star = this.state.hopeStarActive;

            if (isCorrect) {
                OlympiaAudio.correct();
                const gained = star ? pts * 2 : pts;
                p.score += gained;
                await this._dialogAlert(`CHÍNH XÁC! ${p.name} nhận được +${gained} điểm ${star ? '(Đã nhân đôi Ngôi sao hy vọng ⭐)' : ''}!`, 'Chính Xác', 'success');
            } else {
                OlympiaAudio.wrong();
                const lost = star ? pts : 0;
                p.score -= lost;
                await this._dialogAlert(`CHƯA CHÍNH XÁC! ${p.name} bị trừ ${lost} điểm. Chuông giành quyền trả lời mở ra cho 3 Đồng Sử còn lại!`, 'Chưa Chính Xác', 'warning');
                // 3 Đồng Sử còn lại bấm chuông
                if (!this.partyMode) {
                    const stealerIdx = Math.floor(Math.random() * 3 + 1);
                    OlympiaAudio.bell();
                    await this._dialogAlert(`🔔 Đồng Sử ${this.players[stealerIdx].name} bấm chuông giành quyền trả lời!`, 'Giành Quyền Trả Lời', 'info');
                    if (Math.random() < 0.6) {
                        OlympiaAudio.correct();
                        this.players[stealerIdx].score += pts;
                        await this._dialogAlert(`Đồng Sử ${this.players[stealerIdx].name} trả lời đúng và nhận được +${pts} điểm!`, 'Kết Quả Cướp Điểm', 'info');
                    } else {
                        OlympiaAudio.buzzer();
                        this.players[stealerIdx].score -= Math.floor(pts / 2);
                        await this._dialogAlert(`Đồng Sử ${this.players[stealerIdx].name} trả lời sai và bị trừ ${Math.floor(pts / 2)} điểm!`, 'Kết Quả Cướp Điểm', 'info');
                    }
                }
            }

            this.state.hopeStarActive = false;
            this.renderPodium();

            // Nếu người dùng vừa thi xong 2 câu về đích -> kết thúc và trao giải
            if (this.state.finishQuestionIdx < 1) {
                this.state.finishQuestionIdx++;
                this.renderRound4();
            } else {
                this.renderCoronationCeremony();
            }
        },

        // =========================================================================
        // 5. LỄ TRAO VÒNG NGUYỆT QUẾ HOÀNG QUANG (CORONATION CEREMONY)
        // =========================================================================
        renderCoronationCeremony() {
            this.currentRoundIndex = 5;
            this.setExamGuard(false); // Hoàn thành bài thi hợp lệ
            this.syncMyUser();
            OlympiaAudio.fanfare();
            this.renderPodium();

            const stage = document.getElementById('olympia-main-stage');
            if (!stage) return;

            // Xếp hạng 4 Đồng Sử
            const ranking = [...this.players].sort((a, b) => b.score - a.score);
            const champ = ranking[0];
            const isMeChamp = champ.isUser;
            if (isMeChamp) {
                this.awardXp(70, 'Quán quân Vô địch Cúp Loci (+70 XP)');
            }
            const myRank = ranking.findIndex(p => p.isUser) + 1;

            // Trao Cúp Loci, Điểm và XP tự động theo thứ hạng
            if (window.LociAccountManager) {
                const xpMap = { 1: 250, 2: 150, 3: 100, 4: 50 };
                const rankPointsMap = { 1: 100, 2: 60, 3: 30, 4: 10 };
                window.LociAccountManager.awardLociCup(myRank, xpMap[myRank] || 50, rankPointsMap[myRank] || 10);
            }

            const fallbackAv = this._normalizeAssetPath('assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp');
            stage.innerHTML = `
                <div style="text-align: center; padding: 20px 0;">
                    <div style="font-size: 64px; margin-bottom: 8px; animation: starGlow 1.5s infinite alternate;">🌿</div>
                    <h2 style="font-size: 32px; font-weight: 900; color: #fde047; margin: 0 0 6px; text-shadow: 0 0 30px rgba(253, 224, 71, 0.7);">
                        ${isMeChamp ? 'CHÚC MỪNG QUÁN QUÂN CÚP LOCI!' : `QUÁN QUÂN: ${champ.name.toUpperCase()}!`}
                    </h2>
                    <p style="font-size: 15px; color: #cbd5e1; margin: 0 0 28px;">
                        ${isMeChamp ? 'Bạn đã xuất sắc đánh bại các đối thủ trường chuyên và vinh dự nâng cao CÚP VÀNG LOCI VÔ ĐỊCH!' : 'Bạn đã có một trận đấu quả cảm và tích lũy thêm nhiều tri thức quý giá!'}
                    </p>

                    <!-- BỤC VINH QUANG 4 VỊ TRÍ -->
                    <div style="display: flex; justify-content: center; align-items: flex-end; gap: 14px; max-width: 650px; margin: 0 auto 30px; padding: 0 10px;">
                        <!-- HẠNG 2 -->
                        <div style="flex: 1; text-align: center;">
                            <div style="font-size: 18px; margin-bottom: 4px;">🥈</div>
                            <img src="${this._normalizeAssetPath(ranking[1].avatar) || fallbackAv}" alt="${ranking[1].name}" style="width: 44px; height: 44px; border-radius: 50%; object-fit: cover; border: 2px solid #cbd5e1; margin-bottom: 4px;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                            <div style="font-size: 13px; font-weight: 800; color: #f1f5f9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${ranking[1].name}</div>
                            <div style="font-size: 16px; font-weight: 900; color: #cbd5e1; margin-bottom: 8px;">${ranking[1].score}đ</div>
                            <div style="background: linear-gradient(180deg, #94a3b8, #475569); height: 90px; border-radius: 12px 12px 0 0; display: grid; place-items: center; font-size: 20px; font-weight: 900; color: #fff;">2</div>
                        </div>

                        <!-- HẠNG 1 (QUÁN QUÂN) -->
                        <div style="flex: 1.25; text-align: center;">
                            <div style="font-size: 32px; margin-bottom: 4px; animation: starGlow 1s infinite alternate;">👑</div>
                            <img src="${this._normalizeAssetPath(ranking[0].avatar) || fallbackAv}" alt="${ranking[0].name}" style="width: 56px; height: 56px; border-radius: 50%; object-fit: cover; border: 3px solid #fde047; box-shadow: 0 0 18px rgba(250,204,21,0.55); margin-bottom: 4px;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                            <div style="font-size: 15px; font-weight: 900; color: #fde047; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${ranking[0].name}</div>
                            <div style="font-size: 22px; font-weight: 900; color: #facc15; margin-bottom: 8px;">${ranking[0].score}đ</div>
                            <div style="background: linear-gradient(180deg, #eab308, #ca8a04); height: 135px; border-radius: 16px 16px 0 0; display: grid; place-items: center; font-size: 28px; font-weight: 900; color: #fff; box-shadow: 0 0 30px rgba(234, 179, 8, 0.5);">1</div>
                        </div>

                        <!-- HẠNG 3 -->
                        <div style="flex: 1; text-align: center;">
                            <div style="font-size: 18px; margin-bottom: 4px;">🥉</div>
                            <img src="${this._normalizeAssetPath(ranking[2].avatar) || fallbackAv}" alt="${ranking[2].name}" style="width: 44px; height: 44px; border-radius: 50%; object-fit: cover; border: 2px solid #d97706; margin-bottom: 4px;" onerror="this.onerror=null;this.src='${fallbackAv}'">
                            <div style="font-size: 13px; font-weight: 800; color: #f1f5f9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${ranking[2].name}</div>
                            <div style="font-size: 16px; font-weight: 900; color: #cbd5e1; margin-bottom: 8px;">${ranking[2].score}đ</div>
                            <div style="background: linear-gradient(180deg, #b45309, #78350f); height: 70px; border-radius: 12px 12px 0 0; display: grid; place-items: center; font-size: 18px; font-weight: 900; color: #fff;">3</div>
                        </div>
                    </div>

                    <!-- NÚT HÀNH ĐỘNG -->
                    <div style="display: flex; justify-content: center; gap: 14px; flex-wrap: wrap;">
                        <button type="button" onclick="window.OlympiaLociEngine.renderLobby()"
                            style="background: #0284c7; color: #fff; border: none; padding: 14px 32px; border-radius: 99px; font-weight: 800; font-size: 15px; cursor: pointer; box-shadow: 0 0 20px rgba(2, 132, 199, 0.4);">
                            Thi Đấu Trận Mới ➔
                        </button>
                        <button type="button" onclick="window.OlympiaLociEngine.close()"
                            style="background: rgba(255, 255, 255, 0.15); color: #fff; border: 1px solid rgba(255, 255, 255, 0.25); padding: 14px 26px; border-radius: 99px; font-weight: 700; font-size: 14.5px; cursor: pointer;">
                            Đóng Sân Khấu ✕
                        </button>
                    </div>
                </div>
            `;
        },

        clearTimer() {
            if (this.timerInterval) {
                clearInterval(this.timerInterval);
                this.timerInterval = null;
            }
        },

        escapeHtml(str) {
            return String(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        }
    };

    global.OlympiaLociEngine = OlympiaLociEngine;

    // Tự khởi tạo khi DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => OlympiaLociEngine.init());
    } else {
        OlympiaLociEngine.init();
    }

})(typeof window !== 'undefined' ? window : this);

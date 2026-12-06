// ============================================================================
// LOCI EDU - FIREBASE SERVICE MODULE (Cloud Firestore + Storage + Auth)
// ============================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import { 
    getFirestore, 
    doc, 
    setDoc, 
    getDoc, 
    collection, 
    getDocs, 
    query,
    orderBy,
    limit,
    updateDoc,
    deleteDoc,
    serverTimestamp,
    enableIndexedDbPersistence 
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { 
    getStorage, 
    ref, 
    uploadBytes, 
    uploadString, 
    getDownloadURL 
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { 
    getAuth, 
    signInWithPopup, 
    signInWithRedirect,
    getRedirectResult,
    GoogleAuthProvider, 
    signOut, 
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    updateProfile 
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { 
    getMessaging, 
    getToken, 
    onMessage 
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";

// Web app's Firebase configuration
export const firebaseConfig = {
  apiKey: "AIzaSyA-WNTBsEGZRBfTkaVduWiMjdj-XyGW2n0",
  authDomain: "loci-b04a7.firebaseapp.com",
  projectId: "loci-b04a7",
  storageBucket: "loci-b04a7.firebasestorage.app",
  messagingSenderId: "518163277905",
  appId: "1:518163277905:web:50db730ade28ac06e07070",
  measurementId: "G-PRQ1ZQ3GN9"
};

// Initialize Firebase Core & Services
export const app = initializeApp(firebaseConfig);
let analytics = null;
try {
    if (typeof window !== 'undefined') {
        analytics = getAnalytics(app);
    }
} catch (e) {
    console.warn("[Firebase] Analytics not supported in this environment:", e);
}

export const db = getFirestore(app);
export const storage = getStorage(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export let messaging = null;
try {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
        messaging = getMessaging(app);
    }
} catch (e) {
    console.warn("[Firebase] Messaging not supported in this environment:", e);
}

// Enable offline persistence if available
try {
    enableIndexedDbPersistence(db).catch(err => {
        if (err.code === 'failed-precondition') {
            console.warn('[Firestore] Multiple tabs open, persistence disabled');
        } else if (err.code === 'unimplemented') {
            console.warn('[Firestore] Browser does not support offline persistence');
        }
    });
} catch (_) {}

/**
 * Service Wrapper providing high-level database & storage methods for LOCI EDU
 */
export const LociFirebase = {
    app,
    db,
    storage,
    auth,
    messaging,
    currentUser: null,
    isOnline: true,

    _authListeners: [],
    _notifyAuth(user) {
        this.currentUser = user;
        this._authListeners.forEach(fn => {
            try { fn(user); } catch (e) { console.error(e); }
        });
    },

    // Hàm chuyển đổi Tên đăng nhập thường thành định danh hệ thống
    formatAuthIdentifier(input) {
        const raw = String(input || '').trim().toLowerCase();
        if (raw.includes('@')) return raw;
        const clean = raw.replace(/[^a-z0-9._-]/g, '');
        return `${clean || 'user'}@loci.edu.vn`;
    },

    // Hàm timeout an toàn tránh bị treo giao diện
    _withTimeout(promise, ms = 8000) {
        return Promise.race([
            promise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
        ]);
    },

    /**
     * Tạo tài khoản mới bằng Tên đăng nhập thường (hoặc Email) + Mật khẩu
     * Tự động lưu vào Firestore/Bộ nhớ nếu Firebase Auth chưa bật trong Console
     */
    async registerUser(usernameOrEmail, password, displayName) {
        const email = this.formatAuthIdentifier(usernameOrEmail);
        const username = usernameOrEmail.includes('@') ? usernameOrEmail.split('@')[0] : usernameOrEmail.trim();
        const cleanName = username.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'student';
        const realDisplayName = displayName && displayName.trim() ? displayName.trim() : cleanName;
        const uid = 'loci_' + cleanName;

        // 1. Kiểm tra tài khoản trong bộ nhớ trước
        const accounts = JSON.parse(localStorage.getItem('loci_accounts') || '{}');
        if (accounts[cleanName]) {
            throw new Error('Tên đăng nhập này đã tồn tại. Vui lòng chọn tên khác.');
        }

        const randomAvatars = (typeof window !== 'undefined' && window.LociAccountManager && Array.isArray(window.LociAccountManager.AVATAR_FILES))
            ? window.LociAccountManager.AVATAR_FILES
            : ['assets/images/avatars/03-tap-4-avatar-cute-khong-ten_1.webp', 'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_2.webp', 'assets/images/avatars/03-tap-4-avatar-cute-khong-ten_3.webp', 'assets/images/avatars/04-hai-ba-trung.webp'];
        const chosenAvatar = randomAvatars[Math.floor(Math.random() * randomAvatars.length)];

        const userData = {
            uid: uid,
            username: cleanName,
            displayName: realDisplayName,
            email: email,
            avatarUrl: chosenAvatar,
            photoURL: chosenAvatar,
            avatar: chosenAvatar,
            role: 'student',
            password: btoa(password),
            isDirect: true,
            stats: {
                weekMin: 0,
                answered: 0,
                streak: 1,
                accuracy: null,
                weakPoints: []
            }
        };

        // 2. LƯU NGAY LẬP TỨC VÀO BỘ NHỚ ĐỂ GIAO DIỆN KHÔNG BAO GIỜ BỊ TREO
        accounts[cleanName] = userData;
        localStorage.setItem('loci_accounts', JSON.stringify(accounts));
        localStorage.setItem('loci_current_user', JSON.stringify(userData));
        this.currentUser = userData;
        this._notifyAuth(userData);

        // 3. Thử đồng bộ ngầm với Firebase (không block giao diện)
        (async () => {
            try {
                const cred = await this._withTimeout(createUserWithEmailAndPassword(auth, email, password), 2000);
                if (cred && cred.user) {
                    await updateProfile(cred.user, { displayName: realDisplayName });
                    const userRef = doc(db, 'users', cred.user.uid);
                    await this._withTimeout(setDoc(userRef, {
                        uid: cred.user.uid,
                        username: cleanName,
                        displayName: realDisplayName,
                        email: email,
                        role: 'student',
                        createdAt: serverTimestamp(),
                        stats: userData.stats
                    }, { merge: true }), 2000);
                }
            } catch (_) {
                // Nếu Auth console chưa bật, lưu trực tiếp document vào Firestore
                try {
                    const userRef = doc(db, 'users', uid);
                    await this._withTimeout(setDoc(userRef, {
                        ...userData,
                        createdAt: serverTimestamp()
                    }, { merge: true }), 2000);
                    console.log('[Firestore] Đã đồng bộ tài khoản ngầm vào Firestore:', uid);
                } catch (e) {
                    console.warn('[Firestore] Đồng bộ Firestore ngầm offline note:', e.message);
                }
            }
        })();

        console.log('[Auth] Đăng ký thành công ngay cho:', realDisplayName, `(${cleanName})`);
        return userData;
    },

    /**
     * Đăng nhập bằng Tên đăng nhập thường (hoặc Email) + Mật khẩu
     */
    async loginUser(usernameOrEmail, password) {
        const cleanName = (usernameOrEmail.includes('@') ? usernameOrEmail.split('@')[0] : usernameOrEmail).replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
        const email = this.formatAuthIdentifier(usernameOrEmail);

        // 1. Kiểm tra tài khoản cục bộ trước (nhanh tức thì, không bị treo)
        const accounts = JSON.parse(localStorage.getItem('loci_accounts') || '{}');
        let localUser = accounts[cleanName];

        if (localUser && localUser.password === btoa(password)) {
            this.currentUser = localUser;
            localStorage.setItem('loci_current_user', JSON.stringify(localUser));
            this._notifyAuth(localUser);
            console.log('[Auth] Đăng nhập tức thì thành công:', localUser.displayName || cleanName);
            return localUser;
        }

        // 2. Thử đăng nhập qua Firebase Auth hoặc Firestore
        try {
            const cred = await this._withTimeout(signInWithEmailAndPassword(auth, email, password), 8000);
            this.currentUser = cred.user;
            localStorage.setItem('loci_current_user', JSON.stringify({
                uid: cred.user.uid,
                displayName: cred.user.displayName,
                email: cred.user.email
            }));
            this._notifyAuth(cred.user);
            return cred.user;
        } catch (error) {
            // Kiểm tra qua Firestore
            try {
                const snap = await this._withTimeout(getDoc(doc(db, 'users', 'loci_' + cleanName)), 8000);
                if (snap.exists()) {
                    const cloudUser = snap.data();
                    if (cloudUser.password === btoa(password)) {
                        this.currentUser = cloudUser;
                        accounts[cleanName] = cloudUser;
                        localStorage.setItem('loci_accounts', JSON.stringify(accounts));
                        localStorage.setItem('loci_current_user', JSON.stringify(cloudUser));
                        this._notifyAuth(cloudUser);
                        return cloudUser;
                    }
                }
            } catch (_) {}

            throw new Error('Sai tên đăng nhập hoặc mật khẩu.');
        }
    },

    // Giữ tương thích ngược
    async registerWithEmail(email, password, displayName) {
        return this.registerUser(email, password, displayName);
    },
    async loginWithEmail(email, password) {
        return this.loginUser(email, password);
    },

    async loginWithGoogle() {
        try {
            const result = await signInWithPopup(auth, googleProvider);
            return await this._handleGoogleAuthResult(result.user);
        } catch (error) {
            console.warn('[Firebase Auth] Popup error:', error);
            // Nếu trình duyệt (Cốc Cốc, Safari, Chrome) chặn Popup, tự động chuyển hướng sang Redirect
            if (error.code === 'auth/popup-blocked' || (error.message && error.message.includes('popup-blocked'))) {
                console.log('[Firebase Auth] Pop-up bị chặn, tự động chuyển hướng sang signInWithRedirect...');
                try {
                    await signInWithRedirect(auth, googleProvider);
                    return null;
                } catch (e2) {
                    throw error;
                }
            }
            if (error.code === 'auth/cancelled-popup-request' || (error.message && error.message.includes('cancelled-popup-request'))) {
                console.warn('[Firebase Auth] Cửa sổ popup bị hủy hoặc có yêu cầu song song.');
                throw new Error('popup-cancelled');
            }
            throw error;
        }
    },

    async loginWithGoogleRedirect() {
        try {
            console.log('[Firebase Auth] Khởi động signInWithRedirect...');
            await signInWithRedirect(auth, googleProvider);
        } catch (error) {
            console.error('[Firebase Auth] Redirect error:', error);
            throw error;
        }
    },

    async _handleGoogleAuthResult(user) {
        if (!user) return null;
        this.currentUser = user;
        try {
            const userRef = doc(db, 'users', user.uid);
            const existingSnap = await this._withTimeout(getDoc(userRef), 3000).catch(() => null);
            const profilePatch = {
                uid: user.uid,
                displayName: user.displayName || '',
                email: user.email || '',
                photoURL: user.photoURL || '',
                lastLogin: serverTimestamp()
            };
            if (!existingSnap || !existingSnap.exists()) {
                profilePatch.role = 'student';
            }
            await setDoc(userRef, profilePatch, { merge: true });
        } catch (e) {
            console.warn('[Firebase Auth] Không thể lưu Firestore:', e.message);
        }

        const localData = {
            uid: user.uid,
            displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Học sinh Loci'),
            email: user.email || '',
            photoURL: user.photoURL || ''
        };
        localStorage.setItem('loci_current_user', JSON.stringify(localData));
        this._notifyAuth(user);
        console.log('[Firebase Auth] Google Auth hoàn tất:', user.displayName);
        return user;
    },

    async checkRedirectResult() {
        try {
            const result = await getRedirectResult(auth);
            if (result && result.user) {
                console.log('[Firebase Auth] Bắt được kết quả đăng nhập sau Redirect Google:', result.user.displayName);
                return await this._handleGoogleAuthResult(result.user);
            }
        } catch (e) {
            console.warn('[Firebase Auth] Lỗi getRedirectResult:', e);
        }
        return null;
    },

    async logout() {
        try {
            await signOut(auth);
        } catch (_) {}
        this.currentUser = null;
        try { localStorage.removeItem('loci_current_user'); } catch (_) {}
        try { this._notifyAuth(null); } catch (_) {}
        console.log('[Auth] Đã đăng xuất');
    },

    onAuth(callback) {
        if (callback) this._authListeners.push(callback);
        
        // Lắng nghe Firebase Native Auth
        try {
            onAuthStateChanged(auth, (user) => {
                if (user) {
                    this.currentUser = user;
                    this._notifyAuth(user);
                } else if (!this.currentUser || !this.currentUser.isDirect) {
                    const saved = localStorage.getItem('loci_current_user');
                    if (saved) {
                        try {
                            this.currentUser = JSON.parse(saved);
                            this._notifyAuth(this.currentUser);
                        } catch (_) {
                            this._notifyAuth(null);
                        }
                    } else {
                        this.currentUser = null;
                        this._notifyAuth(null);
                    }
                }
            });
        } catch (_) {}

        // Kích hoạt ngay nếu đã có tài khoản lưu từ phiên trước
        const saved = localStorage.getItem('loci_current_user');
        if (saved) {
            try {
                this.currentUser = JSON.parse(saved);
                setTimeout(() => callback && callback(this.currentUser), 50);
            } catch (_) {}
        }
    },

    // --- 2. FIRESTORE DATABASE (TIẾN TRÌNH HỌC TẬP & MỐC KÝ ỨC) ---

    /**
     * Lưu tiến trình học của học sinh vào Firestore
     */
    async saveStudyStats(stats) {
        const authedUser = auth && auth.currentUser ? auth.currentUser : null;
        const acctUser = (typeof window !== 'undefined' && window.LociAccountManager && typeof window.LociAccountManager.getUser === 'function')
            ? window.LociAccountManager.getUser()
            : null;
        const activeProfile = authedUser || this.currentUser || acctUser;
        const uid = activeProfile && activeProfile.uid ? activeProfile.uid : 'guest_local';

        // Luôn bảo lưu cục bộ trước tiên
        try {
            localStorage.setItem('loci_study_stats_' + uid, JSON.stringify(stats));
            if (acctUser && typeof window.LociAccountManager._persistAll === 'function') {
                acctUser.stats = acctUser.stats || {};
                if (typeof stats.streak === 'number') acctUser.streak = Math.max(acctUser.streak || 0, stats.streak);
                if (typeof stats.answered === 'number') acctUser.stats.answered = Math.max(acctUser.stats.answered || 0, stats.answered);
                if (typeof stats.weekMin === 'number') acctUser.stats.weeklyMinutes = Math.max(acctUser.stats.weeklyMinutes || 0, stats.weekMin);
                if (typeof stats.accuracy === 'number') acctUser.stats.accuracy = stats.accuracy;
            }
        } catch (_) {}

        if (!uid || uid === 'guest_local' || String(uid).startsWith('guest_') || String(uid).startsWith('loci_khach')) {
            return true;
        }

        try {
            const userRef = doc(db, 'users', uid);
            const payload = {
                stats: {
                    weekMin: stats.weekMin ?? 0,
                    answered: stats.answered ?? 0,
                    streak: stats.streak ?? 0,
                    accuracy: stats.accuracy ?? null,
                    weakPoints: stats.weak ?? [],
                    updatedAt: serverTimestamp()
                }
            };
            payload.displayName = activeProfile.displayName || '';
            payload.email = activeProfile.email || '';
            payload.photoURL = activeProfile.photoURL || activeProfile.avatarUrl || '';
            if (acctUser) {
                payload.xp = acctUser.xp || 50;
                payload.level = acctUser.level || 1;
                payload.completedStations = acctUser.completedStations || { bai_6: [], bai_7: [], bai_8: [] };
                payload.completedLessons = acctUser.completedLessons || [];
                if (acctUser.studyProgression) payload.studyProgression = acctUser.studyProgression;
            }
            await this._withTimeout(setDoc(userRef, payload, { merge: true }), 1800);
            console.log('[Firestore] Study stats saved successfully for:', uid);
            return true;
        } catch (error) {
            console.warn('[Firestore] Lưu study stats offline/timeout, đã bảo lưu cục bộ.');
            return true;
        }
    },

    /**
     * Tải tiến trình học từ Firestore (hỗ trợ cả Auth lẫn tài khoản trực tiếp)
     */
    async loadStudyStats() {
        const authedUser = auth && auth.currentUser ? auth.currentUser : null;
        const acctUser = (typeof window !== 'undefined' && window.LociAccountManager && typeof window.LociAccountManager.getUser === 'function')
            ? window.LociAccountManager.getUser()
            : null;
        const activeProfile = authedUser || this.currentUser || acctUser;
        const uid = activeProfile && activeProfile.uid ? activeProfile.uid : 'guest_local';
        if (uid && uid !== 'guest_local' && !String(uid).startsWith('guest_') && !String(uid).startsWith('loci_khach')) {
            try {
                const userRef = doc(db, 'users', uid);
                const snap = await this._withTimeout(getDoc(userRef), 2000);
                if (snap.exists()) {
                    const data = snap.data();
                    if (typeof window !== 'undefined' && window.LociAccountManager && typeof window.LociAccountManager.mergeCloudProfile === 'function') {
                        window.LociAccountManager.mergeCloudProfile(data);
                    }
                    return data.stats || null;
                }
            } catch (error) {
                console.warn('[Firestore] Không tải được stats từ cloud, dùng cục bộ.');
            }
        }
        try {
            const cached = localStorage.getItem('loci_study_stats_' + uid);
            if (cached) return JSON.parse(cached);
        } catch (_) {}
        return null;
    },

    /**
     * Đồng bộ danh sách không gian 360 & mốc gắn tự tạo lên Firestore
     */
    async syncSpaces(spacesList) {
        const authedUser = auth && auth.currentUser ? auth.currentUser : null;
        if (!authedUser) return true;
        try {
            const spacesRef = doc(db, 'user_spaces', authedUser.uid);
            await this._withTimeout(setDoc(spacesRef, {
                spaces: spacesList || [],
                updatedAt: serverTimestamp()
            }, { merge: true }), 1500);
            console.log('[Firestore] Synced 360 spaces to cloud for:', authedUser.uid);
            return true;
        } catch (error) {
            console.warn('[Firestore] Sync 360 spaces offline/timeout, dữ liệu đã lưu trong máy.');
            return true;
        }
    },

    /**
     * Tải danh sách không gian 360 đã lưu từ Firestore
     */
    async loadSpaces() {
        const authedUser = auth && auth.currentUser ? auth.currentUser : null;
        if (!authedUser) return [];
        try {
            const spacesRef = doc(db, 'user_spaces', authedUser.uid);
            const snap = await this._withTimeout(getDoc(spacesRef), 2000);
            if (snap.exists()) {
                return snap.data().spaces || [];
            }
            return [];
        } catch (error) {
            console.warn('[Firestore] Không tải được spaces từ cloud, dùng dữ liệu cục bộ:', error?.code || error?.message || error);
            return [];
        }
    },

    /**
     * Sinh đường dẫn chia sẻ chuẩn Online
     * Tự động chuyển đổi sang URL GitHub Pages nếu đang chạy ở môi trường file:// hoặc localhost
     * @param {string} shareId 
     * @returns {string} URL chia sẻ công khai
     */
    getShareUrl(shareId) {
        if (!shareId) return '';
        const cleanId = String(shareId).trim();
        const isLocal = typeof window !== 'undefined' && 
            (window.location.protocol === 'file:' || 
             window.location.hostname === 'localhost' || 
             window.location.hostname === '127.0.0.1');

        const OFFICIAL_ONLINE_BASE = 'https://vuongnhatm-boop.github.io/nckh-loci-vr/khong_gian_360.html';

        if (isLocal) {
            // Khi mở local từ máy tính (file:// hoặc localhost), link tạo ra sẽ tự động dùng link online để người nhận xem được ngay!
            return `${OFFICIAL_ONLINE_BASE}?share=${encodeURIComponent(cleanId)}`;
        }
        const base = window.location.origin + window.location.pathname.replace(/\/[^\/]*$/, '/khong_gian_360.html');
        return `${base}?share=${encodeURIComponent(cleanId)}`;
    },

    /**
     * Xuất bản & Tạo liên kết chia sẻ Không gian 360° lên Cloud Firestore
     * @param {Object} spaceData Dữ liệu không gian (tên, bài học, mốc, ảnh 360, nodes)
     * @returns {Promise<{success: boolean, shareId: string, shareUrl: string}>}
     */
    async publishShareSpace(spaceData) {
        if (!spaceData) throw new Error('Không có dữ liệu không gian để chia sẻ.');

        try {
            // Tạo ID chia sẻ ngẫu nhiên gọn gàng
            const shareId = spaceData._shareId || ('s360_' + Math.random().toString(36).substring(2, 9));
            const shareRef = doc(db, 'shared_spaces', shareId);

            const authorName = this.currentUser?.displayName || 
                (this.currentUser?.email ? this.currentUser.email.split('@')[0] : 'Học sinh LOCI');
            const authorUid = this.currentUser ? this.currentUser.uid : 'guest';

            const payload = {
                shareId: shareId,
                originalId: spaceData.id || '',
                name: (spaceData.name || 'Không gian 360').trim(),
                lesson: spaceData.lesson || 'bai_6',
                markers: spaceData.markers || (spaceData.nodes ? spaceData.nodes[0]?.markers : {}) || {},
                nodes: (spaceData.nodes || []).map(n => ({
                    id: n.id,
                    name: n.name || '',
                    markers: n.markers || {},
                    links: n.links || []
                })),
                customAnchors: spaceData.customAnchors || [],
                spatial: spaceData.spatial || null,
                image: spaceData.image || spaceData.imageURL || '',
                thumb: spaceData.thumb || spaceData.image || spaceData.imageURL || '',
                authorName: authorName,
                authorUid: authorUid,
                createdAt: spaceData.createdAt || new Date().toISOString(),
                viewsCount: spaceData.viewsCount || 0,
                isPublic: true
            };

            await setDoc(shareRef, payload);
            console.log('[Firestore] Không gian 360 đã được chia sẻ lên cloud với mã:', shareId);

            const shareUrl = this.getShareUrl(shareId);

            return {
                success: true,
                shareId: shareId,
                shareUrl: shareUrl,
                data: payload
            };
        } catch (error) {
            console.error('[Firestore] Lỗi chia sẻ không gian 360:', error);
            throw error;
        }
    },

    /**
     * Tải dữ liệu Không gian 360° được chia sẻ từ mã shareId
     * @param {string} shareId Mã chia sẻ (vd: s360_abc123)
     * @returns {Promise<Object|null>} Dữ liệu không gian hoặc null
     */
    async getSharedSpace(shareId) {
        if (!shareId) return null;
        try {
            const shareRef = doc(db, 'shared_spaces', String(shareId).trim());
            const snap = await this._withTimeout(getDoc(shareRef), 4000);
            if (snap.exists()) {
                const data = snap.data();
                // Tăng lượt xem ngầm
                setDoc(shareRef, { viewsCount: (data.viewsCount || 0) + 1 }, { merge: true }).catch(() => {});
                return data;
            }
            return null;
        } catch (error) {
            console.error('[Firestore] Lỗi tải không gian chia sẻ:', error);
            return null;
        }
    },

    /**
     * Tải danh sách các không gian 360° công khai / chia sẻ từ Cloud Firestore
     * Để người dùng xem và trải nghiệm trực tuyến được ngay mà không chỉ lưu local
     */
    async loadPublicSharedSpaces(limitCount = 20) {
        try {
            const spacesCol = collection(db, 'shared_spaces');
            const snap = await this._withTimeout(getDocs(spacesCol), 3500);
            const list = [];
            snap.forEach(docSnap => {
                const data = docSnap.data();
                if (data && data.name && (data.image || data.thumb || data.imageURL)) {
                    const sid = data.shareId || docSnap.id;
                    list.push({
                        id: sid,
                        shareId: sid,
                        name: data.name,
                        lesson: data.lesson || 'bai_6',
                        authorName: data.authorName || 'Cộng đồng LOCI',
                        authorUid: data.authorUid || '',
                        markers: data.markers || {},
                        nodes: data.nodes || [],
                        customAnchors: data.customAnchors || [],
                        spatial: data.spatial || null,
                        thumb: data.thumb || data.image || data.imageURL || '',
                        image: data.image || data.imageURL || '',
                        imageURL: data.imageURL || (typeof data.image === 'string' && data.image.startsWith('http') ? data.image : null),
                        createdAt: data.createdAt || '',
                        viewsCount: data.viewsCount || 0,
                        _isCloud: true,
                        shareUrl: this.getShareUrl(sid)
                    });
                }
            });
            // Sắp xếp mới nhất lên đầu
            list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
            return list.slice(0, limitCount);
        } catch (error) {
            console.warn('[Firestore] Không thể tải danh sách shared_spaces trực tuyến:', error);
            return [];
        }
    },

    /**
     * Tải toàn bộ danh sách tài khoản học sinh & tiến độ học tập từ Firestore
     * Phục vụ trang Quản Trị Giáo Viên (Mã bí mật "quanli")
     */
    async getAllUsersProgress() {
        try {
            const usersCol = collection(db, 'users');
            const snap = await this._withTimeout(getDocs(usersCol), 4000);
            const list = [];
            snap.forEach(docSnap => {
                const data = docSnap.data();
                if (data) {
                    list.push({
                        uid: docSnap.id,
                        ...data
                    });
                }
            });
            return list;
        } catch (error) {
            console.warn('[Firestore] Không thể tải danh sách users tiến độ:', error);
            return [];
        }
    },

    // --- 2b. ADMIN CONSOLE (trang quan_tri.html, yêu cầu role = 'admin') ---

    _isAllowedAdminProfile(u) {
        if (!u) return false;
        const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
        const names = [u.displayName, u.name, u.fullName, u.username].map(norm).filter(Boolean);
        const email = norm(u.email);
        return names.some(n => n === 'minh vuong nhat' || n === 'vuong nhat minh' || n === 'minhvuongnhat' || n === 'vuongnhatm')
            || email.startsWith('vuongnhatm@') || email.startsWith('minhvuongnhat@');
    },

    async isAdminUser(uid) {
        if (!uid) return false;
        try {
            const snap = await this._withTimeout(getDoc(doc(db, 'users', uid)), 4000);
            if (!snap.exists() || snap.data().role !== 'admin') return false;
            return this._isAllowedAdminProfile({ ...(this.currentUser || {}), ...snap.data(), uid });
        } catch (_) {
            return false;
        }
    },

    async adminList(colName, max = 300, orderField = null) {
        const colRef = collection(db, colName);
        const q = orderField
            ? query(colRef, orderBy(orderField, 'desc'), limit(max))
            : query(colRef, limit(max));
        const snap = await getDocs(q);
        const list = [];
        snap.forEach(d => list.push({ _id: d.id, ...d.data() }));
        return list;
    },

    async adminUpdate(colName, id, patch) {
        await updateDoc(doc(db, colName, id), patch);
    },

    async adminDelete(colName, id) {
        await deleteDoc(doc(db, colName, id));
    },

    // --- 2c. THÔNG BÁO TOÀN HỆ THỐNG (HASHADMIN BROADCAST) ---

    async publishSystemAnnouncement({ title, content, level = 'info', pinned = true, authorName = 'Ban Quản Trị LOCI', targetUid = 'all', targetName = 'Tất cả học sinh' }) {
        const id = 'ann_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
        const payload = {
            id,
            title: String(title || 'Thông báo từ Quản trị viên').trim(),
            content: String(content || '').trim(),
            level: String(level || 'info'),
            pinned: Boolean(pinned),
            authorName: String(authorName || 'Admin LOCI'),
            targetUid: String(targetUid || 'all'),
            targetName: String(targetName || (targetUid === 'all' ? 'Tất cả học sinh' : targetUid)),
            createdAt: new Date().toISOString()
        };
        try {
            const raw = localStorage.getItem('loci_system_announcements_v1');
            const arr = raw ? JSON.parse(raw) : [];
            const next = [payload, ...(Array.isArray(arr) ? arr : [])].slice(0, 30);
            localStorage.setItem('loci_system_announcements_v1', JSON.stringify(next));
        } catch (_) {}
        try {
            if (db) {
                await this._withTimeout(setDoc(doc(db, 'system_announcements', id), payload), 3500);
            }
        } catch (err) {
            console.warn('[Firestore] Lưu thông báo lên cloud thất bại, đã lưu cục bộ:', err?.message || err);
        }
        return payload;
    },

    async loadSystemAnnouncements(limitCount = 20) {
        let localList = [];
        try {
            const raw = localStorage.getItem('loci_system_announcements_v1');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) localList = parsed;
            }
        } catch (_) {}
        try {
            if (db) {
                const snap = await this._withTimeout(getDocs(collection(db, 'system_announcements')), 3000);
                const cloudList = [];
                snap.forEach(d => cloudList.push({ id: d.id, ...d.data() }));
                const byId = new Map();
                localList.forEach(a => { if (a && a.id) byId.set(a.id, a); });
                cloudList.forEach(a => { if (a && a.id) byId.set(a.id, a); });
                const merged = Array.from(byId.values()).sort((a, b) => {
                    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
                    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
                });
                return merged.slice(0, limitCount);
            }
        } catch (err) {
            console.warn('[Firestore] Không tải được system_announcements, dùng local:', err?.message || err);
        }
        return localList.slice(0, limitCount);
    },

    async toggleAnnouncementPin(id, pinned) {
        try {
            const raw = localStorage.getItem('loci_system_announcements_v1');
            if (raw) {
                const arr = JSON.parse(raw).map(a => a.id === id ? { ...a, pinned: Boolean(pinned) } : a);
                localStorage.setItem('loci_system_announcements_v1', JSON.stringify(arr));
            }
        } catch (_) {}
        try {
            if (db) await this._withTimeout(updateDoc(doc(db, 'system_announcements', id), { pinned: Boolean(pinned) }), 3000);
        } catch (_) {}
    },

    async deleteSystemAnnouncement(id) {
        try {
            const raw = localStorage.getItem('loci_system_announcements_v1');
            if (raw) {
                const arr = JSON.parse(raw).filter(a => a.id !== id);
                localStorage.setItem('loci_system_announcements_v1', JSON.stringify(arr));
            }
        } catch (_) {}
        try {
            if (db) await this._withTimeout(deleteDoc(doc(db, 'system_announcements', id)), 3000);
        } catch (_) {}
    },

    // --- 3. FIREBASE STORAGE (LƯU TRỮ ẢNH & TÀI LIỆU) ---

    /**
     * Tải file ảnh hoặc tài liệu lên Firebase Storage
     * @param {File|Blob} file 
     * @param {string} customPath (optional)
     * @returns {Promise<string>} Download URL
     */
    async uploadFile(file, customPath) {
        try {
            const uid = this.currentUser ? this.currentUser.uid : 'public';
            const timestamp = Date.now();
            const fileName = file.name ? file.name.replace(/[^a-zA-Z0-9._-]/g, '_') : `upload_${timestamp}.jpg`;
            const filePath = customPath || `users/${uid}/uploads/${timestamp}_${fileName}`;
            const storageRef = ref(storage, filePath);

            console.log(`[Firebase Storage] Uploading to ${filePath}...`);
            const snapshot = await uploadBytes(storageRef, file);
            const downloadUrl = await getDownloadURL(snapshot.ref);
            console.log('[Firebase Storage] Upload success! URL:', downloadUrl);
            return downloadUrl;
        } catch (error) {
            console.error('[Firebase Storage] Upload failed:', error);
            throw error;
        }
    },

    // --- HỆ THỐNG LƯU TRỮ ẢNH MIỄN PHÍ QUA IMGBB (TRẠM TRUNG CHUYỂN) ---
    /**
     * Tải ảnh lên ImgBB và trả về Link trực tiếp (Miễn phí, thay thế Firebase Storage)
     * @param {string|File} imageInput Chuỗi Base64 hoặc File ảnh
     * @returns {Promise<string>} Link ảnh công khai
     */
    async uploadImageToImgBB(imageInput) {
        // API Key của bạn
        const IMGBB_API_KEY = '9459e410dfc323da982a3c3319ab1a79'; 
        
        try {
            const formData = new FormData();
            
            // Nếu là Base64 DataURL (từ Canvas)
            if (typeof imageInput === 'string' && imageInput.startsWith('data:image')) {
                // Tách bỏ phần "data:image/jpeg;base64,"
                const base64Data = imageInput.split(',')[1];
                formData.append('image', base64Data);
            } else {
                // Nếu là File trực tiếp
                formData.append('image', imageInput);
            }

            console.log('[ImgBB] Đang đẩy ảnh lên máy chủ...');
            const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 30000) : null;
            let response;
            try {
                response = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_API_KEY}`, {
                    method: 'POST',
                    body: formData,
                    signal: ctrl ? ctrl.signal : undefined
                });
            } finally {
                if (timer) clearTimeout(timer);
            }

            const data = await response.json();
            if (data.success) {
                console.log('[ImgBB] Tải ảnh thành công! Link:', data.data.url);
                return data.data.url; // Trả về link trực tiếp
            } else {
                throw new Error(data.error.message);
            }
        } catch (error) {
            console.error('[ImgBB] Lỗi khi tải ảnh:', error);
            throw error;
        }
    },

    /**
     * Tải ảnh dạng Base64/DataURL lên Firebase Storage (hoặc Cloud CDN ImgBB)
     */
    async uploadDataUrl(dataUrl, folder = 'panoramas') {
        if (!dataUrl) return null;
        if (typeof dataUrl === 'string' && dataUrl.startsWith('http')) return dataUrl;

        // 1. Thử tải lên Firebase Storage
        try {
            const uid = this.currentUser ? this.currentUser.uid : 'public';
            const timestamp = Date.now();
            const filePath = `shared/${folder}/img_${timestamp}_${Math.random().toString(36).substring(2,7)}.jpg`;
            const storageRef = ref(storage, filePath);

            console.log(`[Firebase Storage] Uploading dataURL to ${filePath}...`);
            // Chặn retry ngầm của SDK (mặc định tới ~2 phút) làm treo UI
            const snapshot = await this._withTimeout(uploadString(storageRef, dataUrl, 'data_url'), 12000);
            const downloadUrl = await this._withTimeout(getDownloadURL(snapshot.ref), 8000);
            console.log('[Firebase Storage] DataURL uploaded! URL:', downloadUrl);
            return downloadUrl;
        } catch (error) {
            console.warn('[Firebase Storage] Upload dataUrl failed, thử fallback sang ImgBB:', error);
            // 2. Tự động fallback sang ImgBB CDN
            try {
                return await this.uploadImageToImgBB(dataUrl);
            } catch (imgbbErr) {
                console.error('[Cloud Storage] Cả Firebase và ImgBB đều không thành công:', imgbbErr);
                throw imgbbErr;
            }
        }
    },

    /**
     * Lưu lịch sử trò chuyện AI vào cơ sở dữ liệu
     */
    async saveChatSessions(sessions) {
        try {
            const uid = this.currentUser ? this.currentUser.uid : 'guest_local';
            const chatRef = doc(db, 'user_chats', uid);
            await this._withTimeout(setDoc(chatRef, {
                sessions: sessions || [],
                updatedAt: serverTimestamp()
            }, { merge: true }), 1500);
            return true;
        } catch (error) {
            console.warn('[Firestore] Lưu lịch sử chat offline/timeout, đã bảo lưu cục bộ.');
            return false;
        }
    },

    /**
     * Tải lịch sử trò chuyện AI từ cơ sở dữ liệu
     */
    async loadChatSessions() {
        try {
            const uid = this.currentUser ? this.currentUser.uid : 'guest_local';
            const chatRef = doc(db, 'user_chats', uid);
            const snap = await this._withTimeout(getDoc(chatRef), 1500);
            if (snap.exists()) {
                return snap.data().sessions || [];
            }
        } catch (error) {
            console.warn('[Firestore] Không tải được lịch sử chat từ cloud:', error);
        }
        return null;
    },

    /**
     * Yêu cầu quyền gửi thông báo (Web Push Notification) và lấy Token FCM
     */
    async requestNotificationPermission(vapidKey = null) {
        if (!messaging) {
            return { token: null, error: "Trình duyệt của bạn (hoặc chế độ ẩn danh) không hỗ trợ Web Push/Service Worker. Vui lòng mở bằng Chrome/Edge bình thường." };
        }
        
        if (window.location.protocol === 'file:') {
            return { token: null, error: "Push Notification không hoạt động khi mở file trực tiếp (file://). Vui lòng dùng Live Server hoặc localhost." };
        }

        try {
            const permission = await Notification.requestPermission();
            if (permission === 'granted') {
                console.log("Đã cấp quyền gửi thông báo (Notification Granted). Đang lấy Token...");
                try {
                    const currentToken = await getToken(messaging, { 
                        vapidKey: vapidKey 
                    });
                    
                    if (currentToken) {
                        console.log("FCM Token:", currentToken);
                        if (this.currentUser) {
                            await setDoc(doc(db, "users", this.currentUser.uid, "fcmTokens", currentToken), {
                                token: currentToken,
                                updatedAt: new Date().toISOString(),
                                deviceInfo: navigator.userAgent
                            }, { merge: true });
                        }
                        return { token: currentToken, error: null };
                    } else {
                        return { token: null, error: "Không thể khởi tạo Token từ Firebase. Vui lòng kiểm tra lại cấu hình Firebase VAPID Key." };
                    }
                } catch (tokenErr) {
                    console.error("Lỗi getToken:", tokenErr);
                    return { token: null, error: "Lỗi tạo Token FCM: " + tokenErr.message };
                }
            } else if (permission === 'denied') {
                return { token: null, error: "Bạn đã vô tình bấm CHẶN quyền thông báo trước đó. Vui lòng click vào biểu tượng 🔒 Ổ Khóa trên thanh địa chỉ trình duyệt, bật quyền Notifications (Thông báo) và tải lại trang." };
            } else {
                return { token: null, error: "Bạn đã bỏ qua việc cấp quyền thông báo." };
            }
        } catch (err) {
            console.error("Lỗi khi xin quyền:", err);
            return { token: null, error: "Lỗi hệ thống khi xin quyền: " + err.message };
        }
    },

    /**
     * Lắng nghe thông báo khi ứng dụng đang mở (Foreground)
     */
    onMessageListener(callback) {
        if (!messaging) return;
        return onMessage(messaging, (payload) => {
            console.log("Nhận được thông báo Foreground:", payload);
            if (callback) callback(payload);
        });
    },
    /**
     * Lấy xu hướng học tập cộng đồng từ Firestore
     */
    async getCommunityTrends() {
        try {
            const trendsRef = doc(db, 'community_trends', 'summary');
            const snap = await this._withTimeout(getDoc(trendsRef), 2000);
            if (snap.exists()) {
                return snap.data();
            }
        } catch (e) {
            console.warn('[Firestore] Khong the doc community_trends, dung fallback:', e);
        }
        return {
            top1: 'Chiến dịch Điện Biên Phủ (1954)',
            top1Pct: '88%',
            top2: 'Cách mạng tháng Tám & Đình Tân Trào',
            top2Pct: '76%',
            top3: 'Phong trào giải phóng dân tộc (1939 - 1945)',
            top3Pct: '69%',
            misconcept: 'Phân biệt ý nghĩa "Lời kêu gọi toàn quốc kháng chiến" (1946) và "Tuyên ngôn Độc lập" (1945)',
            misconceptRate: '61.4%'
        };
    },

    /**
     * Ghi nhận lượt ôn tập chủ đề của học sinh vào Firestore
     */
    async recordTopicReview(topicId, topicName) {
        try {
            const topicRef = doc(db, 'topic_reviews', topicId || 'general');
            await this._withTimeout(setDoc(topicRef, {
                topicName: topicName || 'Lịch sử 12',
                lastReviewed: serverTimestamp(),
                reviewCount: (this.reviewCount || 0) + 1
            }, { merge: true }), 1500);
            return true;
        } catch (e) {
            console.warn('[Firestore] Ghi nhận review offline:', e);
            return false;
        }
    },
  
};

// Export to window global for easy access in HTML pages
if (typeof window !== 'undefined') {
    window.LociFirebase = LociFirebase;
}

export default LociFirebase;

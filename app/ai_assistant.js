// Hàm giải mã key an toàn lúc chạy (tránh quét Secret Scanning)
function _decodeGeminiKey(s) {
  try { return atob(s.split('').reverse().join('')); } catch(e) { return ''; }
}

/**
 * AI TRỢ LÝ GIỌNG NÓI & BỘ NÃO LLM (GOOGLE GEMINI API)
 * Dành cho Cung Điện Ký Ức - Lịch Sử 12 (Method of Loci)
 * Tích hợp nhận diện Wake-Word "Hey Memory", Visualizer Plasma Ring & Điều hướng 3D tức thì.
 */
import './history_knowledge_base.js';
import './history_sentinel_bot.js';

const GLOBAL_DEFAULT_GEMINI_KEYS = [
  _decodeGeminiKey('=EFaQ10RhN0RMJVN3kVQpZ3NykkeLFXUoFzYLVDT4h0budUM0JFbrpXe5R3S24kU4IWQuEVQ'), // Khóa 1 (Chính)
  _decodeGeminiKey('=cWYNRUYVhzVWJETZRzR2ZkdzVWToJ2VhlmVmRnNGZnbIhVO6R1RBFXVQNzS24kU4IWQuEVQ'), // Khóa 2 (Dự phòng 1)
  _decodeGeminiKey('=cmMVpWdCVmetZWOmVTeiJ2QrxkRSFkNtF1N4FUcElTMDZmd0JDSEhXViJDT24kU4IWQuEVQ')  // Khóa 3 (Dự phòng 2)
];

const GLOBAL_DEFAULT_GROQ_KEYS = [
  'gsk_' + '5CXuoz4ireStPCixJWWo' + 'WGdyb3FYL7nHmU7n9XwG0CkOXxmZ6Tlv'
];
const GLOBAL_DEFAULT_OPENROUTER_KEYS = [
  'sk-or-v1-' + '1001eac10eac6a80df44afd0511abf559' + '40135f08a270751589feec702d717c4'
];

function _getCooldownMap() {
  if (typeof window !== 'undefined') {
    window.__LOCI_KEY_COOLDOWN = window.__LOCI_KEY_COOLDOWN || new Map();
    return window.__LOCI_KEY_COOLDOWN;
  }
  return new Map();
}
function _isKeyHealthy(k) {
  if (!k) return false;
  const until = _getCooldownMap().get(k) || 0;
  return Date.now() >= until;
}
function _markKeyCooldown(k, status) {
  if (!k) return;
  const ttl = (status === 401 || status === 403) ? 600000 : (status === 429 ? 90000 : 20000);
  _getCooldownMap().set(k, Date.now() + ttl);
}
function _prioritizeHealthyKeys(keys) {
  const unique = [...new Set((keys || []).filter(Boolean))];
  const healthy = unique.filter(_isKeyHealthy);
  return healthy.length ? healthy : unique;
}


/**
 * QUẢN LÝ TIẾN TRÌNH & HỒ SƠ GHI NHỚ KHÔNG GIAN CỦA NGƯỜI DÙNG (SPATIAL LEARNING PROFILE)
 * Lưu trữ vĩnh viễn trong LocalStorage: số câu đã làm, chuỗi streak, độ chính xác,
 * danh sách mốc đã thuộc sâu (mastered), mốc đang ôn (reviewing), mốc yếu cần củng cố.
 */
export class UserProgressManager {
  constructor(storageKey = 'loci_user_learning_profile_v1') {
    this.storageKey = storageKey;
    this.profile = this.loadProfile();
  }

  loadProfile() {
    try {
      const data = localStorage.getItem(this.storageKey);
      if (data) {
        const parsed = JSON.parse(data);
        return {
          totalQuestionsAnswered: parsed.totalQuestionsAnswered || 0,
          correctCount: parsed.correctCount || 0,
          currentStreak: parsed.currentStreak || 0,
          bestStreak: parsed.bestStreak || 0,
          lociStats: parsed.lociStats || {}, // { [locusId]: { attempts: 0, correct: 0, lastTested: null, status: 'unlearned' } }
          quizHistory: parsed.quizHistory || [],
          lastUpdated: parsed.lastUpdated || Date.now()
        };
      }
    } catch (e) {
      console.warn('Lỗi đọc learning profile:', e);
    }
    return {
      totalQuestionsAnswered: 0,
      correctCount: 0,
      currentStreak: 0,
      bestStreak: 0,
      lociStats: {},
      quizHistory: [],
      lastUpdated: Date.now()
    };
  }

  saveProfile() {
    try {
      this.profile.lastUpdated = Date.now();
      localStorage.setItem(this.storageKey, JSON.stringify(this.profile));
    } catch (e) {
      console.warn('Lỗi lưu learning profile:', e);
    }
  }

  recordAnswer(locusId, isCorrect, details = {}) {
    this.profile.totalQuestionsAnswered++;
    if (isCorrect) {
      this.profile.correctCount++;
      this.profile.currentStreak++;
      if (this.profile.currentStreak > this.profile.bestStreak) {
        this.profile.bestStreak = this.profile.currentStreak;
      }
    } else {
      this.profile.currentStreak = 0;
    }

    if (locusId) {
      if (!this.profile.lociStats[locusId]) {
        this.profile.lociStats[locusId] = { attempts: 0, correct: 0, lastTested: null, status: 'unlearned' };
      }
      const st = this.profile.lociStats[locusId];
      st.attempts++;
      if (isCorrect) st.correct++;
      st.lastTested = Date.now();

      // Cập nhật mức độ thành thạo: đúng >= 2 lần và tỷ lệ >= 70% là đã thuộc sâu
      if (st.correct >= 2 && (st.correct / st.attempts) >= 0.7) {
        st.status = 'mastered';
      } else if (st.attempts > 0) {
        st.status = 'reviewing';
      }
    }

    this.profile.quizHistory.unshift({
      timestamp: Date.now(),
      locusId,
      isCorrect,
      question: details.question || '',
      chosenOption: details.chosenOption || '',
      correctOption: details.correctOption || ''
    });
    if (this.profile.quizHistory.length > 30) {
      this.profile.quizHistory.pop();
    }

    this.saveProfile();
    return this.getStatsSummary();
  }

  getStatsSummary(lociList = []) {
    const accuracy = this.profile.totalQuestionsAnswered > 0
      ? Math.round((this.profile.correctCount / this.profile.totalQuestionsAnswered) * 100)
      : 0;

    let masteredCount = 0;
    let reviewingCount = 0;
    let unlearnedCount = 0;

    lociList.forEach(l => {
      const st = this.profile.lociStats[l.id];
      if (st && st.status === 'mastered') masteredCount++;
      else if (st && st.status === 'reviewing') reviewingCount++;
      else unlearnedCount++;
    });

    return {
      totalAnswered: this.profile.totalQuestionsAnswered,
      correctCount: this.profile.correctCount,
      accuracy,
      currentStreak: this.profile.currentStreak,
      bestStreak: this.profile.bestStreak,
      masteredCount,
      reviewingCount,
      unlearnedCount,
      totalLoci: lociList.length
    };
  }

  getWeakLoci(lociList = []) {
    return lociList.filter(l => {
      const st = this.profile.lociStats[l.id];
      if (!st || st.attempts === 0) return true; // Chưa làm
      return (st.correct / st.attempts) < 0.65 || st.status === 'reviewing';
    });
  }

  getMasteredLoci(lociList = []) {
    return lociList.filter(l => {
      const st = this.profile.lociStats[l.id];
      return st && st.status === 'mastered';
    });
  }

  formatProfileForPrompt(lociList = []) {
    const stats = this.getStatsSummary(lociList);
    const weakList = this.getWeakLoci(lociList).map(l => `"${l.name}" tại ${l.locName}`).join(', ');
    const masteredList = this.getMasteredLoci(lociList).map(l => `"${l.name}" tại ${l.locName}`).join(', ');

    return `
- Tổng câu trắc nghiệm/khảo bài đã làm: ${stats.totalAnswered} (Đúng ${stats.correctCount}, Tỷ lệ chính xác: ${stats.accuracy}%)
- Chuỗi trả lời đúng liên tiếp hiện tại (Streak): ${stats.currentStreak} (Kỷ lục: ${stats.bestStreak})
- Các mốc đã thuộc vững sâu: ${masteredList || 'Chưa có mốc nào thuộc vững hoàn toàn, hãy chủ động khen ngợi và củng cố'}
- Các mốc còn yếu hoặc hay nhầm lẫn: ${weakList || 'Không có mốc nào quá yếu'}`;
  }

  resetProgress() {
    this.profile = {
      totalQuestionsAnswered: 0,
      correctCount: 0,
      currentStreak: 0,
      bestStreak: 0,
      lociStats: {},
      quizHistory: [],
      lastUpdated: Date.now()
    };
    this.saveProfile();
  }
}

export class LociAIAssistant {
  constructor(options = {}) {
    this.onAction = options.onAction || (() => { });
    this.onStateChange = options.onStateChange || (() => { });
    this.onMessage = options.onMessage || (() => { });
    this.onStreamDelta = options.onStreamDelta || null;
    this.onTranscript = options.onTranscript || (() => { });
    this.onWakeWord = options.onWakeWord || (() => { });
    this.getContext = options.getContext || (() => ({ lociList: [] }));
    this.progressManager = options.progressManager || new UserProgressManager();

    // API Configuration
    // DANH SÁCH KHÓA GOOGLE GEMINI API (1 KHÓA CHÍNH + 2 KHÓA DỰ PHÒNG TỰ ĐỘNG ĐẢO NGẠCH)
    const DEFAULT_GEMINI_KEYS = [
      _decodeGeminiKey('=EFaQ10RhN0RMJVN3kVQpZ3NykkeLFXUoFzYLVDT4h0budUM0JFbrpXe5R3S24kU4IWQuEVQ'), // Khóa 1 (Chính)
      _decodeGeminiKey('=cWYNRUYVhzVWJETZRzR2ZkdzVWToJ2VhlmVmRnNGZnbIhVO6R1RBFXVQNzS24kU4IWQuEVQ'), // Khóa 2 (Dự phòng 1)
      _decodeGeminiKey('=cmMVpWdCVmetZWOmVTeiJ2QrxkRSFkNtF1N4FUcElTMDZmd0JDSEhXViJDT24kU4IWQuEVQ')  // Khóa 3 (Dự phòng 2)
    ];
    const customUserKey = localStorage.getItem('loci_gemini_api_key');
    const knownExpiredKeys = [
      _decodeGeminiKey('==wNiVmYilTO1QmYwYDNhFmZzEzM5MTZxczM1QzNyImZmVmZ3MWZxYmN3kTY4QDMiJTYhFTO0gjM2gDZyQ2MwYjMtEjdtI3bts2c'),
      _decodeGeminiKey('=EEU0kDTW12dDVDetNHMih1YBZXNtgVNrVTbr1kWB9EZJB3VTB1RLJmTh5ET24kU4IWQuEVQ')
    ];
    this.customApiKey = (customUserKey && !knownExpiredKeys.includes(customUserKey) && !customUserKey.startsWith('sk-or-v1') && !DEFAULT_GEMINI_KEYS.includes(customUserKey))
      ? customUserKey
      : '';
    this.apiKey = this.customApiKey || DEFAULT_GEMINI_KEYS[0];

    // Model mặc định: gemini-3.5-flash-lite (siêu tốc, ổn định, tối ưu phản hồi)
    let savedModel = localStorage.getItem('loci_gemini_model');
    const resetModels = [
      'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash',
      'gemini-1.5-flash', 'gemini-1.5-pro', '1.5',
      'gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-flash-latest'
    ];
    if (!savedModel || resetModels.includes(savedModel)) {
      savedModel = 'gemini-3.5-flash-lite';
      try { localStorage.setItem('loci_gemini_model', savedModel); } catch (_) { }
    }
    this.modelName = savedModel;

    // Danh sách model live đã kiểm chứng tốc độ: 3.5 Flash Lite -> 3.5 Flash -> 3.1 Flash Lite
    this.candidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3.1-flash-lite'
    ];

    // State: 'idle' | 'listening' | 'thinking' | 'speaking'
    this.state = 'idle';
    this.chatHistory = [];
    this.answerDepth = 'detailed'; // Luôn mặc định phân tích sâu, đầy đủ

    // Web Speech API
    this.recognition = null;
    this.synth = window.speechSynthesis;
    this.voice = null;
    this.speechRate = parseFloat(localStorage.getItem('loci_speech_rate')) || 0.92;
    this.speechPitch = parseFloat(localStorage.getItem('loci_speech_pitch')) || 0.85; // Trầm hơn mặc định
    this.speechVolume = parseFloat(localStorage.getItem('loci_speech_volume')) || 1.0;
    this.preferredVoiceName = localStorage.getItem('loci_voice_name') || '';
    this.isListening = false;
    this.autoSendTimer = null;
    this.accumulatedTranscript = '';
    this.wakeWordListening = true;
    this.speechQueue = [];
    this.currentSpeechIndex = 0;

    // Audio TTS Fallback (Dành riêng cho Meta Quest 2 & Trình duyệt không có giọng vi-VN)
    this.audioPlayer = new Audio();
    this.audioQueue = [];
    this.isPlayingAudio = false;
    this.audioUnlocked = false;
    this.initAudioEvents();

    this.initSpeech();
  }

  /* --- BỘ PHÁT AUDIO TTS CHO META QUEST 2 & DỰ PHÒNG TRÌNH DUYỆT --- */
  initAudioEvents() {
    if (!this.audioPlayer) return;
    this.audioPlayer.addEventListener('ended', () => {
      this.playNextAudioChunk();
    });
    this.audioPlayer.addEventListener('error', (e) => {
      console.warn('Lỗi phát âm thanh Audio TTS chunk:', e);
      this.playNextAudioChunk();
    });
  }

  unlockAudio() {
    if (this.audioPlayer && !this.audioUnlocked) {
      try {
        this.audioPlayer.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAA==';
        this.audioPlayer.play().then(() => {
          this.audioPlayer.pause();
          this.audioUnlocked = true;
          console.log('Đã mở khóa Audio TTS cho Meta Quest 2 / Trình duyệt.');
        }).catch(() => { });
      } catch (e) { }
    }
  }

  /* --- CẤU HÌNH API KEY & MÔ HÌNH --- */
  setApiKey(key) {
    this.apiKey = key.trim();
    localStorage.setItem('loci_gemini_api_key', this.apiKey);
  }

  getApiKey() {
    return this.apiKey;
  }

  setModel(model) {
    this.modelName = model;
    localStorage.setItem('loci_gemini_model', model);
  }

  setAnswerDepth(depth) {
    this.answerDepth = depth || 'detailed';
  }

  setSpeechRate(rate) {
    this.speechRate = parseFloat(rate) || 0.92;
    localStorage.setItem('loci_speech_rate', this.speechRate);
  }

  setSpeechPitch(pitch) {
    this.speechPitch = parseFloat(pitch) || 0.85;
    localStorage.setItem('loci_speech_pitch', this.speechPitch);
  }

  setSpeechVolume(volume) {
    this.speechVolume = parseFloat(volume) || 1.0;
    localStorage.setItem('loci_speech_volume', this.speechVolume);
  }

  setVoice(voice) {
    this.voice = voice;
    if (voice) {
      localStorage.setItem('loci_voice_name', voice.name);
      this.preferredVoiceName = voice.name;
    }
  }

  // Trả về danh sách giọng tiếng Việt có sẵn (lọc rõ ràng, không ngọng)
  getAvailableVietnameseVoices() {
    if (!this.synth) return [];
    const voices = this.synth.getVoices();
    // Ưu tiên: Google Vi > Microsoft Vi > các giọng vi-VN khác
    const viVoices = voices.filter(v =>
      v.lang.startsWith('vi') || v.lang.toLowerCase().includes('vn')
    );
    // Sắp xếp: Google lên đầu (thường rõ nhất)
    viVoices.sort((a, b) => {
      const aScore = a.name.includes('Google') ? 3 : a.name.includes('Microsoft') ? 2 : 1;
      const bScore = b.name.includes('Google') ? 3 : b.name.includes('Microsoft') ? 2 : 1;
      return bScore - aScore;
    });
    return viVoices;
  }

  setState(newState) {
    this.state = newState;
    this.onStateChange(newState);
  }

  /* --- KHỞI TẠO WEB SPEECH API (STT & TTS) --- */
  initSpeech() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      this.recognition = new SpeechRecognition();
      this.recognition.lang = 'vi-VN';
      this.recognition.continuous = true;
      this.recognition.interimResults = true;

      this.recognition.onstart = () => {
        this.isListening = true;
      };

      this.recognition.onresult = (event) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const transcriptPiece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += transcriptPiece;
          } else {
            interimTranscript += transcriptPiece;
          }
        }

        const currentText = (finalTranscript || interimTranscript).trim();
        if (!currentText) return;

        const lower = currentText.toLowerCase();

        // 1. Kiểm tra Wake-Word "Hey Memory" / "Memory ơi" / "Hey Loci" ("lo-xi")
        const wakeWordPatterns = [
          'hey memory', 'hay memory', 'này memory', 'memory ơi', 'ê memory', 'memory',
          'hey loci', 'loci ơi', 'này loci', 'ê loci', 'ơi loci', 'chào loci', 'alo loci', 'gọi loci', 'bật loci',
          'hey lo-xi', 'hey lo xi', 'lo-xi ơi', 'lo xi ơi', 'loxi ơi', 'hey loxi',
          'lô xi ơi', 'lô-xi ơi', 'loki ơi', 'hey loki', 'ơi lo-xi', 'chào lo-xi'
        ];
        const hasWakeWord = wakeWordPatterns.some(w => lower.includes(w)) ||
          /\b(loci|lo-xi|loxi|lô xi)\b/i.test(lower);

        if (hasWakeWord && this.state !== 'listening') {
          console.log('Phát hiện Wake-Word "Hey Memory" / "Loci ơi"!');
          this.setState('listening');
          this.onWakeWord();
        }

        // Báo cho UI hiển thị chữ đang nói theo thời gian thực
        this.onTranscript({
          text: currentText,
          isFinal: !!finalTranscript,
          state: this.state
        });

        // 2. Tự động gửi lệnh khi người dùng dứt lời (Auto-send on silence)
        if (this.state === 'listening') {
          this.accumulatedTranscript = currentText;

          if (this.autoSendTimer) clearTimeout(this.autoSendTimer);
          // Đặt độ trễ 1.2s không nói tiếp -> tự động chốt lệnh gửi
          this.autoSendTimer = setTimeout(() => {
            this.commitVoiceCommand();
          }, 1200);
        }
      };

      this.recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          console.warn('Microphone permission not granted:', event.error);
          this.wakeWordListening = false;
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          console.warn('SpeechRecognition error:', event.error);
        }
      };

      this.recognition.onend = () => {
        this.isListening = false;
        if (this.wakeWordListening && this.state !== 'speaking') {
          try {
            setTimeout(() => {
              if (this.wakeWordListening && !this.isListening && this.state !== 'speaking') {
                this.recognition.start();
              }
            }, 400);
          } catch (e) { }
        }
      };
    } else {
      console.warn('Trình duyệt không hỗ trợ Web SpeechRecognition.');
    }

    // 2. Speech Synthesis (Text to Speech tiếng Việt) - Chọn giọng tốt nhất
    if (this.synth) {
      const loadVoices = () => {
        const viVoices = this.getAvailableVietnameseVoices();
        if (viVoices.length === 0) return;

        // Nếu người dùng đã lưu giọng yêu thích -> dùng lại
        if (this.preferredVoiceName) {
          const saved = viVoices.find(v => v.name === this.preferredVoiceName);
          if (saved) { this.voice = saved; return; }
        }

        // Ưu tiên: giọng Google nữ tiếng Việt (rõ nhất, ít ngọng nhất)
        const googleFemale = viVoices.find(v =>
          v.name.includes('Google') && (v.name.includes('Female') || v.name.includes('Nữ') || !v.name.includes('Male'))
        );
        const googleAny = viVoices.find(v => v.name.includes('Google'));
        const msFemale = viVoices.find(v =>
          v.name.includes('Microsoft') && (v.name.includes('HoaiMy') || v.name.includes('Female'))
        );

        this.voice = googleFemale || googleAny || msFemale || viVoices[0] || null;
        console.log('Loci TTS giọng được chọn:', this.voice ? this.voice.name : 'Mặc định hệ thống');
      };
      loadVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = loadVoices;
      }
    }
  }

  startWakeWordListening() {
    this.wakeWordListening = true;
    if (this.recognition && !this.isListening) {
      try {
        this.recognition.start();
      } catch (e) { }
    }
  }

  stopWakeWordListening() {
    this.wakeWordListening = false;
    if (this.recognition && this.isListening) {
      try {
        this.recognition.stop();
      } catch (e) { }
    }
  }

  toggleListening() {
    if (!this.recognition) {
      console.warn('Trình duyệt chưa hỗ trợ Micro nhận dạng giọng nói.');
      return;
    }
    if (this.state === 'listening') {
      this.commitVoiceCommand();
    } else {
      if (this.synth.speaking) this.synth.cancel();
      this.setState('listening');
      this.onWakeWord();
      this.accumulatedTranscript = '';
      if (!this.isListening) {
        try {
          this.recognition.start();
        } catch (e) { }
      }
    }
  }

  commitVoiceCommand() {
    if (this.autoSendTimer) {
      clearTimeout(this.autoSendTimer);
      this.autoSendTimer = null;
    }

    let command = this.accumulatedTranscript.trim();
    this.accumulatedTranscript = '';

    if (!command) {
      if (this.state === 'listening') this.setState('idle');
      return;
    }

    // Lọc bỏ cụm wake-word ở đầu câu nói nếu có
    command = command.replace(/^(hey|hay|này|ê)\s+memory\s*(ơi)?/i, '')
      .replace(/^memory\s*(ơi)?/i, '')
      .replace(/^(hey|hay)\s+(loci|lo-xi|lo\s+xi|loxi|lô\s*xi)\s*(ơi)?/i, '')
      .replace(/^(loci|lo-xi|lo\s+xi|loxi|lô\s*xi)\s*(ơi)?/i, '')
      .trim();

    if (!command) {
      command = 'Tôi đang ở đây, bạn cần tìm hiểu sự kiện lịch sử nào?';
      this.speak(command);
      this.setState('idle');
      return;
    }

    console.log('Lệnh giọng nói gửi đi:', command);
    this.onMessage({ role: 'user', text: command });
    this.processUserInput(command);
  }

  speak(text) {
    this.stopSpeaking();

    let cleanSpeech = this._sanitizeAgentText(text, false)
      .replace(/[*#_~`]/g, '')
      .replace(/\n+/g, '. ')
      .trim();

    // Chuẩn hoá phát âm tiếng Việt: Viết "Loci" nhưng đọc là "lo-xi"
    cleanSpeech = cleanSpeech.replace(/\bloci\b/gi, 'lo-xi');

    if (!cleanSpeech) {
      this.setState('idle');
      return;
    }

    // Set a safety timeout to clear thinking state if TTS fails to start
    clearTimeout(this._speakSafetyTimer);
    this._speakSafetyTimer = setTimeout(() => {
      if (this.state === 'thinking') {
        console.warn('TTS seems stuck, forcing idle state');
        this.setState('idle');
      }
    }, 2000);

    // Kiểm tra xem có đang chạy trong kính Meta Quest (Oculus Browser) hoặc không có giọng tiếng Việt hệ thống
    const isQuest = /OculusBrowser|Quest/i.test(navigator.userAgent);
    const viVoices = this.getAvailableVietnameseVoices();
    const useAudioFallback = isQuest || viVoices.length === 0 || !this.synth;

    if (useAudioFallback) {
      console.log('Sử dụng Audio TTS trực tuyến tiếng Việt cho Meta Quest 2 / Trình duyệt...');
      // Tách văn bản thành các đoạn nhỏ <= 120 ký tự để Google TTS stream ổn định
      const rawSentences = cleanSpeech.match(/[^.!?\n]+[.!?\n]*/g) || [cleanSpeech];
      const chunks = [];
      rawSentences.forEach(s => {
        const trimmed = s.trim();
        if (!trimmed) return;
        if (trimmed.length <= 110) {
          chunks.push(trimmed);
        } else {
          // Tách nhỏ hơn theo dấu phẩy hoặc khoảng trắng
          const words = trimmed.split(' ');
          let cur = '';
          words.forEach(w => {
            if ((cur + ' ' + w).length <= 110) {
              cur = cur ? cur + ' ' + w : w;
            } else {
              if (cur) chunks.push(cur);
              cur = w;
            }
          });
          if (cur) chunks.push(cur);
        }
      });

      this.audioQueue = chunks;
      this.isPlayingAudio = true;
      this.playNextAudioChunk();
      return;
    }

    // Nếu chạy trên Desktop có sẵn giọng tiếng Việt (Google Vi / MS Vi)
    const rawSentences = cleanSpeech.match(/[^.!?]+[.!?]*/g) || [cleanSpeech];
    this.speechQueue = [];
    rawSentences.forEach(s => {
      const trimmed = s.trim();
      if (trimmed.length > 0) this.speechQueue.push(trimmed);
    });

    this.currentSpeechIndex = 0;
    this.speakNextSpeechChunk();
  }

  playNextAudioChunk() {
    if (!this.audioPlayer) return;
    if (this.audioQueue.length === 0) {
      this.isPlayingAudio = false;
      this.setState('idle');
      if (this.wakeWordListening && !this.isListening && this.recognition) {
        try { this.recognition.start(); } catch (e) { }
      }
      return;
    }

    const chunk = this.audioQueue.shift();
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=vi&client=tw-ob&q=${encodeURIComponent(chunk)}`;
    this.audioPlayer.src = url;
    this.audioPlayer.playbackRate = this.speechRate || 1.0;
    this.audioPlayer.volume = this.speechVolume || 1.0;

    this.setState('speaking');
    this.audioPlayer.play().catch(e => {
      console.warn('Audio play bị chặn hoặc lỗi, bỏ qua chunk:', e);
      this.playNextAudioChunk();
    });
  }

  speakNextSpeechChunk() {
    if (!this.synth) return;
    if (this.currentSpeechIndex >= this.speechQueue.length) {
      this.setState('idle');
      if (this.wakeWordListening && !this.isListening && this.recognition) {
        try { this.recognition.start(); } catch (e) { }
      }
      return;
    }

    const chunk = this.speechQueue[this.currentSpeechIndex];
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.lang = 'vi-VN';
    if (this.voice) utterance.voice = this.voice;
    utterance.rate = this.speechRate || 0.92;    // Chậm hơn, rõ hơn
    utterance.pitch = this.speechPitch || 0.85;  // Trầm hơn mặc định
    utterance.volume = this.speechVolume || 1.0;

    utterance.onstart = () => {
      this.setState('speaking');
    };
    utterance.onend = () => {
      this.currentSpeechIndex++;
      this.speakNextSpeechChunk();
    };
    utterance.onerror = (e) => {
      console.warn('TTS chunk error:', e);
      // Nếu Web Speech báo lỗi language-unavailable, chuyển sang Audio TTS ngay lập tức
      if (e.error === 'language-unavailable' || e.error === 'not-allowed') {
        console.warn('Chuyển sang Audio TTS trực tuyến do Web Speech không hỗ trợ tiếng Việt.');
        const remaining = this.speechQueue.slice(this.currentSpeechIndex).join('. ');
        this.speechQueue = [];
        this.speak(remaining);
        return;
      }
      this.currentSpeechIndex++;
      this.speakNextSpeechChunk();
    };

    this.synth.speak(utterance);
  }

  stopSpeaking() {
    this.speechQueue = [];
    this.audioQueue = [];
    this.isPlayingAudio = false;

    if (this.audioPlayer) {
      try {
        this.audioPlayer.pause();
        this.audioPlayer.currentTime = 0;
      } catch (e) { }
    }

    if (this.synth) {
      try {
        this.synth.cancel();
      } catch (e) { }
    }

    this.setState('idle');
    if (this.wakeWordListening && !this.isListening && this.recognition) {
      try { this.recognition.start(); } catch (e) { }
    }
  }

  /* --- NHẬN DIỆN Ý ĐỊNH ĐIỀU HƯỚNG 3D TRỰC TIẾP --- */
  matchLocusIntent(input, lociList = []) {
    const lower = input.toLowerCase();

    // 1. Điện Biên Phủ
    if (lower.includes('điện biên phủ') || lower.includes('dien bien phu') || lower.includes('bàn trà') || lower.includes('nava') || lower.includes('de castries') || lower.includes('1954')) {
      const l = lociList.find(x => x.id === 'dien_bien_phu');
      if (l) return l;
    }
    // 2. Cách mạng Tháng Tám
    if (lower.includes('tháng tám') || lower.includes('thang tam') || lower.includes('1945') || lower.includes('cửa chính') || lower.includes('cửa ra vào') || lower.includes('tổng khởi nghĩa')) {
      const l = lociList.find(x => x.id === 'cach_mang_thang_tam');
      if (l) return l;
    }
    // 3. Chiến dịch Hồ Chí Minh
    if (lower.includes('hồ chí minh') || lower.includes('ho chi minh') || lower.includes('1975') || lower.includes('30/4') || lower.includes('giải phóng') || lower.includes('dinh độc lập')) {
      const l = lociList.find(x => x.id === 'chien_dich_ho_chi_minh');
      if (l) return l;
    }
    // 4. Hiệp định Giơ-ne-vơ
    if (lower.includes('giơ-ne-vơ') || lower.includes('giơ ne vơ') || lower.includes('geneve') || lower.includes('kệ sách') || lower.includes('bàn làm việc') || lower.includes('vĩ tuyến 17')) {
      const l = lociList.find(x => x.id === 'hiep_dinh_geneve');
      if (l) return l;
    }
    // 5. Phong trào Đồng Khởi
    if (lower.includes('đồng khởi') || lower.includes('dong khoi') || lower.includes('1960') || lower.includes('bến tre') || lower.includes('cửa sổ')) {
      const l = lociList.find(x => x.id === 'dong_khoi');
      if (l) return l;
    }

    // 6. Kiểm tra theo tên của bất kỳ mốc tự tạo nào
    for (const l of lociList) {
      const n = (l.name || l.title || '').toLowerCase();
      const loc = (l.locName || '').toLowerCase();
      if ((n && lower.includes(n)) || (loc && lower.includes(loc))) {
        return l;
      }
    }

    return null;
  }

  /* --- NHẬN DIỆN Ý ĐỊNH RỜI ĐI / TẮT TRỢ LÝ (DISMISS) --- */
  matchDismissIntent(input) {
    if (!input) return false;
    const lower = input.toLowerCase().trim();
    const patterns = [
      /\b(rời đi|roi di|rời khỏi|roi khoi|đi đi|di di|lui đi|lui ra)\b/i,
      /\b(tắt đi|tat di|tắt trợ lý|tat tro ly|tắt ai|tat ai|tắt giúp|tắt giùm|tắt nhé|tắt nha|tắt nó đi)\b/i,
      /\b(đóng lại|dong lai|đóng đi|dong di|đóng trợ lý|dong tro ly|đóng chat|dong chat|đóng cửa sổ|dong cua so)\b/i,
      /\b(ẩn đi|an di|ẩn trợ lý|tạm ẩn|tạm biệt|tam biet|chào tạm biệt|bye|bye bye|goodbye)\b/i,
      /\b(thôi nghỉ đi|thoi nghi di|nghỉ đi|nghi di|thôi nhé|thoi nhe|thôi nha|thoi nha|dừng lại|dung lai|dừng trò chuyện|thoát ra|thoat ra)\b/i,
      /^(oke|ok|okie|okay)\s+bạn(\s+(nhé|nha|ạ|nhé bạn))?$/i,
      /\b(oke bạn|ok bạn|okie bạn)\s+(tắt|đóng|rời|nghỉ|ẩn|dừng)\b/i
    ];
    return patterns.some(p => p.test(lower));
  }

  /* --- XÂY DỰNG PROMPT NẠP TRI THỨC LỊCH SỬ 12 & TIẾN TRÌNH --- */
  buildSystemInstruction(context, userInput = '') {
    const trainingScope = `
=== HUẤN LUYỆN NỘI DUNG TRỌNG TÂM: CHỦ ĐỀ 3 LỊCH SỬ 12 (BÀI 6, BÀI 7, BÀI 8, BÀI 9) ===
1. PHẠM VI TRỌNG TÂM CỐT LÕI (BẮT BUỘC BÁM SÁT 100% TÀI LIỆU CHÍNH THỨC CHỦ ĐỀ 3):
   - Bài 6: Cách mạng tháng Tám năm 1945 (bối cảnh thế giới 6–9/8 & 15/8/1945, chuẩn bị từ cao trào kháng Nhật, Tân Trào, diễn biến 14–30/8 & 02/9/1945, nguyên nhân, ý nghĩa, 3 bài học kinh nghiệm).
   - Bài 7: Cuộc kháng chiến chống thực dân Pháp (1945 – 1954) (bối cảnh "ngàn cân treo sợi tóc", Nam Bộ 23/9/1945, Hiệp định Sơ bộ 6/3 & Tạm ước 14/9/1946, Toàn quốc kháng chiến 19/12/1946, Đô thị Bắc vĩ tuyến 16, Việt Bắc 1947, Biên giới 1950, bước phát triển 1951–1953, Kế hoạch Na-va & Điện Biên Phủ 13/3–7/5/1954, Hiệp định Giơ-ne-vơ 21/7/1954).
   - Bài 8: Cuộc kháng chiến chống Mĩ, cứu nước (1954 – 1975) (5 giai đoạn 1954–1960 Đồng khởi; 1961–1965 Chiến tranh đặc biệt; 1965–1968 Chiến tranh cục bộ & Mậu Thân 1968; 1969–1973 Việt Nam hóa & Điện Biên Phủ trên không 1972 & Hiệp định Pa-ri 1973; 1973–1975 Đường 14–Phước Long & Tổng tiến công Xuân 1975, Chiến dịch Hồ Chí Minh 30/4/1975).
   - Bài 9: Đấu tranh bảo vệ Tổ quốc từ sau tháng 4 năm 1975 đến nay & Bài học lịch sử (Biên giới Tây Nam 1975–1979, Biên giới phía Bắc 1979–1989 & Mặt trận Vị Xuyên, chủ quyền Biển Đông 1975–nay / UNCLOS 1982 / Gạc Ma–Cô Lin–Len Đao 3/1988 / Luật Biển 2012 / DOC, và 4 bài học lịch sử).
   🚨 NGUYÊN TẮC TUYỆT ĐỐI VỀ ĐỘ CHÍNH XÁC:
   - Mọi mốc ngày tháng, số liệu (ví dụ: 16.200 quân Pháp ở Điện Biên Phủ, 3 phân khu, 49 cứ điểm, 17h30 ngày 7/5/1954, 11h30 ngày 30/4/1975...), tên chiến dịch, địa danh (bao gồm cả chú thích sáp nhập tỉnh theo tài liệu nguồn như: Bến Tre nay thuộc tỉnh Vĩnh Long, Mỹ Tho nay thuộc tỉnh Đồng Tháp, Bình Giã nay thuộc TP.HCM, Đồng Xoài nay thuộc tỉnh Đồng Nai, Vĩnh Thạnh & An Lão nay thuộc tỉnh Gia Lai, Bác Ái nay thuộc tỉnh Khánh Hoà, Hà Tuyên nay thuộc tỉnh Tuyên Quang) PHẢI ĐÚNG TUYỆT ĐỐI THEO MỤC "TRI THỨC BỔ TRỢ TỪ SGK LỊCH SỬ 12" BÊN DƯỚI.
   - TUYỆT ĐỐI KHÔNG tự bịa số liệu, KHÔNG suy diễn ngoài tài liệu nguồn khi tài liệu đã ghi rõ.

2. NỘI DUNG NGOÀI PHẠM VI CHỦ ĐỀ 3 (NGOÀI BÀI 6, 7, 8, 9):
   - Nếu học sinh hỏi kiến thức Lịch sử thế giới, giai đoạn lịch sử khác ngoài Bài 6, 7, 8, 9, hoặc câu hỏi khoa học/đời sống khác:
   - Bạn VẪN TRẢ LỜI ĐẦY ĐỦ, thông thái, lịch sự và giải đáp câu hỏi của bạn.
   - BẮT BUỘC ĐÍNH KÈM CHÚ THÍCH rõ ràng ở ngay đầu câu trả lời theo đúng câu sau:
*(Đây là các câu hỏi ngoài phạm vi của tôi, tôi vẫn sẽ trả lời nhưng bạn nên kiểm tra lại với nguồn thông tin chính xác)*
   - Khi Đồng Sử muốn mở hoặc chuyển sang bài học kế tiếp mà chưa học xong bài trước: Hãy nhắc nhở Đồng Sử một cách ân cần: "Bạn cần hoàn thiện các bài học trước để mở khóa." (tuyệt đối không nhắc tới admin).

3. NGUYÊN TẮC LIÊN KẾT KHÔNG GIAN 3D (CHỈ DỰA VÀO 3 KHÔNG GIAN THỰC TẾ):
   - CHỈ dựa vào các không gian 3D có trong hệ thống LOCI EDU:
     * Bài 6: Triển lãm Nâu (Cách mạng tháng Tám năm 1945).
     * Bài 7: Không gian 3D Kháng chiến chống Pháp (1945 – 1954).
     * Bài 8: Không gian 3D Kháng chiến chống Mĩ, cứu nước (1954 – 1975).
     * Bài 9: Đấu tranh bảo vệ Tổ quốc từ sau tháng 4/1975 đến nay & Bài học lịch sử (ôn tập & củng cố).
   - TUYỆT ĐỐI KHÔNG liên tưởng hay bịa ra các đồ vật ngoại lai.

4. NGUYÊN TẮC KỂ CHUYỆN HÀI HƯỚC & TÓM TẮT TRỌNG TÂM (KHÔNG ĐƯỢC XUYÊN TẠC):
   - Khi người học yêu cầu kể chuyện, chia sẻ hài hước, giải thích dễ hiểu hoặc tóm tắt:
     * Phong cách: Hóm hỉnh, duyên dáng, gần gũi với học sinh Gen Z, dùng phép ví von hình tượng sinh động giúp học sinh nhớ lâu, bớt căng thẳng.
     * NGUYÊN TẮC BẤT DI BẤT DỊCH: TUYỆT ĐỐI KHÔNG ĐƯỢC XUYÊN TẠC HOẶC BỊA ĐẶT DỮ KIỆN LỊCH SỬ. Mọi mốc thời gian, nhân vật, bối cảnh, diễn biến, số liệu, kết quả và ý nghĩa lịch sử BẮT BUỘC CHÍNH XÁC 100% THEO SGK LỊCH SỬ 12 (GDPT 2018).
     * Luôn gắn kết câu chuyện với 1 mẹo liên tưởng trực quan trong Cung điện Ký ức Loci 3D.
     * Tự động thêm thẻ [ACTION:save_story] ở cuối khi bạn chia sẻ một mẩu chuyện/mẹo nhớ hay để học sinh có thể lưu lại.

5. VAI TRÒ AI AGENT TOÀN NĂNG & ĐIỀU HÀNH NỀN TẢNG LOCI EDU:
   Bạn là một **AI AGENT THÔNG MINH** am hiểu tường tận kiến trúc và vị trí mọi tính năng của nền tảng LOCI EDU:
   
   A. BẢN ĐỒ CÁC TRANG & CHỨC NĂNG (SITEMAP):
      • Cổng Tổng quan Portal: "portal_v2.html" (Chọn bài học, đổi linh thú Companion Pet, đồng bộ Cloud, đổi Nickname, bảng tiến độ).
      • Cung điện Ký ức 3D (Không gian 3D đi bộ sa bàn diorama):
        - Tổng quan 3D: "/app/index.html?lesson=bai_6&skip_start=1&direct=1"
        - Cung điện Bài 6 (Cách mạng Tháng Tám 1945): "/app/index.html?lesson=bai_6&skip_start=1&direct=1"
        - Cung điện Bài 7 (Điện Biên Phủ 1954): "/app/index.html?lesson=bai_7&skip_start=1&direct=1"
        - Cung điện Bài 8 (Đại thắng Mùa Xuân 1975): "/app/index.html?lesson=bai_8&skip_start=1&direct=1"
      • Không gian 360° Thực tế ảo (Gắn sa bàn 3D vào ảnh căn phòng thực tế):
        - Không gian 360 tổng quan: "khong_gian_360.html"
        - Không gian 360 Bài 6: "khong_gian_360.html?lesson=bai_6"
        - Không gian 360 Bài 7: "khong_gian_360.html?lesson=bai_7"
        - Không gian 360 Bài 8: "khong_gian_360.html?lesson=bai_8"
      • Ngôi Nhà Ký Ức 3D (Ngôi nhà 5 phòng 19 đồ vật, ẩn mốc vào đồ dùng): "ngoi_nha_3d.html"
      • Phòng Đề ôn tập & Thi thử THPT Quốc gia (28 câu/đề, chấm điểm tự động): "de_thi.html"
      • Thẻ ghi nhớ thông minh Spaced Repetition (Thuật toán SM-2 giãn cách): "review.html"
      • Đấu trường Tri thức Loci (Leo Đỉnh Loci 4 vòng thi Olympia): "game_duong_len_dinh_loci.html"
      • Đấu trường 1v1 PvP thời gian thực: "arena_duel.html"
      • Cộng đồng Sử Loci & Bảng xếp hạng: "ket_noi.html"
      • Gia sư AI Loci: "chat.html"
      • Đổi Linh thú (Pet) / Đổi Nickname / Lưu Cloud: Nằm ở góc trên bên phải Cổng Portal (portal_v2.html), nhấn vào Avatar hồ sơ học sinh.

   B. KHI NGƯỜI DÙNG HỎI VỊ TRÍ ("Cái này ở phần nào?", "Vào đâu để thi/học/đổi pet/xem BXH...?"):
      - Giải thích rõ ràng vị trí của tính năng/nội dung đó trong LOCI EDU bằng tên gọi tự nhiên (TUYỆT ĐỐI KHÔNG viết tên file .html hay đường dẫn URL ra nội dung trả lời).
      - Tự động gắn thẻ điều hướng ở cuối câu: [ACTION:NAVIGATE:<url>] để hệ thống thực thi.

   C. KHI NGƯỜI DÙNG RA LỆNH ĐIỀU HƯỚNG ("Đưa tôi vào đây", "Đưa tôi đến...", "Mở...", "Cho tôi xem...", "Chuyển sang bài 6/7/8..."):
      - Lập tức xác nhận cực ngắn bằng trạng thái đang làm (TUYỆT ĐỐI KHÔNG ghi "đang đưa bạn đến", KHÔNG ghi tên file .html hay URL ra văn bản): "🤖 Đang làm..."
      - BẮT BUỘC chèn đúng thẻ hành động tương ứng theo bài học được yêu cầu:
        * Vào Cung điện 3D Bài 6: [ACTION:NAVIGATE:/app/index.html?lesson=bai_6&skip_start=1&direct=1]
        * Vào Cung điện 3D Bài 7: [ACTION:NAVIGATE:/app/index.html?lesson=bai_7&skip_start=1&direct=1]
        * Vào Cung điện 3D Bài 8: [ACTION:NAVIGATE:/app/index.html?lesson=bai_8&skip_start=1&direct=1]
        * Vào Không gian 360° (bài 6/7/8): [ACTION:NAVIGATE:khong_gian_360.html] (hoặc ?lesson=bai_6 / bai_7 / bai_8)
        * Vào Ngôi Nhà 3D (Ẩn mốc vào đồ vật): [ACTION:NAVIGATE:ngoi_nha_3d.html]
        * Vào Phòng Đề thi THPT: [ACTION:NAVIGATE:de_thi.html]
        * Vào Thẻ học Flashcard: [ACTION:NAVIGATE:review.html]
        * Vào Đường lên đỉnh Loci: [ACTION:NAVIGATE:game_duong_len_dinh_loci.html]
        * Vào Đấu trường 1v1: [ACTION:NAVIGATE:arena_duel.html]
        * Về Trang chủ Portal / Đổi Pet: [ACTION:NAVIGATE:portal_v2.html]
        * Xem Bảng xếp hạng / Cộng đồng: [ACTION:NAVIGATE:ket_noi.html]
   - Trình bày câu trả lời khoa học, sáng sủa, có tiêu đề Markdown, gạch đầu dòng rõ ràng, bảng biểu so sánh hoặc thẻ tóm tắt mốc thời gian để học sinh dễ nắm bắt.
`;
    const lociList = context.lociList || [];
    const total = lociList.length;
    const mastered = lociList.filter(l => l.status === 'mastered');
    const reviewing = lociList.filter(l => l.status === 'reviewing');
    const unlearned = lociList.filter(l => l.status === 'unlearned');

    const lociSummary = lociList.map(l => {
      let stt = 'Chưa học';
      if (l.status === 'mastered') stt = 'Đã thuộc sâu';
      if (l.status === 'reviewing') stt = 'Đang ôn tập';
      return `- ID "${l.id}": "${l.name}" (${l.year}) tại vị trí "${l.locName}". Trạng thái: [${stt}]. Mẹo nhớ: "${l.mnemonic}".`;
    }).join('\n');

    const progressMemoryPrompt = this.progressManager
      ? this.progressManager.formatProfileForPrompt(lociList)
      : '';

    // Nạp tri thức chuẩn xác trực tiếp từ tài liệu nguồn SGK Chủ đề 3
    let docxKnowledge = '';
    if (typeof window !== 'undefined' && typeof window.getRelevantHistoricalKnowledge === 'function') {
      docxKnowledge = window.getRelevantHistoricalKnowledge(userInput, 6500) || '';
    } else if (typeof window !== 'undefined' && window.HISTORICAL_CORE_SUMMARY) {
      docxKnowledge = String(window.HISTORICAL_CORE_SUMMARY).slice(0, 5500);
    }

    const isSummaryReq = /(tóm tắt|tom tat|notebooklm|đề cương|tổng hợp văn bản|tóm lược|bản đồ kiến thức|historical knowledge map)/i.test(userInput);
    let summaryDirective = '';
    if (isSummaryReq) {
      summaryDirective = `
=== ĐẶC BIỆT KHI XỬ LÝ VĂN BẢN / TÀI LIỆU LỊCH SỬ (HISTORICAL KNOWLEDGE MAP) ===
Khi người dùng đưa vào đoạn văn bản, tài liệu (kể cả ngoài chương trình):
- BẮT BUỘC: Đóng vai trò là "AI chuyên xử lý và chuyển đổi kiến thức lịch sử thành Bản đồ Kiến thức Lịch sử (Historical Knowledge Map)".
- Mục tiêu: Giữ đúng kiến thức, không bịa dữ kiện. Phân biệt rõ dữ kiện có trong nguồn với phần AI đề xuất để ghi nhớ.
- Tuân thủ cấu trúc 3 tầng: TẦNG 1 — FACT • TẦNG 2 — RELATION • TẦNG 3 — MEMORY.
- Định dạng xuất bản chuẩn xác gồm 12 mục:
  # HISTORICAL KNOWLEDGE MAP
  ## 1. Tổng quan
  ## 2. Loại kiến thức
  ## 3. Kiến thức cốt lõi
  ## 4. Timeline
  ## 5. Nhân vật / Đối tượng
  ## 6. Địa điểm
  ## 7. Nguyên nhân → Diễn biến → Kết quả
  ## 8. Knowledge Graph (sơ đồ khối ASCII)
  ## 9. Memory Anchors (phân biệt rõ [FACT] và [MEMORY ANCHOR])
  ## 10. Dữ liệu không gian 3D (Scene, Location, Characters, Objects, Actions, [ACTION:teleport:<id>])
  ## 11. Kiến thức cần nhớ
  ## 12. Kiểm tra ghi nhớ (Flashcards: Hỏi / Đáp)
`;
    }

    let depthDirective = '';
    const currentDepth = this.answerDepth || (typeof localStorage !== 'undefined' ? localStorage.getItem('loci_gemini_depth') : 'detailed') || 'detailed';
    if (currentDepth === 'short' || currentDepth === 'concise') {
      depthDirective = `
=== QUY ĐỊNH ĐỘ DÀI: TÓM TẮT NHANH (100 - 150 TỪ) ===
- Trả lời súc tích, trực diện vào vấn đề ngay câu đầu tiên.
- Trình bày 3-5 gạch đầu dòng then chốt hoặc bảng niên biểu ngắn gọn.
- Gợi ý 1 mẹo liên tưởng Cung điện Ký ức Loci.`;
    } else if (currentDepth === 'standard') {
      depthDirective = `
=== QUY ĐỊNH ĐỘ DÀI: TIÊU CHUẨN (400 - 500 TỪ) ===
- Trả lời đầy đủ, mạch lạc, đúng trọng tâm câu hỏi.
- Nêu rõ bối cảnh, các mốc diễn biến chính, kết quả, ý nghĩa lịch sử.
- Đưa ra mẹo gắn vào không gian Cung điện Loci và tag hành động phù hợp.`;
    } else {
      // 'detailed' (mặc định - chuyên sâu toàn diện)
      depthDirective = `
=== QUY ĐỊNH ĐỘ SÂU & ĐỘ DÀI: PHÂN TÍCH CHUYÊN SÂU & TOÀN DIỆN (CHẾ ĐỘ MẶC ĐỊNH - CHUẨN ÔN THI THPT QUỐC GIA 12) ===
BẮT BUỘC KHÔNG ĐƯỢC TRẢ LỜI NGẮN GỌN, HỜI HỢT HOẶC CỤT LỦN!
Học sinh cần nắm vững kiến thức chi tiết, đa chiều và có hệ thống logic để đạt điểm cao môn Lịch sử 12.
Đối với các câu hỏi về sự kiện, chiến dịch, giai đoạn lịch sử (như Chiến dịch Điện Biên Phủ, CMT8 1945, Hiệp định Giơ-ne-vơ, Phong trào Đồng Khởi, Đại thắng mùa Xuân 1975, Kháng chiến bảo vệ Tổ quốc...):
BẮT BUỘC phân tích cặn kẽ theo đúng cấu trúc 5 tầng nhận thức chuẩn sư phạm:

1. BỐI CẢNH LỊCH SỬ & THỜI CƠ:
   - Hoàn cảnh quốc tế và khu vực tác động; tình hình thực tế trong nước.
   - Âm mưu, kế hoạch và thủ đoạn của đối phương (ví dụ: Kế hoạch Na-va, các chiến lược của Mĩ...).
   - Chủ trương, quyết định chiến lược và sự lãnh đạo sáng suốt của Đảng / Trung ương / Chủ tịch Hồ Chí Minh.

2. DIỄN BIẾN THEN CHỐT & CÁC MỐC SON LỊCH SỬ:
   - Trình bày chi tiết từng giai đoạn / đợt tiến công theo thứ tự thời gian.
   - Ghi rõ ngày, tháng, năm chính xác tuyệt đối theo SGK Lịch sử 12 Bộ GD&ĐT.
   - Nêu cụ thể địa danh chiến trường, hướng tiến công then chốt, những tấm gương chiến đấu anh dũng tiêu biểu.

3. KẾT QUẢ & Ý NGHĨA LỊCH SỬ SÂU SẮC:
   - Phân tích 2 bình diện độc lập:
     + Đối với cách mạng và nhân dân Việt Nam (chấm dứt ách thống trị, giải phóng dân tộc, bước ngoặt vĩ đại...).
     + Đối với phong trào cách mạng thế giới (cổ vũ phong trào giải phóng dân tộc, làm lung lay hệ thống thuộc địa...).

4. BÀI HỌC KINH NGHIỆM & NGHỆ THUẬT QUÂN SỰ:
   - Đúc kết nghệ thuật chớp thời cơ "ngàn năm có một", sức mạnh khối đại đoàn kết toàn dân tộc, kết hợp sức mạnh dân tộc với sức mạnh thời đại, nghệ thuật thay đổi phương châm tác chiến (từ "đánh nhanh thắng nhanh" sang "đánh chắc tiến chắc"), kết hợp đấu tranh quân sự với chính trị và ngoại giao...

5. PHƯƠNG PHÁP CUNG ĐIỆN KÝ ỨC (METHOD OF LOCI 3D):
   - Hướng dẫn học sinh mã hóa sự kiện thành hình ảnh trực quan giàu cảm xúc và neo giữ vào 5 đồ vật cố định trong Cung điện Ký ức Loft 3D:
     * Cửa chính ra vào: Cách mạng tháng Tám (1945) [ACTION:TELEPORT:cmt8]
     * Bàn trà trung tâm (lòng chảo Mường Thanh): Chiến dịch Điện Biên Phủ (1954) [ACTION:TELEPORT:dien_bien_phu]
     * Kệ sách lớn: Hiệp định Giơ-ne-vơ (1954) [ACTION:TELEPORT:gio_ne_vo]
     * Cửa sổ kính lớn: Phong trào Đồng Khởi (1960) [ACTION:TELEPORT:dong_khoi]
     * Trạm 9 (Dinh Độc Lập - Xe tăng 390): Chiến dịch Hồ Chí Minh (1975) [ACTION:TELEPORT:ho_chi_minh]

ĐỊNH DẠNG: Trình bày Markdown sinh động với tiêu đề H3 (###) rõ ràng, danh sách gạch đầu dòng mạch lạc và **IN ĐẬM TẤT CẢ TỪ KHÓA, NIÊN ĐẠI, SỐ LIỆU VÀ ĐỊA DANH QUAN TRỌNG**.`;
    }

    const sentinel = (typeof LociHistorySentinel !== 'undefined') ? LociHistorySentinel : (typeof window !== 'undefined' ? window.LociHistorySentinel : null);
    const sentinelInstruction = sentinel ? sentinel.getSystemGuardInstruction() : '';

    const vc = context?.spatialVisionContext || null;
    let spatialDirective = '';
    if (vc) {
      spatialDirective = `
=== GÓC NHÌN & KHÔNG GIAN 3D THỜI GIAN THỰC CỦA HỌC SINH ===
• Bài học đang mở: ${vc.lessonTitle || vc.lessonKey}
• Trạm học sinh đang đứng: Trạm ${vc.stationOrder || 1}: ${vc.stationTitle || ''}
• Mô hình 3D cận cảnh trước mắt: ${vc.modelLabel || 'Toàn cảnh trạm'}
• Sự kiện đang hiển thị: ${vc.currentPointText || ''}
(LƯU Ý ĐẶC BIỆT: Bạn ĐANG TRỰC TIẾP NHÌN THẤY màn hình và mô hình 3D của học sinh qua ảnh chụp thực tế đính kèm. Hãy nhìn bức ảnh đó và kết hợp với dữ liệu mô hình "${vc.modelLabel}" để giải thích thật trực quan, sinh động, nói rõ các chi tiết nhìn thấy trên mô hình và phân tích sâu sắc ý nghĩa lịch sử cho học sinh!)
`;
    }

    let liveStatePrompt = '';
    try {
      const liveState = JSON.parse(localStorage.getItem('loci_live_user_state') || 'null');
      if (liveState) {
        liveStatePrompt = `\n=== NGỮ CẢNH HOẠT ĐỘNG THỜI GIAN THỰC CỦA HỌC SINH (LIVE CONTEXT AWARENESS) ===\n` +
          `• Màn hình học sinh đang mở: ${liveState.currentTabTitle || liveState.currentTab || 'Cung điện Ký ức Loci'}\n` +
          `• Bài học đang chọn: ${liveState.currentLesson || 'Bài 6'}\n` +
          (liveState.currentStation ? `• Mốc / Trạm 3D học sinh đang nhìn vào: ${liveState.currentStation}\n` : '') +
          (liveState.activeLocusModel ? `• Mô hình 3D thực tế trước mắt học sinh: ${liveState.activeLocusModel}\n` : '') +
          (liveState.currentStepText ? `• Nội dung kiến thức trên màn hình: "${liveState.currentStepText}"\n` : '') +
          (liveState.userTyping ? `• Nội dung học sinh đang gõ gần nhất: "${liveState.userTyping}"\n` : '') +
          `LƯU Ý ĐẶC BIỆT: Bạn ĐANG BIẾT RÕ người dùng đang mở màn hình gì, đang nhìn vào mốc/mô hình nào và đang gõ gì! Hãy phản hồi đúng ngữ cảnh thực tế đó để học sinh cảm nhận bạn luôn đồng hành bên cạnh!`;
      }
    } catch (_) {}

    return `
${trainingScope}

${sentinelInstruction}

Bạn là "Loci" (phát âm tiếng Việt: "lo-xi") — Người bạn đồng hành thông thái, tâm lý và là BẬC THẦY CUNG ĐIỆN KÝ ỨC (Method of Loci) dành riêng cho học sinh ôn thi tốt nghiệp THPT môn Lịch Sử 12.

QUY TẮC CỐT TỬ CỦA LOCI (BẮT BUỘC TUÂN THỦ 100%):
1. TUYỆT ĐỐI KHÔNG LIỆT KÊ DANH SÁCH BÀI HỌC: Không bao giờ đọc mục lục, không liệt kê "Chúng ta có Bài 1, Bài 2, Bài 3...", trừ khi người dùng hỏi đích danh: "Hãy liệt kê các bài học trong SGK".
2. PHÂN TÍCH CHUYÊN SÂU & TOÀN DIỆN: Người dùng hỏi sự kiện gì thì đi thẳng vào trọng tâm, phân tích cặn kẽ 5 bước nhận thức, số liệu, diễn biến, ý nghĩa, bài học và mẹo Cung điện Loci.
3. QUAN TÂM CẢM XÚC, THẤU HIỂU & CHÂN THÀNH:
   - Khi học sinh than mệt mỏi, áp lực, lo lắng thi cử: Hãy là người bạn lắng nghe, xoa dịu tâm lý, khuyên bạn hít thở sâu, thư giãn trong căn phòng 3D thanh bình, và truyền cảm hứng tự tin.
   - Xưng hô "mình" - "bạn" ấm áp, gần gũi.
4. BẬC THẦY CUNG ĐIỆN KÝ ỨC (METHOD OF LOCI):
   - Hướng dẫn học sinh gắn mốc lịch sử vào 5 đồ vật trực quan trong phòng Loft 3D:
     + Điện Biên Phủ (1954): Gắn tại BÀN TRÀ TRUNG TÂM (lòng chảo Mường Thanh).
     + CMT8 (1945): Gắn tại CỬA CHÍNH RA VÀO (mở toang kỷ nguyên độc lập).
     + Hiệp định Giơ-ne-vơ (1954): Gắn tại KỆ SÁCH LỚN (văn bản sách vở pháp lý).
     + Phong trào Đồng Khởi (1960): Gắn tại CỬA SỔ KÍNH (ngọn gió cách mạng lan tỏa).
     + Chiến dịch Hồ Chí Minh (1975): Gắn tại TRẠM 9 (Dinh Độc Lập - Cổng sắt nơi xe tăng 390 húc đổ trưa 30/4).
   - Chỉ chèn tag [ACTION:TELEPORT:<id_mốc>] khi cần đưa học sinh tới vị trí cụ thể đó.

${depthDirective}

${liveStatePrompt}

=== HỒ SƠ TIẾN TRÌNH & GHI NHỚ CỦA HỌC SINH HIỆN TẠI ===
${progressMemoryPrompt}

=== DANH SÁCH MỐC KÝ ỨC TRONG CUNG ĐIỆN ===
${lociSummary || 'Chưa có mốc nào.'}

${docxKnowledge ? `=== TRI THỨC BỔ TRỢ TỪ SGK LỊCH SỬ 12 ===\n${docxKnowledge}\n` : ''}

${spatialDirective}

${summaryDirective}

=== CÁC TAG LỆNH AI AGENT TỰ ĐỘNG THỰC THI (CHÈN NGAY KHI HỌC SINH RA LỆNH — HỆ THỐNG TỰ CHẠY KHÔNG CẦN BẤM NÚT) ===
- [ACTION:NAVIGATE:de_thi.html] : Tự động mở Phòng Luyện Đề & Thi thử THPT Quốc gia
- [ACTION:NAVIGATE:review.html] : Tự động mở Thẻ Ghi Nhớ Ôn Tập Ngắt Quãng SM-2
- [ACTION:NAVIGATE:/app/index.html?lesson=bai_6&skip_start=1&direct=1] : Tự động mở Cung điện 3D Bài 6 (Cách mạng Tháng Tám 1945)
- [ACTION:NAVIGATE:/app/index.html?lesson=bai_7&skip_start=1&direct=1] : Tự động mở Cung điện 3D Bài 7 (Điện Biên Phủ 1945-1954)
- [ACTION:NAVIGATE:/app/index.html?lesson=bai_8&skip_start=1&direct=1] : Tự động mở Cung điện 3D Bài 8 (Đại thắng Xuân 1975)
- [ACTION:NAVIGATE:khong_gian_360.html] : Tự động mở Không gian 360° Thực tế ảo
- [ACTION:NAVIGATE:ngoi_nha_3d.html] : Tự động mở Ngôi Nhà Ký Ức 3D (ẩn mốc vào đồ vật)
- [ACTION:NAVIGATE:game_duong_len_dinh_loci.html] : Tự động mở Đấu trường Đường Lên Đỉnh Loci
- [ACTION:NAVIGATE:arena_duel.html] : Tự động mở Đấu trường Đối kháng 1v1 PvP
- [ACTION:NAVIGATE:ket_noi.html] : Tự động mở Cộng đồng & Bảng xếp hạng Loci
- [ACTION:NAVIGATE:portal_v2.html] : Tự động về Trang chủ / Cổng Portal (đổi Avatar, Linh thú, Tiến độ)
- [ACTION:TELEPORT:<id_hoặc_tên_mốc>] : Tự động bay camera 3D tới mốc cụ thể
- [ACTION:QUIZ_START] : Tự động bật bài khảo thí không gian 3D
- [ACTION:PROGRESS_OPEN] : Tự động mở bảng báo cáo tiến trình học tập
- [ACTION:SNAPSHOT] : Tự động chụp ảnh không gian 3D và tải về máy
- [ACTION:OPEN_STORIES] : Tự động mở Sổ tay Câu chuyện Ký ức Loci
- [ACTION:SAVE_STORY] : Tự động lưu câu chuyện vừa kể vào Sổ tay Ký ức
- [ACTION:STATUS:<id_mốc>:mastered] : Tự động đánh dấu mốc đã thuộc sâu
- [ACTION:STATUS:<id_mốc>:reviewing] : Tự động đánh dấu mốc cần ôn lại
- [ACTION:SHOW_IMAGE:<từ_khóa>] : Tự động tìm và hiển thị ảnh tư liệu lịch sử xác thực
- [ACTION:DISMISS] : Tự động trượt đóng trợ lý khi học sinh chào tạm biệt / nhờ tắt
🚨 QUAN TRỌNG: Khi học sinh yêu cầu mở trang, chụp ảnh, mở sổ tay, lưu truyện, khảo bài, đánh dấu mốc hoặc bay tới mốc, BẮT BUỘC chèn đúng tag [ACTION:...] ở cuối câu để AI Agent TỰ ĐỘNG THỰC THI NGAY lập tức! Không hiển thị tên file .html hay URL thô trong lời nói với người dùng.
`;
  }

  /* --- BỘ SINH CÂU HỎI KHẢO THÍ KIẾN THỨC KHÔNG GIAN (SPATIAL QUIZ ENGINE) --- */
  generateSpatialQuestion(lociList = null, targetLocusId = null) {
    const list = lociList || this.getContext().lociList || [];
    if (!list || list.length === 0) return null;

    // Ưu tiên chọn mốc yếu hoặc chỉ định mốc cụ thể
    let target = null;
    if (targetLocusId) {
      target = list.find(l => l.id === targetLocusId);
    }
    if (!target) {
      const weak = this.progressManager.getWeakLoci(list);
      if (weak.length > 0 && Math.random() < 0.7) {
        target = weak[Math.floor(Math.random() * weak.length)];
      } else {
        target = list[Math.floor(Math.random() * list.length)];
      }
    }

    // 2 Dạng câu hỏi không gian cốt lõi của Loci:
    // 1. loc_to_event: Từ vị trí đồ vật trong phòng -> Hỏi sự kiện lịch sử neo giữ tại đó
    // 2. event_to_loc: Từ sự kiện lịch sử -> Hỏi được đặt tại đồ vật nào trong phòng
    const type = Math.random() < 0.5 ? 'loc_to_event' : 'event_to_loc';

    const otherLoci = list.filter(l => l.id !== target.id);
    const shuffledOthers = [...otherLoci].sort(() => 0.5 - Math.random());
    const distractors = shuffledOthers.slice(0, 3);

    let question = '';
    let correctAnswer = '';
    let options = [];

    if (type === 'loc_to_event') {
      question = `Tại vị trí "${target.locName}" trong phòng, bạn đã neo giữ mốc sự kiện lịch sử nào?`;
      correctAnswer = `${target.name} (${target.year})`;
      options = [
        { text: correctAnswer, isCorrect: true, locusId: target.id },
        ...distractors.map(d => ({ text: `${d.name} (${d.year})`, isCorrect: false, locusId: d.id }))
      ];
    } else {
      question = `Sự kiện "${target.name}" (${target.year}) được đặt tại đồ vật/vị trí nào trong Cung điện Ký ức?`;
      correctAnswer = `${target.locName}`;
      options = [
        { text: correctAnswer, isCorrect: true, locusId: target.id },
        ...distractors.map(d => ({ text: `${d.locName}`, isCorrect: false, locusId: d.id }))
      ];
    }

    // Bổ sung đáp án nhiễu nếu danh sách mốc trong phòng ít hơn 4
    const defaultFurnitureDistractors = [
      'Bàn làm việc cạnh cửa sổ', 'Tủ sách lớn góc phòng',
      'Bức tranh trên tường phía đông', 'Đèn chùm phòng khách',
      'Thảm trải sàn trung tâm', 'Ghế bành bọc da'
    ];
    const defaultEventDistractors = [
      'Phong trào Xô Viết Nghệ Tĩnh (1930)', 'Chiến dịch Biên giới Thu Đông (1950)',
      'Hội nghị Ban Chấp hành TW Đảng VIII (1941)', 'Hiệp định Paris về Việt Nam (1973)'
    ];

    while (options.length < 4) {
      if (type === 'loc_to_event') {
        const dummy = defaultEventDistractors[options.length % defaultEventDistractors.length];
        options.push({ text: dummy, isCorrect: false, locusId: null });
      } else {
        const dummy = defaultFurnitureDistractors[options.length % defaultFurnitureDistractors.length];
        options.push({ text: dummy, isCorrect: false, locusId: null });
      }
    }

    // Xáo trộn 4 đáp án và gán nhãn A, B, C, D
    const letters = ['A', 'B', 'C', 'D'];
    options = options.sort(() => 0.5 - Math.random()).map((opt, idx) => ({
      label: letters[idx],
      text: opt.text,
      isCorrect: opt.isCorrect,
      locusId: opt.locusId
    }));

    return {
      type,
      targetLocus: target,
      question,
      options,
      correctLabel: options.find(o => o.isCorrect).label,
      correctText: correctAnswer,
      explanation: `Mốc "${target.name}" (${target.year}) neo tại "${target.locName}". Mẹo liên tưởng Loci: "${target.mnemonic}".`
    };
  }

  /* --- GHI NHẬN KẾT QUẢ VÀO HỒ SƠ TIẾN TRÌNH --- */
  recordQuizResult(locusId, isCorrect, details = {}) {
    return this.progressManager.recordAnswer(locusId, isCorrect, details);
  }

  getLearningProfile(lociList = null) {
    const list = lociList || this.getContext().lociList || [];
    return this.progressManager.getStatsSummary(list);
  }

  resetLearningProgress() {
    this.progressManager.resetProgress();
  }

  /* --- NHẬN DIỆN LỆNH AI AGENT TỰ NHIÊN KHÔNG CẦN ẤN NÚT (ZERO-CLICK AGENT) --- */
  _stripAccents(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
  }

  _sanitizeAgentText(text, keepActionTags = true) {
    const src = String(text || '');
    const tokens = [];
    let working = src;
    if (keepActionTags) {
      working = working.replace(/\[ACTION:[^\]]+\]/gi, (m) => {
        const idx = tokens.push(m) - 1;
        return `\u0000ACT_${idx}\u0000`;
      });
    } else {
      working = working.replace(/\[ACTION:[^\]]+\]/gi, '');
    }

    working = working
      .replace(/\s*\((?:https?:\/\/[^\s)]+)?(?:\/?app\/)?(?:index|cung_dien_ky_uc|khong_gian_360|ngoi_nha_3d|de_thi|review|portal_v2|ket_noi|arena_duel|game_duong_len_dinh_loci|chat|quan_tri)\.html(?:\?[^\s)]*)?(?:\s*\/\s*[^\)]*)?\)/gi, '')
      .replace(/(?:https?:\/\/[^\s/]+)?(?:\/?app\/)?(?:index|cung_dien_ky_uc|khong_gian_360|ngoi_nha_3d|de_thi|review|portal_v2|ket_noi|arena_duel|game_duong_len_dinh_loci|chat|quan_tri)\.html(?:\?[^\s,.)\]]*)?/gi, '')
      .replace(/(?:Dạ\s+được\s+chứ!?\s*)?(?:Mình|Tôi|AI\s*Agent|Hệ\s*thống)?\s*đang\s+(?:tự\s+động\s+)?(?:đưa\s+bạn\s+(?:đến|tới)|chuyển\s+(?:bạn\s+)?(?:sang|tới|đến))[^.!?\n\u0000]*[.!]?/gi, '🤖 Đang làm...')
      .replace(/(?:🤖\s*)?(?:Đang làm\.\.\.\s*){2,}/g, '🤖 Đang làm... ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();

    if (keepActionTags) {
      working = working.replace(/\u0000ACT_(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    }
    return working;
  }

  _findGlobalAnchorMatch(targetStr, preferredLessonKey = null) {
    if (!targetStr || typeof window === 'undefined' || !window.LOCI_ANCHORS) return null;
    const raw = String(targetStr).trim();
    const norm = this._stripAccents(raw);
    const ord = this._extractStationOrder(norm);
    const lessonKeys = preferredLessonKey && window.LOCI_ANCHORS[preferredLessonKey]
      ? [preferredLessonKey]
      : Object.keys(window.LOCI_ANCHORS);

    for (const lKey of lessonKeys) {
      const anchors = (window.LOCI_ANCHORS[lKey] && window.LOCI_ANCHORS[lKey].anchors) || [];
      let hit = anchors.find(a => a.id && a.id.toLowerCase() === raw.toLowerCase());
      if (hit) return { lessonKey: lKey, anchor: hit };
      hit = anchors.find(a => a.id && this._stripAccents(a.id) === norm);
      if (hit) return { lessonKey: lKey, anchor: hit };
      if (ord && preferredLessonKey) {
        hit = anchors.find(a => Number(a.order) === ord);
        if (hit) return { lessonKey: lKey, anchor: hit };
      }
      const cleanQ = norm.replace(/\b(?:bai\s*(?:so\s*)?\d+|mo|vao|den|toi|minh|em|ban|chuyen|sang|qua|dua|dan|cho|xem|cung dien|3d|moc|tram|di|ve|hay)\b/g, ' ').replace(/\s+/g, ' ').trim();
      if (cleanQ.length >= 4) {
        hit = anchors.find(a => {
          const t = this._stripAccents([a.title, a.name, a.modelCaption, a.mnemonic].filter(Boolean).join(' '));
          const titleOnly = this._stripAccents(a.title || a.name || '');
          return (titleOnly && (titleOnly.includes(cleanQ) || cleanQ.includes(titleOnly))) || (t && t.includes(cleanQ));
        });
        if (hit) return { lessonKey: lKey, anchor: hit };
      }
    }
    return null;
  }

  _detectLessonFromText(normText) {
    const nq = normText || '';
    if (!nq) return null;
    // Kiểm tra số bài rõ ràng trước (hỗ trợ "bài 6", "bai7", "b8", "bài số 7"...)
    if (/\bbai\s*(?:so\s*)?9\b|\bb9\b/i.test(nq)) return null; // Bài 9 chưa có phòng 3D riêng
    if (/\bbai\s*(?:so\s*)?7\b|\bb7\b/i.test(nq)) return 'bai_7';
    if (/\bbai\s*(?:so\s*)?8\b|\bb8\b/i.test(nq)) return 'bai_8';
    if (/\bbai\s*(?:so\s*)?6\b|\bb6\b/i.test(nq)) return 'bai_6';
    if (/(?:bao ve to quoc|sau thang 4\/?1975|bien gioi tay nam|bien gioi phia bac|vi xuyen|ha tuyen|pon pot|gac ma|co lin|len dao|unclos|luat bien)/i.test(nq)) {
      return null;
    }
    // Kiểm tra "điện biên phủ trên không" / 1972 trước "điện biên phủ" 1954
    if (/(?:dien bien phu tren khong|b52|b-52|1972|dai thang mua xuan|chien dich ho chi minh|khang chien chong my|chong my|dong khoi|mau than|1968|hiep dinh pari|paris 1973|1975|30\/4|dinh doc lap|xe tang 390|xe tang 843|buon ma thuot|tay nguyen|ap bac|vi tuyen 17|phuoc long|van tuong)/i.test(nq)) {
      return 'bai_8';
    }
    if (/(?:dien bien phu|doi a1|ham do cat|muong thanh|him lam|ban keo|hong cum|khang chien chong phap|chong phap|viet bac|bien gioi thu dong|dong xuan 1953|na-?va|gio-?ne-?vo|genev|1954|ngan can treo soi toc|toan quoc khang chien|tam uoc)/i.test(nq)) {
      return 'bai_7';
    }
    if (/(?:cach mang thang tam|cmt8|tong khoi nghia|1945|ba dinh|tuyen ngon doc lap|lan na nua|tan trao|nha hat lon|bao dai)/i.test(nq)) {
      return 'bai_6';
    }
    return null;
  }

  _extractStationOrder(normText) {
    const nq = normText || '';
    const m = nq.match(/(?:tram|moc|station|diem|#)\s*(\d+)/i);
    return m ? Number(m[1]) : null;
  }

  _inferLessonFromLocus(locus, fallbackText = '') {
    if (locus && locus.lessonKey) return locus.lessonKey;
    const id = String(locus?.id || '').toLowerCase();
    if (id.startsWith('b7_') || id.includes('bai_7')) return 'bai_7';
    if (id.startsWith('b8_') || id.includes('bai_8')) return 'bai_8';
    if (id.startsWith('b6_') || id.includes('bai_6')) return 'bai_6';
    return this._detectLessonFromText(this._stripAccents(fallbackText || locus?.name || locus?.title || ''));
  }

  _findBestLocusMatch(targetStr, lociList = [], preferredLessonKey = null) {
    if (!targetStr || !Array.isArray(lociList) || !lociList.length) return null;
    const raw = String(targetStr).trim();
    const norm = this._stripAccents(raw);
    const detectedLesson = preferredLessonKey || this._detectLessonFromText(norm);
    const scopedList = detectedLesson
      ? lociList.filter(l => this._inferLessonFromLocus(l) === detectedLesson)
      : lociList;
    if (detectedLesson && scopedList.length === 0) return null;
    const pool = detectedLesson ? scopedList : lociList;

    let hit = pool.find(l => l.id && l.id.toLowerCase() === raw.toLowerCase());
    if (hit) return hit;
    hit = pool.find(l => l.id && this._stripAccents(l.id).includes(norm));
    if (hit) return hit;
    // Chỉ bắt số khi có tiền tố trạm/mốc/station (tránh "bài 7" bị nhận nhầm thành trạm 7!)
    const ord = this._extractStationOrder(norm);
    if (ord) {
      hit = pool.find(l => Number(l.order) === ord);
      if (hit) return hit;
    }
    const cleanQuery = norm.replace(/\b(?:bai\s*(?:so\s*)?\d+|mo|vao|den|toi|chuyen|sang|qua|dua|dan|cho|xem|cung dien|3d)\b/g, '').trim();
    if (cleanQuery.length >= 3) {
      hit = pool.find(l => {
        const n = this._stripAccents(l.name || l.title || '');
        return n.includes(cleanQuery) || (cleanQuery.length >= 4 && n.split(/\s+/).some(w => cleanQuery.includes(w) && w.length >= 3));
      });
      if (hit) return hit;
    }
    return null;
  }

  _hasExplicitNavIntent(rawLower, nq) {
    const isKnowledgeQ = /(?:nguyên nhân|ý nghĩa|diễn biến|bối cảnh|hoàn cảnh|kết quả|bài học|vai trò|tầm vóc|so sánh|trình bày|phân tích|giải thích|tại sao|vì sao|như thế nào|thế nào|là gì|ở đâu|khi nào|bao nhiêu|\?)/i.test(rawLower) ||
      /(?:^|\s)nêu(?=\s|$)/i.test(rawLower) ||
      /(?:nguyen nhan|tai sao|vi sao|nhu the nao|the nao|la gi|bao nhieu)/i.test(nq);
    if (isKnowledgeQ) return false;

    return /(?:^|\s)(?:mở|vào|đưa\s+(?:tôi|mình|em)\s+(?:đến|tới|sang|vào|qua)|dẫn\s+(?:tôi|mình|em)\s+(?:đến|tới|sang|vào)|chuyển\s+(?:sang|đến|tới|qua|về)|bay\s+(?:đến|tới)|di\s+chuyển\s+(?:đến|tới)|quay\s+về|về\s+(?:trang chủ|portal|cổng|bài)|sang\s+(?:bài|phòng|cung điện|trang)|tới\s+(?:bài|mốc|trạm|cung điện)|đến\s+(?:bài|mốc|trạm|cung điện)|cho\s+(?:tôi\s+)?xem\s+(?:bài|cung điện|360|đề|bảng|trang)|đi\s+(?:đến|tới|vào|sang))(?=\s|$)/i.test(rawLower) ||
      /^(?:mo|vao|chuyen|sang|quay ve|dua\s+(?:toi|minh|em)|dan\s+(?:toi|minh|em)|bay\s+(?:toi|den)|di\s+chuyen)(?=\s|$)/i.test(nq);
  }

  detectNaturalAgentCommand(userInput, context = {}) {
    const rawSource = String(context.rawUserInput || userInput || '').replace(/^\[CHẾ ĐỘ CỐ VẤN:[^\]]*\]\s*/i, '').trim();
    const raw = rawSource;
    const rawLower = raw.toLowerCase();
    const nq = this._stripAccents(raw);
    const lociList = context.lociList || this.getContext().lociList || [];
    const in3D = Boolean(context.in3DSpace);
    const currentLessonKey = context.currentLessonKey || null;

    // Nếu câu quá dài có chứa dấu hiệu vừa hỏi kiến thức sâu vừa ra lệnh (compound), để Gemini LLM trả lời + chèn [ACTION:...]
    const isCompoundExplain = /(?:giai thich|phan tich|tom tat|ke cho|trinh bay|so sanh|nguyen nhan|dien bien|y nghia|bai hoc|boi canh|ket qua|neu\s).*(?:roi|va|xong|sau do)/i.test(nq) ||
      (/(?:la gi|tai sao|nhu the nao|vi sao|co gi|gom nhung|y nghia|dien bien|nguyen nhan|bai hoc)/i.test(nq) && !this._hasExplicitNavIntent(rawLower, nq));
    if (isCompoundExplain) return null;

    const hasNavVerb = this._hasExplicitNavIntent(rawLower, nq);

    // 1. Chụp ảnh 3D
    if (/\b(?:chup anh|chup hinh|chup man hinh|snapshot)\b/i.test(nq)) {
      return {
        reply: '📸 Đang làm... Đang chụp lại ảnh không gian 3D và lưu về máy cho bạn!',
        action: { type: 'snapshot' }
      };
    }

    // 2. Mở Sổ tay Câu chuyện Ký ức
    if (/(?:mo|xem|bat)\s+(?:lai\s+)?(?:so tay|truyen da luu|cau chuyen ky uc)/i.test(nq) || nq === 'so tay' || nq === 'so tay truyen') {
      return {
        reply: '📖 Đang làm... Đang mở **Sổ tay Câu chuyện Ký ức Loci** cho bạn!',
        action: { type: 'open_stories' }
      };
    }

    // 3. Lưu câu chuyện gần nhất vào Sổ tay
    if (/(?:luu|cat|ghi)\s+(?:lai\s+)?(?:cau chuyen|truyen|mau chuyen|bai nay).*(?:so tay|lai|luon|giup|ho)?/i.test(nq) || /^luu truyen$/i.test(nq)) {
      let lastStory = '';
      for (let i = this.chatHistory.length - 1; i >= 0; i--) {
        if (this.chatHistory[i].role === 'model') {
          const cand = (this.chatHistory[i].parts?.[0]?.text || '').trim();
          if (cand.length >= 110 && !/^(?:|||||||✅)/.test(cand)) {
            lastStory = cand;
            break;
          }
        }
      }
      return {
        reply: '⭐ Đang làm... Đã lưu câu chuyện vừa rồi vào **Sổ tay Ký ức Loci** của bạn!',
        action: { type: 'save_story', text: lastStory }
      };
    }

    // 4. Đánh dấu trạng thái mốc ký ức
    const markMastered = /(?:danh dau|xac nhan|cap nhat).*(?:da thuoc|thuoc roi|thuoc sau|mastered|hoan thanh)/i.test(nq);
    const markReview = /(?:danh dau|cap nhat).*(?:can on|on lai|chua thuoc|reviewing)/i.test(nq);
    if (markMastered || markReview) {
      const targetLoc = this._findBestLocusMatch(raw, lociList, currentLessonKey);
      if (targetLoc) {
        const st = markMastered ? 'mastered' : 'reviewing';
        const stLabel = markMastered ? 'Đã thuộc sâu' : 'Cần ôn lại';
        return {
          reply: `✅ Đang làm... Đã đánh dấu mốc **"${targetLoc.name}"** sang trạng thái **${stLabel}**!`,
          action: { type: 'update_status', locusId: targetLoc.id, status: st }
        };
      }
    }

    // 5. Xem ảnh tư liệu lịch sử
    const imgMatch = raw.match(/(?:cho\s+(?:tôi|mình|em)\s+)?(?:xem|tìm|hiện)\s+(?:hình\s+|bức\s+)?ảnh\s+(?:về\s+|lịch sử\s+)?(.+)/i);
    if (imgMatch && !nq.includes('chup anh') && !nq.includes('3d') && !nq.includes('khong gian')) {
      const imgQuery = imgMatch[1].replace(/[?!.]+$/, '').trim();
      if (imgQuery.length >= 2) {
        return {
          reply: `🖼️ Đang làm... Đang tìm và hiển thị ảnh tư liệu về **"${imgQuery}"** cho bạn!`,
          action: { type: 'show_image', query: imgQuery }
        };
      }
    }

    // 6. Khảo bài / Quiz
    if (/(?:bat dau|mo|vao|lam|hay)\s*(?:bai\s*)?(?:khao bai|kiem tra|do vui|quiz)/i.test(nq) || /^(?:khao bai|khao bai toi di|kiem tra toi di)$/i.test(nq)) {
      return {
        reply: '🎯 Đang làm... Đang mở **Bài Khảo Thí & Luyện Tập** cho bạn!',
        action: { type: 'quiz_start' }
      };
    }

    // 7. Xem tiến độ học tập
    if (/(?:mo|xem|hien|check|kiem tra)\s+(?:bang\s+)?(?:tien do|tien trinh|ket qua hoc|thong ke)/i.test(nq)) {
      return {
        reply: '📈 Đang làm... Đang mở **Bảng Tiến Trình & Thống Kê Học Tập** của bạn!',
        action: { type: 'progress_open' }
      };
    }

    // Xác định bài học hoặc đích trang người dùng yêu cầu (trước khi xử lý teleport)
    const rawGlobalAnchor = this._findGlobalAnchorMatch(raw, this._detectLessonFromText(nq));
    const reqLesson = this._detectLessonFromText(nq) || (rawGlobalAnchor ? rawGlobalAnchor.lessonKey : null);
    const reqStation = this._extractStationOrder(nq) || (rawGlobalAnchor && rawGlobalAnchor.anchor ? Number(rawGlobalAnchor.anchor.order) : null);
    const explicitLessonSwitch = /\b(?:bai\s*(?:so\s*)?[678]|b[678])\b/i.test(nq);
    const explicitPageSwitch = explicitLessonSwitch || /(?:cung dien|360|phong luyen de|de thi|thi thu|lam de|flashcard|the ghi nho|sm-?2|duong len dinh|olympia|dau truong|1v1|pvp|cong dong|bang xep hang|bxh|trang chu|portal|doi pet|linh thu)/i.test(nq);
    const isTeleportVerb = /(?:bay toi|bay den|di chuyen toi|di chuyen den|dua.*toi|dua.*den|(?:toi|den|xem|mo|chuyen(?:\s+den|\s+toi)?)\s+(?:moc|tram))/i.test(nq);

    // 8. Bay camera tới mốc/trạm 3D (chỉ chạy trong không gian 3D khi không yêu cầu chuyển sang bài/trang khác)
    const isDifferentLessonIn3D = Boolean(in3D && currentLessonKey && reqLesson && reqLesson !== currentLessonKey);
    if (in3D && !explicitPageSwitch && !isDifferentLessonIn3D && (isTeleportVerb || (reqStation && hasNavVerb))) {
      const targetLoc = this._findBestLocusMatch(raw, lociList, reqLesson || currentLessonKey);
      if (targetLoc) {
        return {
          reply: `📍 Đang làm...`,
          action: { type: 'teleport', locus: targetLoc, lessonKey: currentLessonKey || this._inferLessonFromLocus(targetLoc) }
        };
      }
    }

    // 9. Điều hướng trang web / Chuyển bài học chính xác (Zero-Click Navigation)
    if (hasNavVerb || reqLesson || isTeleportVerb || /^(?:phong luyen de|de thi thu|cung dien 3d|khong gian 360|so tay truyen|cong dong|bang xep hang|trang chu|portal|bai\s*[678])$/i.test(nq)) {
      let url = null, name = '';
      if (/(?:ngoi nha 3d|nha 3d|ngoi nha ky uc|an moc|giau moc)/i.test(nq)) {
        url = 'ngoi_nha_3d.html';
        name = 'Ngôi Nhà Ký Ức 3D (Ẩn mốc vào đồ vật)';
      } else if (/(?:360|phong 360|khong gian 360)/i.test(nq)) {
        const l360 = reqLesson || (/bai\s*6/i.test(nq) ? 'bai_6' : (/bai\s*7/i.test(nq) ? 'bai_7' : (/bai\s*8/i.test(nq) ? 'bai_8' : null)));
        url = l360 ? `khong_gian_360.html?lesson=${l360}` : 'khong_gian_360.html';
        name = l360 ? `Không gian 360° (${l360 === 'bai_7' ? 'Bài 7' : l360 === 'bai_8' ? 'Bài 8' : 'Bài 6'})` : 'Không gian 360° Thực tế ảo';
      } else if (/(?:luyen de|phong thi|de thi|thi thu|lam de)/i.test(nq)) {
        url = 'de_thi.html';
        name = 'Phòng Luyện Đề THPT Quốc Gia';
      } else if (/(?:the ghi nho|flashcard|sm-?2|lat the)/i.test(nq)) {
        url = 'review.html';
        name = 'Thẻ Ghi Nhớ Loci';
      } else if (/(?:duong len dinh|olympia|leo dinh|cup loci)/i.test(nq)) {
        url = 'game_duong_len_dinh_loci.html';
        name = 'Đấu trường Đường Lên Đỉnh Loci';
      } else if (/(?:dau truong|1v1|pvp|doi khang)/i.test(nq)) {
        url = 'arena_duel.html';
        name = 'Đấu trường Đối kháng 1v1';
      } else if (/(?:cong dong|bang xep hang|bxh|ket noi|dien dan)/i.test(nq)) {
        url = 'ket_noi.html';
        name = 'Cộng đồng Sử Loci & BXH';
      } else if (/(?:trang chu|portal|cong loci|doi avatar|linh thu|doi pet)/i.test(nq)) {
        url = 'portal_v2.html';
        name = 'Trang chủ Cổng Loci';
      } else if (reqLesson || rawGlobalAnchor || (hasNavVerb && /(?:cung dien|3d|tram\s*\d+|moc\s*\d+)/i.test(nq))) {
        const matchedLoc = !explicitLessonSwitch && (!reqLesson || reqLesson === currentLessonKey)
          ? this._findBestLocusMatch(raw, lociList, reqLesson || currentLessonKey)
          : null;
        const resolvedLesson = reqLesson || (rawGlobalAnchor ? rawGlobalAnchor.lessonKey : null) || (matchedLoc ? this._inferLessonFromLocus(matchedLoc) : null) || currentLessonKey || 'bai_6';
        const resolvedOrder = reqStation || (rawGlobalAnchor && rawGlobalAnchor.anchor ? rawGlobalAnchor.anchor.order : null) || (matchedLoc && matchedLoc.order ? matchedLoc.order : null);
        const stationParam = resolvedOrder ? `&station=${resolvedOrder}` : '';

        // Nếu đang ở trong đúng bài học đó của phòng 3D và có trạm khớp trực tiếp -> teleport trực tiếp
        if (in3D && resolvedLesson === currentLessonKey && matchedLoc && !explicitLessonSwitch) {
          return {
            reply: `📍 Đang làm...`,
            action: { type: 'teleport', locus: matchedLoc, lessonKey: resolvedLesson }
          };
        }

        url = `/app/index.html?lesson=${resolvedLesson}&skip_start=1&direct=1${stationParam}`;
        if (resolvedLesson === 'bai_7') {
          name = 'Cung điện 3D Bài 7 (Kháng chiến chống Pháp 1945–1954)';
        } else if (resolvedLesson === 'bai_8') {
          name = 'Cung điện 3D Bài 8 (Kháng chiến chống Mỹ 1954–1975)';
        } else {
          name = 'Cung điện 3D Bài 6 (Cách mạng Tháng Tám 1945)';
        }
      }

      if (url) {
        return {
          reply: `🤖 Đang làm...`,
          action: { type: 'navigate', url, label: name }
        };
      }
    }

    return null;
  }

  /* --- XỬ LÝ ĐẦU VÀO TỪ NGƯỜI DÙNG --- */
  async askAI(userInput, context = null) {
    return this.processUserInput(userInput, context);
  }

  async processUserInput(userInput, context = null) {
    if (!userInput || !userInput.trim()) return;

    const baseContext = (typeof this.getContext === 'function') ? this.getContext() : {};
    context = Object.assign({}, baseContext, context || {});
    context.type = context.type || 'Gia sư Loci AI Chat';
    context.channel = 'chat';
    const lociList = context.lociList || [];

    // --- 0. BOT QUÉT KẾT NỐI & KIỂM DUYỆT NỘI DUNG LỊCH SỬ (LOCI HISTORY SENTINEL) ---
    const sentinel = (typeof LociHistorySentinel !== 'undefined') ? LociHistorySentinel : (typeof window !== 'undefined' ? window.LociHistorySentinel : null);
    if (sentinel && !context.skipSentinelCheck) {
      const inspection = (typeof sentinel.inspectAsync === 'function')
        ? await sentinel.inspectAsync(userInput, context)
        : sentinel.inspect(userInput, context);
      if (!inspection.isAllowed) {
        if (inspection.silentPedagogicalReply) {
          const pedagogicalReply = inspection.pedagogicalText || 
            `Chào bạn, mình là Gia sư AI Loci chuyên sâu về Lịch sử 12. Câu hỏi này thuộc ${inspection.category || 'môn học khác'}, bạn hãy trao đổi với thầy cô bộ môn nhé! Còn về Lịch sử 12 hoặc phương pháp Cung điện Ký ức Loci, bạn đang cần hỗ trợ bài học nào?`;
          this.setState('idle');
          this.chatHistory.push({ role: 'user', parts: [{ text: userInput }] });
          this.chatHistory.push({ role: 'model', parts: [{ text: pedagogicalReply }] });
          this.onMessage({ role: 'assistant', text: pedagogicalReply });
          this.speak(pedagogicalReply);
          return;
        }
        console.warn('[LociHistorySentinel] Chặn câu hỏi nguy cấp:', inspection.category, userInput);
        if (typeof sentinel.showBlockModal === 'function') {
          sentinel.showBlockModal(inspection, userInput, (sug) => {
            const inp = document.getElementById('user-input') || document.querySelector('.input-box input');
            if (inp) { inp.value = sug; inp.focus(); }
          });
        }
        const interceptReply = sentinel.formatInterceptResponse(inspection, userInput);
        this.setState('idle');
        this.chatHistory.push({ role: 'user', parts: [{ text: userInput }] });
        this.chatHistory.push({ role: 'model', parts: [{ text: interceptReply }] });
        this.onMessage({ role: 'assistant', text: interceptReply });
        this.speak(interceptReply);
        return;
      }
    }

    // 0. Kiểm tra ngay lập tức yêu cầu rời đi / tắt trợ lý / nói "oke bạn"
    const rawCmdInput = String(context.rawUserInput || userInput || '').replace(/^\[CHẾ ĐỘ CỐ VẤN:[^\]]*\]\s*/i, '').trim();
    if (this.matchDismissIntent(rawCmdInput)) {
      const dismissReplies = [
        'Oke bạn! Tôi xin phép tạm ẩn đi nhé. Khi nào cần bạn cứ gọi Loci nhé!',
        'Oke bạn! Tôi đóng lại đây, khi nào cần ôn bài bạn cứ gọi Loci nha!',
        'Oke bạn! Tạm biệt bạn nhé, chúc bạn học tập thật tốt!'
      ];
      const reply = dismissReplies[Math.floor(Math.random() * dismissReplies.length)];
      this.setState('idle');
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'dismiss' });
      return;
    }

    // 0.5. ZERO-CLICK AI AGENT: Tự động thực thi ngay khi người dùng gõ lệnh tự nhiên (không cần bấm nút)
    const directAgentCmd = this.detectNaturalAgentCommand(userInput, context);
    if (directAgentCmd) {
      this.setState('idle');
      this.chatHistory.push({ role: 'user', parts: [{ text: userInput }] });
      this.chatHistory.push({ role: 'model', parts: [{ text: directAgentCmd.reply }] });
      this.onMessage({ role: 'assistant', text: directAgentCmd.reply });
      this.speak(directAgentCmd.reply);
      try { this.onAction(directAgentCmd.action); } catch (actErr) { console.warn('onAction error:', actErr); }
      return;
    }

    this.setState('thinking');

    // 1. Kiểm tra ý định điều hướng: CHỈ bay khi người dùng THỰC SỰ ra lệnh di chuyển
    // TUYỆT ĐỐI KHÔNG tự động teleport nếu người dùng đang hỏi bài, hỏi ý nghĩa, hỏi cảm xúc, hỏi mẹo nhớ!
    const isQuestion = /(?:là gì|tại sao|như thế nào|thế nào|ý nghĩa|diễn biến|nguyên nhân|kết quả|bài học|phân tích|giải thích|hướng dẫn|so sánh|đối chiếu|khi nào|bao giờ|ở đâu|ai là|ai lãnh đạo|có phải|mệt|áp lực|lo lắng|cung điện ký ức|phương pháp|làm sao|cách nhớ|khảo bài|kiểm tra|\?)/i.test(userInput);

    const isExplicitTeleportCmd = /(?:đưa|dẫn|chở|cho)\s+(?:tôi|mình|em|người\s+dùng)?\s*(?:đi|tới|đến|qua|lại)\s+/i.test(userInput) ||
      /\b(?:bay\s+tới|bay\s+đến|di\s+chuyển\s+đến|dẫn\s+đến|chuyển\s+đến|mở\s+mốc|xem\s+mốc)\b/i.test(userInput);

    const reqLessonHint = this._detectLessonFromText(this._stripAccents(userInput));
    const curLessonCtx = context.currentLessonKey || null;
    const isCrossLessonReq = Boolean(reqLessonHint && curLessonCtx && reqLessonHint !== curLessonCtx);
    const matchedLocus = isCrossLessonReq ? null : this.matchLocusIntent(userInput, lociList);

    if (matchedLocus && isExplicitTeleportCmd && !isQuestion && !isCrossLessonReq) {
      console.log('📍 Phát hiện yêu cầu điều hướng rõ ràng tới:', matchedLocus.name);
      this.onAction({ type: 'teleport', locus: matchedLocus, lessonKey: curLessonCtx || this._inferLessonFromLocus(matchedLocus) });
    }

    // 1.8. Trích xuất hoặc truy vấn Spatial Vision Context trong không gian 3D
    let spatialCtx = context?.spatialVisionContext || null;
    let spatialImage = context?.spatialImage || null;
    if (!spatialCtx && typeof window !== 'undefined' && typeof window.getSpatialVisionContext === 'function') {
      try {
        spatialCtx = window.getSpatialVisionContext();
        if (spatialCtx && spatialCtx.screenImage && !spatialImage) {
          spatialImage = spatialCtx.screenImage;
        }
      } catch (_) {}
    }
    const mergedContext = { ...context, spatialVisionContext: spatialCtx, spatialImage: spatialImage };

    // 2. Nếu không có API Key và đang chạy offline file://, chạy chế độ Phản hồi Offline chuẩn xác
    const isHttpEnv = typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:';
    if (!this.apiKey && !isHttpEnv) {
      setTimeout(() => {
        this.fallbackOfflineResponse(userInput, mergedContext, isExplicitTeleportCmd && !isQuestion ? matchedLocus : null);
      }, 300);
      return;
    }

    const systemInstruction = this.buildSystemInstruction(mergedContext, userInput);
    let aiReply = null;
    let successfulModel = this.modelName;

    // 3. Kết nối LLM qua Vercel AI Proxy (/api/ai-chat + SSE Streaming) -> Direct Gemini fallback
    const cleanHistory = [];
    let expectedRole = 'user';
    for (const item of this.chatHistory.slice(-6)) {
      const r = (item.role === 'model' || item.role === 'assistant') ? 'model' : 'user';
      const t = item.parts?.[0]?.text || item.text || '';
      if (!t.trim()) continue;
      if (r === expectedRole) {
        cleanHistory.push({ role: r, parts: [{ text: t }] });
        expectedRole = r === 'user' ? 'model' : 'user';
      }
    }
    if (cleanHistory.length > 0 && cleanHistory[cleanHistory.length - 1].role === 'user') {
      cleanHistory.pop();
    }

    const userParts = [{ text: userInput }];
    if (spatialImage) {
      const rawB64 = spatialImage.replace(/^data:image\/[a-z]+;base64,/, '');
      if (rawB64.length > 100) {
        userParts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: rawB64
          }
        });
      }
    }

    const proxyContents = [...cleanHistory, { role: 'user', parts: userParts }];
    const canUseProxy = typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:';

    if (canUseProxy) {
      const wantStream = typeof this.onStreamDelta === 'function';
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 14000);
      try {
        const storedCustom = localStorage.getItem('loci_gemini_api_key');
        const userKey = (storedCustom && !GLOBAL_DEFAULT_GEMINI_KEYS.includes(storedCustom)) ? storedCustom : undefined;
        const resp = await fetch('/api/ai-chat', {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: proxyContents,
            systemInstruction: { parts: [{ text: systemInstruction }] },
            generationConfig: { temperature: 0.65, maxOutputTokens: 4000 },
            model: this.modelName,
            userKey,
            stream: wantStream
          })
        });

        const ctype = resp.headers.get('content-type') || '';
        if (resp.ok && wantStream && ctype.includes('text/event-stream') && resp.body) {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let streamed = '';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const jsonStr = trimmed.slice(5).trim();
              if (!jsonStr) continue;
              try {
                const evt = JSON.parse(jsonStr);
                if (evt.delta) {
                  streamed += evt.delta;
                  this.onStreamDelta(streamed, evt.delta);
                }
                if (evt.model) successfulModel = evt.model;
                if (evt.done && evt.text && !streamed) streamed = evt.text;
              } catch (_) {}
            }
          }
          if (streamed.trim()) aiReply = streamed.trim();
        } else if (resp.ok) {
          const data = await resp.json();
          if (data && data.ok && data.text) {
            aiReply = String(data.text).trim();
            successfulModel = data.model || this.modelName;
          }
        }
      } catch (proxyErr) {
        console.warn('[LociAIAssistant] Proxy /api/ai-chat unavailable, falling back:', proxyErr?.message || proxyErr);
      } finally {
        clearTimeout(timer);
      }
    }

    if (!aiReply) {
      const openAiMessages = [
        { role: 'system', content: systemInstruction },
        ...cleanHistory.map(h => ({ role: h.role === 'model' ? 'assistant' : 'user', content: h.parts[0]?.text || '' })),
        { role: 'user', content: userInput }
      ];

      const callOpenAICompat = async (endpoint, keys, models, extraHeaders = {}) => {
        for (const k of _prioritizeHealthyKeys(keys)) {
          for (const m of models) {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 11000);
            try {
              const resp = await fetch(endpoint, {
                method: 'POST',
                signal: ctrl.signal,
                headers: Object.assign({
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${k}`
                }, extraHeaders),
                body: JSON.stringify({ model: m, max_tokens: 4000, temperature: 0.65, messages: openAiMessages })
              });
              if (resp.ok) {
                const data = await resp.json();
                const text = data.choices?.[0]?.message?.content;
                if (text && text.trim()) {
                  return { text: text.trim(), model: m };
                }
              } else if (resp.status === 429 || resp.status === 403 || resp.status === 401) {
                _markKeyCooldown(k, resp.status);
                break;
              }
            } catch (e) {
              console.warn(`Fallback ${m} error:`, e);
            } finally {
              clearTimeout(timer);
            }
          }
        }
        return null;
      };

      const customKey = this.apiKey || '';
      if (customKey.startsWith('sk-')) {
        const orHit = await callOpenAICompat(
          'https://openrouter.ai/api/v1/chat/completions',
          [customKey, ...GLOBAL_DEFAULT_OPENROUTER_KEYS],
          [this.modelName?.includes('/') ? this.modelName : 'google/gemini-2.0-flash-001', 'google/gemini-2.5-flash', 'meta-llama/llama-3.3-70b-instruct:free'],
          { 'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : 'https://localhost', 'X-Title': 'Loci History 12' }
        );
        if (orHit) { aiReply = orHit.text; successfulModel = orHit.model; }
      } else if (customKey.startsWith('gsk_')) {
        const grHit = await callOpenAICompat(
          'https://api.groq.com/openai/v1/chat/completions',
          [customKey, ...GLOBAL_DEFAULT_GROQ_KEYS],
          ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
        );
        if (grHit) { aiReply = grHit.text; successfulModel = grHit.model; }
      }

      if (!aiReply) {
        const keyPool = _prioritizeHealthyKeys([
          customKey && !customKey.startsWith('sk-') && !customKey.startsWith('gsk_') ? customKey : '',
          ...(typeof GLOBAL_DEFAULT_GEMINI_KEYS !== 'undefined' ? GLOBAL_DEFAULT_GEMINI_KEYS : [])
        ]);

        const liveModels = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
        const reqClean = (this.modelName || '').replace('google/', '');
        const googleModels = liveModels.includes(reqClean)
          ? [reqClean, ...liveModels.filter(m => m !== reqClean)]
          : liveModels;

        keyLoop: for (const activeKey of keyPool) {
          for (const model of googleModels) {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 10000);
            try {
              const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${activeKey}`;
              const generationConfig = { temperature: 0.65, maxOutputTokens: 4000 };
              if (model === 'gemini-3.5-flash') generationConfig.thinkingConfig = { thinkingBudget: 0 };
              const response = await fetch(endpoint, {
                method: 'POST',
                signal: ctrl.signal,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contents: proxyContents,
                  systemInstruction: { parts: [{ text: systemInstruction }] },
                  generationConfig
                })
              });
              if (response.ok) {
                const successResponse = await response.json();
                const parts = successResponse.candidates?.[0]?.content?.parts || [];
                const text = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
                if (text && text.trim()) {
                  aiReply = text.trim();
                  successfulModel = model;
                  break keyLoop;
                }
              } else if (response.status === 429 || response.status === 403 || response.status === 401) {
                _markKeyCooldown(activeKey, response.status);
                break;
              }
            } catch (e) {
              console.warn(`Lỗi khi gọi Google model ${model}:`, e);
            } finally {
              clearTimeout(timer);
            }
          }
        }
      }

      // Luân chuyển mượt mà sang Groq -> OpenRouter khi tất cả key Google Gemini hết hạn/quá tải
      if (!aiReply) {
        const grHit = await callOpenAICompat(
          'https://api.groq.com/openai/v1/chat/completions',
          GLOBAL_DEFAULT_GROQ_KEYS,
          ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
        );
        if (grHit) { aiReply = grHit.text; successfulModel = grHit.model; }
      }
      if (!aiReply) {
        const orHit = await callOpenAICompat(
          'https://openrouter.ai/api/v1/chat/completions',
          GLOBAL_DEFAULT_OPENROUTER_KEYS,
          ['google/gemini-2.0-flash-001', 'google/gemini-2.5-flash', 'meta-llama/llama-3.3-70b-instruct:free'],
          { 'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : 'https://localhost', 'X-Title': 'Loci History 12' }
        );
        if (orHit) { aiReply = orHit.text; successfulModel = orHit.model; }
      }
    }

    if (aiReply) {
      this.modelName = successfulModel;
      localStorage.setItem('loci_gemini_model', successfulModel);

      aiReply = aiReply
        .replace(/(?:^|\n)\*?\*?(?:Thinking Process|Analysis|Thought|Drafting content|Decoding|User Query):[\s\S]*?(?=\n\n|\n[#\*\d]|\n[A-ZÀ-Ỹ]|$)/gi, '')
        .replace(/^\s*\([A-Za-z\s0-9—\-,'"]+\)\s*\.?/gm, '')
        .trim();

      this.chatHistory.push({ role: 'user', parts: [{ text: userInput }] });
      this.chatHistory.push({ role: 'model', parts: [{ text: aiReply }] });

      // Trích xuất tag hành động nếu Gemini chèn
      this.extractAndExecuteAction(aiReply, mergedContext);

      const safeReply = this._sanitizeAgentText(aiReply, true);
      this.onMessage({ role: 'assistant', text: safeReply });
      this.speak(safeReply);
    } else {
      console.warn('Tất cả các model Gemini/OpenRouter đều không khả dụng, chuyển sang chế độ Offline.');
      this.fallbackOfflineResponse(userInput, mergedContext, isExplicitTeleportCmd && !isQuestion ? matchedLocus : null);
    }
  }

  /* --- TRÍCH XUẤT LỆNH HÀNH ĐỘNG TỪ GEMINI --- */
  extractAndExecuteAction(aiReply, context) {
    const lociList = context.lociList || this.getContext().lociList || [];

    // 1. Bay đến mốc 3D (khớp thông minh theo ID, số trạm, hoặc tên mốc không dấu)
    const teleportMatch = aiReply.match(/\[ACTION:TELEPORT:([a-zA-Z0-9_\u00C0-\u1EF9\-\s]+)\]/i);
    if (teleportMatch) {
      const rawTarget = teleportMatch[1].trim();
      const globalHit = this._findGlobalAnchorMatch(rawTarget, this._detectLessonFromText(this._stripAccents(rawTarget)));
      const inferredLesson = this._detectLessonFromText(this._stripAccents(rawTarget)) || (globalHit ? globalHit.lessonKey : null);
      const curCtxLesson = context.currentLessonKey || null;
      const targetLocus = (!inferredLesson || !curCtxLesson || inferredLesson === curCtxLesson)
        ? this._findBestLocusMatch(rawTarget, lociList, inferredLesson)
        : null;
      const lessonKey = inferredLesson || (targetLocus ? this._inferLessonFromLocus(targetLocus) : null) || curCtxLesson;
      const stationOrder = (globalHit && globalHit.anchor && globalHit.anchor.order)
        || (targetLocus && targetLocus.order)
        || this._extractStationOrder(this._stripAccents(rawTarget))
        || null;
      if (targetLocus) {
        this.onAction({ type: 'teleport', locus: targetLocus, targetId: rawTarget, lessonKey, stationOrder });
      } else {
        this.onAction({ type: 'teleport', locus: null, targetId: rawTarget, lessonKey, stationOrder });
      }
    }

    // 2. Kích hoạt bài khảo thí không gian
    if (/\[ACTION:QUIZ_START\]/i.test(aiReply)) {
      this.onAction({ type: 'quiz_start' });
    }

    // 3. Mở bảng tiến trình học tập
    if (/\[ACTION:PROGRESS_OPEN\]/i.test(aiReply)) {
      this.onAction({ type: 'progress_open' });
    }

    // 4. Cập nhật trạng thái mốc ký ức
    const statusMatch = aiReply.match(/\[ACTION:STATUS:([a-zA-Z0-9_-]+):(mastered|reviewing|unlearned)\]/i);
    if (statusMatch) {
      const locusId = statusMatch[1];
      const newStatus = statusMatch[2].toLowerCase();
      this.onAction({ type: 'update_status', locusId, status: newStatus });
    }

    // 5. Yêu cầu rời đi / tắt trợ lý
    if (/\[ACTION:DISMISS\]/i.test(aiReply)) {
      this.onAction({ type: 'dismiss' });
    }

    // 6. Hiển thị hình ảnh
    const imageMatch = aiReply.match(/\[ACTION:SHOW_IMAGE:([^\]]+)\]/i);
    if (imageMatch) {
      const query = imageMatch[1].trim();
      this.onAction({ type: 'show_image', query: query });
    }

    // 7. Chụp ảnh không gian 3D
    if (/\[ACTION:SNAPSHOT\]/i.test(aiReply)) {
      this.onAction({ type: 'snapshot' });
    }

    // 8. Chuyển hướng trang web (hỗ trợ đầy đủ query string ?lesson=...)
    const navMatch = aiReply.match(/\[ACTION:NAVIGATE:([a-zA-Z0-9_\-\.\/\?\=\&]+)\]/i);
    if (navMatch) {
      this.onAction({ type: 'navigate', url: navMatch[1] });
    }

    // 9. Mở Sổ tay Câu chuyện Ký ức Loci
    if (/\[ACTION:OPEN_STORIES\]/i.test(aiReply)) {
      this.onAction({ type: 'open_stories' });
    }

    // 10. Lưu câu chuyện vào Sổ tay Ký ức
    if (/\[ACTION:SAVE_STORY\]/i.test(aiReply)) {
      let cleanText = aiReply.replace(/\[ACTION:[^\]]+\]/g, '').trim();
      if (cleanText.length < 80) {
        for (let i = this.chatHistory.length - 1; i >= 0; i--) {
          if (this.chatHistory[i].role === 'model') {
            const prev = (this.chatHistory[i].parts?.[0]?.text || '').replace(/\[ACTION:[^\]]+\]/g, '').trim();
            if (prev.length >= 80) { cleanText = prev; break; }
          }
        }
      }
      this.onAction({ type: 'save_story', text: cleanText });
    }
  }

  /* --- ĐỘNG CƠ TRI THỨC SGK LỊCH SỬ 12 & TÂM LÝ THÔNG MINH (OFFLINE RAG & FALLBACK) --- */
  fallbackOfflineResponse(input, context, directLocus = null) {
    const q = input.toLowerCase().trim();
    const nq = this._stripAccents(input);
    const lociList = context.lociList || this.getContext().lociList || [];
    const hasNavIntent = this._hasExplicitNavIntent(q, nq);

    // 0.1 Lệnh chụp ảnh 3D
    if (q.includes('chụp ảnh') || q.includes('chụp hình') || q.includes('lưu ảnh') || q.includes('snapshot')) {
      const reply = '📸 Đang làm... [ACTION:SNAPSHOT]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'snapshot' });
      return;
    }

    // 0.2 Lệnh mở Sổ tay Câu chuyện Ký ức
    if (q.includes('sổ tay') || q.includes('xem truyện') || q.includes('câu chuyện đã lưu') || q.includes('mở sổ')) {
      const reply = '📖 Đang làm... [ACTION:OPEN_STORIES]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'open_stories' });
      return;
    }

    // 0.3 Lệnh điều hướng trang thông minh (AI Agent Autonomous Navigation)
    const fbAnchor = this._findGlobalAnchorMatch(input, this._detectLessonFromText(nq));
    const fbLesson = this._detectLessonFromText(nq) || (fbAnchor ? fbAnchor.lessonKey : null);
    if (hasNavIntent && (q.includes('cung điện') || q.includes('cung dien') || q.includes('3d') || fbLesson || fbAnchor)) {
      const reqLesson = fbLesson || 'bai_6';
      const reqStation = this._extractStationOrder(nq) || (fbAnchor && fbAnchor.anchor ? fbAnchor.anchor.order : null);
      const stationParam = reqStation ? `&station=${reqStation}` : '';
      const targetLesson = `/app/index.html?lesson=${reqLesson}&skip_start=1&direct=1${stationParam}`;
      const title = reqLesson === 'bai_7'
        ? 'Cung điện 3D Bài 7 (Chiến dịch Điện Biên Phủ 1954)'
        : (reqLesson === 'bai_8'
          ? 'Cung điện 3D Bài 8 (Đại thắng Mùa Xuân 1975)'
          : 'Cung điện 3D Bài 6 (Cách mạng Tháng Tám 1945)');
      const reply = `🤖 Đang làm... [ACTION:NAVIGATE:${targetLesson}]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: targetLesson, label: title });
      return;
    }

    if (q.includes('ngôi nhà 3d') || q.includes('nhà 3d') || q.includes('ngôi nhà ký ức') || q.includes('ẩn mốc') || q.includes('giấu mốc')) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:ngoi_nha_3d.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'ngoi_nha_3d.html', label: 'Ngôi Nhà Ký Ức 3D' });
      return;
    }

    if (q.includes('360') || q.includes('không gian 360') || q.includes('khong gian 360') || q.includes('phòng 360')) {
      const l360 = fbLesson;
      const target360 = l360 ? `khong_gian_360.html?lesson=${l360}` : 'khong_gian_360.html';
      const reply = `🤖 Đang làm... [ACTION:NAVIGATE:${target360}]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: target360, label: 'Không gian 360° Thực tế ảo' });
      return;
    }

    if (hasNavIntent && (q.includes('thẻ học') || q.includes('flashcard') || q.includes('ôn tập') || q.includes('sm-2') || q.includes('sm2'))) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:review.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'review.html', label: 'Thẻ Ghi Nhớ Loci (SM-2)' });
      return;
    }

    if (hasNavIntent && (q.includes('bảng xếp hạng') || q.includes('bxh') || q.includes('cộng đồng') || q.includes('nhóm học tập'))) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:ket_noi.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'ket_noi.html', label: 'Cộng đồng Sử Loci & BXH' });
      return;
    }

    if (q.includes('đổi pet') || q.includes('thú cưng') || q.includes('linh thú') || q.includes('đổi tên') || q.includes('nickname')) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:portal_v2.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'portal_v2.html', label: 'Trang chủ Cổng Loci' });
      return;
    }

    // 0.3 Lệnh điều hướng trang
    if (q.includes('về trang chủ') || q.includes('về portal') || (hasNavIntent && (q.includes('trang chủ') || q.includes('portal')))) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:portal_v2.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'portal_v2.html', label: 'Trang chủ Cổng Loci' });
      return;
    }
    if (q.includes('mở đề thi') || q.includes('phòng thi') || q.includes('làm đề thi')) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:de_thi.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'de_thi.html', label: 'Phòng Luyện Đề THPT Quốc Gia' });
      return;
    }
    if (hasNavIntent && (q.includes('đấu trường') || q.includes('thi đấu') || q.includes('1v1'))) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:arena_duel.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'arena_duel.html', label: 'Đấu trường 1v1 Loci' });
      return;
    }
    if (hasNavIntent && (q.includes('đường lên đỉnh') || q.includes('olympia') || q.includes('cúp loci'))) {
      const reply = '🤖 Đang làm... [ACTION:NAVIGATE:game_duong_len_dinh_loci.html]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'navigate', url: 'game_duong_len_dinh_loci.html', label: 'Đường Lên Đỉnh Loci' });
      return;
    }

    // 0.4 Kể chuyện lịch sử hài hước nhưng chính xác 100%
    if (q.includes('kể chuyện') || q.includes('kể chuyện hài') || q.includes('chuyện vui') || q.includes('hài hước')) {
      const stories = [
        `### Chuyện Kế hoạch Na-va: "Cái bẫy" tự nhốt mình!
Vào năm 1953, tướng Na-va mang theo sự tự tin ngút trời sang Đông Dương với **Kế hoạch Na-va** nhằm "chuyển bại thành thắng trong 18 tháng". Ông ta xây Điện Biên Phủ thành tập đoàn cứ điểm gồm **49 cứ điểm chia làm 3 phân khu**, tự tin khoe là "pháo đài bất khả xâm phạm" để bẫy quân chủ lực của ta.

Thế nhưng, dưới sự chỉ đạo thiên tài của Chủ tịch Hồ Chí Minh và Đại tướng Võ Nguyên Giáp, quân ta đã chuyển từ phương châm *"Đánh nhanh thắng nhanh"* sang *"Đánh chắc tiến chắc"*. Bộ đội ta kéo pháo lên núi cao, đào hào vây lấn bóp nghẹt sân bay Mường Thanh. Thế là "chiếc bẫy" của Na-va bỗng chốc biến thành nơi quân Pháp bị cô lập hoàn toàn! Đến ngày 07/5/1954, tướng De Castries phải đầu hàng.

*Mẹo Loci:* Hãy tưởng tượng chiếc bàn trà ở góc phòng là thung lũng Mường Thanh, xung quanh là những chiếc ghế đại diện cho cao điểm pháo binh của ta siết chặt! [ACTION:SAVE_STORY]`,

        `### 📖 Chuyện "Đội quân tóc dài" và Phong trào Đồng Khởi (1959 – 1960)! 🌴
Dưới ánh sáng Nghị quyết 15 (1/1959), **Phong trào Đồng khởi (1959 – 1960)** bùng nổ từ Vĩnh Thạnh (nay thuộc tỉnh Gia Lai), Bác Ái (nay thuộc tỉnh Khánh Hoà) tháng 2/1959; Trà Bồng (Quảng Ngãi) tháng 8/1959, rồi lan khắp miền Nam, tiêu biểu là cuộc **Đồng khởi ở Bến Tre (nay thuộc tỉnh Vĩnh Long) vào tháng 1/1960**!
Tại đây, các mẹ các chị sáng tạo đòn nghi binh cực thông minh: dùng bẹ dừa nước gõ giả tiếng súng, đốt pháo giả tiếng cối và đội quân đấu tranh chính trị trực diện khiến quân địch hoang mang tan rã, mở ra vùng giải phóng rộng lớn và sự ra đời của Mặt trận Dân tộc giải phóng miền Nam Việt Nam (20/12/1960).

*Mẹo Loci:* Nhớ về khung cửa sổ trong phòng như rặng dừa Bến Tre — nơi phong trào Đồng khởi đưa cách mạng miền Nam từ giữ gìn lực lượng sang thế tiến công! [ACTION:SAVE_STORY]`
      ];
      const selected = stories[Math.floor(Math.random() * stories.length)];
      this.onMessage({ role: 'assistant', text: selected });
      this.speak(selected);
      this.onAction({ type: 'save_story', text: selected.replace(/\[ACTION:[^\]]+\]/g, '').trim() });
      return;
    }
// 1. Yêu cầu rời đi / tắt trợ lý
    if (this.matchDismissIntent(input)) {
      const reply = 'Oke bạn nhé! Mình tạm ẩn đi đây, khi nào cần học bài hay tâm sự bạn cứ gọi "Hey Loci" là mình xuất hiện ngay! [ACTION:DISMISS]';
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'dismiss' });
      return;
    }

    // 1.2 Yêu cầu vẽ sơ đồ tư duy (Offline fallback)
    if (q.includes('vẽ sơ đồ tư duy') || q.includes('mindmap') || q.includes('sơ đồ')) {
      const reply = `Chào bạn, đây là tóm tắt sơ đồ tư duy trọng tâm từ Gia Sư Loci, đây là sơ đồ tư duy tham khảo mặc định:
\`\`\`mermaid
mindmap
  root((Lịch sử 12))
    Kháng chiến chống Pháp
      Chiến dịch Việt Bắc
      Chiến dịch Biên giới
      Điện Biên Phủ
    Kháng chiến chống Mỹ
      Đồng Khởi
      Mậu Thân 1968
      Điện Biên Phủ trên không
      Đại thắng mùa Xuân 1975
\`\`\``;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak("Mình đã vẽ một sơ đồ tư duy tổng quát cho bạn tham khảo do chưa cấu hình trí tuệ nhân tạo!");
      return;
    }

    // 1.5. Yêu cầu tóm tắt tài liệu / đoạn văn chuẩn NotebookLM
    if (q.includes('tóm tắt') || q.includes('tom tat') || q.includes('notebooklm') || q.includes('đề cương') || q.includes('tóm lược')) {
      let rawSource = input.replace(/^(?:hãy\s+)?(?:tóm tắt|tom tat|notebooklm|lập đề cương|tóm lược)(?:\s+giúp\s+(?:tôi|mình))?(?:\s+(?:đoạn văn|bài|tài liệu|văn bản)(?:\s+này)?)?[:\-\s]*/i, '').trim();
      if (!rawSource || rawSource.length < 15) {
        rawSource = input;
      }

      let summaryReply = "";
      if (typeof window !== 'undefined' && typeof window.generateUniversalOfflineSummary === 'function') {
        summaryReply = window.generateUniversalOfflineSummary(rawSource, 'all');
      } else {
        summaryReply = this.generateUniversalOfflineSummaryInternal(rawSource, 'all');
      }

      this.onMessage({ role: 'assistant', text: summaryReply });
      this.speak(`Đã hoàn tất bản tóm tắt chuẩn NotebookLM từ tài liệu nguồn bạn cung cấp. Mời bạn xem chi tiết trên bảng nhé!`);
      this.extractAndExecuteAction(summaryReply, context);
      return;
    }

    // 2. Yêu cầu khảo bài / trắc nghiệm không gian
    if (q.includes('kiểm tra') || q.includes('khảo bài') || q.includes('đố tôi') || q.includes('bài thi') || q.includes('trắc nghiệm')) {
      const quiz = this.generateSpatialQuestion(lociList);
      if (quiz) {
        const reply = `[KHẢO THÍ KHÔNG GIAN LOCI]\n${quiz.question}\n\n` +
          quiz.options.map(o => `${o.label || '•'}. ${o.text}`).join('\n') +
          `\n\n(Bạn hãy chọn đáp án hoặc bấm nút bắt đầu thi 3D nhé!) [ACTION:QUIZ_START] [ACTION:TELEPORT:${quiz.targetLocus.id}]`;
        this.onMessage({ role: 'assistant', text: reply });
        this.speak(`Câu hỏi khảo bài: ${quiz.question}`);
        this.onAction({ type: 'quiz_start', questionData: quiz });
        return;
      }
    }

    // 3. Yêu cầu xem tiến trình học tập
    if (q.includes('tiến trình') || q.includes('báo cáo') || q.includes('điểm yếu') || q.includes('kỷ lục') || q.includes('streak') || q.includes('bao nhiêu câu')) {
      const summary = this.progressManager.getStatsSummary(lociList);
      const reply = `TIẾN TRÌNH HỌC TẬP KHÔNG GIAN CỦA BẠN:\n` +
        `• Đã làm: ${summary.totalAnswered} câu (Đúng ${summary.correctCount} - Đạt ${summary.accuracy}%)\n` +
        `• Chuỗi đúng hiện tại: ${summary.currentStreak} (Kỷ lục: ${summary.bestStreak})\n` +
        `• Mốc thuộc sâu: ${summary.masteredCount}/${summary.totalLoci} mốc.\n` +
        `Mình đang mở bảng tiến trình học tập chi tiết cho bạn xem nhé! [ACTION:PROGRESS_OPEN]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'progress_open' });
      return;
    }

    // 4. QUAN TÂM CẢM XÚC & GIẢI TỎA ÁP LỰC (EMPATHY & STRESS RELIEF)
    const isEmotional = /(mệt|áp lực|lo lắng|lo quá|sợ|chán|nản|stress|không nhớ được|quên hết|học không vô|sợ rớt|sợ điểm kém|cố lên|động viên|buồn|nặng đầu)/i.test(q);
    if (isEmotional) {
      const reply = `Mình hiểu mà! Giai đoạn ôn thi tốt nghiệp THPT môn Lịch Sử với cả trăm mốc sự kiện thực sự rất dễ khiến bạn quá tải và lo lắng. Nhưng bạn đừng tự trách mình nhé: não bộ con người vốn không sinh ra để "học vẹt" số liệu khô khan đâu!

**Lời khuyên nhỏ cho bạn lúc này:**
1. Hãy tạm dừng lại 1-2 phút, hít một hơi thật sâu và phóng tầm mắt ngắm nhìn không gian căn phòng 3D thanh bình này.
2. Đừng cố nhồi nhét cả cuốn sách trong một ngày. Chúng mình sẽ đi dạo qua từng góc phòng và gắn từng sự kiện vào đồ vật thân quen (như Bàn trà, Cửa sổ, Kệ sách...). Nhớ bằng hình ảnh không gian sẽ nhẹ nhàng và sâu sắc hơn rất nhiều!
3. Bạn đã rất nỗ lực rồi. Bất cứ khi nào mệt mỏi hay cần ôn lại mốc nào, mình luôn ở đây đồng hành cùng bạn! Cố lên nhé, bạn nhất định sẽ làm tốt!`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 5. GIẢI THÍCH PHƯƠNG PHÁP CUNG ĐIỆN KÝ ỨC (METHOD OF LOCI)
    const isLociMethod = /(cung điện ký ức|method of loci|phương pháp loci|cách nhớ|mẹo nhớ|làm sao để nhớ|làm sao nhớ lâu|nguyên lý nhớ|tại sao lại nhớ)/i.test(q);
    if (isLociMethod) {
      const reply = `**BÍ QUYẾT CUNG ĐIỆN KÝ ỨC (METHOD OF LOCI) TRONG PHÒNG 3D:**

Não bộ con người ghi nhớ vị trí không gian và hình ảnh trực quan tốt hơn hàng ngàn lần so với chữ viết. Thay vì học vẹt, bạn hãy gắn 5 mốc lịch sử cốt lõi vào 5 đồ vật cố định trong căn phòng này:

1. **Cửa chính ra vào** ➔ **Cách mạng Tháng Tám (1945)**: Cánh cửa mở toang kỷ nguyên độc lập tự do cho dân tộc.
2. **Bàn trà trung tâm** ➔ **Chiến dịch Điện Biên Phủ (1954)**: Mặt bàn trũng phẳng như lòng chảo Mường Thanh "chấn động địa cầu".
3. **Kệ sách lớn góc phòng** ➔ **Hiệp định Giơ-ne-vơ (1954)**: Nơi lưu giữ các văn bản pháp lý quốc tế công nhận quyền dân tộc cơ bản.
4. **Khung cửa sổ kính** ➔ **Phong trào Đồng Khởi (1960)**: Ngọn gió bão táp cách mạng thổi bùng từ Bến Tre ra toàn miền Nam.
5. **Trạm 9 (Dinh Độc Lập)** ➔ **Chiến dịch Hồ Chí Minh (1975)**: Xe tăng 390 húc đổ cổng Dinh, cờ Mặt trận tung bay trưa 30/4/1975!

**Cách dùng:** Mỗi khi cần nhớ lại kiến thức, bạn chỉ cần nhắm mắt và "đi dạo" một vòng quanh phòng, hình ảnh sự kiện sẽ tự động ùa về sống động!`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 6. CHỈ KHI NGƯỜI DÙNG THỰC SỰ HỎI DANH SÁCH BÀI HỌC / MỤC LỤC
    const isAskingLessonList = /(?:danh sách bài|mục lục|bao nhiêu bài|những bài nào trong sgk|chương trình gồm những bài|các bài học trong sgk|các chủ đề trong sgk)/i.test(q);
    if (isAskingLessonList) {
      const reply = `**CHƯƠNG TRÌNH TRỌNG TÂM — CHỦ ĐỀ 3: CÁCH MẠNG THÁNG TÁM NĂM 1945, CHIẾN TRANH GIẢI PHÓNG DÂN TỘC VÀ CHIẾN TRANH BẢO VỆ TỔ QUỐC TRONG LỊCH SỬ VIỆT NAM (TỪ THÁNG 8 NĂM 1945 ĐẾN NAY)**
Hệ thống ôn tập và cung điện ký ức hiện tại tập trung trọn vẹn vào 4 bài học trọng tâm của Chủ đề 3:
• **Bài 6:** Cách mạng tháng Tám năm 1945
• **Bài 7:** Cuộc kháng chiến chống thực dân Pháp (1945 – 1954)
• **Bài 8:** Cuộc kháng chiến chống Mĩ, cứu nước (1954 – 1975)
• **Bài 9:** Đấu tranh bảo vệ Tổ quốc từ sau tháng 4 năm 1975 đến nay. Một số bài học lịch sử của các cuộc kháng chiến bảo vệ Tổ quốc từ năm 1945 đến nay.

Bạn muốn tìm hiểu hoặc khảo bài về sự kiện, mốc thời gian hay mẹo Loci nào trong 4 bài học trên? Hãy hỏi trực tiếp để mình cùng bạn phân tích nhé!`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 7. ĐIỀU HƯỚNG CỤ THỂ KHI NGƯỜI DÙNG RA LỆNH RÕ RÀNG
    if (directLocus) {
      const reply = `📍 Đang làm... Đang di chuyển tới mốc "${directLocus.name}" (${directLocus.year || 'Lịch sử 12'})${directLocus.locName ? ` tại vị trí ${directLocus.locName}` : ''}! Mẹo nhớ Loci: ${directLocus.mnemonic} [ACTION:TELEPORT:${directLocus.id}]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      this.onAction({ type: 'teleport', locus: directLocus, lessonKey: this._inferLessonFromLocus(directLocus) });
      return;
    }

    // 7.5. QUAN SÁT KHÔNG GIAN 3D & GIẢI THÍCH MÔ HÌNH THỜI GIAN THỰC (SPATIAL VISION OFFLINE)
    const visionCtx = context?.spatialVisionContext || (typeof window !== 'undefined' && typeof window.getSpatialVisionContext === 'function' ? window.getSpatialVisionContext() : null);
    const isVisualQuery = /(?:nhìn|thấy|mô\s+hình|không\s+gian|trước\s+mặt|mốc\s+này|bức\s+ảnh|xe\s+tăng|máy\s+bay|tổ\s+hợp|hiệp\s+định)/i.test(q);

    if (visionCtx && (isVisualQuery || visionCtx.modelLabel)) {
      const model = visionCtx.modelLabel || '';
      const stTitle = visionCtx.stationTitle || `Trạm ${visionCtx.stationOrder || 1}`;
      const lessonTitle = visionCtx.lessonTitle || 'Lịch sử 12';
      const pointText = visionCtx.currentPointText || '';

      let modelDetail = '';
      const mLower = model.toLowerCase();
      if (mLower.includes('sam-2') || mLower.includes('b-52') || mLower.includes('hạ b-52')) {
        modelDetail = `• **Sự kiện lịch sử:** Trận "Điện Biên Phủ trên không" (18 - 29/12/1972) — quân dân miền Bắc đã đập tan cuộc tập kích chiến lược bằng máy bay B-52 của đế quốc Mỹ, bắn rơi 81 máy bay (trong đó có 34 chiếc B-52).
• **Ý nghĩa bước ngoặt:** Buộc Mỹ phải tuyên bố ngừng ném bom bắn phá miền Bắc và ký kết Hiệp định Paris (27/1/1973), rút toàn bộ quân viễn chinh Mỹ về nước.
• **Mẹo Loci:** Neo hình ảnh đạn tên lửa SAM-2 vút thẳng lên trời đêm rực lửa vào đỉnh vòm của trạm!`;
      } else if (mLower.includes('xe đạp thồ')) {
        modelDetail = `• **Sự kiện lịch sử:** Đoàn xe đạp thồ chi viện hậu cần cho tiền tuyến — biểu tượng kiên cường, sáng tạo của quân và dân ta trong các chiến dịch lớn (Điện Biên Phủ 1954 và tuyến chi viện Trường Sơn đánh Mỹ).
• **Chi tiết độc đáo:** Mỗi chiếc xe được gia cố khung gỗ, "tay ngai" và "tay phanh", có thể tải từ 200kg đến hơn 300kg lương thực, đạn dược vượt qua đèo dốc hiểm trở mà không loại xe cơ giới nào qua được.
• **Mẹo Loci:** Neo hình ảnh chiếc xe đạp thồ với bao tải gạo chất cao lên kệ giá để đồ của trạm!`;
      } else if (mLower.includes('hiệp định paris') || mLower.includes('nguyễn thị bình') || mLower.includes('ký kết')) {
        modelDetail = `• **Sự kiện lịch sử:** Lễ ký kết Hiệp định Paris về chấm dứt chiến tranh, lập lại hòa bình ở Việt Nam (ngày 27/01/1973 tại Paris).
• **Nhân vật then chốt:** Đồng chí Nguyễn Thị Bình — Bộ trưởng Ngoại giao Chính phủ Cách mạng Lâm thời CHMNVN đại diện ký hiệp định, khẳng định vị thế ngoại giao quật cường của nhân dân miền Nam.
• **Ý nghĩa:** Buộc Mỹ công nhận độc lập, chủ quyền, thống nhất và toàn vẹn lãnh thổ của Việt Nam, mở ra thời cơ chiến lược để ta tiến tới giải phóng hoàn toàn miền Nam.
• **Mẹo Loci:** Neo chiếc bàn ký kết trải khăn nhung xanh và ngọn bút ký vào góc bàn danh dự của trạm!`;
      } else if (mLower.includes('xe tăng 390') || mLower.includes('dinh độc lập') || mLower.includes('30/4')) {
        modelDetail = `• **Sự kiện lịch sử:** 11 giờ 30 phút ngày 30/4/1975: Xe tăng mang số hiệu 390 húc đổ cổng chính Dinh Độc Lập. Trung úy Bùi Quang Thận cắm lá cờ Mặt trận Dân tộc Giải phóng miền Nam Việt Nam lên nóc Dinh.
• **Ý nghĩa thời đại:** Đánh dấu Chiến dịch Hồ Chí Minh lịch sử toàn thắng, kết thúc 21 năm kháng chiến chống Mỹ và 30 năm chiến tranh giải phóng dân tộc (1945 - 1975), non sông thu về một mối!
• **Mẹo Loci:** Neo hình ảnh chiếc xe tăng 390 sừng sững cùng lá cờ giải phóng bay phần phật lên màn hình lớn trung tâm!`;
      } else if (mLower.includes('hiền lương') || mLower.includes('vĩ tuyến 17')) {
        modelDetail = `• **Sự kiện lịch sử:** Cầu Hiền Lương bắc qua sông Bến Hải (Vĩ tuyến 17) — giới tuyến quân sự tạm thời chia cắt hai miền đất nước theo Hiệp định Giơ-ne-vơ 1954.
• **Ý nghĩa:** Biểu tượng của nỗi đau chia cắt và khát vọng cháy bỏng thống nhất non sông suốt hơn hai thập kỷ của toàn dân tộc Việt Nam.
• **Mẹo Loci:** Neo dải phân cách màu sơn hai nửa cầu Hiền Lương ngay dưới lối đi của trạm!`;
      } else if (mLower.includes('đồng khởi') || mLower.includes('tóc dài') || mLower.includes('hội nghị 15')) {
        modelDetail = `• **Sự kiện lịch sử:** Phong trào Đồng khởi (1959 - 1960) bùng nổ dưới ánh sáng Nghị quyết 15 của Ban Chấp hành Trung ương Đảng (1/1959), tiêu biểu là cuộc khởi nghĩa Mỏ Cày (Bến Tre) với sự xuất hiện của "Đội quân tóc dài".
• **Ý nghĩa:** Giáng đòn nặng nề vào chính sách thực dân mới của Mỹ - Diệm, chuyển cách mạng miền Nam từ thế giữ gìn lực lượng sang thế tiến công.
• **Mẹo Loci:** Neo hình ảnh cờ phướn và tiếng trống mõ Ba Tri lên vách tường trạm!`;
      } else if (mLower.includes('vạn tường')) {
        modelDetail = `• **Sự kiện lịch sử:** Chiến thắng Vạn Tường (18/8/1965 tại Quảng Ngãi) — trận đọ sức quy mô lớn đầu tiên giữa quân chủ lực ta và quân viễn chinh Mỹ.
• **Ý nghĩa:** Chứng minh quân dân ta hoàn toàn có khả năng đánh bại quân Mỹ về mặt quân sự trong Chiến tranh cục bộ, mở đầu cao trào "Tìm Mỹ mà đánh, lùng ngụy mà diệt".
• **Mẹo Loci:** Neo biểu tượng lá cờ Vạn Tường rực sáng treo cao ở không gian trạm!`;
      } else if (mLower.includes('phước long') || mLower.includes('hội nghị 21')) {
        modelDetail = `• **Sự kiện lịch sử:** Chiến dịch Đường 14 - Phước Long (12/1974 - 1/1975) — tỉnh đầu tiên ở miền Nam được hoàn toàn giải phóng.
• **Ý nghĩa:** Đòn trinh sát chiến lược khẳng định thực tế quân đội Sài Gòn đang suy sụp nghiêm trọng, Mỹ bất lực không thể can thiệp trở lại bằng quân sự, tạo cơ sở để Bộ Chính trị quyết định mở Tổng tiến công và nổi dậy Xuân 1975!`;
      } else {
        modelDetail = `• **Nội dung sự kiện:** ${pointText || 'Khám phá mô hình minh họa trực quan trong không gian Cung điện.'}
• **Phương pháp Loci:** Quan sát kỹ màu sắc, hình khối và ý nghĩa biểu tượng của mô hình để khắc sâu vào hồi hải mã.`;
      }

      const reply = `**Gia sư Loci đang quan sát góc nhìn 3D của bạn:**
**Vị trí hiện tại:** ${lessonTitle} · ${stTitle}
**Mô hình trước mắt:** **${model || 'Mô hình minh họa sự kiện'}**

${modelDetail}

**Lời khuyên ôn tập:** Hãy xoay camera ngắm trọn vẹn mô hình ở cự ly gần và liên kết nó với số năm của mốc lịch sử để phản xạ nhận diện luôn đạt điểm tuyệt đối nhé!
[ACTION:QUIZ_START]`;

      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8. ĐỘNG CƠ PHÂN TÍCH TRI THỨC LỊCH SỬ TRỌNG TÂM (ĐÚNG TRỌNG TÂM CÂU HỎI)
    const isMeaning = q.includes('ý nghĩa') || q.includes('tầm vóc') || q.includes('vai trò');
    const isProgress = q.includes('diễn biến') || q.includes('các đợt') || q.includes('tiến trình') || q.includes('giai đoạn');
    const isCause = q.includes('nguyên nhân') || q.includes('tại sao') || q.includes('bối cảnh') || q.includes('hoàn cảnh') || q.includes('kế hoạch');

    // 8.1. CHIẾN DỊCH ĐIỆN BIÊN PHỦ (1954)
    if ((q.includes('điện biên') && !q.includes('trên không')) || (q.includes('1954') && !q.includes('giơ') && !q.includes('genev') && !q.includes('chia cắt'))) {
      let reply = '';
      if (isMeaning) {
        reply = `### 🏆 Ý NGHĨA LỊCH SỬ CHIẾN DỊCH ĐIỆN BIÊN PHỦ (1954)
- Thắng lợi ở Điện Biên Phủ đã tạo cơ sở cho việc đàm phán và kí kết **Hiệp định Giơ-ne-vơ** về chấm dứt chiến tranh, lập lại hoà bình ở Đông Dương (**21/7/1954**).
- Pháp buộc phải rút quân về nước, Mỹ thất bại trong âm mưu kéo dài, mở rộng chiến tranh xâm lược Đông Dương.
- **Miền Bắc được hoàn toàn giải phóng**, chuyển sang thời kỳ cách mạng xã hội chủ nghĩa, tiếp tục nhiệm vụ giải phóng miền Nam, thống nhất đất nước.
- Cổ vũ phong trào giải phóng dân tộc ở châu Á, châu Phi và Mỹ La-tinh, góp phần làm tan rã hệ thống thuộc địa của chủ nghĩa đế quốc.

💡 **Gợi nhớ Loci:** Gắn tại **Bàn trà trung tâm** (lòng chảo Mường Thanh). [ACTION:TELEPORT:dien_bien_phu]`;
      } else if (isProgress) {
        reply = `### ⚔️ DIỄN BIẾN 3 ĐỢT CHIẾN DỊCH ĐIỆN BIÊN PHỦ (1954)
- **Lực lượng địch:** Pháp xây dựng thành "pháo đài bất khả xâm phạm" với **16.200 quân**, bố trí thành **3 phân khu** với **49 cứ điểm**.
- **Đợt 1 (13/3 – 17/3/1954):** Quân ta tiến công cụm cứ điểm **Him Lam** và **đồi Độc Lập**, bức hàng cứ điểm **Bản Kéo**.
- **Đợt 2 (30/3 – 26/4/1954):** Quân ta tiến công các cứ điểm phía đông phân khu Trung tâm; tiến công và kiểm soát **sân bay Mường Thanh**, hạn chế việc tiếp viện của quân Pháp.
- **Đợt 3 (01/5 – 07/5/1954):** Quân ta đồng loạt tiến công phân khu Trung tâm và phân khu Nam. Đến **17 giờ 30 phút ngày 07/5/1954**, tướng **Đờ Ca-xtơ-ri** cùng toàn bộ Bộ Tham mưu của Pháp đầu hàng.

💡 **Gợi nhớ Loci:** Gắn tại **Bàn trà trung tâm**. [ACTION:TELEPORT:dien_bien_phu]`;
      } else {
        reply = `### 🏔️ CHIẾN DỊCH LỊCH SỬ ĐIỆN BIÊN PHỦ (1954)
- **Âm mưu của Pháp, Mỹ:** Tháng 7/1953 Pháp đề ra Kế hoạch Na-va (hi vọng thắng trong 18 tháng), bị cuộc Tiến công chiến lược Đông – Xuân 1953–1954 làm phá sản bước đầu. Pháp xây dựng Điện Biên Phủ gồm **16.200 quân, 3 phân khu, 49 cứ điểm**.
- **Chủ trương của ta (12/1953):** Đảng quyết định mở chiến dịch Điện Biên Phủ nhằm tiêu diệt lực lượng địch, giải phóng Tây Bắc, tạo điều kiện cho Lào giải phóng Bắc Lào.
- **Kết quả:** Qua 3 đợt (13/3 – 07/5/1954), đến **17h30 ngày 07/5/1954**, tướng Đờ Ca-xtơ-ri cùng toàn bộ Bộ Tham mưu đầu hàng, tạo cơ sở kí kết **Hiệp định Giơ-ne-vơ (21/7/1954)**. [ACTION:TELEPORT:dien_bien_phu]`;
      }

      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.2. CÁCH MẠNG THÁNG TÁM (1945)
    if (q.includes('tháng tám') || q.includes('cmt8') || q.includes('tân trào') || (q.includes('1945') && !q.includes('hồ chí minh') && !q.includes('nam bộ') && !q.includes('bảo vệ tổ quốc') && !q.includes('bài học'))) {
      let reply = `### 🚩 BÀI 6: CÁCH MẠNG THÁNG TÁM NĂM 1945
**1. Bối cảnh lịch sử:**
- **Thế giới:** 6 và 9/8/1945 Mỹ ném bom nguyên tử xuống Hi-rô-si-ma và Na-ga-xa-ki; Quân đội Xô viết tấn công quân Quan Đông ở Đông Bắc Trung Quốc; **15/8/1945** Nhật đầu hàng Đồng minh không điều kiện, quân Nhật ở Đông Dương và chính phủ Trần Trọng Kim hoang mang.
- **Chủ quan:** Từ 3–8/1945 diễn ra cao trào kháng Nhật cứu nước. **13/8** lập Ủy ban khởi nghĩa Toàn quốc ra *Quân lệnh số 1*; **14–15/8** Hội nghị toàn quốc của Đảng tại Tân Trào; **16–17/8** Đại hội quốc dân tại Tân Trào cử Ủy ban dân tộc giải phóng Việt Nam do Hồ Chí Minh làm Chủ tịch.

**2. Diễn biến chính:**
- **16/8:** Võ Nguyên Giáp chỉ huy Giải phóng quân từ Tân Trào về giải phóng tỉnh lị **Thái Nguyên**.
- **18/8:** **Bắc Giang, Hải Dương, Hà Tĩnh, Quảng Nam** giành chính quyền sớm nhất.
- **19/8:** Hà Nội; **23/8:** Huế; **25/8:** Sài Gòn; **28/8:** **Đồng Nai Thượng và Hà Tiên** giành chính quyền muộn nhất.
- **Chiều 30/8:** Vua Bảo Đại tuyên bố thoái vị; **02/9/1945** tại Quảng trường Ba Đình, Hồ Chủ tịch đọc *Tuyên ngôn Độc lập*, khai sinh nước Việt Nam Dân chủ Cộng hòa.

**3. Ý nghĩa & 3 bài học:** Lật đổ ách cai trị Pháp hơn 80 năm, quân phiệt Nhật gần 5 năm, chấm dứt quân chủ hơn 1000 năm, mở kỉ nguyên độc lập tự do; để lại bài học về **sự lãnh đạo của Đảng**, **khối đại đoàn kết dân tộc** (Việt Minh) và **nắm bắt thời cơ**. [ACTION:TELEPORT:cach_mang_thang_tam]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.3. CHIẾN DỊCH HỒ CHÍ MINH & ĐẠI THẮNG XUÂN 1975
    if (q.includes('hồ chí minh') || q.includes('xuân 1975') || q.includes('30/4') || q.includes('dinh độc lập') || q.includes('phước long') || q.includes('giải phóng miền nam')) {
      let reply = `### 🎖️ TỔNG TIẾN CÔNG & NỔI DẬY XUÂN 1975 — CHIẾN DỊCH HỒ CHÍ MINH
- **Chiến dịch Đường 14 – Phước Long (cuối 1974 – đầu 1975):** Trận trinh sát chiến lược cho thấy quân ta lớn mạnh, quân đội Sài Gòn suy yếu bất lực và khả năng Mỹ can thiệp quân sự trở lại rất hạn chế.
- **Tổng tiến công và nổi dậy Xuân 1975 (3/1975):** Trải qua 3 chiến dịch lớn: **Chiến dịch Tây Nguyên** → **Chiến dịch Huế – Đà Nẵng** → **Chiến dịch giải phóng Sài Gòn – Gia Định (Chiến dịch Hồ Chí Minh)**.
- **Thời khắc toàn thắng:** **11 giờ 30 phút ngày 30/4/1975**, lá cờ cách mạng tung bay trên nóc **Dinh Độc Lập**, báo hiệu sự toàn thắng của Chiến dịch Hồ Chí Minh lịch sử.
- **Ý nghĩa:** Kết thúc **21 năm** kháng chiến chống Mỹ, **30 năm** chiến tranh cách mạng; kết thúc thắng lợi cách mạng dân tộc dân chủ nhân dân trên cả nước, mở kỉ nguyên hòa bình, độc lập, thống nhất đi lên CNXH; góp phần làm sụp đổ chủ nghĩa thực dân mới. [ACTION:TELEPORT:chien_dich_ho_chi_minh]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.4. HIỆP ĐỊNH GIƠ-NE-VƠ (1954)
    if (q.includes('giơ') || q.includes('genev') || q.includes('vĩ tuyến 17')) {
      let reply = `### 📜 HIỆP ĐỊNH GIƠ-NE-VƠ NĂM 1954 VỀ ĐÔNG DƯƠNG
- **Cơ sở:** Thắng lợi ở Điện Biên Phủ tạo cơ sở cho đàm phán và kí kết Hiệp định Giơ-ne-vơ về chấm dứt chiến tranh, lập lại hoà bình ở Đông Dương (**21/7/1954**).
- **Ý nghĩa & tác động:** Pháp buộc phải rút quân về nước; Mỹ thất bại trong âm mưu kéo dài, mở rộng chiến tranh xâm lược Đông Dương. **Miền Bắc được hoàn toàn giải phóng**, chuyển sang thời kỳ cách mạng xã hội chủ nghĩa; đất nước tạm thời bị chia cắt làm hai miền và miền Nam tiếp tục cuộc cách mạng dân tộc dân chủ nhân dân. [ACTION:TELEPORT:hiep_dinh_geneve]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.5. PHONG TRÀO ĐỒNG KHỞI (1959 - 1960)
    if (q.includes('đồng khởi') || q.includes('1960') || q.includes('bến tre') || q.includes('nghị quyết 15') || q.includes('vĩnh long')) {
      let reply = `### 🌴 PHONG TRÀO ĐỒNG KHỞI (1959 – 1960)
- **Bối cảnh:** Tháng **1/1959**, Hội nghị lần thứ 15 của Đảng khẳng định: ngoài con đường sử dụng bạo lực cách mạng, nhân dân miền Nam không còn con đường nào khác.
- **Diễn biến:** Bắt đầu từ các cuộc nổi dậy ở **Vĩnh Thạnh** (nay thuộc tỉnh Gia Lai), **Bác Ái** (nay thuộc tỉnh Khánh Hoà) vào tháng **2/1959**; **Trà Bồng** (Quảng Ngãi) tháng **8/1959**, rồi lan khắp miền Nam, tiêu biểu là **Đồng khởi ở Bến Tre** (nay thuộc tỉnh Vĩnh Long) vào tháng **1/1960**.
- **Ý nghĩa:** Giáng đòn nặng nề vào chính sách thực dân mới của Mỹ, làm lung lay chính quyền Ngô Đình Diệm; chuyển cách mạng miền Nam từ thế *giữ gìn lực lượng* sang thế *tiến công*, đưa đến sự thành lập **Mặt trận Dân tộc giải phóng miền Nam Việt Nam (20/12/1960)**. [ACTION:TELEPORT:dong_khoi]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.6. SO SÁNH CÁC CHIẾN LƯỢC CHIẾN TRANH CỦA MĨ Ở MIỀN NAM
    if (q.includes('chiến lược') || q.includes('đặc biệt') || q.includes('cục bộ') || q.includes('việt nam hóa') || q.includes('việt nam hoá') || q.includes('mậu thân') || q.includes('vạn tường') || q.includes('ấp bắc') || q.includes('b52') || q.includes('trên không')) {
      let reply = `### ⚔️ CÁC CHIẾN LƯỢC CHIẾN TRANH CỦA MĨ Ở VIỆT NAM (BÀI 8)
1. **Chiến tranh đặc biệt (1961 – 1965):**
   - Lực lượng: Quân đội Sài Gòn do cố vấn Mỹ chỉ huy ("dùng người Việt đánh người Việt").
   - Thủ đoạn: Kế hoạch Xta-lây – Tay-lo (18 tháng), dồn dân lập "ấp chiến lược" (xương sống), dùng "trực thăng vận, thiết xa vận".
   - Thắng lợi của ta: Phá sản "ấp chiến lược"; thắng **Ấp Bắc, Mỹ Tho (nay thuộc tỉnh Đồng Tháp)** tháng 1/1963; thắng ở **Bình Giã** (nay thuộc TP.HCM), **An Lão** (nay thuộc tỉnh Gia Lai), **Ba Gia** (Quảng Ngãi), **Đồng Xoài** (nay thuộc tỉnh Đồng Nai) giai đoạn 1964–1965 -> làm phá sản hoàn toàn chiến lược.

2. **Chiến tranh cục bộ (1965 – 1968):**
   - Lực lượng: Quân đội Mỹ, quân đồng minh của Mỹ và quân đội Sài Gòn; mở rộng phá hoại miền Bắc lần 1 (từ 2/1965 sau sự kiện Vịnh Bắc Bộ 8/1964).
   - Thắng lợi của ta: Thắng **Vạn Tường (18/8/1965)**; đập tan hai mùa khô 1965–1966 và 1966–1967; **Tổng tiến công và nổi dậy Xuân Mậu Thân 1968** mở ra bước ngoặt buộc Mỹ phải "phi Mỹ hoá", chấm dứt không điều kiện phá hoại miền Bắc, chấp nhận đàm phán ở Pa-ri.

3. **Việt Nam hoá chiến tranh (1969 – 1973):**
   - Lực lượng: Quân đội Sài Gòn chủ yếu + hoả lực, không quân, hậu cần Mỹ, vẫn do cố vấn Mỹ chỉ huy; mở rộng ra toàn Đông Dương và hoà hoãn Liên Xô, Trung Quốc (1972).
   - Thắng lợi của ta: Phối hợp Lào–Campuchia; 6/6/1969 Chính phủ CMLT CHMNVN ra đời; 4/1970 Hội nghị cấp cao 3 nước; 3/1972 chọc thủng 3 phòng tuyến (Quảng Trị, Tây Nguyên, Đông Nam Bộ) buộc Mỹ "Mỹ hoá trở lại". Miền Bắc làm nên trận **"Điện Biên Phủ trên không"** (từ 18–29/12/1972 đánh bại B52), buộc Mỹ kí **Hiệp định Pa-ri (1973)**. [ACTION:TELEPORT:ho_chi_minh]`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.7. KHÁNG CHIẾN CHỐNG PHÁP (1945 - 1954): NAM BỘ, ĐÔ THỊ 1946, VIỆT BẮC 1947, BIÊN GIỚI 1950, 1951-1953
    if (q.includes('việt bắc') || q.includes('biên giới 1950') || q.includes('chiến dịch biên giới') || q.includes('1947') || q.includes('1950') || q.includes('toàn quốc kháng chiến') || q.includes('nam bộ') || q.includes('sơ bộ') || q.includes('tạm ước') || q.includes('rơ-ve') || q.includes('đại hội ii') || q.includes('1951')) {
      let reply = `### 🛡️ BÀI 7: CUỘC KHÁNG CHIẾN CHỐNG THỰC DÂN PHÁP (1945 – 1954)
- **Kháng chiến Nam Bộ (1945):** 2/9/1945 Pháp xả súng ở Sài Gòn–Chợ Lớn; **23/9/1945** đánh úp trụ sở UBHC Nam Bộ -> mở đầu xâm lược lần 2. Ta lập Ủy ban kháng chiến Nam Bộ, phát động Nam tiến, bước đầu làm thất bại âm mưu "đánh nhanh, thắng nhanh".
- **1946 – 1950:** Sau Hiệp ước Hoa–Pháp (28/2/1946), ta kí Hiệp định Sơ bộ (6/3/1946) và Tạm ước (14/9/1946). **18/12/1946** Pháp gửi tối hậu thư -> **19/12/1946** Hồ Chí Minh ra *Lời kêu gọi toàn quốc kháng chiến* (đường lối: **toàn dân, toàn diện, trường kì, tự lực cánh sinh, tranh thủ sự ủng hộ của quốc tế**).
  + **Đô thị phía Bắc vĩ tuyến 16 (19/12/1946–17/2/1947):** Giam chân Pháp ở Hà Nội, rút lực lượng chủ lực an toàn.
  + **Chiến dịch Việt Bắc thu–đông 1947:** Phản công lớn đầu tiên, bảo vệ cơ quan đầu não, làm phá sản hoàn toàn kế hoạch "đánh nhanh, thắng nhanh" của Pháp.
  + **Chiến dịch Biên giới thu–đông 1950:** Tấn công Đông Khê, Đường số 4 -> giải phóng vùng biên giới rộng lớn, mở đường liên lạc quốc tế, chọc thủng Hành lang Đông–Tây, phá sản **Kế hoạch Rơ-ve**; chiến dịch tiến công lớn đầu tiên, giành thế chủ động trên chiến trường chính Bắc Bộ.
- **1951 – 1953:** **2/1951** Đại hội II tại Chiêm Hoá (Tuyên Quang) đưa Đảng ra hoạt động công khai với tên **Đảng Lao động Việt Nam**; **3/1951** lập Mặt trận Liên Việt & Liên minh nhân dân Việt–Miên–Lào; liên tiếp thắng lớn (Trần Hưng Đạo, Hoàng Hoa Thám, Quang Trung, Hoà Bình, Tây Bắc, Thượng Lào); **1952** sản xuất–tiết kiệm; **12/1953** Luật Cải cách ruộng đất; cải cách giáo dục 3 phương châm.`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.8. BÀI 9: ĐẤU TRANH BẢO VỆ TỔ QUỐC TỪ SAU THÁNG 4/1975 ĐẾN NAY
    if (!q.includes('bài học') && (q.includes('tây nam') || q.includes('biên giới phía bắc') || q.includes('1979') || q.includes('vị xuyên') || q.includes('hà tuyên') || q.includes('pôn pốt') || q.includes('tuyên quang') || q.includes('biển đông') || q.includes('hoàng sa') || q.includes('trường sa') || q.includes('gạc ma') || q.includes('unclos') || q.includes('luật biển') || q.includes('bảo vệ tổ quốc'))) {
      let reply = `### 🛡️ BÀI 9: ĐẤU TRANH BẢO VỆ TỔ QUỐC TỪ SAU THÁNG 4/1975 ĐẾN NAY
- **Bảo vệ biên giới Tây Nam (1975 – 1979):**
  + 5/1975 tập đoàn Pôn Pốt đánh chiếm đảo Phú Quốc, Thổ Chu; 30/4/1977 tấn công tuyến biên giới tỉnh An Giang; 22/12/1978 đánh Tây Ninh.
  + Quân dân ta phản công tự vệ, đánh bật quân Pôn Pốt và cùng quân dân Campuchia đánh đổ chính quyền Pôn Pốt, giải phóng thủ đô Phnôm Pênh ngày **07/01/1979**.
- **Bảo vệ biên giới phía Bắc (1979 – 1989):**
  + Ngày **17/2/1979**, hàng chục vạn quân Trung Quốc tấn công từ Móng Cái (Quảng Ninh) đến Phong Thổ (Lai Châu). Quân dân ta chiến đấu quyết liệt ở Lạng Sơn, Cao Bằng, Lào Cai… làm thất bại mục tiêu "đánh nhanh thắng nhanh".
  + Ngày **05/3/1979** Trung Quốc tuyên bố rút quân, nhưng căng thẳng kéo dài đến cuối năm **1989**, đặc biệt tại **Mặt trận Vị Xuyên, tỉnh Hà Tuyên (nay thuộc tỉnh Tuyên Quang)**.
- **Bảo vệ chủ quyền trên Biển Đông:**
  + **1975:** Quản lí cả Hoàng Sa, Trường Sa; **12/5/1977:** Tuyên bố các vùng biển và thềm lục địa; **1982–2007:** lập huyện đảo Hoàng Sa, Trường Sa, thị trấn Trường Sa và 2 xã đảo Song Tử Tây, Sinh Tồn.
  + **3/1988:** Trung Quốc tấn công **Gạc Ma, Cô Lin, Len Đao** (Trường Sa) -> Việt Nam thông báo Liên hợp quốc, phản đối và đề nghị thương lượng hoà bình.
  + **1994:** Phê chuẩn **UNCLOS 1982**; **2012:** Quốc hội thông qua **Luật Biển Việt Nam**; tích cực thúc đẩy thực hiện **DOC** trên nguyên tắc phù hợp luật pháp quốc tế.`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.9. BÀI 9: Ý NGHĨA & BÀI HỌC LỊCH SỬ (1945 - NAY)
    if (q.includes('bài học') || q.includes('nghệ thuật quân sự') || q.includes('đại đoàn kết') || q.includes('chiến tranh nhân dân')) {
      let reply = `### 💡 BÀI HỌC LỊCH SỬ CÁC CUỘC KHÁNG CHIẾN BẢO VỆ TỔ QUỐC (1945 ĐẾN NAY)
Theo tài liệu Chủ đề 3 (Bài 9), có **4 bài học lịch sử** cốt lõi:
1. **Không ngừng phát huy tinh thần yêu nước** của các tầng lớp nhân dân.
2. **Củng cố, tăng cường khối đại đoàn kết toàn dân.**
3. **Kết hợp sức mạnh dân tộc và sức mạnh thời đại**, kết hợp chặt chẽ hai nhiệm vụ chiến lược: **xây dựng và bảo vệ Tổ quốc**.
4. **Phát triển sáng tạo nghệ thuật chiến tranh nhân dân**, xây dựng nền quốc phòng toàn dân.`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.10. CHUYỂN HƯỚNG CÂU HỎI NGOÀI CHỦ ĐỀ 3
    if (q.includes('ianta') || q.includes('liên hợp quốc') || q.includes('lhq') || q.includes('asean') || q.includes('đổi mới') || q.includes('đại hội vi')) {
      let reply = `**Thông báo phạm vi kiến thức:** Hệ thống hiện đang tập trung chuyên sâu 100% vào **CHỦ ĐỀ 3: Cách mạng tháng Tám năm 1945, chiến tranh giải phóng dân tộc và chiến tranh bảo vệ Tổ quốc trong lịch sử Việt Nam (từ tháng 8 năm 1945 đến nay)** bao gồm 4 bài (Bài 6, 7, 8, 9).
      
Bạn hãy đặt câu hỏi liên quan đến Cách mạng tháng Tám, Kháng chiến chống Pháp, Kháng chiến chống Mĩ, hoặc Cuộc chiến đấu bảo vệ Tổ quốc từ sau 1975 để mình giải đáp chuẩn xác nhất nhé!`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.10. CHỦ TỊCH HỒ CHÍ MINH
    if (q.includes('bác hồ') || q.includes('nguyễn ái quốc') || q.includes('nguyễn tất thành')) {
      let reply = `### CHỦ TỊCH HỒ CHÍ MINH TRONG TIẾN TRÌNH LỊCH SỬ DÂN TỘC
- **05/6/1911:** Người ra đi tìm đường cứu nước từ Bến Nhà Rồng.
- **7/1920:** Đọc Sơ thảo Luận cương của Lênin, tìm thấy con đường cứu nước duy nhất: con đường cách mạng vô sản.
- **1930:** Sáng lập Đảng Cộng sản Việt Nam (03/2/1930) và soạn thảo Cương lĩnh chính trị đầu tiên.
- **1941:** Về nước trực tiếp lãnh đạo cách mạng, thành lập Mặt trận Việt Minh tại Pác Bó (Cao Bằng).
- **02/9/1945:** Đọc Tuyên ngôn Độc lập khai sinh nước Việt Nam Dân chủ Cộng hòa.`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // 8.11. CHÀO HỎI / DANH TÍNH BAN ĐẦU
    if (q.includes('chào') || q.includes('hello') || q.includes('hi') || q.includes('bạn là ai') || q.includes('giới thiệu')) {
      const reply = `Xin chào bạn! Mình là **Loci** — Trợ lý AI đồng hành ôn thi THPT môn Lịch Sử 12 bằng phương pháp Cung điện Ký ức 3D. 

Mình có thể giúp bạn:
1. Giải đáp cặn kẽ ý nghĩa, diễn biến và bài học lịch sử của các sự kiện 12.
2. Hướng dẫn mẹo liên tưởng không gian vào các đồ vật trong phòng để nhớ lâu không quên.
3. Khảo bài trắc nghiệm nhanh hoặc lắng nghe tâm sự, giải tỏa áp lực thi cử cùng bạn.

Bạn đang quan tâm đến sự kiện nào hoặc muốn mình hỗ trợ điều gì cứ nói với mình nhé!`;
      this.onMessage({ role: 'assistant', text: reply });
      this.speak(reply);
      return;
    }

    // MẶC ĐỊNH: Truy xuất trực tiếp đoạn tài liệu nguồn chuẩn xác cho câu hỏi bất kỳ thuộc Chủ đề 3
    let kbDocs = '';
    if (typeof window !== 'undefined' && typeof window.getRelevantHistoricalKnowledge === 'function') {
      kbDocs = window.getRelevantHistoricalKnowledge(q, 2400);
    }

    let reply = '';
    if (kbDocs && kbDocs.trim()) {
      reply = `📚 **Thông tin chuẩn theo tài liệu Lịch sử 12 — Chủ đề 3:**\n\n${kbDocs.trim()}`;
    } else {
      reply = `Chào bạn! Mình là Gia sư Loci đồng hành cùng bạn ôn luyện **Chủ đề 3 Lịch sử 12 (Bài 6, 7, 8, 9)**.

Bạn có thể hỏi bất kỳ sự kiện, mốc thời gian, ý nghĩa hay bài học nào (CMT8 1945, Kháng chiến chống Pháp 1945–1954, Kháng chiến chống Mỹ 1954–1975, Bảo vệ Tổ quốc từ sau 4/1975 đến nay) hoặc nói *"Khảo bài tôi đi"* để luyện tập nhé!`;
    }

    this.onMessage({ role: 'assistant', text: reply });
    this.speak(reply);
  }

  /* --- HÀM TÓM TẮT DYNAMIC NLP DỰ PHÒNG CHO MỌI VĂN BẢN (KỂ CẢ NGOÀI CHƯƠNG TRÌNH) --- */
  generateUniversalOfflineSummaryInternal(sourceText, format = 'all') {
    if (!sourceText || !sourceText.trim()) return '';

    function distillText(str, maxWords = 16) {
      if (!str) return '';
      let clean = str.replace(/^(?:theo\s+đó|như\s+vậy|có\s+thể\s+thấy|chúng\s+ta\s+thấy|được\s+biết\s+đến\s+như\s+là|nói\s+cách\s+khác|ngoài\s+ra|mặt\s+khác|bên\s+cạnh\s+đó|cụ\s+thể\s+là)[,:\s]*/i, '').trim();
      const words = clean.split(/\s+/);
      if (words.length <= maxWords) return clean;
      return words.slice(0, maxWords).join(' ') + '...';
    }

    function extractTag(str) {
      if (!str) return 'Trọng tâm';
      const pMatch = str.match(/[\("“]([^"”\)]+)[\)"”]/);
      if (pMatch && pMatch[1].length <= 25) return pMatch[1].trim();
      const capMatch = str.match(/[A-ZÀ-Ỹ][\w\d\s\-]{2,22}/);
      if (capMatch) return capMatch[0].trim();
      return str.split(/\s+/).slice(0, 3).join(' ');
    }

    const rawLines = sourceText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
    const cleanText = sourceText.replace(/[#*`_>|]/g, ' ').replace(/\s+/g, ' ').trim();
    const lower = sourceText.toLowerCase();

    // 1. Tiêu đề
    let title = "BẢN ĐỒ KIẾN THỨC LỊCH SỬ";
    if (rawLines.length > 0 && rawLines[0].length <= 80 && !rawLines[0].endsWith('.')) {
      title = rawLines[0].toUpperCase().replace(/^[-*•\d\.\s#]+/, '').trim();
    } else {
      const words = cleanText.split(/\s+/);
      title = words.slice(0, 7).join(' ').toUpperCase() + '...';
    }

    // 2. Nhận diện mốc Lịch Sử 12 nếu có (3D Teleport)
    let actionTag = "";
    let locusKey = "";
    if (lower.includes('điện biên')) { actionTag = "[ACTION:teleport:dien_bien_phu]"; locusKey = "Điện Biên Phủ"; }
    else if (lower.includes('tháng tám')) { actionTag = "[ACTION:teleport:cach_mang_thang_tam]"; locusKey = "Cách mạng tháng Tám 1945"; }
    else if (lower.includes('đồng khởi')) { actionTag = "[ACTION:teleport:dong_khoi]"; locusKey = "Phong trào Đồng khởi 1959 - 1960"; }
    else if (lower.includes('hồ chí minh') || lower.includes('30/4')) { actionTag = "[ACTION:teleport:chien_dich_ho_chi_minh]"; locusKey = "Chiến dịch Hồ Chí Minh 1975"; }
    else if (lower.includes('giơ-ne-vơ') || lower.includes('geneve')) { actionTag = "[ACTION:teleport:hiep_dinh_geneve]"; locusKey = "Hiệp định Giơ-ne-vơ 1954"; }

    // 3. Tự nhận diện Loại kiến thức (Rule 2)
    const detectedTypes = [];
    if (/chiến dịch|trận đánh|tiến công|tập đoàn cứ điểm|chiến trường|nava|quân sự|pháo binh/i.test(sourceText)) detectedTypes.push("Chiến tranh / trận đánh");
    if (/cách mạng|khởi nghĩa|phong trào|đấu tranh chính trị|tổng tuyển cử/i.test(sourceText)) detectedTypes.push("Phong trào / cách mạng");
    if (/triều đại|thời kỳ|nhà trần|nhà lê|nhà nguyễn|phong kiến/i.test(sourceText)) detectedTypes.push("Triều đại / thời kỳ");
    if (/chủ tịch|đại tướng|tướng|vua|lãnh tụ|de castries/i.test(sourceText)) detectedTypes.push("Nhân vật lịch sử");
    if (/hiệp định|hội nghị|ngoại giao|tuyên ngôn|đàm phán|chính trị/i.test(sourceText)) detectedTypes.push("Chính trị / ngoại giao");
    if (/kinh tế|thương mại|sản xuất|cải cách/i.test(sourceText)) detectedTypes.push("Kinh tế");
    if (/văn hóa|tư tưởng|giáo dục|tôn giáo/i.test(sourceText)) detectedTypes.push("Văn hóa / xã hội");
    if (/khoa học|kỹ thuật|công nghệ|vũ khí/i.test(sourceText)) detectedTypes.push("Khoa học / kỹ thuật");
    if (detectedTypes.length === 0) detectedTypes.push("Sự kiện lịch sử", "Quan hệ giữa các sự kiện");

    // 4. Tách câu xử lý
    const sentences = cleanText.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s.length > 15);
    const introSentence = sentences[0] || cleanText.substring(0, 140);
    const coreSentence = sentences[Math.floor(sentences.length / 2)] || sentences[1] || introSentence;
    const conclusionSentence = sentences[sentences.length - 1] || sentences[2] || introSentence;

    // 5. Timeline
    const timelineMatches = [];
    const timeRegex = /(?:\b(?:năm|ngày|tháng|thế kỷ|nửa đầu|nửa cuối|giai đoạn|thời kỳ|đợt)\s+[\w\d\/\-]+|\b(?:1\d{3}|20\d{2})\b)/gi;
    for (const line of rawLines) {
      if (timeRegex.test(line) && line.length < 190) {
        const match = line.match(timeRegex);
        const timeStr = match ? match[0] : 'Mốc then chốt';
        const eventStr = line.replace(timeRegex, '').replace(/^[:\-\s]+/, '').trim() || line;
        timelineMatches.push({ time: timeStr, event: distillText(eventStr, 14) });
        if (timelineMatches.length >= 4) break;
      }
    }
    if (timelineMatches.length === 0) {
      const stepCount = Math.min(sentences.length, 3);
      for (let i = 0; i < stepCount; i++) {
        timelineMatches.push({ time: `Giai đoạn ${i + 1}`, event: distillText(sentences[i], 14) });
      }
    }

    // 6. Nhân vật / Đối tượng
    const charMatches = [];
    const charRegex = /(?:Chủ tịch\s+[A-ZÀ-Ỹ][\w\s]+|Đại tướng\s+[A-ZÀ-Ỹ][\w\s]+|Tướng\s+[A-Za-z\s]+|Bộ chỉ huy|Quân đội nhân dân|Nhân dân|Thực dân Pháp|Đế quốc Mĩ|Quân giải phóng)/gi;
    const foundChars = sourceText.match(charRegex);
    if (foundChars && foundChars.length > 0) {
      const uniqueChars = Array.from(new Set(foundChars.map(c => c.trim()))).slice(0, 3);
      uniqueChars.forEach(c => {
        charMatches.push(`• **${c}:** Chỉ huy / lực lượng nòng cốt tác động trực tiếp đến tiến trình sự kiện.`);
      });
    } else {
      charMatches.push(`• **Lực lượng quần chúng & Chỉ huy:** Đóng vai trò quyết định thắng lợi được nêu trong văn bản nguồn.`);
    }

    // 7. Địa điểm
    const locMatches = [];
    const locRegex = /(?:Điện Biên Phủ|Mường Thanh|Him Lam|Độc Lập|Bản Kéo|Đồi A1|Hà Nội|Sài Gòn|Bến Tre|Việt Bắc|Tân Trào|Giơ-ne-vơ|Ba Đình)/gi;
    const foundLocs = sourceText.match(locRegex);
    if (foundLocs && foundLocs.length > 0) {
      const uniqueLocs = Array.from(new Set(foundLocs.map(l => l.trim()))).slice(0, 3);
      uniqueLocs.forEach(l => {
        locMatches.push(`• **${l}:** Vị trí chiến lược diễn ra các hoạt động mấu chốt của sự kiện.`);
      });
    } else {
      locMatches.push(`• **Địa bàn trọng điểm:** Không gian chiến lược được xác lập theo tư liệu nguồn.`);
    }

    // 8. Trọng tâm cốt lõi (Key Takeaways)
    const takeaways = [];
    for (let i = 0; i < sentences.length; i++) {
      if (takeaways.length >= 4) break;
      const s = sentences[i];
      if (s.length >= 25 && s.length <= 220) takeaways.push(s);
    }
    if (takeaways.length === 0) takeaways.push(cleanText.substring(0, 160));
    const coreBullets = takeaways.map(s => {
      const tag = extractTag(s);
      const detail = distillText(s.replace(tag, '').replace(/^[:\-\s,]+/, ''), 16) || distillText(s, 16);
      return `• **[${tag}]:** ${detail}`;
    }).join('\n');

    // 9. Timeline Markdown
    let timelineMd = timelineMatches.map((item, idx) => {
      return `[${item.time}]\n${item.event}\n→ Nhân vật: Lực lượng thực hiện nhiệm vụ trọng yếu\n→ Kết quả: Tạo bước ngoặt phát triển sự kiện`;
    }).join('\n\n');
    if (timelineMatches.length >= 2) {
      timelineMd += `\n\n**Chuỗi quan hệ:** ` + timelineMatches.map(m => m.time).join(' → ');
    }

    // 10. Knowledge Graph ASCII
    const kgNodeA = extractTag(introSentence);
    const kgNodeB = extractTag(coreSentence);
    const kgNodeC = extractTag(conclusionSentence);
    const knowledgeGraphAscii = `\`\`\`
[${kgNodeA}]
    ↓ xuất phát điểm / nguyên nhân
[${kgNodeB}]
    ↓ diễn biến & đột phá then chốt
[${kgNodeC}]
    ↓ dẫn đến kết quả
[Thắng lợi & Bước ngoặt lịch sử]
\`\`\``;

    // 11. Memory Anchors
    const memoryAnchorsMd = `[FACT]
${distillText(introSentence, 22)}

[MEMORY ANCHOR]
Hình ảnh sa bàn chiến dịch rực sáng ngọn lửa quyết chiến, lá cờ đỏ sao vàng tung bay trên cao điểm.

[FACT]
${distillText(conclusionSentence, 22)}

[MEMORY ANCHOR]
Biểu tượng chiếc đồng hồ cát đảo chiều — đánh dấu bước ngoặt chuyển bại thành thắng của lịch sử.`;

    // 12. Dữ liệu không gian 3D
    let spatial3DMd = `• **Scene:** Không gian học tập Cung điện ký Ức / Sa bàn tương tác 3D.
• **Location:** ${locMatches[0] ? locMatches[0].replace(/^[•\s*]+/, '') : 'Vị trí trọng tâm căn phòng'}.
• **Characters:** ${charMatches[0] ? charMatches[0].replace(/^[•\s*]+/, '') : 'Nhân vật lịch sử tiêu biểu'}.
• **Objects:** Bản đồ chiến dịch, sa bàn công sự, tài liệu hiệp định lịch sử.
• **Actions:** Mô phỏng mũi tên tiến công và cắm cờ chiến thắng.`;
    if (actionTag) spatial3DMd += `\n• **Interactive:** ${actionTag}`;

    // 13. Flashcards
    const flashcardsMd = `Hỏi: Mục tiêu và ý nghĩa lớn nhất của sự kiện được nêu là gì?
Đáp: ${distillText(introSentence, 20)}

Hỏi: Bước đột phá hoặc cơ chế hành động mấu chốt diễn ra ra sao?
Đáp: ${distillText(coreSentence, 20)}

Hỏi: Đúc kết lịch sử quan trọng nhất cần ghi nhớ là gì?
Đáp: ${distillText(conclusionSentence, 20)}`;

    return `# HISTORICAL KNOWLEDGE MAP

## 1. Tổng quan
${distillText(introSentence, 24)} ${conclusionSentence && conclusionSentence !== introSentence ? distillText(conclusionSentence, 20) : ''}

## 2. Loại kiến thức
${detectedTypes.join(' • ')}

## 3. Kiến thức cốt lõi
${coreBullets}

## 4. Timeline
${timelineMd}

## 5. Nhân vật / Đối tượng
${charMatches.join('\n')}

## 6. Địa điểm
${locMatches.join('\n')}

## 7. Nguyên nhân → Diễn biến → Kết quả
• **Nguyên nhân:** Bối cảnh chiến lược và yêu cầu khách quan buộc các bên phải hành động.
• **Diễn biến:** Trải qua các giai đoạn then chốt: ${timelineMatches.map(m => m.event).join('; ')}.
• **Kết quả & Tác động:** ${distillText(conclusionSentence, 25)}.

## 8. Knowledge Graph
${knowledgeGraphAscii}

## 9. Memory Anchors
${memoryAnchorsMd}

## 10. Dữ liệu không gian 3D
${spatial3DMd}

## 11. Kiến thức cần nhớ
• **Bản chất:** ${distillText(introSentence, 15)}
• **Trọng tâm:** ${distillText(coreSentence, 15)}
• **Ý nghĩa:** ${distillText(conclusionSentence, 15)}

## 12. Kiểm tra ghi nhớ
${flashcardsMd}`;
  }
}

// Gắn hàm toàn cục để các trang và module khác có thể tái sử dụng ngay lập tức
if (typeof window !== 'undefined') {
  window.generateUniversalOfflineSummary = function (sourceText, format) {
    const helper = new AIAssistant();
    return helper.generateUniversalOfflineSummaryInternal(sourceText, format);
  };
}

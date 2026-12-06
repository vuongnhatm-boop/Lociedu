/**
 * LOCI EDU — LRP/1.0 Remote Control Bridge & Execution Engine
 * Cho phép Admin (Minh Vương Nhật) điều khiển web trên Laptop theo thời gian thực từ Điện thoại:
 *  - Mặc định (không cần cài server, không cần chung Wi-Fi): Cloud WSS Auto-Relay (MQTT 3.1.1 over WSS với failover đa broker).
 *  - Tùy chọn: Custom Rust WebSocket Relay (wss://... hoặc ws://...).
 *  - Dự phòng cùng trình duyệt / đa tab: BroadcastChannel + Tab Bus chuyển tiếp từ quan_tri.html sang tab đang trình chiếu.
 */
(function (global) {
  'use strict';

  const PROTOCOL_VERSION = 1;
  const CHANNEL_NAME = 'loci_remote_lrp_v1';
  const TAB_BUS_NAME = 'loci_remote_tab_bus_v2';
  const ADMIN_SESSION_KEY = 'loci_remote_admin_session_v2';
  const PENDING_DEMO_KEY = 'loci_remote_pending_demo_v1';
  const WS_KEY = 'loci_remote_ws_url';

  const DEFAULT_CLOUD_BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];

  function uid(prefix = 'msg') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  // ---------------- UTF-8 & FNV-1a 64-BIT HELPERS ----------------
  const _te = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const _td = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

  function utf8Encode(str) {
    const s = String(str || '');
    if (_te) return _te.encode(s);
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const c2 = s.charCodeAt(++i);
        const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(out);
  }

  function utf8Decode(bytes) {
    if (!bytes || !bytes.length) return '';
    if (_td) return _td.decode(bytes);
    let out = '';
    for (let i = 0; i < bytes.length;) {
      const b = bytes[i++];
      if (b < 0x80) {
        out += String.fromCharCode(b);
      } else if ((b & 0xe0) === 0xc0) {
        out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
      } else if ((b & 0xf0) === 0xe0) {
        out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
      } else {
        const cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
        const adj = cp - 0x10000;
        out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
      }
    }
    return out;
  }

  function fnv1a64Hex(input) {
    const bytes = utf8Encode(input);
    if (typeof BigInt === 'function') {
      let hash = BigInt('0xcbf29ce484222325');
      const prime = BigInt('0x100000001b3');
      const mask = BigInt('0xffffffffffffffff');
      for (let i = 0; i < bytes.length; i++) {
        hash ^= BigInt(bytes[i]);
        hash = (hash * prime) & mask;
      }
      return hash.toString(16).padStart(16, '0');
    }
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < bytes.length; i++) {
      h1 ^= bytes[i];
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= bytes[i];
      h2 = Math.imul(h2 ^ (i & 0xff), 0x85ebca6b);
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  // ---------------- ADMIN OWNER CHECK (CHỈ MINH VƯƠNG NHẬT) ----------------
  function stripVnAccents(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getActiveAccount() {
    try {
      if (global.LociFirebase && global.LociFirebase.currentUser) {
        return global.LociFirebase.currentUser;
      }
      if (typeof localStorage !== 'undefined') {
        const keys = ['loci_current_user', 'loci_user_profile', 'loci_local_user'];
        for (let i = 0; i < keys.length; i++) {
          const raw = localStorage.getItem(keys[i]);
          if (raw) {
            const p = JSON.parse(raw);
            if (p && (p.uid || p.email || p.displayName || p.name || p.username)) return p;
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function isAdminOwnerAccount(explicitUser) {
    const u = explicitUser || getActiveAccount();
    if (!u) return false;
    const uidVal = String(u.uid || '');
    if (
      !uidVal ||
      uidVal === 'guest_local' ||
      uidVal === 'hashadmin_local' ||
      uidVal.indexOf('guest_') === 0 ||
      uidVal.indexOf('loci_khach') === 0
    ) {
      return false;
    }
    const names = [u.displayName, u.name, u.fullName, u.username].map(stripVnAccents).filter(Boolean);
    const email = stripVnAccents(u.email);
    return (
      names.some((n) => n === 'minh vuong nhat' || n === 'vuong nhat minh' || n === 'minhvuongnhat' || n === 'vuongnhatm') ||
      email.indexOf('vuongnhatm@') === 0 ||
      email.indexOf('minhvuongnhat@') === 0
    );
  }

  // ---------------- MQTT 3.1.1 OVER WEBSOCKET CODEC & TRANSPORT ----------------
  function encodeRemainingLength(len) {
    const out = [];
    let x = len >>> 0;
    do {
      let byte = x % 128;
      x = Math.floor(x / 128);
      if (x > 0) byte |= 0x80;
      out.push(byte);
    } while (x > 0);
    return out;
  }

  function decodeRemainingLength(buf, offset) {
    let multiplier = 1;
    let value = 0;
    let i = offset;
    for (let count = 0; count < 4; count++) {
      if (i >= buf.length) return null;
      const encodedByte = buf[i++];
      value += (encodedByte & 127) * multiplier;
      if ((encodedByte & 128) === 0) {
        return { value, bytesUsed: i - offset };
      }
      multiplier *= 128;
    }
    throw new Error('Malformed MQTT remaining length');
  }

  function encodeUtf8Str(str) {
    const b = utf8Encode(str);
    const out = new Uint8Array(2 + b.length);
    out[0] = (b.length >> 8) & 0xff;
    out[1] = b.length & 0xff;
    out.set(b, 2);
    return out;
  }

  function buildMqttPacket(headerByte, varAndPayloadParts) {
    let total = 0;
    for (let i = 0; i < varAndPayloadParts.length; i++) total += varAndPayloadParts[i].length;
    const rem = encodeRemainingLength(total);
    const pkt = new Uint8Array(1 + rem.length + total);
    pkt[0] = headerByte;
    pkt.set(rem, 1);
    let off = 1 + rem.length;
    for (let i = 0; i < varAndPayloadParts.length; i++) {
      pkt.set(varAndPayloadParts[i], off);
      off += varAndPayloadParts[i].length;
    }
    return pkt;
  }

  function buildConnect(clientId, keepAliveSec = 25) {
    const varHeader = new Uint8Array([
      0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, // "MQTT"
      0x04, // Level 4 (3.1.1)
      0x02, // Clean Session
      (keepAliveSec >> 8) & 0xff,
      keepAliveSec & 0xff
    ]);
    const cidBytes = encodeUtf8Str(clientId);
    return buildMqttPacket(0x10, [varHeader, cidBytes]);
  }

  function buildSubscribe(packetId, topic, qos = 0) {
    const varHeader = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
    const topicBytes = encodeUtf8Str(topic);
    const qosByte = new Uint8Array([qos & 0x03]);
    return buildMqttPacket(0x82, [varHeader, topicBytes, qosByte]);
  }

  function buildPublish(topic, payload) {
    const topicBytes = encodeUtf8Str(topic);
    const payloadBytes = payload instanceof Uint8Array ? payload : utf8Encode(payload);
    return buildMqttPacket(0x30, [topicBytes, payloadBytes]);
  }

  function buildPingReq() {
    return new Uint8Array([0xc0, 0x00]);
  }

  function buildDisconnect() {
    return new Uint8Array([0xe0, 0x00]);
  }

  class MqttWsTransport {
    constructor(opts = {}) {
      this.brokers = Array.isArray(opts.brokers) && opts.brokers.length ? opts.brokers.slice() : DEFAULT_CLOUD_BROKERS.slice();
      this.subTopic = opts.subTopic;
      this.pubTopic = opts.pubTopic;
      this.clientId = opts.clientId || uid('loci');
      this.onReady = typeof opts.onReady === 'function' ? opts.onReady : () => {};
      this.onMessage = typeof opts.onMessage === 'function' ? opts.onMessage : () => {};
      this.onClose = typeof opts.onClose === 'function' ? opts.onClose : () => {};
      this.onStatusNote = typeof opts.onStatusNote === 'function' ? opts.onStatusNote : () => {};

      this.ws = null;
      this.closedByUser = false;
      this.ready = false;
      this.brokerIdx = 0;
      this.packetId = 1;
      this.rxBuf = new Uint8Array(0);
      this.connectTimer = null;
      this.keepAliveTimer = null;
      this.activeBrokerUrl = '';
    }

    connect() {
      this.closedByUser = false;
      this._tryBroker(this.brokerIdx);
    }

    _tryBroker(idx) {
      if (this.closedByUser) return;
      this.brokerIdx = idx % this.brokers.length;
      const url = this.brokers[this.brokerIdx];
      this.activeBrokerUrl = url;
      this.ready = false;
      this.rxBuf = new Uint8Array(0);
      clearTimeout(this.connectTimer);
      clearInterval(this.keepAliveTimer);

      if (this.ws) {
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onclose = null;
          this.ws.onerror = null;
          this.ws.close();
        } catch (_) {}
        this.ws = null;
      }

      this.onStatusNote(`Đang nối Cloud WSS (${this.brokerIdx + 1}/${this.brokers.length})…`);
      const WSClass = global.WebSocket;
      if (typeof WSClass !== 'function') {
        this.onClose('WebSocket không khả dụng');
        return;
      }

      let sock;
      try {
        sock = new WSClass(url, ['mqtt']);
        sock.binaryType = 'arraybuffer';
      } catch (err) {
        this._advanceBrokerOrFail(err && err.message);
        return;
      }
      this.ws = sock;

      this.connectTimer = setTimeout(() => {
        if (!this.ready && !this.closedByUser) {
          try { sock.onclose = null; sock.close(); } catch (_) {}
          this._advanceBrokerOrFail('Timeout 5s');
        }
      }, 5000);

      sock.onopen = () => {
        if (this.ws !== sock || this.closedByUser) return;
        try {
          sock.send(buildConnect(this.clientId, 25));
        } catch (_) {
          this._advanceBrokerOrFail('Send CONNECT failed');
        }
      };

      sock.onmessage = (ev) => {
        if (this.ws !== sock || this.closedByUser) return;
        let chunk;
        if (ev.data instanceof ArrayBuffer) {
          chunk = new Uint8Array(ev.data);
        } else if (ArrayBuffer.isView(ev.data)) {
          chunk = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
        } else if (typeof ev.data === 'string') {
          chunk = utf8Encode(ev.data);
        } else {
          return;
        }
        const merged = new Uint8Array(this.rxBuf.length + chunk.length);
        merged.set(this.rxBuf, 0);
        merged.set(chunk, this.rxBuf.length);
        this.rxBuf = merged;
        this._drainPackets(sock);
      };

      sock.onerror = () => {
        // Handled by onclose / connectTimer
      };

      sock.onclose = () => {
        clearTimeout(this.connectTimer);
        clearInterval(this.keepAliveTimer);
        if (this.closedByUser) return;
        if (!this.ready) {
          this._advanceBrokerOrFail('Broker closed before ready');
        } else {
          this.ready = false;
          this.onClose('Mất kết nối Cloud WSS');
        }
      };
    }

    _advanceBrokerOrFail(reason) {
      clearTimeout(this.connectTimer);
      clearInterval(this.keepAliveTimer);
      if (this.closedByUser) return;
      if (this.brokerIdx + 1 < this.brokers.length) {
        this._tryBroker(this.brokerIdx + 1);
      } else {
        this.brokerIdx = 0;
        this.onClose(reason || 'Không kết nối được Cloud WSS');
      }
    }

    _drainPackets(sock) {
      while (this.rxBuf.length >= 2) {
        const byte0 = this.rxBuf[0];
        const pktType = byte0 >> 4;
        const flags = byte0 & 0x0f;
        let rem;
        try {
          rem = decodeRemainingLength(this.rxBuf, 1);
        } catch (_) {
          this.rxBuf = new Uint8Array(0);
          return;
        }
        if (!rem) return;
        const totalLen = 1 + rem.bytesUsed + rem.value;
        if (this.rxBuf.length < totalLen) return;

        const body = this.rxBuf.subarray(1 + rem.bytesUsed, totalLen);
        this.rxBuf = this.rxBuf.slice(totalLen);

        if (pktType === 2) {
          // CONNACK
          if (body.length >= 2 && body[1] === 0) {
            const pid = (this.packetId++ & 0xffff) || 1;
            try {
              sock.send(buildSubscribe(pid, this.subTopic, 0));
            } catch (_) {
              this._advanceBrokerOrFail('Subscribe failed');
              return;
            }
          } else {
            this._advanceBrokerOrFail('CONNACK refused');
            return;
          }
        } else if (pktType === 9) {
          // SUBACK
          clearTimeout(this.connectTimer);
          this.ready = true;
          clearInterval(this.keepAliveTimer);
          this.keepAliveTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === 1) {
              try { this.ws.send(buildPingReq()); } catch (_) {}
            }
          }, 22000);
          this.onReady(this.activeBrokerUrl);
        } else if (pktType === 3) {
          // PUBLISH
          if (body.length < 2) continue;
          const tLen = (body[0] << 8) | body[1];
          let pos = 2 + tLen;
          if (pos > body.length) continue;
          const topic = utf8Decode(body.subarray(2, pos));
          const qos = (flags >> 1) & 0x03;
          if (qos > 0) pos += 2;
          if (pos > body.length) continue;
          const payloadText = utf8Decode(body.subarray(pos));
          this.onMessage(topic, payloadText);
        }
      }
    }

    publish(payloadStr) {
      if (!this.ready || !this.ws || this.ws.readyState !== 1) return false;
      try {
        this.ws.send(buildPublish(this.pubTopic, payloadStr));
        return true;
      } catch (_) {
        return false;
      }
    }

    close() {
      this.closedByUser = true;
      this.ready = false;
      clearTimeout(this.connectTimer);
      clearInterval(this.keepAliveTimer);
      if (this.ws) {
        try {
          if (this.ws.readyState === 1) this.ws.send(buildDisconnect());
        } catch (_) {}
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onclose = null;
          this.ws.onerror = null;
          this.ws.close();
        } catch (_) {}
        this.ws = null;
      }
    }
  }

  function normalizeWsUrl(raw) {
    let s = String(raw || '').trim();
    if (!s || s.toLowerCase() === 'auto' || s.toLowerCase() === 'cloud') return '';
    if (s.startsWith('https://')) s = 'wss://' + s.slice(8);
    else if (s.startsWith('http://')) s = 'ws://' + s.slice(7);
    if (!s.startsWith('ws://') && !s.startsWith('wss://')) {
      s = (s.includes('localhost') || s.startsWith('127.')) ? `ws://${s}` : `wss://${s}`;
    }
    if (!/\/ws(\?|$)/i.test(s) && !/\/mqtt(\?|$)/i.test(s)) {
      s = s.replace(/\/+$/, '') + '/ws';
    }
    return s;
  }

  class LociRemoteClient {
    constructor(opts = {}) {
      this.role = opts.role === 'host' ? 'host' : 'controller';
      this.name = opts.name || (this.role === 'host' ? 'LOCI Laptop' : 'Phone Remote');
      this.peerId = uid(this.role);
      this.wsBaseUrl = normalizeWsUrl(opts.wsUrl || '');
      this.room = String(opts.room || '').trim().toUpperCase();
      this.pin = String(opts.pin || '').trim();
      this.onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : () => {};
      this.onPacket = typeof opts.onPacket === 'function' ? opts.onPacket : () => {};
      this.onRtt = typeof opts.onRtt === 'function' ? opts.onRtt : () => {};

      this.ws = null;
      this.mqtt = null;
      this.transportMode = this.wsBaseUrl ? 'rust-ws' : 'cloud-wss';
      this.seq = 0;
      this.closedByUser = false;
      this.reconnectAttempts = 0;
      this.reconnectTimer = null;
      this.pingTimer = null;
      this.ctrlHelloTimer = null;
      this.rttMs = null;
      this.hostOnline = false;
      this.controllers = 0;
      this._activeControllers = new Map();
      this._seenIds = [];
      this._seenSet = new Set();
      this.bc = null;

      try {
        if (typeof BroadcastChannel !== 'undefined') {
          this.bc = new BroadcastChannel(CHANNEL_NAME);
          this.bc.onmessage = (ev) => {
            const pkt = ev && ev.data;
            if (!pkt || pkt.room !== this.room) return;
            if (pkt.from === this.role) return;
            if (this._isDuplicatePacket(pkt)) return;
            if (pkt.type === 'PING' && this.role === 'host') {
              this._bcPost({
                v: PROTOCOL_VERSION,
                type: 'PONG',
                id: uid('pong'),
                seq: 0,
                ts: Date.now(),
                room: this.room,
                from: 'host',
                payload: { echoTs: pkt.ts, serverTs: Date.now(), transportMode: this.transportMode }
              });
              return;
            }
            if (pkt.type === 'PONG' && pkt.payload && pkt.payload.echoTs) {
              this.rttMs = Math.max(1, Date.now() - Number(pkt.payload.echoTs));
              this.onRtt(this.rttMs);
              if (this.role === 'controller' && !this.hostOnline) {
                this.hostOnline = true;
                this.onStatus('paired', 'PONG', { hostOnline: true, transportMode: this.transportMode });
              }
              return;
            }
            this.onPacket(pkt, 'broadcast');
          };
        }
      } catch (_) {}
    }

    _isDuplicatePacket(pkt) {
      if (!pkt || !pkt.id) return false;
      if (this._seenSet.has(pkt.id)) return true;
      this._seenSet.add(pkt.id);
      this._seenIds.push(pkt.id);
      if (this._seenIds.length > 200) {
        const old = this._seenIds.shift();
        this._seenSet.delete(old);
      }
      return false;
    }

    _bcPost(pkt) {
      try { if (this.bc) this.bc.postMessage(pkt); } catch (_) {}
    }

    _pruneActiveControllers() {
      const cutoff = Date.now() - 25000;
      for (const [pid, ts] of this._activeControllers.entries()) {
        if (ts < cutoff) this._activeControllers.delete(pid);
      }
      this.controllers = this._activeControllers.size;
    }

    connect(opts = {}) {
      if (opts.wsUrl !== undefined) this.wsBaseUrl = normalizeWsUrl(opts.wsUrl);
      if (opts.room !== undefined) this.room = String(opts.room).trim().toUpperCase();
      if (opts.pin !== undefined) this.pin = String(opts.pin).trim();

      this.closedByUser = false;
      clearTimeout(this.reconnectTimer);
      clearInterval(this.pingTimer);
      clearInterval(this.ctrlHelloTimer);

      if (!this.room || !this.pin) {
        this.onStatus('error', 'Thiếu mã phòng hoặc mã PIN', { transportMode: this.transportMode });
        return;
      }

      if (this.ws) {
        try { this.ws.onclose = null; this.ws.close(); } catch (_) {}
        this.ws = null;
      }
      if (this.mqtt) {
        try { this.mqtt.close(); } catch (_) {}
        this.mqtt = null;
      }

      if (!this.wsBaseUrl) {
        this._connectCloudWss();
        return;
      }

      this.transportMode = 'rust-ws';
      const sep = this.wsBaseUrl.includes('?') ? '&' : '?';
      const url = `${this.wsBaseUrl}${sep}room=${encodeURIComponent(this.room)}&pin=${encodeURIComponent(this.pin)}&role=${encodeURIComponent(this.role)}&name=${encodeURIComponent(this.name)}&proto=lrp/1.0`;

      this.onStatus('connecting', 'Đang kết nối tới Rust Relay…', { transportMode: 'rust-ws' });
      let socket;
      try {
        socket = new WebSocket(url);
      } catch (err) {
        this.onStatus('error', 'URL WebSocket không hợp lệ: ' + err.message, { transportMode: 'rust-ws' });
        return;
      }
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        this.onStatus('connected', 'Đã kết nối Rust Relay (LRP/1.0)', { transportMode: 'rust-ws', hostOnline: this.hostOnline, controllers: this.controllers });
        this._sendPing();
        this.pingTimer = setInterval(() => this._sendPing(), 5000);
      };

      socket.onmessage = (ev) => {
        let pkt;
        try { pkt = JSON.parse(ev.data); } catch (_) { return; }
        if (this._isDuplicatePacket(pkt)) return;
        if (pkt.type === 'WELCOME' || pkt.type === 'PEER_JOINED' || pkt.type === 'PEER_LEFT') {
          if (pkt.payload) {
            if (typeof pkt.payload.hostOnline === 'boolean') this.hostOnline = pkt.payload.hostOnline;
            if (typeof pkt.payload.controllers === 'number') this.controllers = pkt.payload.controllers;
          }
          this.onStatus(this.hostOnline ? 'paired' : 'connected', pkt.type, { ...pkt.payload, transportMode: 'rust-ws' });
        } else if (pkt.type === 'PONG' && pkt.payload && pkt.payload.echoTs) {
          this.rttMs = Math.max(1, Date.now() - Number(pkt.payload.echoTs));
          this.onRtt(this.rttMs);
        }
        this.onPacket(pkt, 'ws');
      };

      socket.onclose = () => {
        clearInterval(this.pingTimer);
        if (this.closedByUser) {
          this.onStatus('disconnected', 'Đã ngắt kết nối', { transportMode: 'rust-ws' });
          return;
        }
        this.reconnectAttempts += 1;
        const delay = Math.min(8000, 1000 * Math.pow(1.5, Math.min(5, this.reconnectAttempts - 1)));
        this.onStatus('reconnecting', `Mất kết nối, thử lại sau ${(delay / 1000).toFixed(1)}s…`, { transportMode: 'rust-ws' });
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
      };

      socket.onerror = () => {
        this.onStatus('error', 'Không kết nối được Rust Relay WebSocket', { transportMode: 'rust-ws' });
      };
    }

    _connectCloudWss() {
      this.transportMode = 'cloud-wss';
      const pinHash = fnv1a64Hex(`LRP1:${this.room}:${this.pin}`);
      const prefix = `loci_edu/lrp1/${this.room}/${pinHash}`;
      const subTopic = this.role === 'host' ? `${prefix}/c2h` : `${prefix}/h2c`;
      const pubTopic = this.role === 'host' ? `${prefix}/h2c` : `${prefix}/c2h`;

      this.onStatus('connecting', 'Đang kết nối Cloud WSS (4G ↔ Wi-Fi)…', { transportMode: 'cloud-wss' });

      const transport = new MqttWsTransport({
        subTopic,
        pubTopic,
        clientId: `${this.peerId}_${Math.random().toString(36).slice(2, 6)}`,
        onStatusNote: (note) => {
          if (!this.closedByUser) {
            this.onStatus('connecting', note, { transportMode: 'cloud-wss' });
          }
        },
        onReady: (brokerUrl) => {
          if (this.closedByUser || this.mqtt !== transport) return;
          this.reconnectAttempts = 0;
          if (this.role === 'host') {
            this.hostOnline = true;
            this._pruneActiveControllers();
            this.onStatus('connected', `Cloud WSS sẵn sàng (${brokerUrl})`, {
              transportMode: 'cloud-wss',
              hostOnline: true,
              controllers: this.controllers
            });
            this.send('HOST_HELLO', {
              hostOnline: true,
              controllers: this.controllers,
              state: collectPageState()
            });
          } else {
            this.onStatus(this.hostOnline ? 'paired' : 'connected', 'Đã nối Cloud WSS, đang tìm Laptop…', {
              transportMode: 'cloud-wss',
              hostOnline: this.hostOnline
            });
            this.send('CTRL_HELLO', { name: this.name, peerId: this.peerId });
            this._sendPing();
            this.ctrlHelloTimer = setInterval(() => {
              if (!this.closedByUser && this.mqtt && this.mqtt.ready) {
                this.send('CTRL_HELLO', { name: this.name, peerId: this.peerId });
              }
            }, 8000);
          }
          this.pingTimer = setInterval(() => this._sendPing(), 5000);
        },
        onMessage: (_topic, payloadText) => {
          let pkt;
          try { pkt = JSON.parse(payloadText); } catch (_) { return; }
          if (!pkt || pkt.room !== this.room) return;
          if (pkt.from === this.role) return;
          if (this._isDuplicatePacket(pkt)) return;

          if (this.role === 'host') {
            if (pkt.type === 'CTRL_HELLO') {
              const pid = (pkt.payload && pkt.payload.peerId) || pkt.id || 'ctrl_1';
              this._activeControllers.set(pid, Date.now());
              this._pruneActiveControllers();
              this.send('HOST_HELLO', {
                hostOnline: true,
                controllers: this.controllers,
                state: collectPageState()
              });
              this.onStatus('paired', 'PEER_JOINED', {
                transportMode: 'cloud-wss',
                hostOnline: true,
                controllers: this.controllers
              });
              this.onPacket({ ...pkt, type: 'PEER_JOINED' }, 'cloud-wss');
              return;
            }
            if (pkt.type === 'PING') {
              if (pkt.peerId) {
                this._activeControllers.set(pkt.peerId, Date.now());
                this._pruneActiveControllers();
              }
              this.send('PONG', {
                echoTs: pkt.ts,
                serverTs: Date.now(),
                controllers: this.controllers
              });
              return;
            }
            if (pkt.peerId || (pkt.payload && pkt.payload.peerId)) {
              this._activeControllers.set(pkt.peerId || pkt.payload.peerId, Date.now());
              this._pruneActiveControllers();
            }
          } else {
            // Controller receiving from Host
            if (pkt.type === 'HOST_HELLO' || pkt.type === 'STATE_SYNC' || pkt.type === 'ACK' || pkt.type === 'PONG' || pkt.type === 'SHUTDOWN_STATE') {
              this.hostOnline = true;
              if (pkt.payload && typeof pkt.payload.controllers === 'number') {
                this.controllers = pkt.payload.controllers;
              }
              this.onStatus('paired', pkt.type, {
                ...(pkt.payload || {}),
                hostOnline: true,
                transportMode: 'cloud-wss'
              });
            }
            if (pkt.type === 'PONG' && pkt.payload && pkt.payload.echoTs) {
              this.rttMs = Math.max(1, Date.now() - Number(pkt.payload.echoTs));
              this.onRtt(this.rttMs);
            }
            if (pkt.type === 'HOST_HELLO' && pkt.payload && pkt.payload.state) {
              this.onPacket({ ...pkt, type: 'STATE_SYNC', payload: pkt.payload.state }, 'cloud-wss');
              return;
            }
          }

          this.onPacket(pkt, 'cloud-wss');
        },
        onClose: (reason) => {
          clearInterval(this.pingTimer);
          clearInterval(this.ctrlHelloTimer);
          if (this.closedByUser) {
            this.onStatus('disconnected', 'Đã ngắt kết nối', { transportMode: 'cloud-wss' });
            return;
          }
          this.hostOnline = false;
          this.reconnectAttempts += 1;
          const delay = Math.min(8000, 1200 * Math.pow(1.5, Math.min(5, this.reconnectAttempts - 1)));
          this.onStatus('reconnecting', `${reason || 'Mất Cloud WSS'}, thử lại sau ${(delay / 1000).toFixed(1)}s…`, { transportMode: 'cloud-wss' });
          this.reconnectTimer = setTimeout(() => this.connect(), delay);
        }
      });

      this.mqtt = transport;
      transport.connect();
    }

    disconnect() {
      this.closedByUser = true;
      clearTimeout(this.reconnectTimer);
      clearInterval(this.pingTimer);
      clearInterval(this.ctrlHelloTimer);
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
      if (this.mqtt) {
        try { this.mqtt.close(); } catch (_) {}
        this.mqtt = null;
      }
      this.hostOnline = false;
      this.controllers = 0;
      this._activeControllers.clear();
      this.onStatus('disconnected', 'Đã ngắt kết nối', { transportMode: this.transportMode });
    }

    _sendPing() {
      const pkt = {
        v: PROTOCOL_VERSION,
        type: 'PING',
        id: uid('ping'),
        seq: ++this.seq,
        ts: Date.now(),
        room: this.room,
        from: this.role,
        peerId: this.peerId,
        payload: {}
      };
      if (this.ws && this.ws.readyState === 1) {
        try { this.ws.send(JSON.stringify(pkt)); } catch (_) {}
      } else if (this.mqtt && this.mqtt.ready) {
        this.mqtt.publish(JSON.stringify(pkt));
      } else {
        this._bcPost(pkt);
      }
    }

    send(type, payload = {}) {
      const pkt = {
        v: PROTOCOL_VERSION,
        type,
        id: uid(type.toLowerCase()),
        seq: ++this.seq,
        ts: Date.now(),
        room: this.room,
        from: this.role,
        peerId: this.peerId,
        payload
      };
      this._bcPost(pkt);
      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(JSON.stringify(pkt));
          return pkt.id;
        } catch (_) {}
      } else if (this.mqtt && this.mqtt.ready) {
        this.mqtt.publish(JSON.stringify(pkt));
        return pkt.id;
      }
      return pkt.id;
    }

    sendCmd(action, value = null, extra = {}) {
      return this.send('CMD', { action, value, ...extra });
    }

    sendJoystick(dx, dy, lookX = 0, lookY = 0, sprint = false) {
      return this.send('JOYSTICK', {
        dx: Number(dx || 0),
        dy: Number(dy || 0),
        lookX: Number(lookX || 0),
        lookY: Number(lookY || 0),
        sprint: Boolean(sprint)
      });
    }

    sendPointer(kind, normX, normY, deltaY = 0) {
      return this.send('POINTER', { kind, normX, normY, deltaY });
    }

    sendStateSync(stateObj) {
      return this.send('STATE_SYNC', stateObj || {});
    }

    requestShutdown() {
      return this.send('SHUTDOWN_REQUEST', { by: this.role });
    }

    confirmShutdown() {
      return this.send('SHUTDOWN_CONFIRM', { by: this.role });
    }

    cancelShutdown() {
      return this.send('SHUTDOWN_CANCEL', { by: this.role });
    }
  }

  // ---------------- CHUẨN HÓA ĐƯỜNG DẪN TRANG WEB ----------------
  function resolveSitePageUrl(dest) {
    let raw = String(dest || '').trim();
    if (!raw) return '';
    if (/^(https?:|javascript:|#)/i.test(raw)) return raw;
    raw = raw.replace(/^\/+/, '').replace(/^\.\//, '');
    const pName = String((global.location && global.location.pathname) || '').toLowerCase();
    const isInApp = pName.indexOf('/app/') !== -1 || /\/app$/i.test(pName);
    if (isInApp) {
      if (raw === 'app/index.html' || raw === 'app/' || raw === 'app') return 'index.html';
      if (raw.startsWith('app/')) return raw.slice(4);
      return '../' + raw;
    }
    return raw;
  }

  // ---------------- BỘ THỰC THI LỆNH TRÊN TRANG LAPTOP ----------------
  let laserEl = null;
  let laserHideTimer = null;
  const joyState = { dx: 0, dy: 0, lookX: 0, lookY: 0, sprint: false, activeUntil: 0, rafId: null };

  function ensureLaserPointer() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (!laserEl) {
      laserEl = document.createElement('div');
      laserEl.id = 'loci-remote-laser';
      Object.assign(laserEl.style, {
        position: 'fixed',
        width: '20px',
        height: '20px',
        borderRadius: '50%',
        background: 'radial-gradient(circle, #ffffff 0%, #00e5ff 45%, rgba(0,229,255,0) 75%)',
        boxShadow: '0 0 18px 4px rgba(0, 229, 255, 0.85)',
        pointerEvents: 'none',
        zIndex: '2147483640',
        transform: 'translate(-50%, -50%)',
        transition: 'left 0.04s linear, top 0.04s linear, opacity 0.2s ease',
        opacity: '0',
        left: '50%',
        top: '50%'
      });
      document.body.appendChild(laserEl);
    }
    return laserEl;
  }

  function startJoyLoop() {
    if (joyState.rafId) return;
    const step = () => {
      if (Date.now() > joyState.activeUntil) {
        joyState.dx = 0; joyState.dy = 0; joyState.lookX = 0; joyState.lookY = 0;
        joyState.rafId = null;
        return;
      }
      try {
        if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.applyJoystick === 'function') {
          global.Loci3DRemoteAPI.applyJoystick(joyState.dx, joyState.dy, joyState.lookX, joyState.lookY, joyState.sprint);
        } else if (global.Loci360Bridge && typeof global.Loci360Bridge.applyJoystick === 'function') {
          global.Loci360Bridge.applyJoystick(joyState.dx, joyState.dy, joyState.lookX, joyState.lookY);
        } else {
          const cam = global.camera;
          if (cam && cam.position && cam.rotation) {
            if (Math.abs(joyState.lookX) > 0.02 || Math.abs(joyState.lookY) > 0.02) {
              cam.rotation.order = 'YXZ';
              cam.rotation.y -= joyState.lookX * 0.032;
              const nextX = cam.rotation.x - joyState.lookY * 0.024;
              cam.rotation.x = Math.max(-1.25, Math.min(1.25, nextX));
            }
            const is360Locked = String((global.location && global.location.pathname) || '').includes('khong_gian_360');
            if (!is360Locked && (Math.abs(joyState.dx) > 0.03 || Math.abs(joyState.dy) > 0.03)) {
              const speed = joyState.sprint ? 0.14 : 0.08;
              const yaw = cam.rotation.y || 0;
              const fx = -Math.sin(yaw);
              const fz = -Math.cos(yaw);
              const rx = Math.cos(yaw);
              const rz = -Math.sin(yaw);
              cam.position.x += (rx * joyState.dx - fx * joyState.dy) * speed;
              cam.position.z += (rz * joyState.dx - fz * joyState.dy) * speed;
            }
          } else if (typeof global.scrollBy === 'function' && Math.abs(joyState.dy) > 0.15) {
            global.scrollBy(0, joyState.dy * 12);
          }
        }
      } catch (_) {}
      joyState.rafId = global.requestAnimationFrame(step);
    };
    if (typeof global.requestAnimationFrame === 'function') {
      joyState.rafId = global.requestAnimationFrame(step);
    }
  }

  function clickFirstSelector(selectors) {
    if (typeof document === 'undefined') return false;
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && typeof el.click === 'function') {
        el.click();
        return true;
      }
    }
    return false;
  }

  // ---------------- AUTO-DEMO DIRECTOR (6 NÚT TRÌNH DIỄN TỰ ĐỘNG) ----------------
  let activeDemoRunId = 0;

  function demoSleep(ms) {
    return new Promise((res) => setTimeout(res, ms));
  }

  function clearPendingDemo() {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(PENDING_DEMO_KEY);
    } catch (_) {}
  }

  function savePendingDemo(demo) {
    try {
      if (typeof localStorage === 'undefined' || !demo || !demo.id) return;
      localStorage.setItem(PENDING_DEMO_KEY, JSON.stringify({ ...demo, createdAt: Date.now() }));
    } catch (_) {}
  }

  function readPendingDemo() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(PENDING_DEMO_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.id || (Date.now() - Number(parsed.createdAt || 0)) > 25000) {
        clearPendingDemo();
        return null;
      }
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function stopActiveDemo() {
    activeDemoRunId++;
    clearPendingDemo();
    try {
      if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.stopAutoStudyDemo === 'function') {
        global.Loci3DRemoteAPI.stopAutoStudyDemo();
      }
    } catch (_) {}
  }

  async function waitForEl(selector, timeoutMs, runId) {
    if (typeof document === 'undefined') return null;
    const deadline = Date.now() + (timeoutMs || 5000);
    while (Date.now() <= deadline) {
      if (activeDemoRunId !== runId) return null;
      const el = document.querySelector(selector);
      if (el) return el;
      await demoSleep(150);
    }
    return null;
  }

  async function demoSmoothType(el, text, charMs, runId) {
    if (!el) return false;
    try { el.focus(); } catch (_) {}
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    const str = String(text || '');
    for (let i = 0; i < str.length; i++) {
      if (activeDemoRunId !== runId) return false;
      el.value += str[i];
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await demoSleep(charMs || 38);
    }
    return activeDemoRunId === runId;
  }

  function targetUrlForDemo(demo) {
    const d = (typeof demo === 'object' && demo) ? demo : { id: String(demo || '') };
    switch (d.id) {
      case 'palace_3d_bai6':
        return 'app/index.html?model=big_room_study.glb&lesson=bai_6&skip_start=1&direct=1';
      case 'ai_tutor':
        return 'chat.html';
      case 'connect_post':
        return 'ket_noi.html';
      case 'study_cycle': {
        const step = Number(d.step || 1);
        if (step === 2) return 'de_thi.html';
        if (step === 3) return 'game_duong_len_dinh_loci.html';
        return 'review.html';
      }
      case 'admin_schedules_174':
        return 'quan_tri.html?tab=schedules';
      case 'stop_home':
      default:
        return 'portal_v2.html';
    }
  }

  function isCurrentPageForDemo(demo) {
    const p = String((global.location && global.location.pathname) || '').toLowerCase();
    const id = demo && demo.id;
    if (id === 'palace_3d_bai6') {
      return p.indexOf('/app/') !== -1 &&
        !p.includes('portal_v2') && !p.includes('chat') && !p.includes('ket_noi') &&
        !p.includes('review') && !p.includes('de_thi') && !p.includes('khong_gian_360') &&
        !p.includes('game_') && !p.includes('remote_') && !p.includes('quan_tri');
    }
    if (id === 'ai_tutor') return p.includes('chat.html') || p.endsWith('/chat');
    if (id === 'connect_post') return p.includes('ket_noi.html') || p.endsWith('/ket-noi');
    if (id === 'study_cycle') {
      const step = Number(demo.step || 1);
      if (step === 1) return p.includes('review.html') || p.endsWith('/review');
      if (step === 2) return p.includes('de_thi.html') || p.endsWith('/de-thi');
      if (step === 3) return p.includes('game_duong_len_dinh_loci') || p.endsWith('/olympia');
    }
    if (id === 'admin_schedules_174') return p.includes('quan_tri');
    return false;
  }

  function closeOlympiaIfOpen() {
    try {
      if (global.OlympiaLociEngine && typeof global.OlympiaLociEngine.close === 'function') {
        global.OlympiaLociEngine.close();
      }
      clickFirstSelector(['#olympia-close-btn', '.olympia-close-btn', '#olympia-modal .close-btn']);
    } catch (_) {}
  }

  function forwardDemoToPortalFrameIfLoaded(demo, expectedSubstr) {
    try {
      const appFrame = typeof document !== 'undefined' && document.getElementById('app-frame');
      if (appFrame && appFrame.contentWindow) {
        const curSrc = String(appFrame.getAttribute('src') || appFrame.src || '').toLowerCase();
        if (curSrc.includes(expectedSubstr)) {
          appFrame.contentWindow.postMessage({
            __lociRemote: true,
            packet: { type: 'CMD', id: uid('demo'), payload: { action: 'run_demo', value: demo } }
          }, '*');
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  async function runPageDemoNow(rawDemo) {
    const demo = (typeof rawDemo === 'object' && rawDemo) ? rawDemo : { id: String(rawDemo || '') };
    const runId = ++activeDemoRunId;
    const isPortal = typeof global.switchPortalTab === 'function';

    if (demo.id === 'stop_home') {
      stopActiveDemo();
      closeOlympiaIfOpen();
      if (isPortal) {
        global.switchPortalTab('overview', true);
      } else {
        global.location.href = resolveSitePageUrl('portal_v2.html');
      }
      return;
    }

    if (demo.id === 'palace_3d_bai6') {
      if (isCurrentPageForDemo(demo)) {
        clearPendingDemo();
        const deadline = Date.now() + 6000;
        while (Date.now() <= deadline) {
          if (activeDemoRunId !== runId) return;
          if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.startAutoStudyDemo === 'function') {
            global.Loci3DRemoteAPI.startAutoStudyDemo();
            return;
          }
          await demoSleep(150);
        }
      } else {
        savePendingDemo(demo);
        global.location.href = resolveSitePageUrl(targetUrlForDemo(demo));
      }
      return;
    }

    if (demo.id === 'ai_tutor') {
      if (isCurrentPageForDemo(demo)) {
        clearPendingDemo();
        const inp = await waitForEl('#input', 5000, runId);
        if (!inp || activeDemoRunId !== runId) return;
        const ok1 = await demoSmoothType(
          inp,
          'Hãy tóm tắt ngắn gọn ý nghĩa lịch sử và nguyên nhân thắng lợi của Cách mạng tháng Tám năm 1945 giúp mình dễ nhớ bằng phương pháp Loci nhé!',
          38,
          runId
        );
        if (!ok1) return;
        const sendBtn = document.getElementById('send');
        if (sendBtn) sendBtn.disabled = false;
        if (typeof global.submitChatForm === 'function') global.submitChatForm();
        else if (sendBtn) sendBtn.click();

        await demoSleep(8500);
        if (activeDemoRunId !== runId) return;

        const inp2 = document.getElementById('input');
        if (inp2) {
          const ok2 = await demoSmoothType(
            inp2,
            'Tạo giúp mình 1 câu hỏi phản xạ nhanh về Hội nghị Tân Trào tháng 8/1945!',
            38,
            runId
          );
          if (!ok2) return;
          const sendBtn2 = document.getElementById('send');
          if (sendBtn2) sendBtn2.disabled = false;
          if (typeof global.submitChatForm === 'function') global.submitChatForm();
          else if (sendBtn2) sendBtn2.click();
        }
      } else if (isPortal) {
        closeOlympiaIfOpen();
        const alreadyLoaded = forwardDemoToPortalFrameIfLoaded(demo, 'chat.html');
        if (!alreadyLoaded) savePendingDemo(demo);
        global.switchPortalTab('ai', true);
      } else {
        savePendingDemo(demo);
        global.location.href = resolveSitePageUrl('chat.html');
      }
      return;
    }

    if (demo.id === 'connect_post') {
      if (isCurrentPageForDemo(demo)) {
        clearPendingDemo();
        const postInp = await waitForEl('#post-input', 5000, runId);
        const postBtn = document.getElementById('btn-post');
        if (!postInp || !postBtn || activeDemoRunId !== runId) return;
        const card = document.querySelector('.create-post');
        if (card && typeof card.scrollIntoView === 'function') {
          try { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
        }
        await demoSleep(450);
        const ok = await demoSmoothType(
          postInp,
          '🔥 Vừa ôn tập xong Cung điện Ký ức 3D Bài 6 (Cách mạng tháng Tám 1945)! Nhờ gắn sự kiện Hội nghị toàn quốc (14–15/8) và Quốc dân Đại hội Tân Trào (16–17/8) vào đồ vật 3D nên nhớ cực kỳ nhanh. Các bạn cùng luyện Flashcard SM-2 giữ streak nhé! #LociEdu #LichSu12',
          30,
          runId
        );
        if (!ok) return;
        await demoSleep(600);
        if (activeDemoRunId !== runId) return;
        postBtn.click();
        await demoSleep(700);
        const feed = document.getElementById('posts-container');
        if (feed && typeof feed.scrollIntoView === 'function') {
          try { feed.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
        }
      } else if (isPortal) {
        closeOlympiaIfOpen();
        const alreadyLoaded = forwardDemoToPortalFrameIfLoaded(demo, 'ket_noi.html');
        if (!alreadyLoaded) savePendingDemo(demo);
        global.switchPortalTab('connect', true);
      } else {
        savePendingDemo(demo);
        global.location.href = resolveSitePageUrl('ket_noi.html');
      }
      return;
    }

    if (demo.id === 'study_cycle') {
      const step = Number(demo.step || 1);
      if (step === 1) {
        if (isCurrentPageForDemo(demo)) {
          clearPendingDemo();
          const fcBtn = await waitForEl('.format-subcard[data-action="format"][data-format="fc"]', 5000, runId);
          if (!fcBtn || activeDemoRunId !== runId) return;
          if (typeof fcBtn.scrollIntoView === 'function') {
            try { fcBtn.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
          }
          await demoSleep(650);
          if (activeDemoRunId !== runId) return;
          fcBtn.click();
          await demoSleep(2000);
          if (activeDemoRunId !== runId) return;
          clickFirstSelector(['.flashcard', '.fc-card', '.card-inner', '[data-action="flip"]']);
        } else if (isPortal) {
          closeOlympiaIfOpen();
          const alreadyLoaded = forwardDemoToPortalFrameIfLoaded(demo, 'review.html');
          if (!alreadyLoaded) savePendingDemo(demo);
          global.switchPortalTab('review', true);
        } else {
          savePendingDemo(demo);
          global.location.href = resolveSitePageUrl('review.html');
        }
      } else if (step === 2) {
        if (isCurrentPageForDemo(demo)) {
          clearPendingDemo();
          const deckBtn = await waitForEl('.deck-btn[data-mode="lesson"][data-deck="1"], .deck-btn, #btn-random-combo', 5000, runId);
          if (!deckBtn || activeDemoRunId !== runId) return;
          if (typeof deckBtn.scrollIntoView === 'function') {
            try { deckBtn.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
          }
          await demoSleep(1000);
          if (activeDemoRunId !== runId) return;
          deckBtn.click();
        } else if (isPortal) {
          closeOlympiaIfOpen();
          const alreadyLoaded = forwardDemoToPortalFrameIfLoaded(demo, 'de_thi.html');
          if (!alreadyLoaded) savePendingDemo(demo);
          global.switchPortalTab('exam', true);
        } else {
          savePendingDemo(demo);
          global.location.href = resolveSitePageUrl('de_thi.html');
        }
      } else if (step === 3) {
        clearPendingDemo();
        if (global.OlympiaLociEngine && typeof global.OlympiaLociEngine.open === 'function') {
          global.OlympiaLociEngine.open();
        } else if (isCurrentPageForDemo(demo)) {
          // Đã ở game_duong_len_dinh_loci.html
        } else {
          global.location.href = resolveSitePageUrl('game_duong_len_dinh_loci.html');
        }
      }
      return;
    }

    if (demo.id === 'admin_schedules_174') {
      if (isCurrentPageForDemo(demo)) {
        clearPendingDemo();
        const deadline = Date.now() + 6000;
        while (Date.now() <= deadline) {
          if (activeDemoRunId !== runId) return;
          if (typeof global.switchAdminTab === 'function') {
            global.switchAdminTab('schedules');
            await demoSleep(800);
            if (typeof global.scrollBy === 'function') {
              try { global.scrollBy({ top: 180, behavior: 'smooth' }); } catch (_) {}
            }
            return;
          }
          await demoSleep(150);
        }
      } else {
        savePendingDemo(demo);
        global.location.href = resolveSitePageUrl('quan_tri.html?tab=schedules');
      }
    }
  }

  function runDemoCommand(value) {
    const demo = (typeof value === 'object' && value) ? value : { id: String(value || '') };
    if (!demo.id) return { ok: false, detail: 'Missing demo id' };
    stopActiveDemo();
    runPageDemoNow(demo);
    return { ok: true, detail: 'Demo started: ' + demo.id + (demo.step ? ' #' + demo.step : '') };
  }

  function checkAndRunPendingDemo() {
    if (!isAdminOwnerAccount()) return;
    const pending = readPendingDemo();
    if (!pending) return;
    if (!isCurrentPageForDemo(pending)) return;
    clearPendingDemo();
    runPageDemoNow(pending);
  }

  function executeCommandOnCurrentWindow(pkt) {
    if (!pkt || typeof pkt !== 'object') return { ok: false, detail: 'Empty packet' };
    if (pkt.type === 'JOYSTICK') {
      const p = pkt.payload || {};
      joyState.dx = Number(p.dx || 0);
      joyState.dy = Number(p.dy || 0);
      joyState.lookX = Number(p.lookX || 0);
      joyState.lookY = Number(p.lookY || 0);
      joyState.sprint = Boolean(p.sprint);
      joyState.activeUntil = Date.now() + 380;
      if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.applyJoystick === 'function') {
        global.Loci3DRemoteAPI.applyJoystick(joyState.dx, joyState.dy, joyState.lookX, joyState.lookY, joyState.sprint);
      } else if (global.Loci360Bridge && typeof global.Loci360Bridge.applyJoystick === 'function') {
        global.Loci360Bridge.applyJoystick(joyState.dx, joyState.dy, joyState.lookX, joyState.lookY);
      } else {
        startJoyLoop();
      }
      return { ok: true, detail: 'Joystick applied' };
    }

    if (pkt.type === 'POINTER') {
      const p = pkt.payload || {};
      const el = ensureLaserPointer();
      if (!el) return { ok: false, detail: 'No DOM' };
      const x = Math.max(0, Math.min(1, Number(p.normX ?? 0.5))) * (global.innerWidth || 1280);
      const y = Math.max(0, Math.min(1, Number(p.normY ?? 0.5))) * (global.innerHeight || 720);
      if (p.kind === 'hide') {
        el.style.opacity = '0';
        return { ok: true, detail: 'Pointer hidden' };
      }
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.opacity = '1';
      clearTimeout(laserHideTimer);
      laserHideTimer = setTimeout(() => { if (laserEl) laserEl.style.opacity = '0'; }, 4000);

      if (p.kind === 'click') {
        el.style.transform = 'translate(-50%, -50%) scale(1.7)';
        setTimeout(() => { if (laserEl) laserEl.style.transform = 'translate(-50%, -50%) scale(1)'; }, 180);
        const target = document.elementFromPoint(x, y);
        if (target && typeof target.click === 'function') {
          target.click();
          return { ok: true, detail: 'Clicked ' + (target.tagName || 'element') };
        }
      } else if (p.kind === 'wheel') {
        global.scrollBy({ top: Number(p.deltaY || 0), behavior: 'smooth' });
      }
      return { ok: true, detail: 'Pointer moved' };
    }

    if (pkt.type !== 'CMD') return { ok: false, detail: 'Unhandled type' };
    const { action, value } = pkt.payload || {};

    switch (action) {
      case 'open_page': {
        const rawDest = String(value || '').trim();
        if (!rawDest) return { ok: false, detail: 'Missing URL' };
        const pName = String((global.location && global.location.pathname) || '').toLowerCase();
        const isRootPortal = (pName === '/' || pName.endsWith('/portal_v2.html') || pName.endsWith('/index.html')) && pName.indexOf('/app/') === -1;
        if (isRootPortal && (rawDest === 'portal_v2.html' || rawDest === 'index.html' || rawDest === '/') && typeof global.switchPortalTab === 'function') {
          global.switchPortalTab('overview', true);
          return { ok: true, detail: 'Switched to overview' };
        }
        const resolved = resolveSitePageUrl(rawDest);
        global.location.href = resolved;
        return { ok: true, detail: 'Navigating to ' + resolved };
      }
      case 'switch_tab': {
        const tab = String(value || 'overview');
        if (typeof global.switchPortalTab === 'function') {
          global.switchPortalTab(tab, true);
          return { ok: true, detail: 'Switched tab -> ' + tab };
        }
        try { sessionStorage.setItem('loci_active_portal_tab', tab); } catch (_) {}
        global.location.href = resolveSitePageUrl('portal_v2.html');
        return { ok: true, detail: 'Opening portal tab ' + tab };
      }
      case 'select_lesson': {
        const lKey = String(value || 'bai_6');
        try { localStorage.setItem('loci_last_lesson', lKey); } catch (_) {}
        if (typeof global.selectLesson === 'function') {
          global.selectLesson(lKey);
          return { ok: true, detail: 'selectLesson -> ' + lKey };
        }
        if (typeof global.switchLesson === 'function') {
          global.switchLesson(lKey);
          return { ok: true, detail: 'switchLesson -> ' + lKey };
        }
        if (clickFirstSelector([`[data-lesson="${lKey}"]`, `#btn-${lKey}`, `#lesson-${lKey}`])) {
          return { ok: true, detail: 'Clicked lesson ' + lKey };
        }
        return { ok: true, detail: 'Saved lesson ' + lKey };
      }
      case 'jump_station': {
        const n = Math.max(1, Math.min(9, Number(value || 1)));
        if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.jumpStation === 'function') {
          global.Loci3DRemoteAPI.jumpStation(n);
          return { ok: true, detail: '3D Station ' + n };
        }
        if (global.Loci360Bridge && typeof global.Loci360Bridge.jumpStation === 'function') {
          global.Loci360Bridge.jumpStation(n);
          return { ok: true, detail: '360 Station ' + n };
        }
        if (typeof global.jumpToLocus === 'function') {
          global.jumpToLocus(n);
          return { ok: true, detail: 'jumpToLocus ' + n };
        }
        if (typeof global.focusStation === 'function') {
          global.focusStation(n);
          return { ok: true, detail: 'focusStation ' + n };
        }
        if (clickFirstSelector([`[data-station="${n}"]`, `[data-order="${n}"]`, `#station-pill-${n}`, `.station-pill:nth-child(${n})`])) {
          return { ok: true, detail: 'Jumped to station ' + n };
        }
        global.dispatchEvent(new KeyboardEvent('keydown', { key: String(n), code: 'Digit' + n }));
        return { ok: true, detail: 'Dispatched station key ' + n };
      }
      case 'next_station': {
        if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.nextStation === 'function') {
          global.Loci3DRemoteAPI.nextStation();
          return { ok: true, detail: '3D Next station' };
        }
        if (global.Loci360Bridge && typeof global.Loci360Bridge.nextStation === 'function') {
          global.Loci360Bridge.nextStation();
          return { ok: true, detail: '360 Next station' };
        }
        if (clickFirstSelector(['#btn-next-locus', '#btn-next-station', '.next-station-btn'])) {
          return { ok: true, detail: 'Next station clicked' };
        }
        global.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight' }));
        return { ok: true, detail: 'Next station key' };
      }
      case 'prev_station': {
        if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.prevStation === 'function') {
          global.Loci3DRemoteAPI.prevStation();
          return { ok: true, detail: '3D Prev station' };
        }
        if (global.Loci360Bridge && typeof global.Loci360Bridge.prevStation === 'function') {
          global.Loci360Bridge.prevStation();
          return { ok: true, detail: '360 Prev station' };
        }
        if (clickFirstSelector(['#btn-prev-locus', '#btn-prev-station', '.prev-station-btn'])) {
          return { ok: true, detail: 'Prev station clicked' };
        }
        global.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' }));
        return { ok: true, detail: 'Prev station key' };
      }
      case 'toggle_tour': {
        if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.toggleTour === 'function') {
          global.Loci3DRemoteAPI.toggleTour();
          return { ok: true, detail: '3D Toggled auto tour' };
        }
        if (clickFirstSelector(['#btn-start-tour', '#btn-auto-tour', '#auto-tour-btn'])) {
          return { ok: true, detail: 'Toggled auto tour' };
        }
        return { ok: false, detail: 'Tour button not found on this page' };
      }
      case 'slide_next': {
        if (clickFirstSelector(['#btn-next', '.slide-next', '[data-action="next-slide"]'])) return { ok: true, detail: 'Slide next' };
        global.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight' }));
        return { ok: true, detail: 'ArrowRight dispatched' };
      }
      case 'slide_prev': {
        if (clickFirstSelector(['#btn-prev', '.slide-prev', '[data-action="prev-slide"]'])) return { ok: true, detail: 'Slide prev' };
        global.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' }));
        return { ok: true, detail: 'ArrowLeft dispatched' };
      }
      case 'scroll': {
        const dy = Number((value && value.dy) !== undefined ? value.dy : (value || 320));
        global.scrollBy({ top: dy, behavior: 'smooth' });
        return { ok: true, detail: 'Scrolled ' + dy };
      }
      case 'ai_prompt': {
        const text = String((value && value.text) || value || '').trim();
        if (!text) return { ok: false, detail: 'Empty prompt' };
        const openBtn = document.querySelector('#btn-toggle-ai, #loci-floating-ai-mascot, #ai-fab');
        const drawer = document.querySelector('#ai-drawer');
        if (drawer && !drawer.classList.contains('open') && openBtn) openBtn.click();
        const inp = document.querySelector('#ai-chat-input, #chat-input, #user-input, #ai-input');
        const sendBtn = document.querySelector('#ai-send-btn, #btn-send-chat, #send-btn');
        if (inp) {
          inp.value = text;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          if (sendBtn) sendBtn.click();
          return { ok: true, detail: 'Sent AI prompt: ' + text.slice(0, 40) };
        }
        return { ok: false, detail: 'AI input not visible on current page' };
      }
      case 'open_quiz': {
        if (typeof global.trigger3DModelSurpriseRecall === 'function') {
          global.trigger3DModelSurpriseRecall();
          return { ok: true, detail: 'Opened 3D Surprise Quiz' };
        }
        if (clickFirstSelector(['#btn-open-quiz', '#btn-quiz', '#btn-review-station'])) return { ok: true, detail: 'Opened quiz' };
        return { ok: false, detail: 'Quiz button not available here' };
      }
      case 'tts_toggle': {
        if (global.speechSynthesis && global.speechSynthesis.speaking) {
          global.speechSynthesis.cancel();
          return { ok: true, detail: 'Stopped TTS speech' };
        }
        if (clickFirstSelector(['#btn-speak', '#tts-toggle-btn', '#btn-audio-story'])) return { ok: true, detail: 'Toggled TTS' };
        return { ok: true, detail: 'TTS toggled' };
      }
      case 'fullscreen': {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
          return { ok: true, detail: 'Exited fullscreen' };
        }
        document.documentElement.requestFullscreen().catch(() => {});
        return { ok: true, detail: 'Requested fullscreen' };
      }
      case 'reload': {
        global.location.reload();
        return { ok: true, detail: 'Reloading' };
      }
      case 'run_demo': {
        return runDemoCommand(value);
      }
      default:
        return { ok: false, detail: 'Unknown action: ' + action };
    }
  }

  function collectPageState() {
    try {
      const path = (global.location && global.location.pathname) || '';
      let st = null;
      if (global.Loci3DRemoteAPI && typeof global.Loci3DRemoteAPI.getState === 'function') {
        st = global.Loci3DRemoteAPI.getState();
      } else if (global.Loci360Bridge && typeof global.Loci360Bridge.getState === 'function') {
        st = global.Loci360Bridge.getState();
      }
      return {
        page: path.split('/').pop() || 'index.html',
        title: (typeof document !== 'undefined' && document.title) || 'LOCI EDU',
        tab: (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('loci_active_portal_tab')) || '',
        lesson: (st && st.lesson) ||
          (typeof global.EFFECTIVE_LESSON_KEY !== 'undefined' && global.EFFECTIVE_LESSON_KEY) ||
          (typeof localStorage !== 'undefined' && localStorage.getItem('loci_last_lesson')) ||
          'bai_6',
        stationOrder: (st && st.stationOrder) || Number(global.currentLocusOrder || 0) || null,
        totalStations: (st && st.totalStations) || (Array.isArray(global.lociList) ? global.lociList.length : 9),
        updatedAt: Date.now()
      };
    } catch (_) {
      return { page: 'loci', title: 'LOCI EDU', updatedAt: Date.now() };
    }
  }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('message', (ev) => {
      const d = ev && ev.data;
      if (!d || d.__lociRemote !== true) return;
      if (d.packet) {
        const res = executeCommandOnCurrentWindow(d.packet);
        try {
          if (ev.source) {
            ev.source.postMessage({
              __lociRemoteReply: true,
              refId: d.packet.id,
              result: res,
              state: collectPageState()
            }, '*');
          }
        } catch (_) {}
      } else if (d.requestState && ev.source) {
        try {
          ev.source.postMessage({ __lociRemoteState: true, state: collectPageState() }, '*');
        } catch (_) {}
      }
    });
  }

  function dispatchCommandSmart(pkt) {
    const act = pkt && pkt.type === 'CMD' ? (pkt.payload && pkt.payload.action) : null;
    if (act === 'open_page' || act === 'switch_tab' || act === 'fullscreen' || act === 'reload' || act === 'run_demo') {
      return executeCommandOnCurrentWindow(pkt);
    }
    try {
      const appFrame = typeof document !== 'undefined' && document.getElementById('app-frame');
      if (appFrame && appFrame.contentWindow) {
        const fc = appFrame.parentElement;
        const frameVisible = (!fc || (fc.style.display !== 'none' && fc.classList.contains('active')));
        if (frameVisible) {
          appFrame.contentWindow.postMessage({ __lociRemote: true, packet: pkt }, '*');
          return { ok: true, detail: 'Forwarded to active #app-frame (' + (act || pkt.type) + ')' };
        }
      }
    } catch (_) {}
    return executeCommandOnCurrentWindow(pkt);
  }

  // ---------------- QUẢN LÝ PHIÊN ADMIN ĐA TAB & CHUYỂN TIẾP TRÌNH CHIẾU ----------------
  function loadAdminSession() {
    try {
      if (typeof localStorage === 'undefined') return null;
      localStorage.removeItem('loci_remote_persistent_session_v1');
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('loci_remote_session_v1');
      const raw = localStorage.getItem(ADMIN_SESSION_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveAdminSession(sess) {
    try {
      if (typeof localStorage === 'undefined') return;
      if (!sess) localStorage.removeItem(ADMIN_SESSION_KEY);
      else localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(sess));
    } catch (_) {}
  }

  function genRoomCode() {
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let s = '';
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  function genPinCode() {
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  function buildControllerMagicUrl(sess) {
    if (!sess || !sess.room || !sess.pin) return '';
    const isInApp = String((global.location && global.location.pathname) || '').includes('/app/');
    const rel = isInApp ? '../remote_control.html' : 'remote_control.html';
    const baseHref = (global.location && global.location.href) || 'http://localhost/';
    const u = new URL(rel, baseHref);
    u.searchParams.set('room', sess.room);
    u.searchParams.set('pin', sess.pin);
    if (sess.wsUrl) u.searchParams.set('ws', sess.wsUrl);
    u.searchParams.set('autoconnect', '1');
    return u.href;
  }

  function setupIntegratedWebRemoteHost() {
    if (typeof document === 'undefined' || typeof global.location === 'undefined') return;
    if (global.__LOCI_INTEGRATED_REMOTE_INIT) return;
    const p = String(global.location.pathname || '').toLowerCase();
    if (p.includes('remote_control') || p.includes('remote_host')) return;

    // Cả trang cha lẫn iframe con (#app-frame) đều tự kiểm tra chạy tiếp kịch bản demo đang chờ
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => setTimeout(checkAndRunPendingDemo, 150));
    } else {
      setTimeout(checkAndRunPendingDemo, 150);
    }

    if (global.self !== global.top) return; // iframe con nhận lệnh qua window.postMessage từ trang cha

    global.__LOCI_INTEGRATED_REMOTE_INIT = true;

    const isAdminConsolePage = p.includes('quan_tri');
    const tabId = uid('tab');
    let tabBus = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') tabBus = new BroadcastChannel(TAB_BUS_NAME);
    } catch (_) {}

    let session = loadAdminSession();
    let hostClient = null;
    let shutdownState = {
      hostConfirmedOff: Boolean(session && session.hostConfirmedOff),
      controllerConfirmedOff: Boolean(session && session.controllerConfirmedOff)
    };
    let lastStatus = 'disconnected';
    let lastStatusDetail = 'Chưa khởi tạo';
    let lastTransportMode = (session && session.wsUrl) ? 'rust-ws' : 'cloud-wss';
    let lastCtrlCount = 0;
    let lastRttMs = null;
    let recentLogs = [];
    const uiSubscribers = new Set();

    let lastLeaderPingAt = 0;
    let activePresenterTab = null; // { tabId, page, title, visible, ts }
    let leaderCheckTimer = null;
    let presenterPingTimer = null;

    function pushLog(msg) {
      const line = `[${new Date().toLocaleTimeString('vi-VN')}] ${msg}`;
      recentLogs.unshift(line);
      if (recentLogs.length > 40) recentLogs.length = 40;
      notifyUI();
    }

    function getStatusSnapshot() {
      return {
        isAdminOwner: isAdminOwnerAccount(),
        session,
        status: lastStatus,
        detail: lastStatusDetail,
        transportMode: lastTransportMode,
        controllers: lastCtrlCount,
        rttMs: lastRttMs,
        shutdownState: { ...shutdownState },
        activePresenterTab: activePresenterTab && (Date.now() - activePresenterTab.ts <= 5500) ? activePresenterTab : null,
        logs: recentLogs.slice()
      };
    }

    function notifyUI() {
      const snap = getStatusSnapshot();
      uiSubscribers.forEach((fn) => {
        try { fn(snap); } catch (_) {}
      });
    }

    function broadcastTabMsg(msg) {
      try { if (tabBus) tabBus.postMessage({ ...msg, fromTabId: tabId }); } catch (_) {}
    }

    function ensureBannerStyles() {
      if (document.getElementById('loci-remote-banner-style')) return;
      const st = document.createElement('style');
      st.id = 'loci-remote-banner-style';
      st.textContent = `
        #loci-remote-shutdown-banner {
          position: fixed; bottom: 18px; right: 18px; z-index: 2147483644;
          background: #0f172a; color: #f8fafc; border: 1px solid #f59e0b; border-radius: 16px;
          padding: 12px 14px; max-width: 340px; box-shadow: 0 18px 40px rgba(0,0,0,0.45);
          font-family: "Be Vietnam Pro", "Segoe UI", system-ui, sans-serif; font-size: 12.5px;
          display: none; flex-direction: column; gap: 8px;
        }
        #loci-remote-shutdown-banner.show { display: flex; }
        .lrsb-btn {
          border: 1px solid rgba(148,163,184,0.25); background: #1e293b; color: #f8fafc;
          font: inherit; font-size: 12.5px; font-weight: 700; padding: 8px 11px; border-radius: 10px; cursor: pointer;
        }
        .lrsb-btn.danger { background: rgba(244,63,94,0.25); border-color: rgba(244,63,94,0.55); color: #fda4af; }
      `;
      (document.head || document.documentElement).appendChild(st);
    }

    function updateShutdownToast() {
      if (typeof document === 'undefined' || !document.body) return;
      if (!isAdminOwnerAccount()) return;
      ensureBannerStyles();
      let b = document.getElementById('loci-remote-shutdown-banner');
      if (!b) {
        b = document.createElement('div');
        b.id = 'loci-remote-shutdown-banner';
        document.body.appendChild(b);
      }
      if (!session || !session.active || (!shutdownState.controllerConfirmedOff && !shutdownState.hostConfirmedOff)) {
        b.classList.remove('show');
        b.innerHTML = '';
        return;
      }
      if (shutdownState.controllerConfirmedOff && !shutdownState.hostConfirmedOff) {
        b.classList.add('show');
        b.innerHTML = `
          <div><b>📱 Điện thoại yêu cầu TẮT mã điều khiển (${session.room})!</b><br><span style="color:#cbd5e1;">Mã chỉ tắt khi cả Laptop và Điện thoại cùng xác nhận.</span></div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="lrsb-btn danger" id="lrsb-confirm" style="flex:1;">✅ Xác nhận tắt</button>
            <button type="button" class="lrsb-btn" id="lrsb-cancel">Giữ lại</button>
          </div>`;
        const cBtn = b.querySelector('#lrsb-confirm');
        const kBtn = b.querySelector('#lrsb-cancel');
        if (cBtn) cBtn.onclick = () => triggerHostShutdownConfirm();
        if (kBtn) kBtn.onclick = () => triggerHostShutdownCancel();
      } else if (shutdownState.hostConfirmedOff && !shutdownState.controllerConfirmedOff) {
        b.classList.add('show');
        b.innerHTML = `
          <div><b>⏳ Đã xác nhận tắt phía Laptop (${session.room})</b><br><span style="color:#cbd5e1;">Đang chờ Điện thoại bấm xác nhận tắt mới huỷ mã.</span></div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="lrsb-btn" id="lrsb-cancel" style="flex:1;">↩️ Huỷ yêu cầu tắt</button>
          </div>`;
        const kBtn = b.querySelector('#lrsb-cancel');
        if (kBtn) kBtn.onclick = () => triggerHostShutdownCancel();
      }
    }

    function terminateSessionPermanently() {
      if (hostClient) {
        hostClient.disconnect();
        hostClient = null;
      }
      session = null;
      shutdownState = { hostConfirmedOff: false, controllerConfirmedOff: false };
      lastStatus = 'disconnected';
      lastStatusDetail = 'Đã tắt bởi 2 bên';
      lastCtrlCount = 0;
      saveAdminSession(null);
      broadcastTabMsg({ kind: 'SESSION_CLEARED' });
      updateShutdownToast();
      pushLog('🔒 Phiên điều khiển đã TẮT sau khi 2 bên cùng xác nhận.');
      notifyUI();
    }

    function sendShutdownStateToController() {
      if (!hostClient) return;
      hostClient.send('SHUTDOWN_STATE', {
        hostConfirmedOff: shutdownState.hostConfirmedOff,
        controllerConfirmedOff: shutdownState.controllerConfirmedOff
      });
    }

    function handleIncomingShutdownPacket(pkt) {
      if (!session || !pkt || !pkt.type) return;
      if (pkt.type === 'SHUTDOWN_REQUEST' || pkt.type === 'SHUTDOWN_CONFIRM') {
        if (pkt.from === 'controller') shutdownState.controllerConfirmedOff = true;
        if (pkt.from === 'host') shutdownState.hostConfirmedOff = true;
        session.hostConfirmedOff = shutdownState.hostConfirmedOff;
        session.controllerConfirmedOff = shutdownState.controllerConfirmedOff;
        saveAdminSession(session);
        updateShutdownToast();
        if (shutdownState.hostConfirmedOff && shutdownState.controllerConfirmedOff) {
          hostClient && hostClient.send('SESSION_TERMINATED', { reason: 'mutual_confirm' });
          terminateSessionPermanently();
        } else {
          sendShutdownStateToController();
          pushLog('⚠️ Điện thoại đã gửi yêu cầu tắt (đang chờ Laptop xác nhận).');
        }
        notifyUI();
      } else if (pkt.type === 'SHUTDOWN_CANCEL') {
        shutdownState = { hostConfirmedOff: false, controllerConfirmedOff: false };
        session.hostConfirmedOff = false;
        session.controllerConfirmedOff = false;
        saveAdminSession(session);
        updateShutdownToast();
        sendShutdownStateToController();
        pushLog('↩️ Đã huỷ yêu cầu tắt — giữ kết nối.');
        notifyUI();
      } else if (pkt.type === 'SHUTDOWN_STATE' && pkt.payload) {
        shutdownState.hostConfirmedOff = Boolean(pkt.payload.hostConfirmedOff);
        shutdownState.controllerConfirmedOff = Boolean(pkt.payload.controllerConfirmedOff);
        session.hostConfirmedOff = shutdownState.hostConfirmedOff;
        session.controllerConfirmedOff = shutdownState.controllerConfirmedOff;
        saveAdminSession(session);
        updateShutdownToast();
        notifyUI();
      } else if (pkt.type === 'SESSION_TERMINATED') {
        terminateSessionPermanently();
      }
    }

    function handleIncomingControlPacket(pkt) {
      if (!isAdminOwnerAccount()) return;
      const label = pkt.type === 'CMD'
        ? `CMD → ${(pkt.payload && pkt.payload.action) || ''}${pkt.payload && pkt.payload.value !== undefined && pkt.payload.value !== null ? ' (' + JSON.stringify(pkt.payload.value) + ')' : ''}`
        : (pkt.type === 'JOYSTICK' ? 'JOYSTICK' : `POINTER (${pkt.payload && pkt.payload.kind})`);

      if (pkt.type !== 'JOYSTICK' && !(pkt.type === 'POINTER' && pkt.payload && pkt.payload.kind === 'move')) {
        pushLog(`📥 ${label}`);
      }

      const presenterAlive = isAdminConsolePage && activePresenterTab && (Date.now() - activePresenterTab.ts <= 5500);
      if (isAdminConsolePage && pkt.type === 'CMD' && pkt.payload && pkt.payload.action === 'run_demo') {
        const demo = (typeof pkt.payload.value === 'object' && pkt.payload.value)
          ? pkt.payload.value
          : { id: String(pkt.payload.value || '') };
        if (demo.id === 'admin_schedules_174') {
          if (typeof global.switchAdminTab === 'function') global.switchAdminTab('schedules');
          if (presenterAlive) {
            broadcastTabMsg({ kind: 'EXEC_ON_TAB', targetTabId: activePresenterTab.tabId, pkt });
          }
          hostClient && hostClient.send('ACK', { refId: pkt.id, ok: true, detail: 'Đã mở Lịch ôn tập 174 HS' });
          return;
        }
        if (presenterAlive) {
          broadcastTabMsg({ kind: 'EXEC_ON_TAB', targetTabId: activePresenterTab.tabId, pkt });
          hostClient && hostClient.send('ACK', { refId: pkt.id, ok: true, detail: `Đang chạy kịch bản ${demo.id} trên ${activePresenterTab.page}` });
          return;
        }
        if (demo.id === 'stop_home') {
          stopActiveDemo();
        } else {
          const isStep3 = demo.id === 'study_cycle' && Number(demo.step) === 3;
          if (!isStep3) savePendingDemo(demo);
        }
        const targetUrl = resolveSitePageUrl(targetUrlForDemo(demo));
        const opened = global.open(targetUrl, 'loci_remote_stage');
        hostClient && hostClient.send('ACK', {
          refId: pkt.id,
          ok: Boolean(opened),
          detail: opened ? `Đã mở ${targetUrl} & chạy ${demo.id}` : `Trình duyệt chặn popup — hãy mở tab Portal trước`
        });
        return;
      }

      if (presenterAlive) {
        broadcastTabMsg({ kind: 'EXEC_ON_TAB', targetTabId: activePresenterTab.tabId, pkt });
        if (pkt.type === 'CMD') {
          hostClient && hostClient.send('ACK', { refId: pkt.id, ok: true, detail: `Đã chuyển sang tab ${activePresenterTab.page}` });
        }
        return;
      }

      if (isAdminConsolePage && pkt.type === 'CMD' && pkt.payload && pkt.payload.action === 'open_page') {
        const targetUrl = resolveSitePageUrl(pkt.payload.value);
        if (targetUrl) {
          const opened = global.open(targetUrl, 'loci_remote_stage');
          hostClient && hostClient.send('ACK', {
            refId: pkt.id,
            ok: Boolean(opened),
            detail: opened ? `Đã mở ${targetUrl} ở tab trình chiếu` : `Trình duyệt chặn popup — hãy mở tab Portal trước`
          });
          return;
        }
      }

      const res = dispatchCommandSmart(pkt);
      if (pkt.type === 'CMD' && hostClient) {
        hostClient.send('ACK', { refId: pkt.id, ok: res.ok, detail: res.detail });
        setTimeout(() => hostClient && hostClient.sendStateSync(collectPageState()), 220);
      }
    }

    function ensureHostConnected(sess) {
      if (!isAdminOwnerAccount()) return false;
      if (!sess || !sess.room || !sess.pin) return false;
      session = { ...sess, active: true };
      saveAdminSession(session);
      try {
        if (session.wsUrl) localStorage.setItem(WS_KEY, session.wsUrl);
        else localStorage.removeItem(WS_KEY);
      } catch (_) {}

      if (hostClient) {
        hostClient.disconnect();
      }
      hostClient = new LociRemoteClient({
        role: 'host',
        name: 'LOCI Admin Laptop',
        wsUrl: session.wsUrl || '',
        room: session.room,
        pin: session.pin,
        onRtt: (ms) => {
          lastRttMs = ms;
          notifyUI();
        },
        onStatus: (status, detail, payload) => {
          lastStatus = status;
          lastStatusDetail = detail || '';
          if (payload && payload.transportMode) lastTransportMode = payload.transportMode;
          if (payload && typeof payload.controllers === 'number') lastCtrlCount = payload.controllers;
          if (payload && typeof payload.hostConfirmedOff === 'boolean') shutdownState.hostConfirmedOff = payload.hostConfirmedOff;
          if (payload && typeof payload.controllerConfirmedOff === 'boolean') shutdownState.controllerConfirmedOff = payload.controllerConfirmedOff;
          updateShutdownToast();
          notifyUI();
        },
        onPacket: (pkt) => {
          if (pkt.type === 'CMD' || pkt.type === 'JOYSTICK' || pkt.type === 'POINTER') {
            handleIncomingControlPacket(pkt);
          } else if (pkt.type === 'PEER_JOINED') {
            pushLog('📱 Điện thoại đã ghép nối vào phòng ' + session.room);
            const st = (isAdminConsolePage && activePresenterTab && activePresenterTab.state) || collectPageState();
            hostClient && hostClient.sendStateSync(st);
          } else if (pkt.type === 'PEER_LEFT') {
            pushLog('📱 Điện thoại đã rời kết nối.');
          } else {
            handleIncomingShutdownPacket(pkt);
          }
        }
      });
      hostClient.connect();
      broadcastTabMsg({ kind: 'SESSION_UPDATED', session });
      notifyUI();
      return true;
    }

    function startAdminSession(opts = {}) {
      if (!isAdminOwnerAccount()) return null;
      const room = String(opts.room || (session && !opts.forceNew && session.room) || genRoomCode()).trim().toUpperCase();
      const pin = String(opts.pin || (session && !opts.forceNew && session.pin) || genPinCode()).trim();
      const wsUrl = opts.wsUrl !== undefined
        ? String(opts.wsUrl || '').trim()
        : (session && session.wsUrl !== undefined ? session.wsUrl : (localStorage.getItem(WS_KEY) || ''));

      const nextSess = {
        room,
        pin,
        wsUrl,
        active: true,
        hostConfirmedOff: false,
        controllerConfirmedOff: false,
        createdAt: Date.now()
      };
      shutdownState = { hostConfirmedOff: false, controllerConfirmedOff: false };
      ensureHostConnected(nextSess);
      pushLog(`🔑 Đã kích hoạt mã phiên ${room} / PIN ${pin}`);
      return nextSess;
    }

    function rotateAdminSession(wsUrl) {
      return startAdminSession({ forceNew: true, wsUrl });
    }

    function forceStopAdminSession() {
      if (!isAdminOwnerAccount()) return;
      if (hostClient) {
        hostClient.send('SESSION_TERMINATED', { reason: 'admin_reset' });
      }
      terminateSessionPermanently();
    }

    function triggerHostShutdownConfirm() {
      if (!isAdminOwnerAccount() || !session) return;
      shutdownState.hostConfirmedOff = true;
      session.hostConfirmedOff = true;
      saveAdminSession(session);
      if (hostClient) {
        if (shutdownState.controllerConfirmedOff) hostClient.confirmShutdown();
        else hostClient.requestShutdown();
        sendShutdownStateToController();
        if (shutdownState.hostConfirmedOff && shutdownState.controllerConfirmedOff && (!hostClient.ws || hostClient.ws.readyState !== 1)) {
          hostClient.send('SESSION_TERMINATED', { reason: 'mutual_confirm' });
          terminateSessionPermanently();
          return;
        }
      }
      updateShutdownToast();
      pushLog('🔒 Đã gửi yêu cầu tắt từ Laptop.');
      notifyUI();
    }

    function triggerHostShutdownCancel() {
      if (!isAdminOwnerAccount() || !session) return;
      shutdownState = { hostConfirmedOff: false, controllerConfirmedOff: false };
      session.hostConfirmedOff = false;
      session.controllerConfirmedOff = false;
      saveAdminSession(session);
      if (hostClient) {
        hostClient.cancelShutdown();
        sendShutdownStateToController();
      }
      updateShutdownToast();
      pushLog('↩️ Đã huỷ yêu cầu tắt.');
      notifyUI();
    }

    // Lắng nghe Tab Bus giữa quan_tri.html (Leader) và các tab trình chiếu khác của Admin
    if (tabBus) {
      tabBus.onmessage = (ev) => {
        const m = ev && ev.data;
        if (!m || m.fromTabId === tabId) return;
        if (!isAdminOwnerAccount()) return;

        if (m.kind === 'ADMIN_LEADER_PING') {
          lastLeaderPingAt = Date.now();
          if (!isAdminConsolePage && hostClient) {
            // Nhường kết nối chính về tab quan_tri.html để tránh trùng client MQTT
            hostClient.disconnect();
            hostClient = null;
          }
        } else if (m.kind === 'PRESENTER_PING' && isAdminConsolePage) {
          const prevId = activePresenterTab && activePresenterTab.tabId;
          if (!activePresenterTab || m.visible || prevId === m.fromTabId || (Date.now() - activePresenterTab.ts > 4500)) {
            activePresenterTab = {
              tabId: m.fromTabId,
              page: m.page || 'index.html',
              title: m.title || 'LOCI EDU',
              visible: Boolean(m.visible),
              state: m.state || null,
              ts: Date.now()
            };
            notifyUI();
          }
        } else if (m.kind === 'EXEC_ON_TAB' && !isAdminConsolePage) {
          if (m.targetTabId && m.targetTabId !== tabId) return;
          const res = dispatchCommandSmart(m.pkt);
          if (m.pkt && m.pkt.type === 'CMD') {
            broadcastTabMsg({ kind: 'EXEC_RESULT', refId: m.pkt.id, result: res, state: collectPageState() });
          }
        } else if (m.kind === 'EXEC_RESULT' && isAdminConsolePage) {
          if (hostClient) {
            hostClient.send('ACK', { refId: m.refId, ok: Boolean(m.result && m.result.ok), detail: (m.result && m.result.detail) || 'OK' });
            if (m.state) hostClient.sendStateSync(m.state);
          }
          pushLog(`✅ Tab trình chiếu: ${(m.result && m.result.detail) || 'OK'}`);
        } else if (m.kind === 'SESSION_UPDATED' && m.session) {
          session = m.session;
          shutdownState = {
            hostConfirmedOff: Boolean(session.hostConfirmedOff),
            controllerConfirmedOff: Boolean(session.controllerConfirmedOff)
          };
          updateShutdownToast();
          notifyUI();
        } else if (m.kind === 'SESSION_CLEARED') {
          if (hostClient) {
            hostClient.disconnect();
            hostClient = null;
          }
          session = null;
          shutdownState = { hostConfirmedOff: false, controllerConfirmedOff: false };
          updateShutdownToast();
          notifyUI();
        }
      };
    }

    if (typeof global.addEventListener === 'function') {
      global.addEventListener('storage', (ev) => {
        if (ev && ev.key === ADMIN_SESSION_KEY) {
          session = loadAdminSession();
          if (!session || !session.active) {
            if (hostClient) {
              hostClient.disconnect();
              hostClient = null;
            }
          }
          updateShutdownToast();
          notifyUI();
        }
      });
    }

    function syncRoleAndAutoBoot() {
      if (!isAdminOwnerAccount()) {
        if (hostClient) {
          hostClient.disconnect();
          hostClient = null;
        }
        clearInterval(leaderCheckTimer);
        clearInterval(presenterPingTimer);
        notifyUI();
        return;
      }

      session = loadAdminSession();
      if (isAdminConsolePage) {
        if (session && session.active && session.room && session.pin && !hostClient) {
          ensureHostConnected(session);
        }
        clearInterval(leaderCheckTimer);
        leaderCheckTimer = setInterval(() => {
          if (isAdminOwnerAccount() && session && session.active) {
            broadcastTabMsg({ kind: 'ADMIN_LEADER_PING' });
          }
        }, 2000);
        if (session && session.active) broadcastTabMsg({ kind: 'ADMIN_LEADER_PING' });
      } else {
        const sendPresenterBeat = () => {
          if (!isAdminOwnerAccount()) return;
          broadcastTabMsg({
            kind: 'PRESENTER_PING',
            page: (global.location.pathname || '').split('/').pop() || 'index.html',
            title: document.title || 'LOCI EDU',
            visible: document.visibilityState === 'visible',
            state: collectPageState()
          });
        };
        clearInterval(presenterPingTimer);
        presenterPingTimer = setInterval(sendPresenterBeat, 2000);
        sendPresenterBeat();
        document.addEventListener('visibilitychange', sendPresenterBeat);
        global.addEventListener('focus', sendPresenterBeat);

        clearInterval(leaderCheckTimer);
        const maybeBootFallbackHost = () => {
          if (!isAdminOwnerAccount()) return;
          session = loadAdminSession();
          const leaderAlive = (Date.now() - lastLeaderPingAt) <= 5000;
          if (session && session.active && session.room && session.pin && !leaderAlive && !hostClient) {
            ensureHostConnected(session);
          }
        };
        setTimeout(maybeBootFallbackHost, 2600);
        leaderCheckTimer = setInterval(maybeBootFallbackHost, 4000);
      }
      updateShutdownToast();
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', syncRoleAndAutoBoot);
    } else {
      syncRoleAndAutoBoot();
    }
    global.addEventListener('loci:auth:change', syncRoleAndAutoBoot);

    // Gắn API lên window.LociRemoteBridge cho quan_tri.html và đồng bộ trang
    Object.assign(global.LociRemoteBridge, {
      isAdminOwner: isAdminOwnerAccount,
      getSession: () => session,
      getPersistentSession: () => session,
      getStatusSnapshot,
      getRecentLogs: () => recentLogs.slice(),
      subscribeAdminUI: (fn) => {
        if (typeof fn !== 'function') return () => {};
        uiSubscribers.add(fn);
        try { fn(getStatusSnapshot()); } catch (_) {}
        return () => uiSubscribers.delete(fn);
      },
      startAdminSession,
      rotateAdminSession,
      forceStopAdminSession,
      triggerHostShutdownConfirm,
      triggerHostShutdownCancel,
      buildControllerMagicUrl,
      syncRoleAndAutoBoot
    });
  }

  global.LociRemoteBridge = {
    PROTOCOL_VERSION,
    CHANNEL_NAME,
    PERSIST_KEY: ADMIN_SESSION_KEY,
    DEFAULT_CLOUD_BROKERS,
    fnv1a64Hex,
    normalizeWsUrl,
    resolveSitePageUrl,
    isAdminOwner: isAdminOwnerAccount,
    LociRemoteClient,
    executeCommandOnCurrentWindow,
    dispatchCommandSmart,
    collectPageState,
    buildControllerMagicUrl,
    runDemoCommand,
    checkAndRunPendingDemo,
    stopActiveDemo
  };

  setupIntegratedWebRemoteHost();
})(typeof window !== 'undefined' ? window : globalThis);

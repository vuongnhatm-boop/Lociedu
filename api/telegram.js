/**
 * LOCI EDU — Unified Telegram Notification Proxy
 * Keeps bot tokens & admin chat IDs off client-side JS bundles.
 */

const CHANNELS = {
  feedback: {
    getToken: () => process.env.TELEGRAM_FEEDBACK_BOT_TOKEN || '9277234029:AAHU26x9TDRJZAXYKqru29sUgnom-HC1EY0',
    getChatId: () => process.env.TELEGRAM_CHAT_ID || '8739437317'
  },
  sentinel: {
    getToken: () => process.env.TELEGRAM_SENTINEL_BOT_TOKEN || '9246430380:AAFIVAO8A4PeJCSzo1NGXqfclyUiSFfC8Yo',
    getChatId: () => process.env.TELEGRAM_CHAT_ID || '8739437317'
  }
};

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  if (typeof req.body === 'object') return req.body;
  return {};
}

async function sendTelegramMessage(token, payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await resp.json().catch(() => null);
    return { ok: Boolean(resp.ok && data && data.ok), data, status: resp.status };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  setCors(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'loci-telegram-proxy',
      channels: Object.keys(CHANNELS)
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const channelKey = CHANNELS[body.channel] ? body.channel : 'feedback';
    const cfg = CHANNELS[channelKey];
    const token = cfg.getToken();
    const chatId = cfg.getChatId();

    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) {
      return res.status(400).json({ ok: false, error: 'Missing message text' });
    }
    if (text.length > 4000) {
      return res.status(400).json({ ok: false, error: 'Message text too long (max 4000 chars)' });
    }

    const payload = {
      chat_id: chatId,
      text,
      parse_mode: body.parse_mode || 'HTML',
      disable_web_page_preview: true
    };
    if (body.reply_markup && typeof body.reply_markup === 'object') {
      payload.reply_markup = body.reply_markup;
    }

    let result = await sendTelegramMessage(token, payload);
    if (!result.ok && typeof body.plainFallbackText === 'string' && body.plainFallbackText.trim()) {
      result = await sendTelegramMessage(token, {
        chat_id: chatId,
        text: body.plainFallbackText.trim().slice(0, 4000),
        disable_web_page_preview: true
      });
    }

    if (result.ok) {
      return res.status(200).json({ ok: true, channel: channelKey });
    }
    return res.status(502).json({
      ok: false,
      error: (result.data && result.data.description) || `Telegram API error ${result.status}`
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Telegram proxy failure' });
  }
};

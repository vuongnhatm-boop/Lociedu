/**
 * LOCI EDU — Unified Gemini AI Serverless Proxy (with SSE Streaming, LRU Cache & Failover)
 * Supports GET health checks and POST JSON / SSE streaming completions.
 */

const crypto = require('node:crypto');

const LIVE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
const THINKING_ZERO_MODELS = new Set(['gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3.7-flash', 'gemini-3.8-flash']);

const CACHE_MAX = 100;
const CACHE_TTL_MS = 10 * 60 * 1000;
const responseCache = new Map();

function decodeKey(s) {
  try {
    return Buffer.from(String(s).split('').reverse().join(''), 'base64').toString('utf8');
  } catch (_) {
    return '';
  }
}

const KNOWN_EXPIRED_KEYS = new Set([
  decodeKey('==wNiVmYilTO1QmYwYDNhFmZzEzM5MTZxczM1QzNyImZmVmZ3MWZxYmN3kTY4QDMiJTYhFTO0gjM2gDZyQ2MwYjMtEjdtI3bts2c'),
  decodeKey('=EEU0kDTW12dDVDetNHMih1YBZXNtgVNrVTbr1kWB9EZJB3VTB1RLJmTh5ET24kU4IWQuEVQ')
].filter(Boolean));

function getServerKeyPool() {
  const envKeys = [];
  if (process.env.GEMINI_API_KEYS) {
    envKeys.push(...String(process.env.GEMINI_API_KEYS).split(',').map((k) => k.trim()).filter(Boolean));
  }
  if (process.env.GEMINI_API_KEY) {
    envKeys.push(String(process.env.GEMINI_API_KEY).trim());
  }
  const fallbackKeys = [
    decodeKey('=EFaQ10RhN0RMJVN3kVQpZ3NykkeLFXUoFzYLVDT4h0budUM0JFbrpXe5R3S24kU4IWQuEVQ'),
    decodeKey('=cWYNRUYVhzVWJETZRzR2ZkdzVWToJ2VhlmVmRnNGZnbIhVO6R1RBFXVQNzS24kU4IWQuEVQ'),
    decodeKey('=cmMVpWdCVmetZWOmVTeiJ2QrxkRSFkNtF1N4FUcElTMDZmd0JDSEhXViJDT24kU4IWQuEVQ')
  ].filter(Boolean);

  return [...new Set([...envKeys, ...fallbackKeys])].filter((k) => k && !KNOWN_EXPIRED_KEYS.has(k));
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
}

function parseJsonBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  if (typeof req.body === 'object') return req.body;
  return {};
}

function extractGeminiText(candidate) {
  const parts = candidate && candidate.content && Array.isArray(candidate.content.parts)
    ? candidate.content.parts
    : [];
  let out = '';
  for (const p of parts) {
    if (p && !p.thought && typeof p.text === 'string') {
      out += p.text;
    }
  }
  return out;
}

function normalizeGenerationConfig(rawCfg, model) {
  const cfg = Object.assign({ temperature: 0.65, maxOutputTokens: 2048 }, rawCfg && typeof rawCfg === 'object' ? rawCfg : {});
  if (THINKING_ZERO_MODELS.has(model) && !cfg.thinkingConfig) {
    cfg.thinkingConfig = { thinkingBudget: 0 };
  }
  return cfg;
}

function buildCacheKey(contents, systemInstruction, responseMimeType) {
  const hasInlineImage = contents.some((c) => Array.isArray(c.parts) && c.parts.some((p) => p && p.inlineData));
  if (hasInlineImage || contents.length > 2) return null;
  const payload = JSON.stringify({ contents, systemInstruction: systemInstruction || null, responseMimeType: responseMimeType || null });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function getCached(key) {
  if (!key) return null;
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    responseCache.delete(key);
    return null;
  }
  responseCache.delete(key);
  responseCache.set(key, entry);
  return entry;
}

function setCached(key, text, model) {
  if (!key || !text) return;
  if (responseCache.size >= CACHE_MAX) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
  responseCache.set(key, { text, model, ts: Date.now() });
}

async function tryOpenRouter(userKey, body, reqModel) {
  const messages = [];
  const sysText = body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts[0]
    ? body.systemInstruction.parts[0].text
    : '';
  if (sysText) messages.push({ role: 'system', content: sysText });
  for (const c of body.contents) {
    const t = Array.isArray(c.parts) ? c.parts.map((p) => p && p.text ? p.text : '').join('\n') : '';
    if (t.trim()) {
      messages.push({ role: c.role === 'model' ? 'assistant' : 'user', content: t });
    }
  }
  const orModel = reqModel && reqModel.includes('/') ? reqModel : 'google/gemini-2.5-flash';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${userKey}`,
        'X-Title': 'LOCI EDU Proxy'
      },
      body: JSON.stringify({
        model: orModel,
        temperature: (body.generationConfig && body.generationConfig.temperature) ?? 0.65,
        max_tokens: (body.generationConfig && body.generationConfig.maxOutputTokens) ?? 2048,
        messages
      })
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const txt = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    return txt && txt.trim() ? { text: txt.trim(), model: orModel } : null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const serverKeys = getServerKeyPool();
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'loci-ai-proxy',
      models: LIVE_MODELS,
      keysConfigured: serverKeys.length,
      streaming: true
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const tStart = Date.now();
  try {
    const body = parseJsonBody(req);
    let contents = Array.isArray(body.contents) ? body.contents : [];
    if (!contents.length && typeof body.prompt === 'string' && body.prompt.trim()) {
      contents = [{ role: 'user', parts: [{ text: body.prompt.trim() }] }];
    }
    if (!contents.length) {
      return res.status(400).json({ ok: false, error: 'Missing contents or prompt' });
    }

    const reqModel = String(body.model || '').replace(/^google\//, '').trim();
    const models = LIVE_MODELS.includes(reqModel)
      ? [reqModel, ...LIVE_MODELS.filter((m) => m !== reqModel)]
      : [...LIVE_MODELS];

    const userKey = typeof body.userKey === 'string' ? body.userKey.trim() : '';
    const stream = Boolean(body.stream);
    const systemInstruction = body.systemInstruction && typeof body.systemInstruction === 'object'
      ? body.systemInstruction
      : undefined;

    if (userKey && userKey.startsWith('sk-') && !KNOWN_EXPIRED_KEYS.has(userKey) && !stream) {
      const orRes = await tryOpenRouter(userKey, body, body.model);
      if (orRes) {
        return res.status(200).json({ ok: true, text: orRes.text, model: orRes.model, latencyMs: Date.now() - tStart, cached: false });
      }
    }

    const geminiUserKey = userKey && !userKey.startsWith('sk-') && !KNOWN_EXPIRED_KEYS.has(userKey) ? userKey : '';
    const keyPool = [...new Set([geminiUserKey, ...serverKeys].filter(Boolean))];

    if (!stream) {
      const mime = body.generationConfig && body.generationConfig.responseMimeType;
      const cacheKey = buildCacheKey(contents, systemInstruction, mime);
      const hit = getCached(cacheKey);
      if (hit) {
        return res.status(200).json({ ok: true, text: hit.text, model: hit.model, latencyMs: Date.now() - tStart, cached: true });
      }

      let lastErr = 'No Gemini key available';
      for (const activeKey of keyPool) {
        for (const model of models) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 12000);
          try {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${activeKey}`;
            const payload = {
              contents,
              generationConfig: normalizeGenerationConfig(body.generationConfig, model)
            };
            if (systemInstruction) payload.systemInstruction = systemInstruction;

            const resp = await fetch(endpoint, {
              method: 'POST',
              signal: ctrl.signal,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });

            if (resp.ok) {
              const data = await resp.json();
              const text = extractGeminiText(data && data.candidates && data.candidates[0]).trim();
              if (text) {
                setCached(cacheKey, text, model);
                return res.status(200).json({
                  ok: true,
                  text,
                  model,
                  latencyMs: Date.now() - tStart,
                  cached: false
                });
              }
              lastErr = `Empty candidate from ${model}`;
            } else {
              const errData = await resp.json().catch(() => ({}));
              lastErr = `HTTP ${resp.status} (${model}): ${(errData.error && errData.error.message) || resp.statusText}`;
              if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
                break; // rotate key
              }
            }
          } catch (err) {
            lastErr = err && err.message ? err.message : String(err);
          } finally {
            clearTimeout(timer);
          }
        }
      }
      return res.status(502).json({ ok: false, error: lastErr });
    }

    // SSE Streaming Mode
    let clientClosed = false;
    let activeAbort = null;
    if (typeof req.on === 'function') {
      req.on('close', () => {
        clientClosed = true;
        if (activeAbort) {
          try { activeAbort.abort(); } catch (_) {}
        }
      });
    }

    let lastStreamErr = 'Streaming failed';
    for (const activeKey of keyPool) {
      if (clientClosed) break;
      for (const model of models) {
        if (clientClosed) break;
        const ctrl = new AbortController();
        activeAbort = ctrl;
        const timer = setTimeout(() => ctrl.abort(), 15000);
        try {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${activeKey}`;
          const payload = {
            contents,
            generationConfig: normalizeGenerationConfig(body.generationConfig, model)
          };
          if (systemInstruction) payload.systemInstruction = systemInstruction;

          const upstream = await fetch(endpoint, {
            method: 'POST',
            signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });

          if (!upstream.ok || !upstream.body) {
            const errData = await upstream.json().catch(() => ({}));
            lastStreamErr = `HTTP ${upstream.status} (${model}): ${(errData.error && errData.error.message) || upstream.statusText}`;
            if (upstream.status === 401 || upstream.status === 403 || upstream.status === 429) {
              clearTimeout(timer);
              break; // rotate key
            }
            clearTimeout(timer);
            continue;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          if (typeof res.flushHeaders === 'function') res.flushHeaders();

          const reader = upstream.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let fullText = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (clientClosed) {
              try { await reader.cancel(); } catch (_) {}
              break;
            }
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const jsonStr = trimmed.slice(5).trim();
              if (!jsonStr || jsonStr === '[DONE]') continue;
              try {
                const parsed = JSON.parse(jsonStr);
                const chunkText = extractGeminiText(parsed && parsed.candidates && parsed.candidates[0]);
                if (chunkText) {
                  fullText += chunkText;
                  res.write(`data: ${JSON.stringify({ delta: chunkText, model })}\n\n`);
                }
              } catch (_) {}
            }
          }

          if (buffer.trim().startsWith('data:')) {
            const jsonStr = buffer.trim().slice(5).trim();
            if (jsonStr && jsonStr !== '[DONE]') {
              try {
                const parsed = JSON.parse(jsonStr);
                const chunkText = extractGeminiText(parsed && parsed.candidates && parsed.candidates[0]);
                if (chunkText) {
                  fullText += chunkText;
                  res.write(`data: ${JSON.stringify({ delta: chunkText, model })}\n\n`);
                }
              } catch (_) {}
            }
          }

          clearTimeout(timer);
          if (!clientClosed) {
            res.write(`data: ${JSON.stringify({ done: true, model, text: fullText.trim(), latencyMs: Date.now() - tStart })}\n\n`);
            res.end();
          }
          return;
        } catch (err) {
          clearTimeout(timer);
          lastStreamErr = err && err.message ? err.message : String(err);
          if (res.headersSent) {
            if (!clientClosed) {
              res.write(`data: ${JSON.stringify({ error: lastStreamErr, done: true })}\n\n`);
              res.end();
            }
            return;
          }
        }
      }
    }

    if (!res.headersSent) {
      return res.status(502).json({ ok: false, error: lastStreamErr });
    }
  } catch (err) {
    if (!res.headersSent) {
      return res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Internal proxy error' });
    }
    try { res.end(); } catch (_) {}
  }
};

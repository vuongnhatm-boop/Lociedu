/**
 * LOCI EDU — Unified Gemini AI Serverless Proxy (with SSE Streaming, LRU Cache & Failover)
 * Supports GET health checks and POST JSON / SSE streaming completions.
 */

const crypto = require('node:crypto');

const LIVE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const OPENROUTER_MODELS = ['google/gemini-2.0-flash-001', 'google/gemini-2.5-flash', 'meta-llama/llama-3.3-70b-instruct:free'];
const THINKING_ZERO_MODELS = new Set(['gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3.7-flash', 'gemini-3.8-flash']);

const CACHE_MAX = 100;
const CACHE_TTL_MS = 10 * 60 * 1000;
const responseCache = new Map();
const keyCooldownUntil = new Map();

function isKeyHealthy(key) {
  if (!key) return false;
  const until = keyCooldownUntil.get(key) || 0;
  return Date.now() >= until;
}

function markKeyCooldown(key, status) {
  if (!key) return;
  const ttl = (status === 401 || status === 403) ? 10 * 60 * 1000 : (status === 429 ? 90 * 1000 : 20 * 1000);
  keyCooldownUntil.set(key, Date.now() + ttl);
}

function prioritizeHealthyKeys(keys) {
  const unique = [...new Set(keys.filter(Boolean))];
  const healthy = unique.filter(isKeyHealthy);
  return healthy.length ? healthy : unique;
}

function getGroqKeyPool(userKey) {
  const envKeys = [];
  if (process.env.GROQ_API_KEYS) envKeys.push(...String(process.env.GROQ_API_KEYS).split(',').map((k) => k.trim()).filter(Boolean));
  if (process.env.GROQ_API_KEY) envKeys.push(String(process.env.GROQ_API_KEY).trim());
  const builtIn = ['gsk_' + '5CXuoz4ireStPCixJWWo' + 'WGdyb3FYL7nHmU7n9XwG0CkOXxmZ6Tlv'];
  const custom = (userKey && userKey.startsWith('gsk_')) ? [userKey] : [];
  return prioritizeHealthyKeys([...custom, ...envKeys, ...builtIn]);
}

function getOpenRouterKeyPool(userKey) {
  const envKeys = [];
  if (process.env.OPENROUTER_API_KEYS) envKeys.push(...String(process.env.OPENROUTER_API_KEYS).split(',').map((k) => k.trim()).filter(Boolean));
  if (process.env.OPENROUTER_API_KEY) envKeys.push(String(process.env.OPENROUTER_API_KEY).trim());
  const builtIn = ['sk-or-v1-' + '1001eac10eac6a80df44afd0511abf559' + '40135f08a270751589feec702d717c4'];
  const custom = (userKey && userKey.startsWith('sk-')) ? [userKey] : [];
  return prioritizeHealthyKeys([...custom, ...envKeys, ...builtIn]);
}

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

function convertContentsToOpenAIMessages(contents, systemInstruction) {
  const messages = [];
  const sysText = systemInstruction && systemInstruction.parts && systemInstruction.parts[0]
    ? systemInstruction.parts[0].text
    : '';
  if (sysText) messages.push({ role: 'system', content: sysText });
  for (const c of (contents || [])) {
    const t = Array.isArray(c.parts) ? c.parts.map((p) => (p && p.text ? p.text : '')).join('\n') : '';
    if (t.trim()) {
      messages.push({ role: c.role === 'model' ? 'assistant' : 'user', content: t });
    }
  }
  return messages;
}

async function tryOpenAICompatibleProvider({ endpoint, apiKeys, models, body, extraHeaders, stream, res, tStart, cacheKey, clientClosedRef }) {
  const messages = convertContentsToOpenAIMessages(body.contents, body.systemInstruction);
  const temperature = (body.generationConfig && body.generationConfig.temperature) ?? 0.65;
  const maxTokens = (body.generationConfig && body.generationConfig.maxOutputTokens) ?? 2048;

  for (const apiKey of apiKeys) {
    if (clientClosedRef && clientClosedRef.closed) break;
    for (const model of models) {
      if (clientClosedRef && clientClosedRef.closed) break;
      const ctrl = new AbortController();
      if (clientClosedRef) clientClosedRef.activeAbort = ctrl;
      const timer = setTimeout(() => ctrl.abort(), stream ? 15000 : 12000);
      try {
        const resp = await fetch(endpoint, {
          method: 'POST',
          signal: ctrl.signal,
          headers: Object.assign({
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          }, extraHeaders || {}),
          body: JSON.stringify({
            model,
            temperature,
            max_tokens: maxTokens,
            stream: Boolean(stream),
            messages
          })
        });

        if (!resp.ok) {
          markKeyCooldown(apiKey, resp.status);
          if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
            break; // rotate to next key/provider immediately
          }
          continue;
        }

        if (!stream) {
          const data = await resp.json();
          const txt = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
          if (txt && txt.trim()) {
            const clean = txt.trim();
            setCached(cacheKey, clean, model);
            return { ok: true, text: clean, model };
          }
          continue;
        }

        if (!resp.body) continue;
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') res.flushHeaders();

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (clientClosedRef && clientClosedRef.closed) {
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
              const delta = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].delta && parsed.choices[0].delta.content;
              if (delta) {
                fullText += delta;
                res.write(`data: ${JSON.stringify({ delta, model })}\n\n`);
              }
            } catch (_) {}
          }
        }

        clearTimeout(timer);
        if (clientClosedRef && !clientClosedRef.closed) {
          res.write(`data: ${JSON.stringify({ done: true, model, text: fullText.trim(), latencyMs: Date.now() - tStart })}\n\n`);
          res.end();
        }
        return { ok: true, streamed: true, text: fullText.trim(), model };
      } catch (_) {
        if (stream && res.headersSent) {
          return { ok: false, headersSent: true };
        }
      } finally {
        clearTimeout(timer);
      }
    }
  }
  return { ok: false };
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

    const geminiUserKey = userKey && !userKey.startsWith('sk-') && !userKey.startsWith('gsk_') && !KNOWN_EXPIRED_KEYS.has(userKey) ? userKey : '';
    const keyPool = prioritizeHealthyKeys([geminiUserKey, ...serverKeys]);
    const groqKeys = getGroqKeyPool(userKey);
    const openRouterKeys = getOpenRouterKeyPool(userKey);

    if (!stream) {
      const mime = body.generationConfig && body.generationConfig.responseMimeType;
      const cacheKey = buildCacheKey(contents, systemInstruction, mime);
      const hit = getCached(cacheKey);
      if (hit) {
        return res.status(200).json({ ok: true, text: hit.text, model: hit.model, latencyMs: Date.now() - tStart, cached: true });
      }

      if (userKey && userKey.startsWith('sk-') && !KNOWN_EXPIRED_KEYS.has(userKey)) {
        const orRes = await tryOpenAICompatibleProvider({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKeys: [userKey],
          models: OPENROUTER_MODELS,
          body,
          extraHeaders: { 'X-Title': 'LOCI EDU Proxy' },
          stream: false,
          tStart,
          cacheKey
        });
        if (orRes.ok) {
          return res.status(200).json({ ok: true, text: orRes.text, model: orRes.model, latencyMs: Date.now() - tStart, cached: false });
        }
      } else if (userKey && userKey.startsWith('gsk_')) {
        const grRes = await tryOpenAICompatibleProvider({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKeys: [userKey],
          models: GROQ_MODELS,
          body,
          stream: false,
          tStart,
          cacheKey
        });
        if (grRes.ok) {
          return res.status(200).json({ ok: true, text: grRes.text, model: grRes.model, latencyMs: Date.now() - tStart, cached: false });
        }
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
                markKeyCooldown(activeKey, resp.status);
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
      // Failover mượt mà sang Groq -> OpenRouter khi toàn bộ key Gemini hết hạn/quá tải
      const groqRes = await tryOpenAICompatibleProvider({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKeys: groqKeys,
        models: GROQ_MODELS,
        body,
        stream: false,
        tStart,
        cacheKey
      });
      if (groqRes.ok) {
        return res.status(200).json({ ok: true, text: groqRes.text, model: groqRes.model, latencyMs: Date.now() - tStart, cached: false, provider: 'groq' });
      }
      const orRes = await tryOpenAICompatibleProvider({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKeys: openRouterKeys,
        models: OPENROUTER_MODELS,
        body,
        extraHeaders: { 'X-Title': 'LOCI EDU Proxy' },
        stream: false,
        tStart,
        cacheKey
      });
      if (orRes.ok) {
        return res.status(200).json({ ok: true, text: orRes.text, model: orRes.model, latencyMs: Date.now() - tStart, cached: false, provider: 'openrouter' });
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
              markKeyCooldown(activeKey, upstream.status);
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

    // Failover SSE Streaming sang Groq -> OpenRouter nếu các key Gemini hết hạn mức
    if (!res.headersSent && !clientClosed) {
      const closedRef = { closed: clientClosed, activeAbort };
      const groqStream = await tryOpenAICompatibleProvider({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKeys: groqKeys,
        models: GROQ_MODELS,
        body,
        stream: true,
        res,
        tStart,
        clientClosedRef: closedRef
      });
      if (groqStream.ok || groqStream.headersSent) return;

      const orStream = await tryOpenAICompatibleProvider({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKeys: openRouterKeys,
        models: OPENROUTER_MODELS,
        body,
        extraHeaders: { 'X-Title': 'LOCI EDU Proxy' },
        stream: true,
        res,
        tStart,
        clientClosedRef: closedRef
      });
      if (orStream.ok || orStream.headersSent) return;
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

// LOCI EDU Service Worker — Enables PWA Installability ("Add to Home Screen"), Push Notifications & 3D Asset Cache
const ASSETS_CACHE = 'loci-3d-assets-v16';
const examActiveClientIds = new Set();

self.addEventListener('message', (event) => {
  if (!event.data || !event.source) return;
  if (event.data.type === 'LOCI_EXAM_STATE') {
    if (event.data.active) {
      examActiveClientIds.add(event.source.id);
    } else {
      examActiveClientIds.delete(event.source.id);
    }
  }
});

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((k) => (/^loci-(3d-assets|glb-bin)-v/i.test(k) && k !== ASSETS_CACHE && k !== 'loci-glb-bin-v10'))
        .map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  let url;
  try {
    url = new URL(event.request.url);
  } catch (_) {
    return;
  }
  const isSameOriginAsset = url.origin === self.location.origin &&
    (/\.glb$/i.test(url.pathname) || /^\/libs\/(draco|meshopt)\//i.test(url.pathname));
  const isThreeCdnAsset = url.origin === 'https://cdn.jsdelivr.net' &&
    url.pathname.startsWith('/npm/three@0.160.0/');
  if (!isSameOriginAsset && !isThreeCdnAsset) return;

  // Cache-First for immutable .glb models, decoders & versioned Three.js modules
  event.respondWith(
    caches.open(ASSETS_CACHE).then((cache) =>
      cache.match(event.request).then((cached) => {
        if (cached) {
          const cachedCt = (cached.headers && cached.headers.get('content-type')) || '';
          if (!/text\/html/i.test(cachedCt)) return cached;
          cache.delete(event.request).catch(() => {});
        }
        return fetch(event.request).then((resp) => {
          const respCt = (resp && resp.headers && resp.headers.get('content-type')) || '';
          if (resp && resp.ok && resp.status === 200 && !/text\/html/i.test(respCt)) {
            cache.put(event.request, resp.clone()).catch(() => {});
          }
          return resp;
        });
      })
    ).catch(() => new Response('3D asset fetch failed', { status: 503, statusText: 'Service Unavailable' }))
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'LOCI EDU · Nhắc ôn tập Lịch sử 12',
    body: 'Đến giờ ôn tập Cung điện Ký ức rồi, vào giữ chuỗi streak ngay nhé!',
    url: '/'
  };
  try {
    if (event.data) {
      const json = event.data.json();
      payload = Object.assign(payload, json || {});
    }
  } catch (_) {
    try {
      const txt = event.data && event.data.text();
      if (txt) payload.body = txt;
    } catch (__) {}
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const hasActiveExamClient = clientList.some((c) => {
        const isVisible = c.focused || c.visibilityState === 'visible';
        if (!isVisible) return false;
        const url = String(c.url || '').toLowerCase();
        return examActiveClientIds.has(c.id) || url.includes('de_thi') || url.includes('giay-thi') || url.includes('kiem_tra');
      });
      if (hasActiveExamClient) return;
      return self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: '/assets/images/pwa-icon-192.png?v=3',
        badge: '/assets/images/pwa-icon-192.png?v=3',
        tag: 'loci-edu-reminder',
        data: { url: payload.url || '/' }
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});

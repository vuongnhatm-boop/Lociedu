// LOCI EDU Service Worker — Enables PWA Installability ("Add to Home Screen") & Push Notifications

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Pass-through: never intercept /api/* or external requests, keeps everything fast & fresh
  if (event.request.method !== 'GET') return;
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
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/assets/images/pwa-icon-192.png?v=2',
      badge: '/assets/images/pwa-icon-192.png?v=2',
      tag: 'loci-edu-reminder',
      data: { url: payload.url || '/' }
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

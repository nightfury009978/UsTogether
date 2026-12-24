const CACHE = 'our-space-v47';
const SHELL = [
  './', './index.html', './style.css', './app.js', './features.js', './features.css',
  './premium.js', './premium.css', './bookvault.js', './bookvault.css', './chat.css', './chat.js', './notify.js', './manifest.json',
  './icons/launchericon-192x192.png', './icons/launchericon-512x512.png', './icons/launchericon-96x96.png'
];

const cachePutSafe = (req, res) => {
  if (!res || (!res.ok && res.type !== 'opaque')) return;
  const copy = res.clone();
  caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
};

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => updateWidgets())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.pathname.endsWith('.apk')) return;
  if (url.hostname.includes('googleapis.com') && !url.hostname.startsWith('fonts')) return;
  if (url.hostname.includes('firebaseio.com') || url.hostname.includes('identitytoolkit')) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          cachePutSafe(req, res);
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req)
        .then((res) => {
          cachePutSafe(req, res);
          return res;
        })
        .catch(() => cached);
      return cached || net;
    })
  );
});

/* ---------- Push notifications ---------- */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Our Space', {
    body: d.body || '',
    icon: 'icons/launchericon-192x192.png',
    badge: 'icons/launchericon-96x96.png',
    tag: d.tag || 'os',
    data: { url: d.url || './index.html' }
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || './index.html';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('navigate' in c && target !== './index.html') {
          c.navigate(target).catch(() => {});
        }
        if ('focus' in c) return c.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});

/* ---------- Background sync ---------- */
self.addEventListener('sync', (e) => {
  if (e.tag === 'os-sync') {
    e.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then((list) => list.forEach((c) => c.postMessage({ type: 'os-sync' }))));
  }
});

self.addEventListener('periodicsync', (e) => {
  if (e.tag !== 'os-refresh') return;
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
  );
});

/* ---------- Widgets ---------- */
async function updateWidgets() {
  if (!self.widgets?.getByTag) return;
  try {
    const [dataRes, tplRes] = await Promise.all([
      fetch('widgets/todo-data.json', { cache: 'no-cache' }),
      fetch('widgets/todo.json', { cache: 'no-cache' })
    ]);
    if (!dataRes.ok || !tplRes.ok) return;
    const [data, template] = await Promise.all([dataRes.text(), tplRes.text()]);
    const list = await self.widgets.getByTag('ourspace-home');
    await Promise.all(list.map((w) => self.widgets.updateByInstanceId(w.instanceId, { template, data })));
  } catch {}
}

self.addEventListener('widgetinstall', (e) => e.waitUntil(updateWidgets()));
self.addEventListener('widgetresume', (e) => e.waitUntil(updateWidgets()));
self.addEventListener('widgetuninstall', () => {});
self.addEventListener('widgetclick', (e) => {
  if (e.action === 'open') e.waitUntil(self.clients.openWindow('./index.html'));
});


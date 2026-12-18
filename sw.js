const CACHE = 'our-space-v39';
const SHELL = ['./', './index.html', './style.css', './app.js', './features.js', './features.css', './premium.js', './chat.css', './chat.js', './notify.js', './manifest.json',
'./icons/launchericon-192x192.png', './icons/launchericon-512x512.png', './icons/launchericon-96x96.png'];
self.addEventListener('install', (e) => {
// 'reload' skips the browser's own cache so a fresh copy of every file is saved
e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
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
// Never cache the downloadable APK
if (url.pathname.endsWith('.apk')) return;
// Let Firebase / Google APIs handle their own traffic
if (url.hostname.includes('googleapis.com') && !url.hostname.startsWith('fonts')) return;
if (url.hostname.includes('firebaseio.com') || url.hostname.includes('identitytoolkit')) return;
// Pages: network first, fall back to the saved copy when offline (this is what makes the app work offline)
if (req.mode === 'navigate') {
e.respondWith(fetch(req).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
return;
}
// Our own files (code, styles, icons): ask the server first so every update shows straight away; use the saved copy only when offline
if (url.origin === location.origin) {
e.respondWith(
fetch(req, { cache: 'no-cache' }).then((res) => {
if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
return res;
}).catch(() => caches.match(req))
);
return;
}
// Everything else (fonts, libraries): serve the saved copy fast, refresh in the background
e.respondWith(
caches.match(req).then((cached) => {
const net = fetch(req).then((res) => {
if (res && (res.ok || res.type === 'opaque')) {
const copy = res.clone();
caches.open(CACHE).then((c) => c.put(req, copy));
}
return res;
}).catch(() => cached);
return cached || net;
})
);
});

/* ---------- Push notifications: shows whatever the server sends ({ title, body, url, tag }) ---------- */
self.addEventListener('push', (e) => {
let d = {};
try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
e.waitUntil(self.registration.showNotification(d.title || 'Our Space', {
body: d.body || '', icon: 'icons/launchericon-192x192.png', badge: 'icons/launchericon-96x96.png',
tag: d.tag || 'os', data: { url: d.url || './index.html' }
}));
});
self.addEventListener('notificationclick', (e) => {
e.notification.close();
const target = (e.notification.data && e.notification.data.url) || './index.html';
e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
for (const c of list) if ('focus' in c) return c.focus();
return self.clients.openWindow(target);
}));
});

/* ---------- Background sync: when the phone is back online, tell the open app to send anything that was waiting ---------- */
self.addEventListener('sync', (e) => {
if (e.tag === 'os-sync') e.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then((list) => list.forEach((c) => c.postMessage({ type: 'os-sync' }))));
});

/* ---------- Periodic background sync: keeps the saved copy of the app fresh while it is closed ---------- */
self.addEventListener('periodicsync', (e) => {
if (e.tag !== 'os-refresh') return;
e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))));
});

/* ---------- Widgets (Windows widgets board) ---------- */
async function updateWidgets() {
if (!self.widgets) return;
try {
const data = await (await fetch('widgets/todo-data.json', { cache: 'no-cache' })).text();
const tpl = await (await fetch('widgets/todo.json', { cache: 'no-cache' })).text();
const list = await self.widgets.getByTag('ourspace-home');
await Promise.all(list.map((w) => self.widgets.updateByInstanceId(w.instanceId, { template: tpl, data })));
} catch {}
}
self.addEventListener('widgetinstall', (e) => e.waitUntil(updateWidgets()));
self.addEventListener('widgetresume', (e) => e.waitUntil(updateWidgets()));
self.addEventListener('widgetuninstall', () => {});
self.addEventListener('widgetclick', (e) => { if (e.action === 'open') e.waitUntil(self.clients.openWindow('./index.html')); });

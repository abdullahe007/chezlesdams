/* Offline shell: the app screens open instantly and even without internet.
   Data always comes live from Google (never cached). Change VERSION to push an update. */
const VERSION = 'km-v6.0-gh1';
const SHELL = ['./', 'index.html', 'bridge.js', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'km-cfg').map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Google API calls: always network
  // network first (so updates show at once), cached copy when offline
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});

/* ---------- Real phone notifications. The ring carries no text: we ask the store what is new for this phone. */
async function peek() {
  const sub = await self.registration.pushManager.getSubscription(), r = await (await caches.open('km-cfg')).match('api-url');
  if (!sub || !r) return [];
  const url = await r.text(), ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const x = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn: 'pushPeek', args: [sub.endpoint] }), signal: ctl.signal });
    const j = await x.json(); return JSON.parse(j.res || '[]');
  } finally { clearTimeout(t); }
}
self.addEventListener('push', e => e.waitUntil((async () => {
  let list = null; try { list = await peek(); } catch (er) { }
  const base = { icon: 'icons/icon-192.png', badge: 'icons/favicon-32.png', vibrate: [200, 100, 200], data: {} };
  if (list && list.length) { for (const n of list.reverse()) await self.registration.showNotification(n.title, Object.assign({}, base, { body: n.body, tag: n.tag })); return; }
  // no text (weak network, or already shown): phones require one visible notification for every ring
  await self.registration.showNotification('KOMIN MATA STORE', Object.assign({}, base, { body: (self.navigator.language || 'fr').slice(0, 2) === 'en' ? 'Something new in the app' : 'Du nouveau dans l\u2019application', tag: 'km' }));
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => { const c = cs.find(x => x.url.indexOf(self.registration.scope) === 0); if (c) { c.postMessage({ km: 'nf' }); return c.focus(); } return self.clients.openWindow('./?nf=1'); }));
});

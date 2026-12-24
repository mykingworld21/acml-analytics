// Keeps the web app's own files on the device so it opens without internet. The risk data and
// layout are handled by shell.js, which only saves copies that have been checked.
'use strict';
const CACHE = 'acml-shell-1';
const FILES = ['./', 'shell.js', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('acml-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== scope.origin) return;
  let name = url.pathname.slice(scope.pathname.length);
  if (name === '' || name === 'index.html') name = './';
  if (!FILES.includes(name)) return;
  // Newest first; the kept copy when the network fails or takes more than four seconds.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), kept = await cache.match(name);
    const live = fetch(e.request).then(async r => { if (r.ok) await cache.put(name, r.clone()); return r; });
    if (!kept) return live;
    e.waitUntil(live.catch(() => {}));
    const slow = new Promise(done => setTimeout(done, 4000, kept));
    return Promise.race([live.then(r => r.ok ? r : kept).catch(() => kept), slow]);
  })());
});

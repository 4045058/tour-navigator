/* Tour Navigator – service worker: app disponibile offline, mappe già viste in cache */
const V = 'tn-1.2.0';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'nav.js', 'io.js', 'sync.js', 'sample.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'lib/leaflet.js', 'lib/leaflet-rotate.js', 'lib/leaflet.css', 'lib/qrcode.js', 'lib/fonts/b612-latin-400-normal.woff2', 'lib/fonts/b612-latin-700-normal.woff2', 'lib/fonts/b612-mono-latin-400-normal.woff2', 'lib/fonts/b612-mono-latin-700-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== 'tn-tiles').map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (/basemaps\.cartocdn\.com|tile\.openstreetmap\.org/.test(u.hostname)) {
    e.respondWith(caches.open('tn-tiles').then(async c => {
      const hit = await c.match(e.request); if (hit) return hit;
      try { const r = await fetch(e.request); if (r.ok) { c.put(e.request, r.clone()); trim(c); } return r; } catch (err) { return hit || Response.error(); }
    }));
    return;
  }
  if (u.origin !== location.origin) return; // API (percorsi, GitHub, Gmail) sempre in rete
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
let trimming = false;
async function trim(c) { if (trimming) return; trimming = true; const k = await c.keys(); if (k.length > 4000) for (const x of k.slice(0, k.length - 3500)) await c.delete(x); trimming = false; }

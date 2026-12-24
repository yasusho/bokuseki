// bokuseki Service Worker (Network-First + コア事前キャッシュ + 安全な手動更新)
const CACHE_NAME = 'bokuseki-cache-v5';
const CORE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './i18n.js',
  './manifest.webmanifest',
  './js/brush-rack.js',
  './js/brush-tip.js',
  './js/brush3d.js',
  './js/controls.js',
  './js/diffusion.js',
  './js/export-svg.js',
  './js/history.js',
  './js/layers.js',
  './js/palette.js',
  './js/paper.js',
  './js/pigment-mix.js',
  './js/pressure.js',
  './js/project-utils.js',
  './js/seal.js',
  './js/share.js',
  './js/spline.js',
  './js/state-machines.js',
  './js/storage.js',
  './js/svg-trace.js',
  './js/ui-helpers.js',
  './js/utils.js',
  './js/viewport.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(
        CORE_ASSETS.map((url) => cache.add(url).catch(() => {}))
      ))
      .then(() => {
        // 既に旧コントローラーが動いている間は待機し、アプリ側の再読み込みボタンで切り替える
        if (!self.registration.active) {
          return self.skipWaiting();
        }
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-First（オンライン時は最新を取得してキャッシュ更新、オフライン時のみキャッシュ使用）
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return Response.error();
      })
  );
});

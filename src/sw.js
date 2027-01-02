const CACHE_NAME = 'ca4-vb2-cache-v20270102-22';
const PRECACHE_URLS = [
  './',
  './index.html',
  './css/styles.css?v=20270102-22',
  './data/ca4_bank.bundle.js',
  './data/hlu_5chapters_extra.js?v=20270102-22',
  './data/docs_2025_2026_extra.js?v=20270102-22',
  './data/hlu_ch4_expand.js?v=20270102-22',
  './data/docs_2025_expand.js?v=20270102-22',
  './data/mod1_expand_520.js?v=20270102-22',
  './data/count_short_expand.js?v=20270102-22',
  './data/groups_expand_1000.js?v=20270102-22',
  './data/essays_expand_800.js?v=20270102-22',
  './data/exams.js?v=20270102-22',
  './js/app.js?v=20270102-22',
  './js/upgrades.js?v=20270102-22',
  './js/auth-sync.js?v=20270102-22',
  './js/google-sync.js?v=20270102-22',
  './manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map(async (u) => {
            try {
              const isStaticData = u.includes('/data/');
              const hasVersion = u.includes('?v=');
              if (isStaticData || hasVersion) {
                const existing = await caches.match(u);
                if (existing && existing.ok) {
                  await cache.put(u, existing.clone());
                  return;
                }
              }
              const res = await fetch(new Request(u, { cache: hasVersion ? 'default' : 'reload' }));
              if (res && res.ok) await cache.put(u, res);
            } catch (e) {
              // Ignore offline precache miss
            }
          })
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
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

  // Never intercept /api/ endpoints (TTS audio, auth, sync, health, admin)
  if (url.pathname.startsWith('/api/')) return;

  // Versioned JS/CSS/DATA assets (?v=...): cache-first for 0ms instant repeat loads
  if (
    (url.pathname.includes('/js/') || url.pathname.includes('/css/') || url.pathname.includes('/data/')) &&
    url.searchParams.has('v')
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  // HTML navigation & unversioned JS/CSS: fast 1.5s network-first with instant cached fallback
  if (
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html') ||
    url.pathname.includes('/js/') ||
    url.pathname.includes('/css/')
  ) {
    event.respondWith(
      new Promise((resolve) => {
        let settled = false;
        const fallbackFromCache = () =>
          caches
            .match(req)
            .then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
        const timeoutId = setTimeout(() => {
          if (settled) return;
          fallbackFromCache().then((cached) => {
            if (cached && !settled) {
              settled = true;
              resolve(cached);
            }
          });
        }, 1500);
        fetch(req)
          .then((res) => {
            clearTimeout(timeoutId);
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy));
            }
            if (!settled) {
              settled = true;
              resolve(res);
            }
          })
          .catch(() => {
            clearTimeout(timeoutId);
            if (!settled) {
              settled = true;
              resolve(fallbackFromCache());
            }
          });
      })
    );
    return;
  }

  // Static large data bundles / manifest: stale-while-revalidate for instant load
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

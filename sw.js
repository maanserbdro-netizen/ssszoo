/* =========================================================
   قلم — Service Worker
   استراتيجية: الشبكة أولاً دائماً، والتخزين المؤقت كبديل دون إنترنت
   ========================================================= */
'use strict';

const CACHE = 'qalam-static-v8';

const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css?v=8',
  './js/app.js?v=8',
  './js/docx.umd.js',
  './assets/fonts.css',
  './assets/amiri-400-arabic.woff2',
  './assets/amiri-400-latin.woff2',
  './assets/amiri-700-arabic.woff2',
  './assets/amiri-700-latin.woff2',
  './assets/ibm-plex-sans-arabic-400-arabic.woff2',
  './assets/ibm-plex-sans-arabic-400-latin.woff2',
  './assets/ibm-plex-sans-arabic-500-arabic.woff2',
  './assets/ibm-plex-sans-arabic-500-latin.woff2',
  './assets/ibm-plex-sans-arabic-600-arabic.woff2',
  './assets/ibm-plex-sans-arabic-600-latin.woff2',
  './assets/ibm-plex-sans-arabic-700-arabic.woff2',
  './assets/ibm-plex-sans-arabic-700-latin.woff2',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(PRECACHE))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function putInCache(request, response) {
  if (!response || !response.ok || response.type !== 'basic') return;
  const copy = response.clone();
  caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');

  // الصفحة وملفات الواجهة الحرجة يجب أن تأتي من الشبكة مباشرةً،
  // متجاوزةً ذاكرة HTTP المؤقتة، حتى يظهر أي تحديث فور نشره.
  const isCritical = url.pathname.endsWith('/css/styles.css') ||
    url.pathname.endsWith('/js/app.js');

  const network = (isNavigation || isCritical)
    ? fetch(request, { cache: 'no-store' })
    : fetch(request);

  event.respondWith(
    network
      .then(response => {
        putInCache(request, response);
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })
        .then(hit => hit || (isNavigation ? caches.match('./index.html') : undefined))
        .then(hit => hit || new Response('غير متاح دون اتصال', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        }))
      )
  );
});

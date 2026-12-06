const CACHE_NAME = 'lawyer-live-cache-v9';
const OFFLINE_URL = '/offline';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // تخزين مباشر لصفحة الأوفلاين
      return cache.add(new Request(OFFLINE_URL, { cache: 'reload' })).catch(() => {
        // لو حصل أي إخفاق، بنحفظ بديل HTML مضمون جوه الكاش
        const fallbackHtml = '<html dir="rtl"><body style="font-family:sans-serif;text-align:center;padding-top:50px;"><h2>لا يوجد اتصال بالإنترنت</h2></body></html>';
        return cache.put(OFFLINE_URL, new Response(fallbackHtml, { headers: { 'Content-Type': 'text/html' } }));
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(keys.map(key => {
        if (key !== CACHE_NAME) return caches.delete(key);
      }));
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => {
        return caches.match(OFFLINE_URL).then(response => {
          return response || caches.match('/');
        });
      })
    );
  }
});
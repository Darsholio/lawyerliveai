importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyBCp_pC2Pl_Kr_VToN0f3RDzqPDXd05CJA",
  projectId: "studio-4874747706-60478",
  messagingSenderId: "131423562626",
  appId: "1:131423562626:web:00b73ec0b9ee9a3cc47d9b"
});

const messaging = firebase.messaging();

// التعامل مع الإشعارات الواردة في الخلفية (Background Messages)
messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message ', payload);
  
  // دعم قراءة العنوان والنص سواء جم من notification أو من data payload
  const notificationTitle = payload.notification?.title || payload.data?.title || 'تنبيه جديد من LawyerLiveAI';
  const notificationBody = payload.notification?.body || payload.data?.body || 'لديك موعد أو مهام جديدة.';
  
  const notificationOptions = {
    body: notificationBody,
    icon: '/favicon.ico',
    data: payload.data || {} // الاحتفاظ بالبيانات للإستخدام عند الضغط
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

// التعامل مع حدث النقر على الإشعار لفتح الموقع
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // لو فيه تبويب مفتوح للموقع، اعمل له focus
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients.get(i);
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      // لو مفيش، افتح نافذة جديدة على الصفحة الرئيسية
      if (clients.openWindow) {
        return clients.openWindow('/');
      }
    })
  );
});
const CACHE_NAME = 'lawyer-live-offline-page-v20';
const OFFLINE_URL = '/offline';

const OFFLINE_HTML_CONTENT = `<!DOCTYPE html>
<html lang="ar" dir="rtl" id="html-root">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title id="page-title">لا يوجد اتصال بالإنترنت - LawyerLiveAI</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      display: flex; align-items: center; justify-content: center;
      min-height: 100vh; background-color: #f8f9fa; color: #333;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 20px;
    }
    .card {
      background: #ffffff; padding: 35px 30px; border-radius: 16px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.06); text-align: center;
      max-width: 420px; width: 100%; border: 1px solid #eaeaea;
    }
    .header-top {
      display: flex; align-items: center; justify-content: flex-start;
      margin-bottom: 25px; gap: 12px;
    }
    .logo-container {
      display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 18px; color: #111;
    }
    .logo-card {
      width: 42px; height: 42px; background: #000; border-radius: 8px;
      display: flex; align-items: center; justify-content: center; overflow: hidden;
      border: 1px solid #333; box-shadow: 0 3px 8px rgba(0,0,0,0.15); padding: 2px;
    }
    .logo-card svg {
      width: 100%; height: 100%; fill: none; stroke: #fff; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round;
    }
    .icon-warn {
      font-size: 45px; margin-bottom: 15px; color: #f59e0b;
    }
    h1 { font-size: 20px; margin-bottom: 12px; color: #1f2937; font-weight: 700; }
    p { color: #6b7280; font-size: 14px; margin-bottom: 25px; line-height: 1.6; }
    button {
      background-color: #0070f3; color: #fff; border: none; padding: 12px 24px;
      font-size: 15px; font-weight: 600; border-radius: 10px; cursor: pointer; width: 100%;
      transition: background 0.2s ease; box-shadow: 0 4px 12px rgba(0, 112, 243, 0.2);
    }
    button:hover { background-color: #0051a2; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header-top">
      <div class="logo-container">
        <!-- الشعار بعد تصغير البرمجة وتكبير الميزان وضبط المقاسات مطابقة للصورة تماماً -->
        <div class="logo-card">
          <svg viewBox="0 0 64 64">
            <!-- علامة الأصغر من < (تم تصغيرها ورفعها للأعلى) -->
            <polyline points="16,8 6,18 16,28" />
            <!-- الشرطة المائلة / (تم تعديل طولها) -->
            <line x1="34" y1="5" x2="30" y2="31" />
            <!-- علامة الأكبر من > (تم تصغيرها ورفعها للأعلى) -->
            <polyline points="48,8 58,18 48,28" />
            
            <!-- الميزان الأيسر (تم تكبيره وعمله بارز وواضح تحت البرمجة) -->
            <line x1="2" y1="38" x2="26" y2="38" />
            <polyline points="14,38 5,56 23,56 14,38" />
            <line x1="14" y1="38" x2="14" y2="47" />

            <!-- الميزان الأيمن (تم تكبيره وعمله بارز وواضح تحت البرمجة) -->
            <line x1="38" y1="38" x2="62" y2="38" />
            <polyline points="50,38 41,56 59,56 50,38" />
            <line x1="50" y1="38" x2="50" y2="47" />
          </svg>
        </div>
        <span id="brand-name">LawyerLiveAI</span>
      </div>
    </div>

    <div class="icon-warn">⚠️</div>
    <h1 id="title-text">لا يوجد اتصال بالإنترنت</h1>
    <p id="desc-text">يبدو أنك فقدت الاتصال بالشبكة حالياً. يرجى التحقق من الإنترنت والمحاولة مرة أخرى.</p>
    <button id="btn-text" onclick="window.location.reload()">إعادة المحاولة</button>
  </div>

  <script>
    try {
      const savedLang = localStorage.getItem('lawyer_live_lang') || 'ar';
      if (savedLang === 'en') {
        document.getElementById('html-root').setAttribute('lang', 'en');
        document.getElementById('html-root').setAttribute('dir', 'ltr');
        document.getElementById('page-title').innerText = 'No Internet Connection - LawyerLiveAI';
        document.getElementById('title-text').innerText = 'No Internet Connection';
        document.getElementById('desc-text').innerText = 'It looks like you have lost network connection. Please check your internet and try again.';
        document.getElementById('btn-text').innerText = 'Try Again';
      }
    } catch (e) {}
  </script>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.put(
        OFFLINE_URL,
        new Response(OFFLINE_HTML_CONTENT, {
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        })
      );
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
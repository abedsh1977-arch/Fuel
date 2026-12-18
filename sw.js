const APP_CACHE = 'fuel-app-pwa-v18';
const CDN_CACHE = 'fuel-app-cdn-v4';
const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './icon-192.png',
    './icon-512.png',
    './icon-maskable-192.png',
    './icon-maskable-512.png'
];

const STATIC_CDN_HOSTS = new Set([
    'cdnjs.cloudflare.com',
    'cdn.jsdelivr.net',
    'fonts.googleapis.com',
    'fonts.gstatic.com'
]);

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(APP_CACHE).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((k) => k !== APP_CACHE && k !== CDN_CACHE)
                    .map((k) => caches.delete(k))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('message', (event) => {
    if (event && event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

function fetchWithTimeout(request, timeoutMs) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('NETWORK_TIMEOUT')), timeoutMs);
        fetch(request).then(
            (res) => { clearTimeout(timer); resolve(res); },
            (err) => { clearTimeout(timer); reject(err); }
        );
    });
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // لا تتدخل أبداً في بيانات Firebase الحية أو المصادقة
    if (
        url.hostname.includes('firebaseio.com') ||
        url.hostname.includes('firebasedatabase.app') ||
        url.hostname.includes('firebaseapp.com') ||
        url.hostname === 'identitytoolkit.googleapis.com' ||
        url.hostname === 'securetoken.googleapis.com' ||
        url.hostname === 'www.googleapis.com'
    ) {
        return;
    }

    // مكتبات التصدير والخطوط + ملفات Firebase SDK الثابتة (إصدار 10.8.0): Cache-First لسرعة الفتح على الهاتف
    const isFirebaseSdkStatic = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
    if (STATIC_CDN_HOSTS.has(url.hostname) || isFirebaseSdkStatic) {
        event.respondWith(
            caches.open(CDN_CACHE).then((cache) =>
                cache.match(req).then((cached) => {
                    if (cached) return cached;
                    return fetch(req).then((res) => {
                        if (res && (res.status === 200 || res.type === 'opaque')) {
                            cache.put(req, res.clone()).catch(() => {});
                        }
                        return res;
                    });
                })
            )
        );
        return;
    }

    // ملفات التطبيق نفسها: Network-First بمهلة 3 ثوانٍ ثم النسخة المخزّنة
    if (url.origin === self.location.origin) {
        event.respondWith(
            fetchWithTimeout(req, 3000)
                .then((res) => {
                    if (res && res.status === 200) {
                        const clone = res.clone();
                        caches.open(APP_CACHE).then((cache) => cache.put(req, clone)).catch(() => {});
                    }
                    return res;
                })
                .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
        );
    }
});

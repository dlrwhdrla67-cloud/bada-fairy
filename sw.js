// 바다요정 서비스 워커: 전파가 약한 곳에서도 앱이 열리게, 앱 화면·지역 목록·글꼴을 폰에 저장해 둔다.
// (물때·날씨 자료는 앱이 따로 localStorage에 저장하고, 영상은 크기가 커서 여기서 저장하지 않는다)
const V = 'bf-v16';
const SHELL = ['./', 'index.html', 'guide.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-180.png', 'emblem.webp', 'warn.js?v=1', 'catch.css?v=1', 'home.css?v=3', 'more.css?v=2', 'icons.js?v=1', 'bigmap.css?v=5', 'views.css?v=1', 'looks.js?v=1', 'bigmap.js?v=7', 'supabase-config.js?v=1', 'catch.js?v=2', 'data/places.json', 'data/fishing-zones.json', 'data/spots.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const put = (req, res) => { if (res && (res.ok || res.type === 'opaque')) { const c = res.clone(); caches.open(V).then(x => x.put(req, c)).catch(() => {}); } return res; };

// 네트워크 먼저(업데이트가 바로 보이게), 안 되면 저장해 둔 것. 4초 넘게 걸려도 저장본을 먼저 보여 줌
function networkFirst(req) {
  return new Promise(resolve => {
    let done = false;
    const fallback = () => caches.match(req, { ignoreSearch: true }).then(m => m || caches.match('index.html'));
    const timer = setTimeout(() => fallback().then(m => { if (m && !done) { done = true; resolve(m); } }), 4000);
    fetch(req).then(r => { clearTimeout(timer); if (!done) { done = true; resolve(put(req, r)); } else put(req, r); })
      .catch(() => { clearTimeout(timer); if (!done) fallback().then(m => { done = true; resolve(m || Response.error()); }); });
  });
}
// 저장본을 먼저 보여 주고 뒤에서 새로 받아 둠
function swr(req) {
  return caches.match(req).then(m => {
    const net = fetch(req).then(r => put(req, r)).catch(() => m);
    return m || net;
  });
}

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || req.headers.has('range')) return; // 영상(범위 요청)은 건드리지 않음
  if (u.origin === location.origin) {
    if (/\.mp4$/.test(u.pathname)) return;
    if (req.mode === 'navigate' || /\.(html)$/.test(u.pathname) || /sw\.js$/.test(u.pathname)) return void e.respondWith(networkFirst(req));
    if (/\/data\/(coast|depth|depthc|depthh|shore)\//.test(u.pathname)) return void e.respondWith(swr(req)); // 지도 타일 자료(크고 거의 안 바뀜)
    // 스크립트·스타일·설정·목록은 새 버전이 바로 보이게 네트워크 먼저 (업데이트 직후 옛 화면이 한 번 나오던 문제)
    if (/\.(js|css|json|webmanifest)$/.test(u.pathname)) return void e.respondWith(networkFirst(req));
    return void e.respondWith(swr(req));
  }
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') return void e.respondWith(swr(req));
});

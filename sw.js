/* 급똥 서비스 워커
 * - 앱 껍데기(index.html)는 캐시해 두고, 데이터와 지도는 항상 네트워크 우선
 * - 오프라인이면 마지막으로 열었던 화면을 보여줌
 */
const CACHE_NAME = 'toiletsos-v42'; // v42: 입구 정리 — 스플래시의 '지금 급해요' 버튼 제거(⚡로 통일), 첫 화면 하단의 가까운 곳 이름·주소 카드 제거(목록·찜 얇은 바), 부제를 생활 긴급 안내 톤으로
const APP_SHELL = ['./index.html', './manifest.json', './pkl-auth.js', './pkl-rate.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// 앱이 "새 버전이 있어요" 토스트에서 새로고침을 누르면 바로 새 버전으로 넘긴다
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  // 페이지 이동 요청: 네트워크 우선, 실패 시 캐시된 앱 껍데기
  if (request.mode === 'navigate') {
    event.respondWith(
      // no-cache: 브라우저 HTTP 캐시(HTML 10분)에 기대지 않고 서버에 재확인(ETag)한다
      // — 새 버전이 배포되면 앱을 다시 열 때 바로 받는다
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 그 외(지도 타일, restrooms.json, CDN 등): 네트워크 우선, 캐시 없음
  event.respondWith(fetch(request).catch(() => caches.match(request)));
});

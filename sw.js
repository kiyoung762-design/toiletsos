/* 급똥 서비스 워커
 * - 앱 껍데기(index.html)는 캐시해 두고, 데이터와 지도는 항상 네트워크 우선
 * - 오프라인이면 마지막으로 열었던 화면을 보여줌
 */
const CACHE_NAME = 'toiletsos-v45'; // v45: 긴급 모드 음성 안내를 네비(티맵)처럼 — 한국어 목소리를 자연스러운 순위로 고르고(Google 한국어 우선, voiceschanged 대응, 실패 시 다음 목소리로 폴백), '...입니다' 대신 짧은 '...이에요' 마디를 쉼표로 끊어 읽고(걸어서 10분, 650미터, 북쪽이에요), 1.2km를 '1킬로미터 200미터'처럼 읽으며 rate 0.98/1.0·pitch 1.0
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

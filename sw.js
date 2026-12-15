/* 급똥 서비스 워커
 * - 앱 껍데기(index.html)는 캐시해 두고, 데이터와 지도는 항상 네트워크 우선
 * - 오프라인이면 마지막으로 열었던 화면을 보여줌
 */
const CACHE_NAME = 'toiletsos-v48'; // v48: 긴급 모드 음성 말투를 대화체로 — '문 연 가장 가까운 약국, OO이에요' 대신 '문 열어 둔 곳 중에 제일 가까운 약국은 OO이에요. 여기서 걸어서 10분이면 도착해요. 거리는 650미터 정도예요.' 처럼 문장을 끝까지 맺고, 방위(남쪽 등)는 음성에서 빼고 걸어서 몇 분·몇 미터만 읽는다(화면 화살표는 그대로). v47의 약국 '문 연 곳' 판정 수정도 함께 들어 있다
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

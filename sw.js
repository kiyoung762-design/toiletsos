/* 급똥 서비스 워커
 * - 앱 껍데기(index.html)는 캐시해 두고, 데이터와 지도는 항상 네트워크 우선
 * - 오프라인이면 마지막으로 열었던 화면을 보여줌
 */
const CACHE_NAME = 'toiletsos-v43'; // v43: 긴급 모드 음성 안내(TTS) — 결과가 나오면 "가장 가까운 화장실은 도보 3분 거리, ○○입니다"처럼 한 번 읽어 주고, 다시 듣기·소리 끄기 버튼과 자동 재생 차단 시 🔊 버튼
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

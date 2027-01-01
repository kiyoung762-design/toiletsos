/* 급똥 서비스 워커
 * - 앱 껍데기(index.html)는 캐시해 두고, 데이터와 지도는 항상 네트워크 우선
 * - 오프라인이면 마지막으로 열었던 화면을 보여줌
 */
const CACHE_NAME = 'toiletsos-v55'; // v55: 앱 업데이트 안내 표준 — js/daon-update.js?v=20270102a + 루트 version.json(latestVersion 1.0.0 · com.daonsoft.geupddong) · version.json은 캐시하지 않고 네트워크에서 새로 읽는다
// v54: 헤더 아래 쿠팡 파트너스(AF1925764) 한 줄 배너 추가 — 로켓배송·오늘의 특가 인기템(누를 때만 쿠팡으로 이동, ✕ 그날 하루 닫기, 공정위 문구 늘 표시) + privacy.html에 AdMob 하단 배너·쿠팡 파트너스 고지 · v53: 첫 진입 10초 실사 영상 표지(assets/video/toiletsos_cover_loop.mp4 · toiletsos_cover_poster.webp) 추가 — 영상·포스터는 프리캐시·런타임 캐시에서 제외하고 fetch 이벤트에서도 건너뛰어 Range(206) 스트리밍을 그대로 통과시킨다 · v52: 이동하면 지도가 내 위치를 따라오게 수리 — 따라가기(followMe)일 때 '이번에 움직인 거리 30m 이상'이 아니라 지도 중심과 내 위치의 거리(2.5m 이상)를 보고 부드럽게 panTo, 줌은 존중. 지도를 드래그하면 해제(dragstart·isProgrammaticPan 가드), 🎯 내 위치 버튼을 누르면 항상 재개 + 활성 링(.following). 긴급 모드·경로 안내 시작 시 따라가기 켜짐 · v51: 헤더 아래 👀 오늘 방문자 수 띠 추가 — 기존 오늘 방문 카운터를 그대로 표시
const APP_SHELL = ['./index.html', './manifest.json', './pkl-auth.js', './pkl-rate.js', './js/daon-update.js?v=20270102a'];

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

  // 첫 진입 10초 영상 표지(/assets/video/ 영상·포스터)는 캐시하지 않고 네트워크로 그대로 통과시킨다 (Range 206 스트리밍 보존)
  try {
    const url = new URL(request.url);
    if (url.origin === self.location.origin && url.pathname.indexOf('/assets/video/') !== -1) return;
    // 앱 업데이트 안내 기준(version.json)은 캐시하지 않고 네트워크로 그대로 통과시킨다
    if (url.origin === self.location.origin && /\/version\.json$/i.test(url.pathname)) return;
  } catch (e) {}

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

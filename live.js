/* ============================================================================
 * 급똥 — 실시간 위치 공유 (live.js)
 * ----------------------------------------------------------------------------
 * Firebase Realtime Database(무료 Spark 요금제) + 익명 인증으로 동작합니다.
 *   · 방장이 「📍 실시간 위치 공유」를 누르면 방(세션)이 만들어지고
 *     ?live=<방번호> 링크가 생깁니다. 카톡으로 바로 보낼 수 있습니다.
 *   · 링크를 받은 사람은 앱 설치 없이 이름만 적고 참여 → 서로의 위치가
 *     지도에 실시간(5초 간격)으로 갱신됩니다.
 *   · 방장이 현재 보던 장소는 목적지 핀(🎯)으로 모두에게 표시됩니다.
 *   · 방장이 끄면 세션 종료 + 데이터 삭제, 참여자는 나가기. 링크는 2시간 뒤
 *     자동 종료됩니다. 위치 전송은 공유를 켠 동안에만 일어납니다.
 *
 * ▣ 설정 방법 (여기 한 곳만 채우면 됩니다)
 *   1) https://console.firebase.google.com 에서 프로젝트를 만듭니다.
 *   2) 빌드 > Realtime Database > 데이터베이스 만들기 (위치: asia-southeast1 권장,
 *      잠금 모드로 시작) → 규칙 탭에 firebase-rules.json 내용을 붙여 넣고 게시.
 *   3) 빌드 > Authentication > 시작하기 > Sign-in method > 「익명」 사용 설정.
 *   4) 프로젝트 설정(⚙) > 내 앱 > 웹 앱 추가 > SDK 설정 및 구성 → '구성' 값
 *      (apiKey, authDomain, databaseURL, projectId, appId ...)을 아래
 *      FIREBASE_CONFIG 에 그대로 붙여 넣습니다.
 *   5) Authentication > Settings > 승인된 도메인에 kiyoung762-design.github.io 추가.
 *   6) 이 파일을 저장(push)하면 앱의 버튼이 '준비 중'에서 바로 켜짐으로 바뀝니다.
 * ==========================================================================*/

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCOt6SBU_DNb_3qNi0wrFjXN8BrtZAFRdg',
  authDomain: 'giyeong-apps.firebaseapp.com',
  databaseURL: 'https://giyeong-apps-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'giyeong-apps',
  storageBucket: 'giyeong-apps.firebasestorage.app',
  messagingSenderId: '519286222465',
  appId: '1:519286222465:web:b43695aaeace100498a780'
};

(function () {
  'use strict';

  // ── 동작 값 ────────────────────────────────────────────────────────────────
  const LIVE = {
    TTL_MS: 2 * 60 * 60 * 1000,      // 링크 수명 2시간
    PUSH_MIN_MS: 5000,               // 위치를 보내는 최소 간격 5초
    PUSH_MIN_M: 10,                  // 10m 이상 움직였을 때 보냄
    PUSH_KEEPALIVE_MS: 20000,        // 가만히 있어도 20초에 한 번은 보냄(연결 유지)
    GEO: { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 },
    SDK_VERSION: '10.12.2',
    SDK_BASE: 'https://www.gstatic.com/firebasejs/',
    NICK_KEY: 'geupddong_live_nick',
    MAX_NICK: 12,
    ID_LEN: 12
  };

  const $ = (id) => document.getElementById(id);
  const show = (el) => { if (el) el.classList.remove('hidden'); };
  const hide = (el) => { if (el) el.classList.add('hidden'); };
  const toast = (msg) => { try { if (typeof window.showToast === 'function') window.showToast(msg); } catch (e) {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const state = {
    uid: null,
    nick: '',
    roomId: null,
    role: null,            // 'host' | 'guest'
    meta: null,
    members: {},
    dest: null,
    startPlace: null,
    myPos: null,
    watchId: null,
    lastPush: { t: 0, lat: null, lng: null },
    map: null,
    markers: {},
    destMarker: null,
    didCenter: false,
    didFit: false,
    unsub: null,
    tickTimer: null,
    confirmEnd: false,
    confirmTimer: null,
    closing: false,
    joined: false
  };

  let sdk = null;          // { app, auth, db, authMod, dbMod }
  let sdkPromise = null;

  // ── 설정 확인 ──────────────────────────────────────────────────────────────
  function isConfigured() {
    const keys = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'appId'];
    return keys.every((k) => typeof FIREBASE_CONFIG[k] === 'string' && FIREBASE_CONFIG[k].trim().length > 0)
      && !/YOUR_|example\.com|AIza_/.test(FIREBASE_CONFIG.apiKey + FIREBASE_CONFIG.databaseURL);
  }

  // ── 오류 문구 ──────────────────────────────────────────────────────────────
  function errorToMessage(err) {
    const code = String((err && err.code) || '');
    if (code.indexOf('operation-not-allowed') >= 0) {
      return 'Firebase 콘솔 > Authentication > Sign-in method 에서 「익명」 로그인을 사용 설정해 주세요.';
    }
    if (code.indexOf('unauthorized-domain') >= 0) {
      return 'Firebase Authentication > Settings > 승인된 도메인에 이 사이트 주소를 추가해 주세요.';
    }
    if (code.indexOf('api-key') >= 0 || code.indexOf('invalid-api-key') >= 0) {
      return 'Firebase 설정값(apiKey)이 올바르지 않습니다.';
    }
    if (code.indexOf('permission-denied') >= 0 || code.indexOf('PERMISSION_DENIED') >= 0) {
      return 'Firebase 데이터베이스 규칙이 쓰기를 막고 있습니다. firebase-rules.json 을 게시했는지 확인해 주세요.';
    }
    if (code === 'notfound' || code === 'notfound-room') return '이 공유 링크는 이미 끝났거나 주소가 올바르지 않습니다.';
    if (code === 'ended') return '이미 끝난 공유입니다.';
    if (code === 'expired') return '공유 시간(2시간)이 지나 링크가 만료되었습니다.';
    if (code === 'noconfig') return '실시간 위치 공유가 아직 준비 중입니다.';
    if (err && err.name === 'TypeError') return '인터넷 연결을 확인해 주세요.';
    return '연결에 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.';
  }

  function fail(code) {
    const e = new Error(code);
    e.code = code;
    return e;
  }

  // ── Firebase SDK (필요할 때만 내려받는다) ──────────────────────────────────
  function ensureSdk() {
    if (sdkPromise) return sdkPromise;
    if (!isConfigured()) return Promise.reject(fail('noconfig'));
    sdkPromise = Promise.all([
      import(LIVE.SDK_BASE + LIVE.SDK_VERSION + '/firebase-app.js'),
      import(LIVE.SDK_BASE + LIVE.SDK_VERSION + '/firebase-auth.js'),
      import(LIVE.SDK_BASE + LIVE.SDK_VERSION + '/firebase-database.js')
    ]).then(([appMod, authMod, dbMod]) => {
      const app = (appMod.getApps && appMod.getApps().length) ? appMod.getApp() : appMod.initializeApp(FIREBASE_CONFIG);
      sdk = {
        app,
        authMod,
        dbMod,
        auth: authMod.getAuth(app),
        db: dbMod.getDatabase(app)
      };
      return sdk;
    }).catch((e) => {
      sdkPromise = null;
      throw e;
    });
    return sdkPromise;
  }

  async function ensureAuth() {
    const s = await ensureSdk();
    if (state.uid && s.auth.currentUser && s.auth.currentUser.uid === state.uid) return state.uid;
    if (!s.auth.currentUser) await s.authMod.signInAnonymously(s.auth);
    state.uid = s.auth.currentUser.uid;
    return state.uid;
  }

  // ── 작은 도우미 ───────────────────────────────────────────────────────────
  function randomId(len) {
    const chars = 'abcdefghijkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(o,l,0,1) 제외
    const arr = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(arr);
    else for (let i = 0; i < arr.length; i += 1) arr[i] = Math.floor(Math.random() * 256);
    let out = '';
    for (let i = 0; i < (len || LIVE.ID_LEN); i += 1) out += chars[arr[i % arr.length] % chars.length];
    return out;
  }

  function distMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180)
      * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function fmtDist(m) {
    if (!Number.isFinite(m)) return '';
    return m < 1000 ? Math.round(m) + 'm' : (m / 1000).toFixed(1) + 'km';
  }

  function fmtLeft(ms) {
    const min = Math.max(0, Math.round(ms / 60000));
    if (min < 1) return '1분 안';
    if (min < 60) return min + '분';
    const h = Math.floor(min / 60);
    const r = min % 60;
    return h + '시간' + (r ? ' ' + r + '분' : '');
  }

  function freshText(m) {
    if (!Number.isFinite(Number(m.lat)) || !Number.isFinite(Number(m.lng))) return '위치 확인 중';
    const t = Number(m.updatedAt || 0);
    if (!t) return '위치 확인 중';
    const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (sec <= 15) return '방금';
    if (sec < 60) return sec + '초 전';
    if (sec < 3600) return Math.round(sec / 60) + '분 전';
    return '오래됨';
  }

  function getSavedNick() {
    try { return (localStorage.getItem(LIVE.NICK_KEY) || '').slice(0, LIVE.MAX_NICK); } catch (e) { return ''; }
  }
  function saveNick(nick) {
    try { localStorage.setItem(LIVE.NICK_KEY, nick); } catch (e) {}
  }
  function normalizeNick(raw) {
    return String(raw == null ? '' : raw).replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, LIVE.MAX_NICK);
  }

  function buildLiveLink() {
    const u = new URL('./', location.href);
    u.search = 'live=' + encodeURIComponent(state.roomId || '');
    u.hash = '';
    return u.href;
  }

  function stripLiveParam() {
    try {
      const u = new URL(location.href);
      if (!u.searchParams.has('live')) return;
      u.searchParams.delete('live');
      history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + u.hash);
    } catch (e) {}
  }

  // ── 방장: 공유 시작 ────────────────────────────────────────────────────────
  function openStartSheet() {
    if (state.roomId) { restore(); toast('이미 위치를 공유하고 있어요.'); return; }
    const place = (typeof window.getCurrentLivePlace === 'function') ? window.getCurrentLivePlace() : null;
    state.startPlace = place;
    state.confirmEnd = false;

    const nickEl = $('liveNickInput');
    if (nickEl) nickEl.value = getSavedNick();

    const destRow = $('liveDestRow');
    const destName = $('liveDestNameInputLabel');
    const destCheck = $('liveDestCheck');
    if (place && Number.isFinite(place.lat) && Number.isFinite(place.lng)) {
      show(destRow);
      if (destName) destName.textContent = place.name || '지금 보는 장소';
      if (destCheck) destCheck.checked = true;
    } else {
      hide(destRow);
      if (destCheck) destCheck.checked = false;
    }

    const ready = isConfigured();
    hide($('liveStartError'));
    const notice = $('liveReadyNotice');
    if (notice) notice.classList.toggle('hidden', ready);
    const btn = $('liveStartBtn');
    if (btn) {
      btn.disabled = !ready;
      btn.classList.toggle('opacity-50', !ready);
      btn.textContent = ready ? '공유 시작' : '준비 중';
    }
    show($('liveStartModal'));
  }

  function closeStartSheet() {
    hide($('liveStartModal'));
  }

  function startError(msg) {
    const el = $('liveStartError');
    if (!el) { toast(msg); return; }
    el.textContent = msg;
    show(el);
  }

  async function startShare() {
    const nickEl = $('liveNickInput');
    const nick = normalizeNick(nickEl && nickEl.value);
    if (!nick) {
      if (nickEl) nickEl.focus();
      startError('참여자에게 보여 줄 이름을 적어 주세요. (예: 홍길동)');
      return;
    }
    if (!isConfigured()) {
      startError('실시간 위치 공유는 아직 준비 중입니다.');
      return;
    }
    const useDest = !!($('liveDestCheck') && $('liveDestCheck').checked && state.startPlace);

    const btn = $('liveStartBtn');
    if (btn) { btn.disabled = true; btn.textContent = '여는 중…'; }
    hide($('liveStartError'));

    try {
      saveNick(nick);
      state.nick = nick;
      state.closing = false;
      const { db, dbMod } = await ensureSdk();
      const uid = await ensureAuth();

      const now = Date.now();
      const roomId = randomId(LIVE.ID_LEN);
      const room = {
        meta: { createdAt: now, expiresAt: now + LIVE.TTL_MS, status: 'active', hostUid: uid, hostName: nick },
        members: {
          [uid]: { name: nick, isHost: true, joinedAt: now, updatedAt: now }
        }
      };
      if (useDest) {
        room.dest = {
          name: state.startPlace.name || '목적지',
          lat: Number(state.startPlace.lat),
          lng: Number(state.startPlace.lng),
          setAt: now
        };
      }
      await dbMod.set(dbMod.ref(db, 'live/' + roomId), room);

      state.roomId = roomId;
      state.role = 'host';
      state.meta = room.meta;
      state.members = room.members;
      state.dest = room.dest || null;
      state.joined = true;

      closeStartSheet();
      openSession();
      toast('위치 공유를 시작했습니다. 링크를 카톡으로 보내 보세요.');
    } catch (e) {
      startError(errorToMessage(e));
    } finally {
      if (btn) {
        btn.disabled = !isConfigured();
        btn.textContent = isConfigured() ? '공유 시작' : '준비 중';
      }
    }
  }

  // ── 참여자: 링크로 들어온 경우 ─────────────────────────────────────────────
  function prepareJoin(roomId) {
    state.roomId = roomId;
    state.role = 'guest';
    state.closing = false;
    const nickEl = $('liveJoinNickInput');
    if (nickEl) nickEl.value = getSavedNick();

    try {
      const env = (typeof window.getInstallEnv === 'function') ? window.getInstallEnv() : null;
      const note = $('liveJoinInAppNote');
      if (note) note.classList.toggle('hidden', !(env && env.inApp));
    } catch (e) {}

    show($('liveJoinModal'));

    if (!isConfigured()) {
      setJoinError('실시간 위치 공유가 아직 준비 중입니다. 조금 뒤 다시 링크를 열어 주세요.');
      return;
    }
    // 방이 살아 있는지 미리 확인해 '이미 끝난 공유'를 바로 알려 준다
    ensureAuth()
      .then(() => ensureSdk())
      .then(({ db, dbMod }) => dbMod.get(dbMod.ref(db, 'live/' + roomId)))
      .then((snap) => {
        if (!snap.exists()) { setJoinError('이 공유 링크는 이미 끝났거나 주소가 올바르지 않습니다.'); return; }
        const meta = (snap.val() || {}).meta || {};
        if (meta.status !== 'active') { setJoinError('이미 끝난 공유입니다.'); return; }
        if (Number(meta.expiresAt || 0) && Date.now() > Number(meta.expiresAt)) {
          setJoinError('공유 시간(2시간)이 지나 링크가 만료되었습니다.');
          return;
        }
        setJoinError('');
        if (meta.hostName) {
          const sub = $('liveJoinSub');
          if (sub) sub.textContent = (meta.hostName || '방장') + '님이 위치를 공유하고 있어요. 이름을 알려 주면 지도에서 서로의 위치가 보여요.';
        }
      })
      .catch((e) => setJoinError(errorToMessage(e)));
  }

  function setJoinError(msg) {
    const el = $('liveJoinError');
    if (!el) return;
    if (!msg) { el.textContent = ''; hide(el); return; }
    el.textContent = msg;
    show(el);
  }

  async function join() {
    const nickEl = $('liveJoinNickInput');
    const nick = normalizeNick(nickEl && nickEl.value);
    if (!nick) {
      if (nickEl) nickEl.focus();
      setJoinError('지도에 표시할 이름을 적어 주세요. (예: 홍길동)');
      return;
    }
    if (!state.roomId) return;
    if (!isConfigured()) {
      setJoinError('실시간 위치 공유가 아직 준비 중입니다.');
      return;
    }
    const btn = $('liveJoinBtn');
    if (btn) { btn.disabled = true; btn.textContent = '참여 중…'; }
    setJoinError('');

    try {
      saveNick(nick);
      state.nick = nick;
      const { db, dbMod } = await ensureSdk();
      const uid = await ensureAuth();

      const roomRef = dbMod.ref(db, 'live/' + state.roomId);
      const snap = await dbMod.get(roomRef);
      if (!snap.exists()) throw fail('notfound');
      const data = snap.val() || {};
      const meta = data.meta || {};
      if (meta.status !== 'active') throw fail('ended');
      if (Number(meta.expiresAt || 0) && Date.now() > Number(meta.expiresAt)) throw fail('expired');

      const memberRef = dbMod.ref(db, 'live/' + state.roomId + '/members/' + uid);
      await dbMod.set(memberRef, {
        name: nick,
        isHost: meta.hostUid === uid,
        joinedAt: Date.now(),
        updatedAt: Date.now()
      });
      // 창을 닫거나 연결이 끊기면 내 위치 흔적은 서버에서 지운다
      try { dbMod.onDisconnect(memberRef).remove(); } catch (e) {}

      state.role = meta.hostUid === uid ? 'host' : 'guest';
      state.meta = meta;
      state.members = data.members || {};
      state.dest = data.dest || null;
      state.joined = true;

      hide($('liveJoinModal'));
      openSession();
      toast(state.role === 'host' ? '내가 연 공유방에 다시 들어왔습니다.' : '위치 공유에 참여했습니다.');
    } catch (e) {
      setJoinError(errorToMessage(e));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '참여하기'; }
    }
  }

  function declineJoin() {
    hide($('liveJoinModal'));
    stripLiveParam();
    state.roomId = null;
    state.role = null;
    toast('위치 공유에 참여하지 않았습니다.');
  }

  // ── 세션 열기 ─────────────────────────────────────────────────────────────
  function openSession() {
    show($('liveShareOverlay'));
    hide($('liveMiniBar'));
    setExitLabel();
    setRoleUI();
    ensureMap();
    subscribe();
    startWatching();
    startTimers();
    paint();

    // 지도 중심을 잡기 위한 1회 측위 (watchPosition 과 별개로 한 번만)
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((pos) => {
        state.myPos = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        if (!state.didCenter && state.map) {
          state.map.setView([state.myPos.lat, state.myPos.lng], 16);
          state.didCenter = true;
        }
        paintDest();
      }, () => {}, LIVE.GEO);
    }
  }

  function setRoleUI() {
    const isHost = state.role === 'host';
    const shareBox = $('liveShareBox');
    if (shareBox) shareBox.classList.toggle('hidden', !isHost);
    const clearBtn = $('liveDestClear');
    if (clearBtn) clearBtn.classList.toggle('hidden', !isHost);
    const note = $('liveShareHint');
    if (note) {
      note.textContent = isHost
        ? '링크를 받은 사람은 앱 설치 없이 바로 참여할 수 있어요. 링크는 2시간 뒤 자동으로 끝납니다.'
        : '내 위치는 이 화면이 열려 있는 동안에만 전송되고, 나가면 바로 멈춥니다.';
    }
  }

  function setExitLabel() {
    const btn = $('liveExitBtn');
    if (btn) btn.textContent = state.role === 'host' ? '공유 종료' : '나가기';
  }

  // ── 실시간 구독 ───────────────────────────────────────────────────────────
  function subscribe() {
    const { db, dbMod } = sdk || {};
    if (!db || !dbMod || !state.roomId) return;
    if (state.unsub) { try { state.unsub(); } catch (e) {} state.unsub = null; }
    const roomRef = dbMod.ref(db, 'live/' + state.roomId);
    state.unsub = dbMod.onValue(roomRef, (snap) => {
      if (!snap.exists()) { endNotice('공유가 종료되었습니다.'); return; }
      const data = snap.val() || {};
      const meta = data.meta || {};
      if (meta.status !== 'active') { endNotice('방장이 공유를 끝냈습니다.'); return; }
      if (Number(meta.expiresAt || 0) && Date.now() > Number(meta.expiresAt)) {
        endNotice('공유 시간(2시간)이 끝났습니다.');
        return;
      }
      state.meta = meta;
      state.dest = data.dest || null;
      state.members = data.members || {};
      paint();
    }, (err) => {
      endNotice('공유 정보를 읽을 수 없습니다. ' + errorToMessage(err));
    });
  }

  // ── 위치 전송 ─────────────────────────────────────────────────────────────
  function startWatching() {
    if (state.watchId !== null) return;
    if (!navigator.geolocation) {
      setStatusNote('이 브라우저는 위치 기능을 지원하지 않아요.');
      return;
    }
    state.watchId = navigator.geolocation.watchPosition(handlePosition, handleGeoError, LIVE.GEO);
  }

  function stopWatching() {
    if (state.watchId === null) return;
    try { navigator.geolocation.clearWatch(state.watchId); } catch (e) {}
    state.watchId = null;
  }

  function shouldPush(lat, lng) {
    const now = Date.now();
    const last = state.lastPush;
    const elapsed = now - last.t;
    if (elapsed < LIVE.PUSH_MIN_MS) return false;
    if (last.lat === null) return true;
    if (distMeters(last.lat, last.lng, lat, lng) >= LIVE.PUSH_MIN_M) return true;
    return elapsed >= LIVE.PUSH_KEEPALIVE_MS;
  }

  function handlePosition(pos) {
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    state.myPos = { lat, lng, accuracy: pos.coords.accuracy };
    setStatusNote('');
    if (!state.didCenter && state.map) {
      state.map.setView([lat, lng], 16);
      state.didCenter = true;
    }
    paintDest();
    if (state.roomId && state.joined && shouldPush(lat, lng)) pushPosition(lat, lng);
  }

  function handleGeoError(err) {
    const code = err && err.code;
    if (code === 1) {
      setStatusNote('위치 권한이 꺼져 있어 위치를 보내지 못하고 있어요. 주소창의 자물쇠 → 위치 → 허용으로 켜 주세요.');
    } else if (code === 3) {
      setStatusNote('위치를 확인하는 중이에요… (실내에서는 조금 걸릴 수 있어요)');
    } else {
      setStatusNote('위치를 가져오지 못했어요. 잠시 뒤 다시 시도합니다.');
    }
  }

  async function pushPosition(lat, lng) {
    if (!sdk || !state.roomId || !state.uid) return;
    state.lastPush = { t: Date.now(), lat, lng };
    try {
      await sdk.dbMod.update(sdk.dbMod.ref(sdk.db, 'live/' + state.roomId + '/members/' + state.uid), {
        lat, lng, updatedAt: Date.now()
      });
    } catch (e) {
      // 다음 위치에서 다시 시도한다 (조용히 넘어감)
    }
  }

  function setStatusNote(msg) {
    const el = $('liveStatusNote');
    if (!el) return;
    if (!msg) { el.textContent = ''; hide(el); return; }
    el.textContent = msg;
    show(el);
  }

  // ── 화면 그리기 ───────────────────────────────────────────────────────────
  function paint() {
    paintHeader();
    paintMembers();
    paintDest();
    paintMarkers();
    updateMiniBar();
  }

  function paintHeader() {
    const title = $('liveHeaderTitle');
    const sub = $('liveHeaderSub');
    const isHost = state.role === 'host';
    const hostName = (state.meta && state.meta.hostName) || '방장';
    if (title) title.textContent = isHost ? '내 위치를 공유 중' : hostName + '님의 위치를 받는 중';
    if (sub) {
      const n = Object.keys(state.members || {}).length;
      const left = state.meta && state.meta.expiresAt ? Number(state.meta.expiresAt) - Date.now() : 0;
      sub.textContent = n + '명이 함께 보고 있어요 · ' + (left > 0 ? fmtLeft(left) + ' 뒤 자동 종료' : '종료 중');
    }
  }

  function paintMembers() {
    const box = $('liveMemberList');
    if (!box) return;
    const entries = Object.keys(state.members || {}).map((uid) => [uid, state.members[uid] || {}]);
    entries.sort((a, b) => {
      const ah = a[1].isHost ? 0 : 1;
      const bh = b[1].isHost ? 0 : 1;
      if (ah !== bh) return ah - bh;
      return (Number(a[1].joinedAt) || 0) - (Number(b[1].joinedAt) || 0);
    });
    box.innerHTML = entries.map(([uid, m]) => {
      const isMe = uid === state.uid;
      const dot = Number.isFinite(Number(m.lat)) ? 'bg-emerald-500' : 'bg-slate-300';
      return '<span class="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-[11px] font-bold text-slate-700 max-w-full">'
        + '<span class="w-1.5 h-1.5 rounded-full ' + dot + ' shrink-0"></span>'
        + '<span class="truncate max-w-[96px]">' + esc(m.name || '이름없음') + '</span>'
        + (m.isHost ? '<span class="text-[9px] font-black text-rose-600">방장</span>' : '')
        + (isMe ? '<span class="text-[9px] font-black text-blue-600">나</span>' : '')
        + '<span class="text-[9.5px] font-bold text-slate-400 shrink-0">' + esc(freshText(m)) + '</span>'
        + '</span>';
    }).join('');
    const count = $('liveMemberCount');
    if (count) count.textContent = entries.length + '명';
  }

  function paintDest() {
    const card = $('liveDestCard');
    const d = state.dest;
    if (!card) return;
    if (!d || !Number.isFinite(Number(d.lat)) || !Number.isFinite(Number(d.lng))) {
      hide(card);
      return;
    }
    show(card);
    const nameEl = $('liveDestName');
    if (nameEl) nameEl.textContent = d.name || '목적지';
    const distEl = $('liveDestDistance');
    if (distEl) {
      const me = state.myPos || (state.uid && state.members[state.uid]) || null;
      const ok = me && Number.isFinite(Number(me.lat)) && Number.isFinite(Number(me.lng));
      distEl.textContent = ok ? '약 ' + fmtDist(distMeters(Number(me.lat), Number(me.lng), Number(d.lat), Number(d.lng))) : '';
    }
    const clearBtn = $('liveDestClear');
    if (clearBtn) clearBtn.classList.toggle('hidden', state.role !== 'host');
  }

  function memberIcon(m, isMe) {
    const L = window.L;
    const cls = 'live-marker ' + (m.isHost ? 'is-host' : 'is-guest') + (isMe ? ' is-me' : '');
    const html = '<div class="' + cls + '">'
      + '<div class="live-marker-dot">' + (m.isHost ? '👑' : '📍') + '</div>'
      + '<div class="live-marker-label">' + esc(m.name || '이름없음') + (isMe ? ' (나)' : '') + '</div>'
      + '</div>';
    return L.divIcon({ className: 'live-icon', html, iconSize: [0, 0], iconAnchor: [0, 0] });
  }

  function destIcon() {
    const L = window.L;
    return L.divIcon({
      className: 'live-icon',
      html: '<div class="live-dest-pin">🎯</div><div class="live-dest-label">목적지</div>',
      iconSize: [0, 0], iconAnchor: [0, 0]
    });
  }

  function ensureMap() {
    const el = $('liveShareMap');
    if (!el) return;
    const L = window.L;
    if (!L) {
      setStatusNote('지도를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
      return;
    }
    if (state.map) {
      setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 80);
      return;
    }
    const c = state.myPos
      || (state.dest && Number.isFinite(Number(state.dest.lat)) ? { lat: Number(state.dest.lat), lng: Number(state.dest.lng) } : null)
      || { lat: 37.5665, lng: 126.978 };
    state.map = L.map(el, { zoomControl: false, attributionControl: true }).setView([c.lat, c.lng], 16);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap &copy; CARTO'
    }).addTo(state.map);
    setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 150);
  }

  function paintMarkers() {
    const L = window.L;
    if (!L || !state.map) return;
    const seen = {};
    const pts = [];

    Object.keys(state.members || {}).forEach((uid) => {
      const m = state.members[uid] || {};
      const lat = Number(m.lat);
      const lng = Number(m.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      seen[uid] = true;
      pts.push([lat, lng]);
      const isMe = uid === state.uid;
      const icon = memberIcon(m, isMe);
      if (!state.markers[uid]) {
        state.markers[uid] = L.marker([lat, lng], {
          icon,
          interactive: false,
          zIndexOffset: isMe ? 600 : (m.isHost ? 500 : 0)
        }).addTo(state.map);
      } else {
        state.markers[uid].setLatLng([lat, lng]);
        state.markers[uid].setIcon(icon);
      }
    });

    Object.keys(state.markers).forEach((uid) => {
      if (seen[uid]) return;
      try { state.map.removeLayer(state.markers[uid]); } catch (e) {}
      delete state.markers[uid];
    });

    if (state.dest && Number.isFinite(Number(state.dest.lat)) && Number.isFinite(Number(state.dest.lng))) {
      const ll = [Number(state.dest.lat), Number(state.dest.lng)];
      pts.push(ll);
      if (!state.destMarker) {
        state.destMarker = L.marker(ll, { icon: destIcon(), interactive: false, zIndexOffset: 400 }).addTo(state.map);
      } else {
        state.destMarker.setLatLng(ll);
      }
    } else if (state.destMarker) {
      try { state.map.removeLayer(state.destMarker); } catch (e) {}
      state.destMarker = null;
    }

    if (!state.didFit && pts.length) {
      state.didFit = true;
      try {
        if (pts.length === 1) state.map.setView(pts[0], 16);
        else state.map.fitBounds(pts, { padding: [48, 56], maxZoom: 17 });
      } catch (e) {}
    }
  }

  function startTimers() {
    stopTimers();
    state.tickTimer = setInterval(() => {
      if (!state.roomId) return;
      const meta = state.meta || {};
      const expiresAt = Number(meta.expiresAt || 0);
      if (expiresAt && Date.now() > expiresAt) {
        endedCleanup('공유 시간(2시간)이 끝나 자동으로 종료되었습니다.');
        return;
      }
      paintHeader();
      paintMembers();
    }, 5000);
  }

  function stopTimers() {
    if (state.tickTimer) { clearInterval(state.tickTimer); state.tickTimer = null; }
    if (state.confirmTimer) { clearTimeout(state.confirmTimer); state.confirmTimer = null; }
  }

  function updateMiniBar() {
    const text = $('liveMiniBarText');
    if (!text || !state.roomId) return;
    const n = Object.keys(state.members || {}).length;
    const isHost = state.role === 'host';
    const hostName = (state.meta && state.meta.hostName) || '방장';
    text.textContent = (isHost ? '내 위치 공유 중' : hostName + '님 위치 보는 중') + ' · ' + n + '명';
  }

  // ── 화면 접기 / 다시 열기 ─────────────────────────────────────────────────
  function closeOverlay() {
    if (!state.roomId) { hide($('liveShareOverlay')); return; }
    hide($('liveShareOverlay'));
    updateMiniBar();
    show($('liveMiniBar'));
    toast('공유는 계속되고 있어요. 아래 알림을 누르면 다시 열립니다.');
  }

  function restore() {
    if (!state.roomId) return;
    hide($('liveMiniBar'));
    show($('liveShareOverlay'));
    if (state.map) setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 80);
  }

  // ── 종료 / 나가기 ─────────────────────────────────────────────────────────
  function exitShare() {
    if (!state.roomId) { hide($('liveShareOverlay')); return; }
    if (state.role === 'host') {
      const btn = $('liveExitBtn');
      if (!state.confirmEnd) {
        state.confirmEnd = true;
        if (btn) btn.textContent = '한 번 더 누르면 종료';
        state.confirmTimer = setTimeout(() => {
          state.confirmEnd = false;
          if (btn) btn.textContent = '공유 종료';
        }, 4000);
        return;
      }
      endRoom();
      return;
    }
    leaveRoom();
  }

  async function endRoom() {
    const roomId = state.roomId;
    stopWatching();
    // 내 화면에는 '방장이 끝냈습니다' 안내가 뜨지 않게 구독을 먼지 끊는다
    if (state.unsub) { try { state.unsub(); } catch (e) {} state.unsub = null; }
    hide($('liveShareOverlay'));
    hide($('liveMiniBar'));
    let closed = true;
    try {
      if (sdk) {
        await sdk.dbMod.update(sdk.dbMod.ref(sdk.db, 'live/' + roomId + '/meta'), { status: 'ended', endedAt: Date.now() });
        await sdk.dbMod.remove(sdk.dbMod.ref(sdk.db, 'live/' + roomId));
      }
    } catch (e) {
      closed = false;
      toast('방을 닫는 중 문제가 생겼어요. 링크는 2시간 뒤 자동으로 만료됩니다.');
    }
    teardown();
    if (closed) toast('위치 공유를 종료하고 데이터를 지웠습니다.');
  }

  async function leaveRoom() {
    const roomId = state.roomId;
    const uid = state.uid;
    stopWatching();
    try {
      if (sdk && roomId && uid) {
        const ref = sdk.dbMod.ref(sdk.db, 'live/' + roomId + '/members/' + uid);
        try { await sdk.dbMod.onDisconnect(ref).cancel(); } catch (e) {}
        await sdk.dbMod.remove(ref);
      }
    } catch (e) {}
    teardown();
    stripLiveParam();
    toast('위치 공유에서 나왔습니다. 내 위치 전송을 멈췄어요.');
  }

  function endedCleanup(msg) {
    const roomId = state.roomId;
    endNotice(msg);
    // 만료된 방은 흔적을 지운다 (규칙상 만료된 방은 누구나 정리할 수 있게 해 둠)
    if (sdk && roomId) {
      sdk.dbMod.remove(sdk.dbMod.ref(sdk.db, 'live/' + roomId)).catch(() => {});
    }
  }

  function endNotice(msg) {
    if (state.closing) return;
    teardown();
    toast(msg || '공유가 종료되었습니다.');
  }

  function teardown() {
    const wasGuest = state.role === 'guest';
    state.closing = true;
    stopWatching();
    stopTimers();
    if (state.unsub) { try { state.unsub(); } catch (e) {} state.unsub = null; }
    if (state.map) { try { state.map.remove(); } catch (e) {} state.map = null; }
    state.markers = {};
    state.destMarker = null;
    state.didFit = false;
    state.didCenter = false;
    state.confirmEnd = false;
    hide($('liveShareOverlay'));
    hide($('liveMiniBar'));
    hide($('liveStartModal'));
    setStatusNote('');
    state.roomId = null;
    state.role = null;
    state.meta = null;
    state.members = {};
    state.dest = null;
    state.joined = false;
    state.lastPush = { t: 0, lat: null, lng: null };
    if (wasGuest) stripLiveParam();
    setTimeout(() => { state.closing = false; }, 400);
  }

  function clearDest() {
    if (state.role !== 'host' || !state.roomId || !sdk) return;
    sdk.dbMod.remove(sdk.dbMod.ref(sdk.db, 'live/' + state.roomId + '/dest')).catch(() => {});
    toast('목적지 표시를 껐습니다.');
  }

  // ── 공유(카톡) ────────────────────────────────────────────────────────────
  function shareFallback(url) {
    const title = '📍 실시간 위치 공유 - 급똥';
    const text = (state.nick ? state.nick + '님이 ' : '') + '지금 있는 곳이 지도에 실시간으로 보여요.';
    if (navigator.share) {
      navigator.share({ title, text, url }).catch(() => {});
      return true;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(url);
        toast('초대 링크를 복사했습니다. 카카오톡에 붙여넣어 보내세요.');
        return true;
      }
    } catch (e) {}
    toast('초대 링크: ' + url);
    return false;
  }

  async function shareKakao() {
    if (!state.roomId) return;
    const url = buildLiveLink();
    try {
      if (typeof window.ensureKakaoShareSdk === 'function') await window.ensureKakaoShareSdk();
    } catch (e) {}

    const Kakao = window.Kakao;
    if (Kakao && Kakao.Share && typeof Kakao.Share.sendDefault === 'function') {
      try {
        const link = { mobileWebUrl: url, webUrl: url };
        Kakao.Share.sendDefault({
          objectType: 'feed',
          content: {
            title: '📍 실시간 위치 공유 - 급똥',
            description: (state.nick ? state.nick + '님이 ' : '') + '지금 있는 곳이 지도에 실시간으로 보여요. 아이폰은 사파리로 열어 주세요.',
            imageUrl: new URL('icon-512.png', location.href).href,
            link
          },
          buttons: [{ title: '지도에서 보기', link }]
        });
        toast('카카오톡으로 초대 링크를 보냅니다.');
        return;
      } catch (e) {}
    }
    shareFallback(url);
  }

  function copyLink() {
    if (!state.roomId) return;
    const url = buildLiveLink();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(url).then(() => toast('초대 링크를 복사했습니다.')).catch(() => shareFallback(url));
        return;
      }
    } catch (e) {}
    if (typeof window.copyTextToClipboard === 'function' && window.copyTextToClipboard(url)) {
      toast('초대 링크를 복사했습니다.');
      return;
    }
    shareFallback(url);
  }

  // ── 화면 전환·탭 숨김 처리 ────────────────────────────────────────────────
  function handleVisibility() {
    if (!state.roomId) return;
    if (document.hidden) {
      // 배터리: 화면이 꺼진 동안은 위치 감시를 멈춘다 (공유 자체는 유지)
      stopWatching();
    } else {
      startWatching();
      if (state.map) setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 80);
    }
  }

  // ── 시작 ─────────────────────────────────────────────────────────────────
  function boot() {
    try { if (typeof window.geupLiveSyncConfig === 'function') window.geupLiveSyncConfig(); } catch (e) {}

    let roomId = '';
    try { roomId = (new URLSearchParams(location.search).get('live') || '').trim(); } catch (e) {}
    if (roomId && /^[a-z0-9]{6,40}$/.test(roomId)) {
      try { if (typeof window.dismissIntroSplash === 'function') window.dismissIntroSplash(); } catch (e) {}
      prepareJoin(roomId);
    }
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', () => { if (state.roomId && state.role === 'guest') stopWatching(); });
  }

  window.GeupddongLive = {
    isConfigured,
    openStartSheet,
    closeStartSheet,
    startShare,
    join,
    declineJoin,
    shareKakao,
    copyLink,
    exitShare,
    closeOverlay,
    restore,
    clearDest,
    isActive: () => !!state.roomId
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

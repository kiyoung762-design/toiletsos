/* 다온소프트 앱 업데이트 안내 (DAONSOFT 공통 표준 · 2027-01-02)
 * - 앱(WebView)에서만 동작한다. 일반 웹 브라우저에서는 아무것도 하지 않는다.
 * - navigator.userAgent의 앱 토큰(예: XXXAndroid/1.2.3)에서 현재 앱 버전을 읽고,
 *   같은 폴더의 version.json(latestVersion)과 비교해 현재 < 최신일 때만
 *   진입 0.6초 뒤 딥네이비+로열골드 업데이트 안내 모달을 띄운다.
 * - [업데이트 받기] → storeUrl(Play 스토어) / [나중에] → 닫기 + 오늘 하루 다시 안 띄움
 * - 최신 버전을 올릴 때는 version.json의 latestVersion 숫자만 바꾸면 된다.
 * - 기존 CSS/JS와 충돌 0 (자체 <style> + daonUpd* 식별자만 사용). */
(function () {
  'use strict';

  /* ▼ 앱별 설정 (다른 앱에 복사할 때 이 한 줄만 바꾼다) */
  var CFG = { appId: 'geupddong', uaToken: 'GeupddongAndroid', fallbackLang: 'ko' };

  if (window.__daonUpdateLoaded) return;
  window.__daonUpdateLoaded = true;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function parseVer(s) {
    var p = String(s || '').split('.');
    if (p.length < 2) return null;
    var out = [];
    for (var i = 0; i < 3; i++) {
      var n = parseInt(p[i] || '0', 10);
      if (isNaN(n)) return null;
      out.push(n);
    }
    return out;
  }
  function cmpVer(a, b) {
    var pa = parseVer(a), pb = parseVer(b);
    if (!pa || !pb) return 0;
    for (var i = 0; i < 3; i++) {
      if (pa[i] < pb[i]) return -1;
      if (pa[i] > pb[i]) return 1;
    }
    return 0;
  }

  /* 1) 앱 환경 감지 + 현재 앱 버전 파싱 — 앱 WebView UA에 붙는 토큰이 기준 */
  var ua = '';
  try { ua = String(navigator.userAgent || ''); } catch (e) {}
  var cur = null;

  var m = ua.match(new RegExp('(?:^|[\\s;,(])' + CFG.uaToken + '/(\\d+\\.\\d+\\.\\d+)'));
  if (m) cur = m[1];

  /* 2) UA에 없으면 앱 JS 브리지의 getVersion() (예: TteonayoAndroid.getVersion()) */
  if (!cur) {
    try {
      var br = window[CFG.uaToken];
      if (br && typeof br.getVersion === 'function') {
        var bv = String(br.getVersion() || '');
        if (/^\d+\.\d+\.\d+$/.test(bv)) cur = bv;
      }
    } catch (e) {}
  }

  /* 3) 공통 네이티브 브리지 호환 (window.DaonNative.appVersion) */
  if (!cur) {
    try {
      var dn = window.DaonNative;
      if (dn && dn.appVersion) {
        var dv = String(dn.appVersion);
        if (/^\d+\.\d+\.\d+$/.test(dv)) cur = dv;
      }
    } catch (e) {}
  }

  /* 4) 최후 호환: UA의 아무 *(Android)/x.y.z 토큰 (일반 브라우저 UA에는 없음) */
  if (!cur) {
    var g = ua.match(/([A-Za-z]+Android)\/(\d+\.\d+\.\d+)/);
    if (g) cur = g[2];
  }

  /* 앱이 아니면(일반 모바일/PC 브라우저) 절대 띄우지 않는다 */
  if (!cur) return;

  var T0 = Date.now();
  var APP_LANGS = ['ko', 'en', 'ja', 'hi', 'de'];
  var TEXT = {
    ko: {
      badge: 'APP UPDATE', title: '새 버전이 나왔어요',
      body: '최신 버전으로 업데이트하면 새로운 기능과 개선 사항을 바로 사용할 수 있어요.',
      cur: '현재 버전', latest: '최신 버전', go: '업데이트 받기', later: '나중에', close: '닫기'
    },
    en: {
      badge: 'APP UPDATE', title: 'A new version is available',
      body: 'Update to the latest version to get the newest features and improvements right away.',
      cur: 'Installed', latest: 'Latest version', go: 'Update now', later: 'Later', close: 'Close'
    },
    ja: {
      badge: 'アップデート', title: '新しいバージョンがあります',
      body: '最新バージョンに更新すると、新機能や改善点をすぐにご利用いただけます。',
      cur: '現在のバージョン', latest: '最新バージョン', go: 'アップデート', later: 'あとで', close: '閉じる'
    },
    hi: {
      badge: 'ऐप अपडेट', title: 'नया संस्करण उपलब्ध है',
      body: 'नवीनतम संस्करण में अपडेट करके नए फ़ीचर और सुधार तुरंत पाएँ।',
      cur: 'वर्तमान संस्करण', latest: 'नवीनतम संस्करण', go: 'अपडेट करें', later: 'बाद में', close: 'बंद करें'
    },
    de: {
      badge: 'APP-UPDATE', title: 'Neue Version verfügbar',
      body: 'Aktualisiere auf die neueste Version, um neue Funktionen und Verbesserungen sofort zu nutzen.',
      cur: 'Installiert', latest: 'Neueste Version', go: 'Jetzt aktualisieren', later: 'Später', close: 'Schließen'
    }
  };

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function snoozeKey() { return 'daon_update_snooze_v1:' + CFG.appId; }
  function isSnoozed(v) {
    try {
      var s = JSON.parse(localStorage.getItem(snoozeKey()) || 'null');
      return !!(s && s.v === v && s.d === todayStr());
    } catch (e) { return false; }
  }
  function setSnooze(v) {
    try { localStorage.setItem(snoozeKey(), JSON.stringify({ v: v, d: todayStr() })); } catch (e) {}
  }

  function pickLang() {
    var raw = '';
    try {
      raw = (document.documentElement.getAttribute('data-lang') || document.documentElement.lang || '').toLowerCase();
    } catch (e) {}
    if (!raw) {
      try { raw = String(navigator.language || '').toLowerCase(); } catch (e) {}
    }
    var base = raw.split('-')[0];
    if (APP_LANGS.indexOf(base) >= 0) return base;
    return CFG.fallbackLang;
  }

  function pickNote(notes, lang) {
    if (!notes) return '';
    if (typeof notes === 'string') return notes;
    if (typeof notes !== 'object') return '';
    if (notes[lang]) return String(notes[lang]);
    var order = [CFG.fallbackLang, 'ko', 'en', 'ja', 'hi', 'de'];
    for (var i = 0; i < order.length; i++) {
      if (notes[order[i]]) return String(notes[order[i]]);
    }
    for (var k in notes) { if (Object.prototype.hasOwnProperty.call(notes, k) && notes[k]) return String(notes[k]); }
    return '';
  }

  var CSS = [
    '#daonUpdOv{position:fixed;inset:0;top:0;right:0;bottom:0;left:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:22px;margin:0;background:rgba(3,8,22,.76);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);opacity:0;transition:opacity .22s ease;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Apple SD Gothic Neo","Noto Sans KR","Noto Sans JP","Noto Sans Devanagari",sans-serif;box-sizing:border-box;line-height:1.4;text-align:center}',
    '#daonUpdOv.daon-upd-in{opacity:1}',
    '#daonUpdOv,#daonUpdOv *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}',
    '#daonUpdOv .daon-upd-card{position:relative;display:block;width:100%;max-width:340px;max-height:92vh;overflow-y:auto;margin:0 auto;padding:26px 22px 20px;border-radius:22px;text-align:center;color:#f7f2e3;background:linear-gradient(158deg,#12234d 0%,#0a1734 46%,#060f24 100%);border:1px solid rgba(214,178,74,.62);box-shadow:0 26px 70px rgba(0,0,0,.62),0 0 0 1px rgba(214,178,74,.14) inset,0 0 34px rgba(214,178,74,.12);transform:translateY(14px) scale(.96);opacity:0;transition:transform .26s cubic-bezier(.2,.8,.25,1),opacity .22s ease}',
    '#daonUpdOv.daon-upd-in .daon-upd-card{transform:none;opacity:1}',
    '#daonUpdOv .daon-upd-card::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;margin:0;padding:0;background:linear-gradient(90deg,rgba(214,178,74,0),#e8c463 30%,#f6dd8e 50%,#e8c463 70%,rgba(214,178,74,0))}',
    '#daonUpdOv .daon-upd-emblem{width:58px;height:58px;margin:0 auto 14px;padding:0;border-radius:50%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 35% 30%,#243a72,#0c1a3d 70%);border:1.5px solid rgba(232,196,99,.85);box-shadow:0 0 0 5px rgba(232,196,99,.08),0 6px 18px rgba(0,0,0,.45)}',
    '#daonUpdOv .daon-upd-emblem svg{width:28px;height:28px;display:block;margin:0;padding:0}',
    '#daonUpdOv .daon-upd-badge{font-size:10.5px;line-height:1.3;letter-spacing:2.4px;font-weight:700;color:#dcb85a;text-transform:uppercase;margin:0 0 8px;padding:0}',
    '#daonUpdOv .daon-upd-title{font-size:20px;line-height:1.3;font-weight:800;color:#f5dc95;letter-spacing:-.2px;margin:0 0 10px;padding:0}',
    '#daonUpdOv .daon-upd-body{font-size:13.5px;line-height:1.6;color:#cfd8ec;margin:0 0 14px;padding:0}',
    '#daonUpdOv .daon-upd-vers{display:flex;align-items:center;justify-content:center;gap:7px;margin:0 0 14px;padding:0;flex-wrap:wrap}',
    '#daonUpdOv .daon-upd-pill{border:1px solid rgba(214,178,74,.32);background:rgba(10,22,52,.7);border-radius:999px;margin:0;padding:6px 11px;font-size:11.5px;line-height:1.2;color:#b9c6e2;white-space:nowrap}',
    '#daonUpdOv .daon-upd-pill b{color:#f0d37f;font-weight:700;margin-left:4px}',
    '#daonUpdOv .daon-upd-arrow{color:#dcb85a;font-size:14px;font-weight:800;margin:0;padding:0}',
    '#daonUpdOv .daon-upd-note{display:block;text-align:left;font-size:13px;line-height:1.58;color:#e9e2cf;background:rgba(214,178,74,.09);border-left:3px solid #d6b24a;border-radius:10px;margin:0 0 18px;padding:11px 12px;word-break:keep-all;overflow-wrap:anywhere}',
    '#daonUpdOv .daon-upd-go{display:block;width:100%;height:50px;line-height:50px;margin:0;padding:0;border-radius:14px;text-decoration:none;font-size:16px;font-weight:800;color:#0a1734;background:linear-gradient(180deg,#f7dc8c 0%,#e2bd58 48%,#c79b2c 100%);box-shadow:0 8px 20px rgba(199,155,44,.35),0 1px 0 rgba(255,255,255,.55) inset;letter-spacing:-.1px;cursor:pointer}',
    '#daonUpdOv .daon-upd-go:focus,#daonUpdOv .daon-upd-go:focus-visible{outline:none}',
    '#daonUpdOv .daon-upd-go:active{transform:translateY(1px)}',
    '#daonUpdOv .daon-upd-later{display:block;width:100%;height:44px;line-height:44px;margin:9px 0 0;padding:0;border-radius:12px;border:0;background:transparent;color:#9fb0d2;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit}',
    '#daonUpdOv .daon-upd-later:focus-visible{outline:2px solid rgba(232,196,99,.65);outline-offset:2px}',
    '#daonUpdOv .daon-upd-later:active{color:#dfe7f7}',
    '@media (prefers-reduced-motion:reduce){#daonUpdOv,#daonUpdOv .daon-upd-card{transition:none}}'
  ].join('');

  var ARROW_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="#f3d98d" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V6"></path><path d="M6 12l6-6 6 6"></path></svg>';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function show(data) {
    var latest = String(data.latestVersion);
    if (document.getElementById('daonUpdOv')) return;
    if (isSnoozed(latest)) return;

    var lang = pickLang();
    var txt = TEXT[lang] || TEXT[CFG.fallbackLang] || TEXT.en;

    if (!document.getElementById('daonUpdStyle')) {
      var st = document.createElement('style');
      st.id = 'daonUpdStyle';
      st.textContent = CSS;
      (document.head || document.documentElement).appendChild(st);
    }

    var prevFocus = document.activeElement;
    var ov = el('div');
    ov.id = 'daonUpdOv';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'daonUpdTitle');
    ov.setAttribute('aria-describedby', 'daonUpdBody');
    if (data.minRecommendedVersion) ov.setAttribute('data-min-recommended', String(data.minRecommendedVersion));

    var card = el('div', 'daon-upd-card');
    var emblem = el('div', 'daon-upd-emblem');
    emblem.innerHTML = ARROW_SVG;
    card.appendChild(emblem);
    card.appendChild(el('div', 'daon-upd-badge', txt.badge));
    var h = el('h2', 'daon-upd-title', txt.title);
    h.id = 'daonUpdTitle';
    card.appendChild(h);
    var p = el('p', 'daon-upd-body', txt.body);
    p.id = 'daonUpdBody';
    card.appendChild(p);

    var vers = el('div', 'daon-upd-vers');
    var pillA = el('span', 'daon-upd-pill', txt.cur);
    pillA.appendChild(el('b', '', 'v' + cur));
    var arrow = el('span', 'daon-upd-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    var pillB = el('span', 'daon-upd-pill', txt.latest);
    pillB.appendChild(el('b', '', 'v' + latest));
    vers.appendChild(pillA); vers.appendChild(arrow); vers.appendChild(pillB);
    card.appendChild(vers);

    var noteText = pickNote(data.releaseNotes, lang);
    if (noteText) {
      var note = el('div', 'daon-upd-note', noteText);
      note.id = 'daonUpdNote';
      card.appendChild(note);
    }

    var storeUrl = String(data.storeUrl || '');
    var go = el(storeUrl ? 'a' : 'button', 'daon-upd-go', txt.go);
    go.id = 'daonUpdGo';
    if (storeUrl) {
      go.setAttribute('href', storeUrl);
      go.setAttribute('target', '_blank');
      go.setAttribute('rel', 'noopener noreferrer');
    } else {
      go.setAttribute('type', 'button');
    }
    card.appendChild(go);

    var later = el('button', 'daon-upd-later', txt.later);
    later.id = 'daonUpdLater';
    later.setAttribute('type', 'button');
    later.setAttribute('aria-label', txt.close);
    card.appendChild(later);

    ov.appendChild(card);
    (document.body || document.documentElement).appendChild(ov);

    var closed = false;
    function close(snoozeIt) {
      if (closed) return;
      closed = true;
      if (snoozeIt) setSnooze(latest);
      try {
        ov.classList.remove('daon-upd-in');
        setTimeout(function () { if (ov.parentNode) ov.parentNode.removeChild(ov); }, 240);
      } catch (e) {}
      document.removeEventListener('keydown', onKey, true);
      try { if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus(); } catch (e) {}
    }
    function onKey(ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); close(true); }
    }

    go.addEventListener('click', function () {
      /* 스토어로 이동한 뒤 돌아왔을 때 같은 날 또 뜨지 않게 */
      setSnooze(latest);
      close(false);
    });
    later.addEventListener('click', function () { close(true); });
    ov.addEventListener('click', function (ev) { if (ev.target === ov) close(true); });
    document.addEventListener('keydown', onKey, true);

    /* 페이드 인 */
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { ov.classList.add('daon-upd-in'); });
    });
    setTimeout(function () { try { go.focus({ preventScroll: true }); } catch (e) { try { go.focus(); } catch (e2) {} } }, 60);
  }

  /* version.json은 항상 네트워크에서 새로 읽는다(캐시 금지) */
  function load() {
    var url = './version.json?t=' + Date.now();
    var opts = { cache: 'no-store', credentials: 'same-origin' };
    var p;
    try {
      p = fetch(url, opts);
    } catch (e) { return; }
    if (!p || typeof p.then !== 'function') return;
    p.then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.latestVersion) return;
        if (cmpVer(cur, String(data.latestVersion)) >= 0) return;
        var wait = Math.max(0, 600 - (Date.now() - T0));
        setTimeout(function () { try { show(data); } catch (e) {} }, wait);
      })
      .catch(function () { /* 오프라인·실패 시 조용히 넘어감 */ });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', load, { once: true });
  } else {
    load();
  }
})();

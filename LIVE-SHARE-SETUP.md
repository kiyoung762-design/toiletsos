# 실시간 위치 공유 — 켜는 방법 (Firebase 설정)

> **설정 완료 (2026-12-14)**: Firebase 프로젝트 `giyeong-apps`(Spark 무료)로 이미 연결되어 있습니다.
> `live.js`의 `FIREBASE_CONFIG`가 채워져 있고, Realtime Database(asia-southeast1)·익명 로그인·`firebase-rules.json` 규칙도 게시되어 있습니다.
> 아래는 나중에 프로젝트를 다시 만들거나 값을 바꿀 때를 위한 설명입니다.

앱의 「📍 실시간 위치 공유」는 **Firebase Realtime Database + 익명 인증**(무료 Spark 요금제)으로 동작합니다.
코드는 이미 들어가 있고, **아래 설정값만 채우면** 버튼의 `준비 중` 표시가 사라지고 바로 켜집니다.

---

## 1. Firebase 프로젝트 만들기 (5분)

1. https://console.firebase.google.com → **프로젝트 추가** (예: `geupddong-live`)
   - Google Analytics는 꺼도 됩니다.
2. 왼쪽 **빌드 > Realtime Database > 데이터베이스 만들기**
   - 위치: `asia-southeast1`(서울 권장)
   - 보안 규칙: **잠금 모드**로 시작
3. 데이터베이스 **규칙** 탭에 이 저장소의 [`firebase-rules.json`](firebase-rules.json) 내용을 그대로 붙여 넣고 **게시**.
4. 왼쪽 **빌드 > Authentication > 시작하기**
   - **Sign-in method > 익명** → 사용 설정 → 저장
   - **Settings > 승인된 도메인**에 `kiyoung762-design.github.io` 추가 (이미 있으면 그대로)
5. **프로젝트 설정(⚙) > 내 앱 > 웹 앱 추가(`</>`)** → 앱 이름 아무거나 → 등록
   - 나오는 **SDK 설정 및 구성**의 `firebaseConfig` 값을 복사합니다.

## 2. 설정값 넣기 (파일 한 곳)

[`live.js`](live.js) 맨 위의 `FIREBASE_CONFIG` 에 복사한 값을 붙여 넣고 저장(push)합니다.

```js
const FIREBASE_CONFIG = {
  apiKey: 'AIza…',
  authDomain: 'geupddong-live.firebaseapp.com',
  databaseURL: 'https://geupddong-live-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'geupddong-live',
  storageBucket: 'geupddong-live.firebasestorage.app',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:xxxxxxxxxxxx'
};
```

- **꼭 필요한 값:** `apiKey`, `authDomain`, `databaseURL`, `projectId`, `appId` (5개)
- `storageBucket`, `messagingSenderId` 는 이 기능에서 쓰지 않지만 함께 넣어도 됩니다.
- `databaseURL` 은 **Realtime Database** 주소입니다(Firestore 주소 아님). `firebaseio.com` 또는 `…firebasedatabase.app` 형태.

## 3. 확인

1. 배포 후 앱을 새로 열고(캐시가 남아 있으면 한 번 새로고침) 오른쪽 지도 버튼 **📍** 또는 장소 상세의 **실시간 위치 공유**를 누릅니다.
2. 이름을 적고 **공유 시작** → 지도 화면과 함께 `카톡으로 보내기`·`링크 복사`가 나옵니다.
3. 링크(`…/toiletsos/?live=xxxxxxxxxxxx`)를 다른 폰에서 열면 이름만 적고 참여 → 서로의 위치가 5초 간격으로 갱신됩니다.

## 4. 동작·안전 범위

| 항목 | 내용 |
| --- | --- |
| 데이터 구조 | `live/{방번호}/meta`(만료·상태·방장 uid), `members/{uid}`(이름·위도·경도·갱신시각), `dest`(목적지 이름·좌표) |
| 위치 전송 | 공유를 켠 동안만 · 최소 5초 간격 · 10m 이상 이동 시 · 가만히 있어도 20초에 한 번 · 화면이 꺼지면 감시 중지(배터리) |
| 종료 | 방장 「공유 종료」 → 상태 `ended` 후 방 전체 삭제 / 참여자 「나가기」 → 자기 위치 삭제 / 창을 닫으면 서버가 자동 삭제(`onDisconnect`) |
| 만료 | 만든 뒤 **2시간** 자동 종료(규칙에서 최대 2시간으로 제한) |
| 접근 | 익명 인증 사용자만 · 방 번호는 무작위 12자(추측 불가) · 읽기는 방 번호를 아는 사람만 |
| 방장 권한 | 방장의 익명 uid(`meta/hostUid`)와 같은 사용자만 목적지·상태를 바꿀 수 있음(규칙에서 검사) |
| 남는 한계 | 익명 인증이라 방 번호를 아는 사람은 그 방을 읽을 수 있습니다(2시간 한정). 방장이 브라우저 데이터를 지우면 같은 방의 방장 권한을 잃지만, 링크는 만료됩니다. |

## 5. 비용

무료 Spark 요금제 한도(동시 접속 100, 저장 1GB) 안에서 소규모 공유는 충분합니다. 위치는 5초마다 갱신되며 방을 끄면 지워지므로 저장량이 쌓이지 않습니다.

# BoomCrash 온라인 대전 (계획 2/3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 메인 메뉴의 **vs 온라인(빠른 대전)**과 **vs 친구 → 초대코드로**를 실제로 동작하게 만든다. 두 사람이 각자 기기에서 1:1 턴제 대전을 끝까지 할 수 있고, 연결이 끊기면 재접속하거나 기권 처리된다.

**Architecture:** Firebase Realtime Database(Spark 무료 요금제, 서버 코드 없음) + 익명 인증. 방(room)마다 시드·선공을 저장하고, 턴마다 **턴 기록(TurnRecord)** 하나를 "한 번만 쓰기"로 남긴다. 쏜 사람의 기기가 `Match.computeShot`으로 결과를 계산해 기록하고, 두 기기 모두 같은 기록을 같은 순서로 `Match`에 적용한다(자기 기록도 리스너를 거쳐 적용 → 경로 하나). 방 정리·턴 넘김·기권은 남아 있는 사람의 기기가 처리한다.

**Tech Stack:** firebase 13 (modular SDK), firebase-tools 15 (에뮬레이터, Java 21 호환), @firebase/rules-unit-testing 6, 기존 Phaser 4 / Vitest / Playwright

**Spec:** `docs/superpowers/specs/2026-12-21-artillery-game-design.md` (5.5 vs 온라인 / vs 친구 → 초대코드로)

**선행:** 계획 1 완료 (`boomcrash-core-game` 브랜치). 이 계획은 그 위에서 이어서 작업한다.

## Global Constraints

- Firebase **Spark(무료)만**. Cloud Functions 등 서버 코드 없음.
- 개발·테스트는 **Firebase 에뮬레이터**(프로젝트 id `demo-boomcrash`)로 한다. 클라우드 세션 네트워크는 실제 Firebase 주소를 허용하지 않는다. 실서버 연결은 사용자가 Firebase 프로젝트를 만든 뒤 `.env.local` 설정만으로 바뀌어야 한다(코드 변경 없음).
- 설정값: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_DATABASE_URL`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_USE_EMULATOR`(`1`이면 에뮬레이터). `.env.local`은 커밋하지 않는다.
- 사용자에게 로그인 화면 없음(익명 인증). 닉네임·채팅 없음.
- 1:1만. 빠른 대전은 **먼저 온 순서대로** 짝지음, 실력 매칭 없음. 상대가 없으면 사용자가 **취소** 버튼으로 나간다(자동 AI 대안 없음).
- 초대코드: **5자리**, 문자 집합 `ABCDEFGHJKMNPQRSTUVWXYZ23456789`(0/O, 1/I/L 제외). 공유는 **일반 텍스트**(코드 + 안내 문구). 딥링크 없음.
- 턴 제한 **30초**(온라인은 앱이 백그라운드여도 멈추지 않음). 상대 연결이 끊겨도 그 사람의 턴 시간은 흐른다. 끊긴 지 **120초** 지나면 남은 사람 승리(기권).
- 온라인 결과 화면 "다시하기"는 같은 방 재대결 없이 **로비(새 대전)**로 간다.
- 치트 방지는 범위 밖(사용자 결정). 단, 보안 규칙으로 **방 참가자만** 그 방에 쓸 수 있고, 턴 기록은 **한 번만** 쓸 수 있다.
- vs 컴퓨터, 같은 폰 대전은 계속 **오프라인**에서 동작해야 한다(Firebase를 import만 해도 네트워크 호출이 생기지 않게, 온라인 모드 진입 시 지연 로딩).
- 수치는 `src/config/balance.ts`의 `ONLINE` 객체에 둔다.
- **진행 묶음과 검수(제안)**: A묶음 = Task 1~3(서버·규칙·동기화 로직), B묶음 = Task 4~6(화면·대전·E2E). 묶음마다 AI 검토 1회 → 사용자 검수 1회.
- **커밋**: Task마다 커밋. push는 사용자가 요청할 때만.

## Review Focus

1. **두 기기가 동시에 같은 턴을 기록**(내가 29.9초에 발사, 상대 기기가 시간 초과로 넘김 기록) → 먼저 쓴 것 하나만 남고 두 기기가 같은 상태가 된다 → Task 3 `second write to the same turn is rejected`, Task 2 `replaying the same records gives identical state`.
2. **빠른 대전에서 세 명이 거의 동시에 들어옴** → 두 명만 한 방에, 세 번째는 계속 대기 → Task 3 `three quick-matchers make exactly one pair`.
3. **앱을 닫았다 다시 열기 / 새로고침** → 같은 방에 같은 자리로 돌아오고 지형·체력이 같다 → Task 2 replay 테스트, Task 6 `reload resumes the same match`.
4. **상대가 앱을 꺼버림** → 상대 턴은 30초 후 넘어가고, 120초 후 기권 승리 → Task 6 `opponent disconnect leads to forfeit win`.
5. **없는 코드 / 이미 꽉 찬 방 코드 입력** → 화면에 안내만 나오고 멈추지 않는다 → Task 3 `joinByCode reports not-found and full`, Task 4 화면 처리.

---

## 파일 구조

```
firebase.json, .firebaserc, database.rules.json, .env.example
src/online/firebase.ts      Firebase 초기화(지연 로딩), 에뮬레이터 연결, 익명 로그인
src/online/protocol.ts      순수 로직: 타입, 턴 기록 만들기/적용, 기록 재생(replay), 초대코드 생성
src/online/rooms.ts         Firebase 읽기/쓰기: 방 만들기, 코드 참가, 빠른 매칭, 턴 기록, 접속 상태, 기권
src/online/session.ts       현재 참가 중인 방 저장/복원 (localStorage)
src/scenes/LobbyScene.ts    빠른 대전 대기 / 방 만들기(코드 표시·공유) / 코드 입력
src/scenes/BattleScene.ts   (수정) online 모드
src/scenes/TitleScene.ts    (수정) 온라인·초대코드 연결, [대전 이어하기]
src/scenes/ResultScene.ts   (수정) 온라인 결과 문구, 다시하기 → 로비
tests/logic/protocol.test.ts
tests/online/*.test.ts      에뮬레이터 필요 (npm run test:online)
tests/e2e/online.spec.ts    에뮬레이터 + 브라우저 2개
```

---

### Task 1: Firebase 설정과 에뮬레이터 연결

**Files:**
- Create: `firebase.json`, `.firebaserc`, `database.rules.json`(임시: 로그인한 사용자 읽기/쓰기 허용 — Task 3에서 교체), `.env.example`, `src/online/firebase.ts`, `tests/online/connect.test.ts`, `vitest.online.config.ts`
- Modify: `package.json`, `.gitignore`(`.env.local`, `*.log`), `src/config/balance.ts`

**Interfaces:**
- Produces (`src/config/balance.ts`): `export const ONLINE = { TURN_GRACE_SEC: 5, FORFEIT_SEC: 120, CODE_LENGTH: 5, CODE_ALPHABET: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', LOBBY_STALE_SEC: 60 }`
- Produces (`src/online/firebase.ts`):
  ```ts
  export interface Online { db: import('firebase/database').Database; uid: string }
  export function connectOnline(): Promise<Online>; // 첫 호출 때 firebase 모듈을 동적 import → initializeApp → (VITE_USE_EMULATOR==='1'이면 connectDatabaseEmulator 127.0.0.1:9000, connectAuthEmulator http://127.0.0.1:9099) → signInAnonymously. 이후 같은 Promise 재사용
  ```
  에뮬레이터 모드 기본값: projectId `demo-boomcrash`, databaseURL `http://127.0.0.1:9000?ns=demo-boomcrash`, apiKey `demo-key`.
- `firebase.json`: `{"database":{"rules":"database.rules.json"},"emulators":{"database":{"port":9000,"host":"127.0.0.1"},"auth":{"port":9099,"host":"127.0.0.1"},"ui":{"enabled":false}}}`
- `.firebaserc`: `{"projects":{"default":"demo-boomcrash"}}`
- scripts: `"emulators": "firebase emulators:start --only database,auth"`, `"test:online": "firebase emulators:exec --only database,auth \"vitest run --config vitest.online.config.ts\""`
- `vitest.online.config.ts`: include `tests/online/**/*.test.ts`, `testTimeout: 20000`, env `VITE_USE_EMULATOR=1`, `fileParallelism: false`.
- 설치: `npm i firebase@^13`, `npm i -D firebase-tools@15 @firebase/rules-unit-testing@^6`

- [ ] **Step 1: 실패하는 테스트** (`tests/online/connect.test.ts`)
  ```ts
  test('anonymous sign-in and a round-trip write/read on the emulator', async () => {
    const { db, uid } = await connectOnline();
    expect(uid).toMatch(/.+/);
    await set(ref(db, `smoke/${uid}`), { ok: 1 });
    expect((await get(ref(db, `smoke/${uid}`))).val()).toEqual({ ok: 1 });
  });
  test('connectOnline returns the same session when called twice', async () => {
    expect((await connectOnline()).uid).toBe((await connectOnline()).uid);
  });
  ```
- [ ] **Step 2: 실패 확인** — `npm run test:online` → FAIL (모듈 없음)
- [ ] **Step 3: 구현** (위 파일들)
- [ ] **Step 4: 통과 확인** — `npm run test:online` → PASS. `npm test`, `npm run build` 통과. `npm run build` 결과물의 첫 화면 번들에 firebase가 포함되지 않음(동적 import 청크로 분리)을 `dist/assets` 파일 목록으로 확인.
- [ ] **Step 5: Commit** — `"Add Firebase emulator setup and lazy online connection"`

---

### Task 2: 온라인 동기화 규칙 (순수 로직)

**Files:**
- Create: `src/online/protocol.ts`
- Modify: `src/logic/match.ts` (필요 시 `placeTank` 추가)
- Test: `tests/logic/protocol.test.ts` (에뮬레이터 불필요, `npm test`에 포함)

**Interfaces:**
- Consumes: `Match`, `ShotResult`, `MatchSetup`, `Rng`, `ONLINE`
- Produces:
  ```ts
  export type RoomStatus = 'waiting' | 'playing' | 'over';
  export interface TankPos { x: number; y: number; fuel: number }
  export type TurnRecord =
    | { kind: 'shot'; n: number; by: PlayerIndex; pos: TankPos; input: ShotInput; result: Omit<ShotResult, 'path'> }
    | { kind: 'skip'; n: number; by: PlayerIndex; pos: TankPos };
  export interface RoomDoc {
    status: RoomStatus; createdAt: number; code: string | null;
    setup: MatchSetup; players: { 0: string; 1: string | null };
    winner: Winner; forfeitBy: PlayerIndex | null;
  }
  export function makeSetup(rng: Rng): MatchSetup;                 // seed = rng.int(0, 2**31-1), style·firstPlayer도 rng
  export function makeCode(rng: Rng): string;                      // ONLINE.CODE_LENGTH 자, ONLINE.CODE_ALPHABET 에서
  export function shotRecord(m: Match, result: ShotResult): TurnRecord;  // n = m.turnNumber, by = m.current, pos = 현재 탱크 위치(이동 후), result에서 path 제거
  export function skipRecord(m: Match): TurnRecord;
  export function applyRecord(m: Match, r: TurnRecord): void;      // r.n !== m.turnNumber 또는 r.by !== m.current 면 Error('out of order'). pos를 현재 탱크에 반영(Match.placeTank) 후 shot이면 applyShot({...r.result, path: []}), skip이면 skipTurn()
  export function replay(setup: MatchSetup, records: TurnRecord[]): Match; // n 순서로 applyRecord
  ```
- Match에 추가: `placeTank(pos: TankPos): void` — 현재 플레이어 탱크의 x, y, fuel을 그대로 설정(검증 없음, 온라인 기록 적용 전용).

- [ ] **Step 1: 실패하는 테스트**
  ```ts
  test('makeCode uses only the safe alphabet and length', () => { /* 200회: 길이 5, 모든 글자가 ONLINE.CODE_ALPHABET 안, 0 O 1 I L 없음 */ });
  test('replaying the same records gives identical state', () => {
    // live Match에서: move → computeShot → shotRecord → applyShot, skipRecord → skipTurn 을 섞어 6턴 진행하며 기록 수집
    // replay(setup, records)의 tanks, terrain.mask, current, turnNumber, wind, winner 가 live와 같음
  });
  test('records survive JSON round-trip', () => { /* JSON.parse(JSON.stringify(records))로 replay 해도 같은 상태 (Firebase 저장 형식) */ });
  test('applyRecord rejects out-of-order records', () => { /* n이 다르면, by가 다르면 throw 'out of order' */ });
  test('opponent move is applied from pos before the shot', () => { /* 이동 후 쏜 기록을 다른 Match에 적용 → 그 탱크 x가 이동한 위치 기준 tanksAfter와 같음 */ });
  test('skip record keeps moved position', () => { /* 이동만 하고 시간 초과 → skipRecord 적용한 Match의 탱크 x가 이동 후 위치 */ });
  ```
  주의: Firebase는 빈 배열·`null` 필드를 저장하지 않는다. `carves: []`, `impact: null`이 JSON 왕복 후 없어져도 `applyRecord`가 동작하도록 기본값을 채운다(테스트: Firebase 형식 흉내로 빈 배열/null 키를 지운 기록으로 replay).
- [ ] **Step 2: 실패 확인** — `npx vitest run tests/logic/protocol.test.ts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** → PASS, `npm test` 전체 PASS
- [ ] **Step 5: Commit** — `"Add online turn records and deterministic replay"`

---

### Task 3: 방·매칭·턴 기록 서버 처리와 보안 규칙

**Files:**
- Create: `src/online/rooms.ts`, `tests/online/rooms.test.ts`, `tests/online/rules.test.ts`
- Modify: `database.rules.json`

**Interfaces:**
- Consumes: `connectOnline`, `protocol.ts` 타입·함수, `ONLINE`
- Produces (`src/online/rooms.ts`, 모두 `Online`을 첫 인자로 받는다):
  ```ts
  export function createRoom(o: Online, withCode: boolean): Promise<{ roomId: string; code: string | null }>;
  export function joinByCode(o: Online, code: string): Promise<{ roomId: string } | { error: 'not-found' | 'full' }>;
  export function quickMatch(o: Online): { result: Promise<{ roomId: string; me: PlayerIndex }>; cancel(): Promise<void> };
  export function watchRoom(o: Online, roomId: string, h: {
    onRoom(r: RoomDoc): void; onTurn(rec: TurnRecord): void; onPresence(p: { 0: boolean; 1: boolean }): void;
  }): () => void;                                   // 구독 해제 함수 반환
  export function submitTurn(o: Online, roomId: string, rec: TurnRecord): Promise<boolean>; // 같은 n이 이미 있으면 false
  export function startPresence(o: Online, roomId: string, me: PlayerIndex): () => void;   // online true, onDisconnect → { online:false, lastSeen: serverTimestamp }
  export function declareWinner(o: Online, roomId: string, winner: Winner, forfeitBy: PlayerIndex | null): Promise<boolean>; // 처음 것만 남음(meta/result), status 'over'
  export function serverNow(o: Online): Promise<number>; // 서버 시계 기준 ms
  export function removeRoom(o: Online, roomId: string, code: string | null): Promise<void>; // 방장만 (규칙: players/0 == auth.uid)
  export function lastSeen(o: Online, roomId: string, who: PlayerIndex): Promise<number | null>;
  ```
- DB 경로:
  - `rooms/{roomId}`: `RoomDoc` 필드 + `turns/{n}: TurnRecord` + `presence/{0|1}: { online, lastSeen }`
  - `codes/{code}: { roomId, createdAt }`
  - `lobby/waiting: { uid, roomId, at }` (빠른 대전 대기 한 자리)
- 규칙:
  - 방 만들기: `createRoom`은 `makeSetup`, `players {0: uid, 1: null}`, `status 'waiting'`. withCode면 `makeCode`로 `codes/{code}`를 트랜잭션으로 선점(이미 있고 `createdAt`이 24시간 이내면 다른 코드로 재시도, 최대 5회. 오래된 것은 덮어씀 = 방치된 코드 정리).
  - 참가: `rooms/{id}/players/1`을 트랜잭션으로 `null → 내 uid`. 성공 시 `status 'playing'`. 이미 다른 uid면 `'full'`. (내가 방장이거나 이미 1번이면 그대로 성공 — 재접속)
  - 빠른 매칭: `lobby/waiting` 트랜잭션.
    - 비어 있거나, `at`이 `LOBBY_STALE_SEC`보다 오래됐거나, 내 것 → 새 방을 만들고(방장) 자리를 차지한다. `onDisconnect().remove()` 등록. `players/1`이 채워지면 result 반환(me 0).
    - 남의 것이면 → 자리를 비우고 그 방에 `players/1`로 참가(me 1). 참가가 실패하면(full) 처음부터 다시.
    - `cancel()`: 아직 내 자리면 비우고 방을 지운다.
  - `submitTurn`: `rooms/{id}/turns/{n}` 트랜잭션, 이미 있으면 중단(false).
- 보안 규칙(`database.rules.json`):
  - 모든 읽기/쓰기는 `auth != null`.
  - `rooms/$id`: 읽기 = 참가자 또는 `status == 'waiting'`. 새로 만들기 = `players/0 == auth.uid`. `players/1` = 비어 있을 때 `auth.uid`로만 쓰기. `turns/$n` = 참가자만, `!data.exists()`일 때만. `presence/$i` = `players/$i == auth.uid`. `status`/`winner`/`forfeitBy` = 참가자만.
  - `codes/$code`: 쓰기 = 없거나 `createdAt`이 24시간(`now - 86400000`) 이전. 읽기 = 로그인 사용자.
  - `lobby/waiting`: 로그인 사용자 읽기/쓰기(구조 검증: `uid == auth.uid` 이거나 삭제).

- [ ] **Step 1: 실패하는 테스트** (`tests/online/rooms.test.ts` — 사용자 여러 명은 `initializeApp(config, 'user-N')`로 별도 앱 인스턴스를 만들어 각각 익명 로그인하는 테스트 헬퍼 `makeUser(n)` 사용)
  ```ts
  test('create with code and join by code', async () => { /* A createRoom(true) → B joinByCode(code) → roomId 같음, room.status 'playing', players[1] === B.uid */ });
  test('joinByCode reports not-found and full', async () => { /* 없는 코드 → not-found, 3번째 사용자 → full */ });
  test('quick match pairs two users into one room', async () => { /* A,B quickMatch → 같은 roomId, me 0/1 */ });
  test('three quick-matchers make exactly one pair', async () => { /* A,B,C 동시에 → 두 명만 같은 방, 남은 한 명은 대기 중(cancel 후 정리) */ });
  test('cancel removes the waiting slot', async () => { /* A quickMatch → cancel → lobby/waiting 없음 */ });
  test('second write to the same turn is rejected', async () => { /* submitTurn 같은 n 두 번 → true, false. 저장된 건 첫 번째 */ });
  test('watchRoom delivers turns in order', async () => { /* n 1,2,3 기록 → onTurn 순서대로 */ });
  test('presence goes offline when a user disconnects', async () => { /* B의 앱 goOffline → A가 onPresence에서 1:false 받음 */ });
  ```
  (`tests/online/rules.test.ts` — `@firebase/rules-unit-testing` `initializeTestEnvironment({ projectId: 'demo-boomcrash', database: { rules: readFileSync('database.rules.json','utf8'), host:'127.0.0.1', port:9000 } })`)
  ```ts
  test('outsider cannot write turns or presence of a room', ...);     // assertFails
  test('outsider cannot take an occupied player slot', ...);         // assertFails
  test('a turn cannot be overwritten', ...);                         // assertFails
  test('unauthenticated users cannot read rooms', ...);              // assertFails
  test('members can write turns and their own presence', ...);       // assertSucceeds
  ```
- [ ] **Step 2: 실패 확인** — `npm run test:online` → FAIL
- [ ] **Step 3: `rooms.ts`, 규칙 구현**
- [ ] **Step 4: 통과 확인** — `npm run test:online` → PASS, `npm test` PASS
- [ ] **Step 5: Commit** — `"Add rooms, matchmaking, turn writes and security rules"`

---

### Task 4: 로비 화면 (빠른 대전 대기, 방 만들기·코드 입력)

**Files:**
- Create: `src/scenes/LobbyScene.ts`, `src/online/session.ts`
- Modify: `src/main.ts`(Phaser `dom: { createContainer: true }`, LobbyScene 등록), `src/scenes/TitleScene.ts`, `src/scenes/layout.ts`, `src/testHooks.ts`

**Interfaces:**
- Produces:
  - `LobbyScene` key `'Lobby'`, `init({ kind: 'quick' | 'invite' })`
    - quick: "상대 찾는 중..." + 경과 시간(초) + [취소] → 매칭되면 `Battle`로 `{ mode: { kind: 'online', roomId, me } }`. 취소 → Title. 연결 실패 → "인터넷 연결을 확인해 주세요" + [돌아가기].
    - invite: [방 만들기] [코드 입력] 두 버튼.
      - 방 만들기 → 코드 크게 표시 + [공유하기](`navigator.share({ text })` 지원 시, 아니면 클립보드 복사 후 "복사했어요" 토스트) + "친구를 기다리는 중..." + [취소](방·코드 삭제 후 Title). 친구가 들어오면 Battle(me 0).
      - 코드 입력 → DOM `<input maxlength=5>`(대문자 변환, 허용 문자 외 제거) + [입장]. not-found → "코드를 찾을 수 없어요", full → "이미 시작된 방이에요". 성공 → Battle(me 1).
    - 공유 문구: `BoomCrash 같이 하자! 초대코드: ${code}`
  - `BattleMode`에 `{ kind: 'online'; roomId: string; me: PlayerIndex }` 추가 (Battle 처리는 Task 5)
  - `session.ts`: `saveSession({ roomId, me })`, `loadSession(): { roomId; me } | null`, `clearSession()` — key `boomcrash.session`, localStorage 실패 시 무시
  - Title: [vs 온라인] → Lobby quick. [vs 친구] → [초대코드로] → Lobby invite. `loadSession()`이 있고 그 방 status가 'playing'이거나 `players[1]`이 차 있고 결과가 없으면 메뉴 위에 [대전 이어하기] 버튼(`MENU.resume {x:640,y:250}`) 표시 → Battle online. 아니면 clearSession.
  - layout 추가: `MENU.lobbyCancel {x:640,y:560}`, `MENU.createRoom {x:540,y:400}`, `MENU.enterCode {x:740,y:400}`, `MENU.share {x:640,y:470}`, `MENU.join {x:640,y:470}`, `MENU.resume {x:640,y:250}`
  - testHooks: `lobbyState(): { phase: string; code: string | null } | null`
- [ ] **Step 1: 구현**
- [ ] **Step 2: 확인** — 에뮬레이터를 켠 상태(`npm run emulators` + `.env.local`에 `VITE_USE_EMULATOR=1`)에서 브라우저 2개로: 빠른 대전 둘 다 누르면 두 화면 모두 Battle로 이동(Battle은 Task 5 전까지 로컬처럼 보여도 됨), 방 만들기 → 코드 표시 → 다른 창에서 코드 입력 → 둘 다 Battle, 없는 코드 안내, 취소 동작. 오프라인 모드(vs 컴퓨터)는 네트워크 요청이 0건인지 브라우저 요청 목록으로 확인.
- [ ] **Step 3: Commit** — `"Add online lobby: quick match, create room, join by code"`

---

### Task 5: 온라인 대전 진행

**Files:**
- Create: `src/online/onlineBattle.ts`
- Modify: `src/scenes/BattleScene.ts`, `src/scenes/ResultScene.ts`, `src/render/hud.ts`(상태 문구 한 줄), `src/testHooks.ts`

**Interfaces:**
- Produces:
  ```ts
  /** Battle 씬과 Firebase 사이의 연결. 씬은 이 객체만 알고 Firebase는 모른다. */
  export class OnlineBattle {
    static start(roomId: string, me: PlayerIndex, h: {
      onReady(room: RoomDoc, records: TurnRecord[]): void;  // 처음 한 번: 지금까지의 기록 (재접속이면 여러 개)
      onTurn(rec: TurnRecord): void;                        // 이후 새 기록
      onOpponentOnline(online: boolean): void;
      onOver(winner: Winner, forfeitBy: PlayerIndex | null): void;
      onError(msg: string): void;
    }): Promise<OnlineBattle>;
    submit(rec: TurnRecord): Promise<boolean>;
    declareWinner(winner: Winner, forfeitBy: PlayerIndex | null): Promise<void>;
    opponentOfflineSince(): number | null;                  // ms (서버 lastSeen 기준), 온라인이면 null
    leave(): void;                                          // 구독·presence 해제
  }
  ```
- BattleScene online 모드 규칙:
  - 시작: 로딩 문구 → `onReady`에서 `replay(room.setup, records)`로 `Match` 생성 → 화면 구성. `saveSession`.
  - 내 차례(`match.current === me`)만 입력 가능. 발사 → `computeShot` → `shotRecord` → `submit`(false면 무시: 상대 기록이 먼저 들어온 것) → **화면 적용은 `onTurn`으로 들어왔을 때만**.
  - `onTurn`: 기록을 대기열에 넣고 하나씩 처리. 상대 기록이면 먼저 상대 탱크를 `pos`로 이동 애니메이션(0.4초), shot이면 로컬 `simulateShot`으로 경로를 다시 계산해 비행 애니메이션, 착탄 시 `applyRecord`. skip이면 `applyRecord`. 처리할 기록이 2개 이상 쌓여 있으면(재접속·백그라운드 복귀) 애니메이션 없이 바로 적용.
  - 타이머: 온라인은 `visibilitychange`로 멈추지 않는다. 내 차례 0초 → `skipRecord` submit. 상대 차례 0초 + `TURN_GRACE_SEC` → 내가 `skipRecord`(상대 위치 그대로) submit.
  - 상대 연결 끊김: HUD 위에 "상대 연결 끊김 — 1:45 후 기권 처리" 표시(1초마다 갱신). `opponentOfflineSince`가 `FORFEIT_SEC` 이상이면 `declareWinner(me, opponent)`.
    - (A묶음 검토 반영) 시간 비교는 모두 `serverNow(o)`(서버 시계) 기준. 상대가 **한 번도 접속 표시를 남기지 않았으면**(`lastSeen` 없음) 방의 `createdAt`부터 끊긴 것으로 센다.
    - 첫 접속 상태 이벤트는 둘 다 false로 올 수 있으므로, 상대가 한 번 online이 된 뒤에만 "끊김" 안내를 띄운다(단, 위 기권 계산은 그대로).
  - (A묶음 검토 반영) 결과는 `declareWinner`가 처음 기록한 것 하나만 남는다(`meta/result`). Result 화면은 **서버의 결과(`onRoom`의 winner)**를 최종으로 따르고, 로컬에서 먼저 승부가 났으면 서버 결과가 올 때까지 잠깐 기다린다(최대 3초, 그 뒤 로컬 결과로 진행).
  - 승부 결정: `applyRecord` 후 `match.winner`가 생기면 **방장(me 0)**이 `declareWinner` 기록(둘 다 써도 같은 값이라 무해). Result 이동은 `onOver` 또는 로컬 winner 중 먼저 오는 것.
  - [나가기] 버튼(왼쪽 위 작은 버튼, 모든 모드 공통): 로컬 모드는 확인 후 Title. 온라인은 "나가면 기권패가 됩니다" 확인 후 `declareWinner(opponent, me)` → Title.
  - 씬 종료 시 `leave()`, 결과 화면 진입 시 `clearSession`.
  - 방 정리: 승부가 나면 방장(me 0)이 5초 뒤 `codes/{code}`와 `rooms/{roomId}`를 삭제한다(상대가 결과를 받을 시간). 방장이 먼저 떠나 남은 방은 정리되지 않고 남는다(데이터가 작아 무료 한도 영향 없음, 코드는 24시간 뒤 재사용).
  - 이름 표시: ['나', '상대'] (me 기준 자리).
- ResultScene online: "승리!" / "패배" / "무승부", 기권이면 아래에 "(상대 기권)" 또는 "(기권패)". [다시하기] → Lobby(빠른 대전이었으면 quick, 초대코드였으면 invite). BattleMode online에 `from: 'quick' | 'invite'` 필드 추가.
- testHooks: `state()`에 `me`, `opponentOnline` 추가. 개발 전용 URL 파라미터 `?forfeitSec=N`, `?turnSec=N`으로 `ONLINE.FORFEIT_SEC`, 턴 시간을 줄일 수 있게(E2E용, PROD 빌드에서는 무시).

- [ ] **Step 1: 구현**
- [ ] **Step 2: 확인** — 에뮬레이터 + 브라우저 2개로 한 판: 번갈아 발사, 이동한 위치가 상대 화면에 반영, 체력·지형 동일, 30초 넘김, 한쪽 창 닫기 → 상대 화면에 끊김 안내 → (짧게 설정한) 기권 승리, 새로고침 → 같은 판 이어하기.
- [ ] **Step 3: `npm test`, `npm run test:online`, `npm run e2e`(기존 8개), `npm run build` 통과 확인**
- [ ] **Step 4: Commit** — `"Play online matches over Firebase with turn sync, timeouts and forfeit"`

---

### Task 6: 온라인 E2E (브라우저 2개 + 에뮬레이터)

**Files:**
- Create: `tests/e2e/online.spec.ts`, `playwright.online.config.ts`
- Modify: `package.json` (`"e2e:online": "firebase emulators:exec --only database,auth \"playwright test --config playwright.online.config.ts --trace off\""`)

**Interfaces:**
- `playwright.online.config.ts`: testDir `tests/e2e`, testMatch `online.spec.ts`, webServer `VITE_USE_EMULATOR=1 npm run dev -- --port 5174`, baseURL 5174, workers 1.
- 기존 `playwright.config.ts`는 `testIgnore: 'online.spec.ts'`.

- [ ] **Step 1: 테스트 작성**
  ```ts
  test('quick match: two players exchange shots and see the same state', async ({ browser }) => {
    // 컨텍스트 2개, 둘 다 Title → vs 온라인 → Battle 진입 대기
    // 선공 쪽에서 __BOOM__.fire(...) → 두 화면 turnNumber 2, hp 동일, 다시 반대쪽 fire → turnNumber 3, hp 동일
  });
  test('invite code: create, share code, join', async ({ browser }) => { /* A 방 만들기 → lobbyState().code → B 코드 입력·입장 → 둘 다 Battle */ });
  test('unknown code shows a message and stays in the lobby', async ({ page }) => { /* 'ZZZZZ' 입력 → scene 'Lobby' 유지 */ });
  test('reload resumes the same match', async ({ browser }) => { /* 한 턴 진행 후 B 새로고침 → Title [대전 이어하기] → state 동일(turnNumber, hp) */ });
  test('opponent disconnect leads to forfeit win', async ({ browser }) => { /* ?forfeitSec=5&turnSec=5 로 시작, B 컨텍스트 close → A가 Result('승리!') 도달 */ });
  test('turn timeout passes the turn on both screens', async ({ browser }) => { /* ?turnSec=3, 아무도 안 쏨 → 두 화면 turnNumber 2 */ });
  ```
- [ ] **Step 2: 실행** — `npm run e2e:online` → 6 passed. `npm run e2e` → 기존 8 passed.
- [ ] **Step 3: Commit** — `"Add two-browser online e2e tests on the emulator"`

---

## 계획 2 완료 기준

- `npm test`, `npm run test:online`, `npm run e2e`, `npm run e2e:online`, `npm run build` 모두 통과.
- 에뮬레이터에서 브라우저 2개로 빠른 대전·초대코드 대전을 끝까지 할 수 있음.
- 사용자가 Firebase 프로젝트를 만들고 `.env.local`만 채우면 실서버로 동작(사용자 PC에서 확인, 이 세션에서는 실서버 접속 불가).

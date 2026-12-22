# BoomCrash

턴제 포격 게임 (2D, 1:1). 웹 기술(Phaser)로 만들고 Capacitor로 안드로이드 앱으로 감쌉니다.

- 모드: vs 컴퓨터(쉬움/보통/어려움) · vs 온라인(빠른 대전) · vs 친구(같은 폰 / 초대코드)
- 조작: 내 탱크 근처(흰 원)를 끌어 각도 → 오른쪽 아래 **[발사]**를 누르고 있다가 떼면 발사(누르는 시간 = 힘), 버튼 밖으로 밀고 떼면 취소
- 맵은 화면보다 넓습니다. 그 밖의 곳을 좌우로 끌면 맵을 둘러볼 수 있습니다
- 설계: `docs/superpowers/specs/2026-12-21-artillery-game-design.md`

## 준비물

| 용도 | 필요한 것 |
|---|---|
| 게임 실행·테스트 | Node.js 22 이상 |
| 온라인 기능 테스트 (Firebase 에뮬레이터) | Java 21 이상 |
| 안드로이드 앱(APK) 만들기 | Android Studio (또는 Android SDK + Java 21) |

## 처음 받았을 때

```bash
npm install
```

## 브라우저에서 실행

```bash
npm run dev
```

브라우저에서 `http://localhost:5173` 을 엽니다. 크롬 개발자 도구의 기기 모드(가로)로 보면 폰과 비슷하게 볼 수 있습니다.

## 테스트

| 명령 | 내용 |
|---|---|
| `npm test` | 게임 규칙·AI·온라인 동기화 규칙 단위 테스트 |
| `npm run e2e` | 브라우저 자동 테스트 (vs 컴퓨터, 같은 폰, 메뉴) |
| `npm run test:online` | Firebase 에뮬레이터 연동 테스트 (방, 매칭, 보안 규칙) |
| `npm run e2e:online` | 브라우저 2개로 하는 온라인 대전 테스트 |
| `npm run build` | 타입 검사 + 배포용 빌드 (`dist/`) |

`e2e` 와 `e2e:online` 은 개발 서버를 각자 띄우므로 **동시에 돌리지 말고 하나씩** 실행합니다.
처음 한 번은 Playwright 브라우저 설치가 필요할 수 있습니다: `npx playwright install chromium`

## 안드로이드 APK 만들기

```bash
npm run build
```

```bash
npx cap sync android
```

그다음 둘 중 하나:
- **Android Studio**: `npx cap open android` → 메뉴 **Build → Build App Bundle(s) / APK(s) → Build APK(s)**
- **터미널**: `cd android && ./gradlew assembleDebug` → `android/app/build/outputs/apk/debug/app-debug.apk`

만들어진 APK는 테스트용(디버그 서명)입니다. 플레이스토어용 파일은 따로 서명해서 만들어야 합니다.

## 온라인 대전 (Firebase)

- 개발·테스트는 Firebase **에뮬레이터**로 합니다: `npm run emulators` 를 켜고, `.env.local` 에 `VITE_USE_EMULATOR=1`
- 실제 서버를 쓰려면 Firebase 프로젝트를 만들고 `.env.example` 을 `.env.local` 로 복사해 값을 채웁니다.
  `.env.local` 은 커밋하지 않습니다.
- 설정이 없는 빌드(지금 APK)에서는 온라인 메뉴가 "온라인 대전은 아직 준비 중이에요"로 표시됩니다.
- 보안 규칙: `database.rules.json`

## 자주 바꾸는 곳

| 바꾸고 싶은 것 | 파일 |
|---|---|
| 게임 수치 (데미지, 바람, 연료, 게이지 속도, AI 난이도 등) | `src/config/balance.ts` |
| 색상·그래픽 | `src/config/assets.ts` |
| 버튼 위치·크기 | `src/scenes/layout.ts` |
| 임시 앱 아이콘·시작 화면 | `scripts/make_icons.py` 실행 (`python3 scripts/make_icons.py`) |

## 폴더 구조

```
src/logic/     게임 규칙 (지형, 궤적, 한 판 진행, AI) — Phaser 없이 테스트 가능
src/scenes/    화면 (메인, 로비, 대전, 결과)
src/render/    그리기 (지형, 탱크, HUD, 버튼)
src/online/    온라인 (Firebase 연결, 방·매칭, 턴 기록 동기화)
src/platform/  앱 전용 (뒤로가기 버튼, 진동)
android/       Capacitor 안드로이드 프로젝트
tests/         logic(단위) · online(에뮬레이터) · e2e(브라우저)
```

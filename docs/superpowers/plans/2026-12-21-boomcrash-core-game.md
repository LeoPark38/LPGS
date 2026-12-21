# BoomCrash 게임 본체 (계획 1/3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 브라우저에서 플레이 가능한 BoomCrash 게임 본체를 만든다. 메인 메뉴, vs 컴퓨터(쉬움/보통), vs 친구 → 같은 폰으로 모드가 동작한다. 온라인 모드는 계획 2, 안드로이드 앱은 계획 3에서 다룬다.

**Architecture:** 게임 규칙(`src/logic/`)은 Phaser에 의존하지 않는 순수 TypeScript로 작성하고 Vitest로 단위 테스트한다. 화면(`src/scenes/`, `src/render/`)은 logic 상태를 그리기만 한다. 수치는 `src/config/balance.ts`, 색·그래픽 키는 `src/config/assets.ts` 한 곳에 모은다. 턴의 행동 주체(사람/AI, 나중에 온라인)는 BattleScene에서 모드별로 갈아끼운다.

**Tech Stack:** TypeScript 5, Vite, Phaser 4, Vitest, Playwright(@playwright/test 1.63.0)

**Spec:** `docs/superpowers/specs/2026-12-21-artillery-game-design.md`

## Global Constraints

- 화면: 가로 고정, 기준 해상도 **1280×720**, `Phaser.Scale.FIT` + `CENTER_BOTH`(비율 유지, 남는 부분 여백).
- UI 문구는 **한국어**. 게임 이름 **BoomCrash**.
- 포트리스의 이름·캐릭터·그림·효과음·맵을 쓰지 않는다. 임시 그래픽은 도형(동그란 몸통 + 포신 탱크, 단색 그라데이션 언덕, 단순 하늘)으로 코드에서 그린다. 이미지 파일 없음.
- `src/logic/**`는 `phaser`를 import하지 않는다.
- 모든 무작위는 시드 기반 RNG(`src/logic/rng.ts`)를 거친다. `Math.random()`은 `src/logic`에서 금지(시드 생성 한 곳만 예외: BattleScene에서 새 시드 만들 때).
- 모든 게임 수치는 `src/config/balance.ts`에만 둔다.
- 1:1만. 턴 **30초**. 체력 **100**. 포탄 3종: 기본탄(무제한), 폭발탄, 굴착탄(판당 제한 횟수).
- vs 컴퓨터, 같은 폰 대결은 **오프라인**에서 동작해야 한다(외부 네트워크 호출 금지).
- 안드로이드 전용 API 사용 금지(iOS 대비).
- Phaser는 설계 문서 작성 당시 "Phaser 3"으로 적었으나, 확인 결과 최신 안정판이 **Phaser 4(4.3.0)**이므로 Phaser 4를 사용한다.
- **진행 묶음과 검수 (사용자 결정)**: A묶음 = Task 1~3, B묶음 = Task 4~7, C묶음 = Task 8~10. 묶음이 끝날 때마다 AI 검토 1회 → 사용자 검수 1회를 받고 다음 묶음으로 간다.
- **커밋**: Task마다 commit 단계를 실행해도 된다(사용자 허락). push는 사용자가 따로 요청할 때만 한다.

## Review Focus

1. **맵 좌우 밖으로 나가는 포탄**: 착탄 없이 턴이 정상적으로 넘어가야 한다 → Task 4 `shot leaving the map returns impact null`, Task 5 `shot out of map passes turn without damage`.
2. **두 탱크가 동시에 낙사하거나 동시에 체력 0**: 무승부 → Task 5 `both tanks dead is a draw`.
3. **화면을 살짝 탭만 하고 뗀 경우(힘이 아주 작음)**: 발사되지 않고 조준 취소 → Task 7 `dragToShot returns null below MIN_POWER`.
4. **포탄이 날아가는 중 턴 시간이 끝나거나, 연속으로 두 번 발사 입력**: 비행 중에는 타이머 정지, 입력 잠금 → Task 6 `paused timer does not expire`, Task 8 BattleScene 입력 잠금.
5. **대전 중 앱/탭이 백그라운드로 감**: 로컬 모드 타이머 일시정지 후 복귀 시 이어서 → Task 6 timer pause/resume 테스트, Task 8 `visibilitychange` 처리.

---

## 파일 구조

```
package.json, tsconfig.json, vite.config.ts, index.html, playwright.config.ts
src/
  main.ts                  Phaser 게임 생성, 씬 등록, 테스트 훅 등록
  config/balance.ts        모든 게임 수치
  config/assets.ts         색상·폰트 등 그래픽 교체 지점
  logic/types.ts           공용 타입
  logic/rng.ts             시드 RNG
  logic/terrain.ts         파괴 가능한 지형 (비트 마스크)
  logic/physics.ts         포탄 궤적 시뮬레이션
  logic/match.ts           한 판의 진행 (턴, 바람, 이동, 발사 결과, 승패)
  logic/turnTimer.ts       턴 제한 시간 (일시정지 가능)
  logic/ai.ts              컴퓨터 상대
  input/aim.ts             드래그 → 각도·힘 변환
  audio/sfx.ts             WebAudio로 만든 임시 효과음, 음소거 설정
  render/terrainView.ts    지형 그리기
  render/tankView.ts       탱크 그리기
  render/hud.ts            체력, 바람, 시간, 각도·힘, 연료, 포탄 버튼
  scenes/layout.ts         메뉴 버튼 좌표 (E2E와 공유)
  scenes/TitleScene.ts     타이틀 + 메인 메뉴
  scenes/BattleScene.ts    대전
  scenes/ResultScene.ts    결과
  testHooks.ts             개발/테스트 빌드 전용 window.__BOOM__
tests/logic/*.test.ts
tests/e2e/smoke.spec.ts
```

---

### Task 1: 프로젝트 뼈대와 수치·그래픽 설정

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.ts`, `src/config/balance.ts`, `src/config/assets.ts`, `src/logic/types.ts`, `src/logic/rng.ts`
- Test: `tests/logic/rng.test.ts`

**Interfaces:**
- Produces (`src/logic/types.ts`):
  ```ts
  export type PlayerIndex = 0 | 1;
  export type WeaponId = 'basic' | 'blast' | 'drill';
  export type TerrainStyle = 'hills' | 'valley' | 'mountain';
  export interface Vec { x: number; y: number }
  export interface Carve { x: number; y: number; r: number }
  export interface ShotInput { weapon: WeaponId; angleDeg: number; power: number } // angleDeg: 0=오른쪽, 90=위, 180=왼쪽 / power: 0~100
  export interface TankState {
    id: PlayerIndex; x: number; y: number; hp: number; fuel: number;
    ammo: Record<WeaponId, number>; // -1 = 무제한
    alive: boolean; fellOut: boolean;
  }
  export interface MatchSetup { seed: number; style: TerrainStyle; firstPlayer: PlayerIndex }
  export type Winner = PlayerIndex | 'draw' | null;
  ```
- Produces (`src/logic/rng.ts`): `export class Rng { constructor(seed: number); next(): number /* [0,1) */; range(min: number, max: number): number; int(min: number, maxInclusive: number): number }` — mulberry32.
- Produces (`src/config/balance.ts`): 아래 상수 그대로.
  ```ts
  export const WORLD_W = 1280, WORLD_H = 720;
  export const GRAVITY = 400;          // px/s²
  export const POWER_TO_SPEED = 9;     // power 100 → 900 px/s
  export const WIND_MAX = 10;          // 바람 세기 -10~10 (정수)
  export const WIND_ACCEL = 12;        // 바람 1당 수평 가속 px/s²
  export const SIM_DT = 1 / 60;
  export const SIM_MAX_STEPS = 60 * 12;
  export const TANK_RADIUS = 16;
  export const MAX_HP = 100;
  export const FUEL_MAX = 100;         // 턴당 이동 가능 px
  export const MOVE_SPEED = 60;        // px/s
  export const TURN_SECONDS = 30;
  export const MIN_POWER = 5;
  export const MAX_DRAG_PX = 200;      // 이 길이만큼 드래그하면 power 100
  export const FALL_SAFE_PX = 20;
  export const FALL_DMG_PER_PX = 0.25;
  // (A묶음 검수 후 변경) SPAWN_X 대신: SPAWN_RANGES [[0.10,0.22],[0.78,0.90]], SPAWN_PREFERRED [0.15,0.85],
  // SPAWN_MAX_HEIGHT_DIFF 40, SPAWN_FLAT_PX 24, SPAWN_BLEND_PX 24 — 시작 열은 Terrain.spawnX
  export const WEAPONS: Record<WeaponId, { name: string; damage: number; radius: number; carve: number; ammo: number }> = {
    basic: { name: '기본탄', damage: 30, radius: 28, carve: 28, ammo: -1 },
    blast: { name: '폭발탄', damage: 40, radius: 60, carve: 40, ammo: 2 },
    drill: { name: '굴착탄', damage: 12, radius: 24, carve: 75, ammo: 2 },
  };
  export const AI = {
    easy:   { angleNoise: 8, powerNoise: 12 },
    normal: { angleNoise: 3, powerNoise: 5 },
  };
  ```
- Produces (`src/config/assets.ts`): `export const COLORS = { sky: [0x8fd3ff, 0xd9f2ff], ground: [0x7cc46a, 0x4e8f3f], tanks: [0xff6b6b, 0x4d96ff], ui: 0x222222, uiText: '#ffffff' }` 와 `export const FONT = 'sans-serif'`.

- [ ] **Step 1: 뼈대 생성**
  `npm create vite@latest . -- --template vanilla-ts` 후 불필요한 예제 파일 삭제. 설치: `npm i phaser@^4.3.0`, `npm i -D vitest typescript@5 @playwright/test@1.63.0`. scripts: `"dev": "vite"`, `"build": "tsc --noEmit && vite build"`, `"test": "vitest run"`, `"e2e": "playwright test --trace off"`. `.gitignore`에 `node_modules`, `dist`, `test-results`, `playwright-report`.
  `src/main.ts`: 1280×720, `Phaser.AUTO`, `scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }`, 빈 씬 하나(배경색 `COLORS.sky[0]`). `index.html`은 `<div id="app">`, body margin 0, 배경 검정.
- [ ] **Step 2: 실패하는 테스트 작성** (`tests/logic/rng.test.ts`)
  ```ts
  test('same seed gives same sequence', () => {
    const a = new Rng(42), b = new Rng(42);
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
  });
  test('different seeds differ', () => { expect(new Rng(1).next()).not.toBe(new Rng(2).next()); });
  test('int stays in inclusive range', () => {
    const r = new Rng(7);
    for (let i = 0; i < 1000; i++) { const v = r.int(-3, 3); expect(v).toBeGreaterThanOrEqual(-3); expect(v).toBeLessThanOrEqual(3); expect(Number.isInteger(v)).toBe(true); }
  });
  ```
- [ ] **Step 3: 실행해 실패 확인** — `npx vitest run tests/logic/rng.test.ts` → FAIL (모듈 없음)
- [ ] **Step 4: `types.ts`, `rng.ts`, `balance.ts`, `assets.ts` 구현**
- [ ] **Step 5: 테스트 통과 확인** — `npx vitest run tests/logic/rng.test.ts` → PASS. `npm run build` → 오류 없음. `npm run dev` 후 브라우저에서 하늘색 빈 화면 확인.
- [ ] **Step 6: Commit** — `git add -A && git commit -m "Scaffold BoomCrash project with balance config and seeded RNG"`

---

### Task 2: 파괴 가능한 지형

**Files:**
- Create: `src/logic/terrain.ts`
- Test: `tests/logic/terrain.test.ts`

**Interfaces:**
- Consumes: `Rng`, `TerrainStyle`, `Carve`, `WORLD_W/H`, `SPAWN_X`
- Produces:
  ```ts
  export class Terrain {
    readonly width: number; readonly height: number;
    readonly mask: Uint8Array;     // width*height, 1=땅, index = y*width + x
    version: number;               // carve 할 때마다 +1 (그리기 갱신용)
    static generate(seed: number, style: TerrainStyle, width?: number, height?: number): Terrain;
    isSolid(x: number, y: number): boolean;  // 정수로 내림. x<0, x>=width, y>=height → false, y<0 → false
    surfaceY(x: number): number | null;       // 해당 열에서 가장 위 땅의 y, 땅 없으면 null
    carve(c: Carve): void;                    // 원 안을 0으로
  }
  ```
- 생성 방식: 열마다 지면 높이 h(x)를 정하고 그 아래를 모두 1로 채운다. h(x) = 기준선 + 시드 RNG로 위상·진폭을 정한 사인파 3개의 합.
  - `hills`: 기준선 0.65H, 완만한 큰 파형
  - `valley`: 가운데가 깊게 파인 형태(기준선 + 중앙 쪽으로 내려가는 포물선 항)
  - `mountain`: 가운데가 높이 솟은 형태(중앙 쪽으로 올라가는 포물선 항)
  - 모든 스타일: 지면 y는 `[0.35H, 0.85H]`로 제한. `SPAWN_X` 두 열 주변 ±24px는 평탄화(두 열의 평균 높이로)해서 탱크가 안정적으로 서게 한다.

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  test('same seed and style give identical masks', () => {
    expect(Terrain.generate(5, 'hills').mask).toEqual(Terrain.generate(5, 'hills').mask);
  });
  test.each(['hills', 'valley', 'mountain'] as const)('%s has ground at both spawn columns within limits', (style) => {
    const t = Terrain.generate(9, style);
    for (const fx of SPAWN_X) { const y = t.surfaceY(Math.round(fx * WORLD_W))!; expect(y).toBeGreaterThanOrEqual(0.35 * WORLD_H); expect(y).toBeLessThanOrEqual(0.85 * WORLD_H); }
  });
  test('carve removes ground inside radius only and bumps version', () => {
    const t = Terrain.generate(1, 'hills'); const x = 640; const y = t.surfaceY(x)! + 10; const v = t.version;
    t.carve({ x, y, r: 30 });
    expect(t.isSolid(x, y)).toBe(false);
    expect(t.isSolid(x, y + 31)).toBe(true);
    expect(t.version).toBe(v + 1);
  });
  test('surfaceY returns null for an emptied column', () => {
    const t = Terrain.generate(1, 'hills');
    for (let y = 0; y < WORLD_H; y += 20) t.carve({ x: 100, y, r: 25 });
    expect(t.surfaceY(100)).toBeNull();
  });
  test('out of bounds is never solid', () => {
    const t = Terrain.generate(1, 'hills');
    expect(t.isSolid(-1, 700)).toBe(false); expect(t.isSolid(WORLD_W, 700)).toBe(false); expect(t.isSolid(10, WORLD_H)).toBe(false);
  });
  ```
- [ ] **Step 2: 실패 확인** — `npx vitest run tests/logic/terrain.test.ts` → FAIL
- [ ] **Step 3: `Terrain` 구현** (위 생성 방식대로)
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: Commit** — `"Add destructible seeded terrain"`

---

### Task 3: 지형·탱크 그리기와 대전 화면 골격

**Files:**
- Create: `src/render/terrainView.ts`, `src/render/tankView.ts`, `src/scenes/BattleScene.ts`
- Modify: `src/main.ts` (BattleScene을 시작 씬으로 임시 등록)

**Interfaces:**
- Consumes: `Terrain`, `TankState`, `COLORS`, `TANK_RADIUS`
- Produces:
  - `export class TerrainView { constructor(scene: Phaser.Scene, terrain: Terrain); sync(): void /* terrain.version이 바뀌었으면 CanvasTexture를 다시 그림 */ }` — `scene.textures.createCanvas('terrain', W, H)`에 ImageData로 mask를 칠한다(땅 픽셀은 y에 따라 `COLORS.ground[0]`→`[1]` 그라데이션, 나머지 투명). 하늘은 별도 그라데이션 사각형.
  - `export class TankView { constructor(scene: Phaser.Scene, id: PlayerIndex); sync(t: TankState, aimAngleDeg: number | null): void }` — Graphics로 원(반지름 `TANK_RADIUS`, `COLORS.tanks[id]`) + 포신(길이 26, 각도 표시). `alive=false`면 숨김.

- [ ] **Step 1: 구현** — BattleScene `create()`: `Terrain.generate(Date.now() 기반 시드, 'hills')`, 두 탱크를 `SPAWN_X` 열의 `surfaceY - TANK_RADIUS`에 배치해 그린다. 화면 클릭 시 클릭 지점에 `carve({x,y,r:40})` 후 `terrainView.sync()` (동작 확인용, Task 8에서 제거).
- [ ] **Step 2: 확인** — `npm run dev`, 브라우저에서 언덕·두 탱크가 보이고 클릭 시 땅이 파이는지 확인. `npm run build` 오류 없음.
- [ ] **Step 3: Commit** — `"Render terrain and tanks in battle scene"`

---

### Task 4: 포탄 궤적 시뮬레이션

**Files:**
- Create: `src/logic/physics.ts`
- Test: `tests/logic/physics.test.ts`

**Interfaces:**
- Consumes: `Terrain`, `TankState`, `ShotInput`, `Vec`, balance 상수
- Produces:
  ```ts
  export interface Trajectory { path: Vec[]; impact: Vec | null; hitTank: PlayerIndex | null }
  export function muzzlePosition(shooter: TankState, angleDeg: number): Vec; // 탱크 중심에서 각도 방향 TANK_RADIUS+10
  export function simulateShot(terrain: Terrain, tanks: readonly TankState[], shooter: TankState, input: ShotInput, wind: number): Trajectory;
  ```
- 규칙: 시작점 `muzzlePosition`, 속도 `power*POWER_TO_SPEED`, 화면 좌표(y 아래가 +)이므로 `vy = -sin(angle)*speed`. 매 `SIM_DT`마다 `vx += wind*WIND_ACCEL*dt`, `vy += GRAVITY*dt`, 위치 갱신, path에 추가. 종료 조건: 땅에 닿음(impact=그 점), 살아있는 탱크 원에 닿음(impact=그 점, hitTank 설정, 발사 후 처음 5스텝은 발사자 제외), x가 `[0, WORLD_W)` 밖 또는 y ≥ WORLD_H(impact=null), `SIM_MAX_STEPS` 초과(impact=null). y<0(화면 위)은 계속 비행.

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  // 헬퍼: 평평한 지형(y>=600이 땅) Terrain을 만드는 makeFlat(), 탱크 생성 makeTank(id, x, y)
  test('straight up shot without wind lands near the shooter', () => {
    const tr = simulateShot(flat, tanks, tanks[0], { weapon: 'basic', angleDeg: 90, power: 50 }, 0);
    expect(Math.abs(tr.impact!.x - tanks[0].x)).toBeLessThan(TANK_RADIUS * 2);
  });
  test('positive wind pushes the impact to the right', () => {
    const calm = simulateShot(flat, tanks, tanks[0], { weapon: 'basic', angleDeg: 60, power: 50 }, 0);
    const windy = simulateShot(flat, tanks, tanks[0], { weapon: 'basic', angleDeg: 60, power: 50 }, 5);
    expect(windy.impact!.x).toBeGreaterThan(calm.impact!.x);
  });
  test('shot leaving the map returns impact null', () => {
    const tr = simulateShot(flat, tanks, tanks[1], { weapon: 'basic', angleDeg: 10, power: 100 }, 10);
    expect(tr.impact).toBeNull();
  });
  test('shot can hit the enemy tank directly', () => {
    // 탐색으로 적에게 맞는 각도/힘을 찾은 뒤 hitTank === 1 확인
    let hit = false;
    for (let p = 30; p <= 100 && !hit; p++) hit = simulateShot(flat, tanks, tanks[0], { weapon: 'basic', angleDeg: 45, power: p }, 0).hitTank === 1;
    expect(hit).toBe(true);
  });
  test('simulation is deterministic', () => {
    const i = { weapon: 'basic', angleDeg: 50, power: 70 } as const;
    expect(simulateShot(flat, tanks, tanks[0], i, 3)).toEqual(simulateShot(flat, tanks, tanks[0], i, 3));
  });
  ```
- [ ] **Step 2: 실패 확인** — `npx vitest run tests/logic/physics.test.ts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: Commit** — `"Add projectile simulation with wind"`

---

### Task 5: 한 판 진행 규칙 (Match)

**Files:**
- Create: `src/logic/match.ts`
- Test: `tests/logic/match.test.ts`

**Interfaces:**
- Consumes: `Terrain`, `simulateShot`, `Rng`, 타입, balance 상수
- Produces:
  ```ts
  export interface ShotResult {
    input: ShotInput; shooter: PlayerIndex; path: Vec[]; impact: Vec | null;
    carves: Carve[]; damage: [number, number]; tanksAfter: [TankState, TankState]; winner: Winner;
  }
  export class Match {
    constructor(setup: MatchSetup);
    readonly setup: MatchSetup; readonly terrain: Terrain;
    tanks: [TankState, TankState]; current: PlayerIndex; wind: number; turnNumber: number; winner: Winner;
    canFire(weapon: WeaponId): boolean;             // ammo -1 또는 >0
    move(dir: -1 | 1, dt: number): void;              // 현재 플레이어만, 연료 소모(MOVE_SPEED*dt), 지면 따라 y 갱신, x는 [TANK_RADIUS, WORLD_W-TANK_RADIUS]로 제한, 연료 0이면 무시
    computeShot(input: ShotInput): ShotResult;        // 상태를 바꾸지 않고 결과 계산 (온라인 계획에서 그대로 사용)
    applyShot(result: ShotResult): void;              // carves 적용, tanks 교체, ammo 차감, winner 설정, 끝나지 않았으면 nextTurn()
    fire(input: ShotInput): ShotResult;               // computeShot → applyShot. canFire false면 Error('no ammo')
    skipTurn(): void;                                 // 시간 초과: 발사 없이 nextTurn()
  }
  ```
- 규칙:
  - 생성: `setup.seed`로 `Terrain.generate(seed, style)`, 탱크는 `terrain.spawnX` 열 지면 위, hp `MAX_HP`, fuel `FUEL_MAX`, ammo는 `WEAPONS[*].ammo`. `current = firstPlayer`. 바람은 `Rng(seed)`에서 `int(-WIND_MAX, WIND_MAX)`. 이후 바람도 같은 Rng로 이어서 뽑는다(시드가 같으면 바람 순서도 같음).
  - 데미지: 착탄이 있으면 각 탱크에 대해 `d = 중심~착탄 거리`, `reach = weapon.radius + TANK_RADIUS`, `d < reach`면 `round(weapon.damage * (1 - d/reach))`, 직격(hitTank)이면 그 탱크는 `weapon.damage` 전부. 발사자도 맞는다.
  - 지형: 착탄이 있으면 `carves = [{x, y, r: weapon.carve}]`.
  - 낙하: 지형을 깎은 뒤 각 탱크를 아래로 내려 `surfaceY(x) - TANK_RADIUS`에 놓는다. 그 열에 땅이 없으면 `fellOut=true`. 떨어진 거리 `fall > FALL_SAFE_PX`면 `round((fall-FALL_SAFE_PX)*FALL_DMG_PER_PX)` 추가 피해.
  - 사망: `hp <= 0` 또는 `fellOut` → `alive=false`. 둘 다 사망 → `'draw'`, 하나만 → 상대가 승자.
  - nextTurn: `current` 교체, `turnNumber++`, 새 현재 플레이어 fuel = `FUEL_MAX`, 바람 새로 뽑기.

- [ ] **Step 1: 실패하는 테스트 작성** (테스트용으로 `match.tanks`, `terrain`을 직접 조정해 상황을 만든다)
  ```ts
  test('first player follows setup', () => { expect(new Match({ seed: 1, style: 'hills', firstPlayer: 1 }).current).toBe(1); });
  test('same seed gives same wind sequence', () => { /* 두 Match에서 skipTurn 3번 하며 wind 배열 비교 → 같음 */ });
  test('fire switches turn and refuels next player', () => { /* m.fire(...) 후 current 바뀜, 그 플레이어 fuel === FUEL_MAX */ });
  test('closer explosion deals more damage', () => { /* 적 바로 옆 착탄 vs 반경 끝 착탄 damage 비교 */ });
  test('explosion out of reach deals no damage', () => { /* damage[1] === 0 */ });
  test('shooter takes self damage', () => { /* 수직 발사, damage[0] > 0 */ });
  test('special ammo decrements and blocks at zero', () => {
    const m = new Match({ seed: 2, style: 'hills', firstPlayer: 0 });
    m.tanks[0].ammo.blast = 1; m.fire({ weapon: 'blast', angleDeg: 90, power: 30 });
    expect(m.tanks[0].ammo.blast).toBe(0);
    m.skipTurn(); expect(m.canFire('blast')).toBe(false);
    expect(() => m.fire({ weapon: 'blast', angleDeg: 90, power: 30 })).toThrow('no ammo');
  });
  test('ground removed under a tank makes it fall and take fall damage', () => { /* 탱크 아래를 깊게 carve한 뒤 그 근처에 착탄 → tank.y 증가, 낙하 피해 반영 */ });
  test('tank with no ground below falls out and loses', () => { /* 탱크 열 전체 carve 후 fire → fellOut, winner === 상대 */ });
  test('both tanks dead is a draw', () => { /* 두 탱크 hp 1로 두고 가운데로 이동시킨 뒤 둘 사이 폭발 → winner 'draw' */ });
  test('shot out of map passes turn without damage', () => { /* 맵 밖으로 쏨 → damage [0,0], carves [], current 바뀜 */ });
  test('computeShot does not mutate state', () => { /* 호출 전후 tanks, terrain.version 동일 */ });
  test('move consumes fuel, follows ground and stops at zero fuel', () => { /* move(1, 10) → fuel 0, x 증가량 ≤ FUEL_MAX, y === surfaceY-TANK_RADIUS */ });
  test('move cannot leave the map', () => { /* x를 가장자리 근처로 두고 바깥으로 move → x === TANK_RADIUS */ });
  ```
  각 주석 테스트는 위 설명대로 상태를 만들고 `expect`를 명시한다.
- [ ] **Step 2: 실패 확인** — `npx vitest run tests/logic/match.test.ts` → FAIL
- [ ] **Step 3: `Match` 구현**
- [ ] **Step 4: 통과 확인** → PASS. 전체 `npm test` → PASS
- [ ] **Step 5: Commit** — `"Add match rules: turns, wind, damage, falling, win"`

---

### Task 6: 턴 타이머

**Files:**
- Create: `src/logic/turnTimer.ts`
- Test: `tests/logic/turnTimer.test.ts`

**Interfaces:**
- Produces: `export class TurnTimer { constructor(seconds: number); readonly remaining: number; paused: boolean; reset(): void; pause(): void; resume(): void; tick(dtSec: number): boolean /* 이번 tick에 0이 되었으면 true, 한 번만 */ }`

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  test('expires once after the full duration', () => { const t = new TurnTimer(30); expect(t.tick(29.9)).toBe(false); expect(t.tick(0.2)).toBe(true); expect(t.tick(1)).toBe(false); });
  test('paused timer does not expire', () => { const t = new TurnTimer(30); t.pause(); expect(t.tick(100)).toBe(false); expect(t.remaining).toBe(30); });
  test('resume continues from remaining time', () => { const t = new TurnTimer(30); t.tick(10); t.pause(); t.tick(50); t.resume(); expect(t.remaining).toBeCloseTo(20); });
  test('reset restores full time and unpauses', () => { const t = new TurnTimer(30); t.tick(10); t.pause(); t.reset(); expect(t.remaining).toBe(30); expect(t.paused).toBe(false); });
  ```
- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: Commit** — `"Add pausable turn timer"`

---

### Task 7: 조준 입력 변환과 효과음

**Files:**
- Create: `src/input/aim.ts`, `src/audio/sfx.ts`
- Test: `tests/logic/aim.test.ts`

**Interfaces:**
- Produces:
  - `export function dragToShot(dx: number, dy: number): { angleDeg: number; power: number } | null` — (dx, dy)는 탱크 중심 → 포인터 벡터(화면 좌표). 각도 = 그 방향(위쪽 반원으로 제한: 0~180, 아래를 향하면 가까운 쪽 0 또는 180), power = `min(100, 길이/MAX_DRAG_PX*100)` 반올림, `power < MIN_POWER`면 `null`.
  - `export const sfx: { play(name: 'fire' | 'boom' | 'win'): void; muted: boolean; setMuted(v: boolean): void }` — WebAudio 오실레이터/노이즈로 짧은 소리 생성. 음소거 값은 `localStorage['boomcrash.muted']`에 저장·복원. AudioContext는 첫 사용자 입력 후 생성(브라우저 자동재생 정책).

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  test('dragToShot returns null below MIN_POWER', () => { expect(dragToShot(3, -3)).toBeNull(); });
  test('dragging straight up gives 90 degrees', () => { expect(dragToShot(0, -100)!.angleDeg).toBeCloseTo(90); });
  test('dragging right gives 0 and left gives 180', () => { expect(dragToShot(100, 0)!.angleDeg).toBeCloseTo(0); expect(dragToShot(-100, 0)!.angleDeg).toBeCloseTo(180); });
  test('dragging downward clamps to the nearest side', () => { expect(dragToShot(100, 50)!.angleDeg).toBe(0); expect(dragToShot(-100, 50)!.angleDeg).toBe(180); });
  test('power is capped at 100', () => { expect(dragToShot(0, -MAX_DRAG_PX * 3)!.power).toBe(100); });
  ```
- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: `dragToShot`, `sfx` 구현** (sfx는 단위 테스트 없음, Task 8에서 손으로 확인)
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: Commit** — `"Add aim conversion and generated sound effects"`

---

### Task 8: 같은 폰 대전 플레이 (BattleScene + HUD)

**Files:**
- Create: `src/render/hud.ts`
- Modify: `src/scenes/BattleScene.ts` (Task 3의 클릭 carve 제거)

**Interfaces:**
- Consumes: `Match`, `TurnTimer`, `dragToShot`, `sfx`, `TerrainView`, `TankView`
- Produces:
  - `export type BattleMode = { kind: 'local' } | { kind: 'ai'; difficulty: 'easy' | 'normal' }`
  - BattleScene `init(data: { mode: BattleMode; seed?: number })` — seed 없으면 새로 만들고, style은 그 seed의 Rng로 3종 중 선택, firstPlayer도 Rng로.
  - 결과로 `this.scene.start('Result', { winner: Winner, mode: BattleMode })`.
  - `export class Hud { constructor(scene: Phaser.Scene, handlers: { onWeapon(w: WeaponId): void; onMoveStart(dir: -1|1): void; onMoveEnd(): void }); update(state: { match: Match; remaining: number; selected: WeaponId; aim: { angleDeg: number; power: number } | null }): void; setInputEnabled(v: boolean): void }`
- 화면 배치(1280×720, 가장자리 여백 24px — 노치 대비):
  - 위: 왼쪽 플레이어1 체력바, 가운데 바람(화살표 + 숫자)과 남은 시간, 오른쪽 플레이어2 체력바. 현재 차례 쪽 체력바 테두리 강조.
  - 아래: 왼쪽 [◀][▶] 이동 버튼(누르고 있는 동안 이동) + 연료바, 가운데 포탄 버튼 3개(이름 + 남은 개수, 무제한은 ∞, 0개면 비활성), 오른쪽 "각도 45° 힘 70".
- 턴 흐름:
  1. 조준: 현재 탱크 근처(반경 120px)에서 누른 뒤 드래그 → 예상 방향 점선과 각도·힘 표시(궤적 미리보기는 없음). 떼면 `dragToShot` 결과로 `match.fire`. null이면 취소.
  2. 발사 중: 입력 잠금(`hud.setInputEnabled(false)`, 포인터 무시), 타이머 `pause()`, `sfx.play('fire')`, path를 화면에 초당 약 path 길이/1.2초 속도로 따라 그림 → 착탄 시 `sfx.play('boom')`, 폭발 원 효과, `terrainView.sync()`, 탱크 위치를 `tanksAfter`로 갱신(떨어짐은 짧은 트윈).
  3. 결과 반영 후 winner가 있으면 `sfx.play('win')` → 1초 뒤 Result 씬. 없으면 다음 턴: 타이머 `reset()`.
  4. 같은 폰 모드: 다음 턴 시작 전 "플레이어 N 차례 — 화면을 터치하세요" 덮개를 띄우고 타이머 정지, 터치하면 덮개 제거 후 타이머 시작.
  5. 시간 초과(`timer.tick` true) → `match.skipTurn()` 후 2번과 같은 다음 턴 처리.
- 백그라운드: `document.visibilitychange`에서 hidden이면 타이머 `pause()`, visible이면 (발사 중이 아니고 덮개가 없을 때) `resume()`. 씬 종료 시 리스너 제거.
- 개발용: 이 Task 동안 `main.ts` 시작 씬은 `Battle`(`{ mode: { kind: 'local' } }`), Task 10에서 Title로 바꾼다.

- [ ] **Step 1: Hud와 BattleScene 턴 흐름 구현**
- [ ] **Step 2: 수동 확인** — `npm run dev`, 브라우저(크롬 개발자도구 기기 모드 가로)에서: 드래그 발사, 바람 영향, 땅 파임, 낙하, 포탄 개수 차감·비활성, 이동과 연료, 30초 초과 시 턴 넘김, 탭만 했을 때 발사 안 됨, 발사 중 다시 드래그해도 무시, 탭 전환 후 복귀 시 시간 이어짐, 승부 후 Result 이동(Result 씬은 Task 10 전까지 임시 텍스트).
- [ ] **Step 3: 확인** — `npm test` PASS, `npm run build` 오류 없음
- [ ] **Step 4: Commit** — `"Playable same-phone battle with HUD and turn flow"`

---

### Task 9: 컴퓨터 상대 (AI)

**Files:**
- Create: `src/logic/ai.ts`
- Modify: `src/scenes/BattleScene.ts` (mode.kind === 'ai'일 때 플레이어 2를 AI가 조작)
- Test: `tests/logic/ai.test.ts`

**Interfaces:**
- Consumes: `Match`, `simulateShot`, `Rng`, `AI` 설정
- Produces:
  ```ts
  export type Difficulty = 'easy' | 'normal';
  export interface AiAction { moveDir: -1 | 0 | 1; moveSeconds: number; shot: ShotInput }
  export function chooseAction(match: Match, difficulty: Difficulty, rng: Rng): AiAction;
  ```
- 방식: 현재 위치에서 상대 방향 각도(상대가 오른쪽이면 15~85°, 왼쪽이면 95~165°, 5° 간격) × 힘(20~100, 2 간격)을 현재 바람으로 `simulateShot` 해서 착탄과 상대 중심 거리가 가장 작은 조합을 찾는다. 최소 거리가 `TANK_RADIUS*3`보다 크면 상대 쪽으로 연료 전부 이동(`moveSeconds = fuel/MOVE_SPEED`)한 위치를 가정해 한 번 더 찾고 더 나은 쪽을 고른다. 포탄: 폭발탄 남아있고 `rng.next() < 0.3`이면 blast, 아니면 basic(굴착탄은 사용 안 함). 마지막에 난이도별 `angleNoise`, `powerNoise` 범위의 균등 오차를 더하고 각도 0~180, 힘 `MIN_POWER`~100으로 자른다.
- BattleScene: AI 차례가 되면 입력 잠금, 0.8초 생각 → 이동이 있으면 `match.move`를 프레임마다 호출해 이동 애니메이션 → 조준 각도를 탱크 포신에 0.5초 보여준 뒤 발사. AI 모드에서는 "차례" 덮개 없음.

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  // 여러 시드(1~20)에서 Match 생성, 바람 0으로 고정, current=1(AI)로 두고 측정
  test('normal AI lands close to the enemy most of the time', () => { /* 착탄~상대 거리 < 60 인 비율 >= 0.6 */ });
  test('easy AI is less accurate than normal on average', () => { /* 평균 거리 easy > normal */ });
  test('AI only picks weapons it has ammo for', () => { /* ammo.blast = 0 이면 shot.weapon !== 'blast' (20회) */ });
  test('AI angle and power stay in valid ranges', () => { /* 0<=angle<=180, MIN_POWER<=power<=100 */ });
  ```
- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: `chooseAction` 구현, BattleScene 연결**
- [ ] **Step 4: 통과 확인** → PASS. `npm run dev`에서 `{ mode: { kind: 'ai', difficulty: 'normal' } }`로 시작해 AI가 이동·발사하는지 확인
- [ ] **Step 5: Commit** — `"Add computer opponent with two difficulties"`

---

### Task 10: 타이틀·메인 메뉴·결과 화면, 테스트 훅, E2E

**Files:**
- Create: `src/scenes/TitleScene.ts`, `src/scenes/ResultScene.ts`, `src/testHooks.ts`, `playwright.config.ts`, `tests/e2e/smoke.spec.ts`
- Modify: `src/main.ts` (씬 순서 Title → Battle → Result, 시작 씬 Title)

**Interfaces:**
- Produces:
  - TitleScene: 큰 글자 "BoomCrash", 버튼 3개(가로 가운데, 세로 배치) — 정확한 중심 좌표를 `src/scenes/layout.ts`의 `export const MENU = { ai: {x:640,y:330}, online: {x:640,y:420}, friend: {x:640,y:510}, sound: {x:1200,y:60} }`에 둔다(E2E가 이 좌표를 클릭).
    - [vs 컴퓨터] → 같은 자리에 [쉬움][보통] 선택(`MENU.easy {x:540,y:330}`, `MENU.normal {x:740,y:330}`) → Battle `{ kind:'ai', difficulty }`
    - [vs 온라인] → "준비 중입니다" 토스트 (계획 2에서 구현)
    - [vs 친구] → [같은 폰으로](`MENU.localPlay {x:540,y:510}`) [초대코드로](`MENU.invite {x:740,y:510}`, "준비 중입니다" 토스트)
    - 오른쪽 위 소리 켜기/끄기 토글(`sfx.setMuted`)
  - ResultScene `init({ winner, mode })`: "플레이어 1 승리!" / "컴퓨터 승리!" / "무승부", [다시하기](같은 mode, 새 seed) [메인으로]. 좌표 `MENU.retry {x:540,y:480}`, `MENU.home {x:740,y:480}`.
  - `testHooks.ts`: `import.meta.env.PROD`가 아니면 `window.__BOOM__ = { scene(): string /* 활성 씬 key */, state(): { current, hp: [n, n], winner, turnNumber } | null, fire(input: ShotInput): void /* 현재 플레이어 발사, 사람 입력과 같은 경로 */, skipOverlay(): void /* 같은 폰 차례 덮개 닫기 */ }`.
  - `playwright.config.ts`: `webServer: { command: 'npm run dev -- --port 5173', port: 5173, reuseExistingServer: true }`, viewport 1280×720, chromium만.

- [ ] **Step 1: 실패하는 E2E 작성** (`tests/e2e/smoke.spec.ts`)
  ```ts
  test('menu → same-phone battle → shots change state', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
    await page.mouse.click(MENU.friend.x, MENU.friend.y);
    await page.mouse.click(MENU.localPlay.x, MENU.localPlay.y);
    await page.waitForFunction(() => window.__BOOM__.scene() === 'Battle');
    await page.evaluate(() => window.__BOOM__.skipOverlay());
    const before = await page.evaluate(() => window.__BOOM__.state());
    await page.evaluate(() => window.__BOOM__.fire({ weapon: 'basic', angleDeg: 90, power: 30 }));
    await page.waitForFunction((t) => window.__BOOM__.state()!.turnNumber > t, before!.turnNumber, { timeout: 10_000 });
    await page.screenshot({ path: 'test-results/battle.png' });
  });
  test('vs computer: AI takes its turn', async ({ page }) => { /* Title → ai → normal → 플레이어가 맞을 때까지 기다리지 않고: fire 1회 후 turnNumber가 2 증가(AI도 발사)할 때까지 대기(20초) */ });
  test('online and invite show coming-soon and stay on Title', async ({ page }) => { /* 클릭 후 scene() === 'Title' */ });
  ```
- [ ] **Step 2: 실패 확인** — `npm run e2e` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `npm run e2e` → 3 passed, `test-results/battle.png`에 대전 화면이 보임. `npm test` PASS, `npm run build` 오류 없음
- [ ] **Step 5: Commit** — `"Add title menu, result screen and e2e smoke tests"`

---

## 계획 1 완료 기준

- `npm test`, `npm run e2e`, `npm run build` 모두 통과.
- 브라우저에서 메인 메뉴 → vs 컴퓨터(쉬움/보통) / vs 친구 → 같은 폰으로 한 판을 끝까지 플레이하고 결과 화면 → 다시하기/메인으로 동작.
- 사용자가 맥·노트북에서 `npm install && npm run dev`로 직접 플레이 확인.

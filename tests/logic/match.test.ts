import { Match, explosionDamage, supportY } from '../../src/logic/match';
import { FALL_SAFE_PX, FUEL_MAX, TANK_RADIUS, WEAPONS, WIND_MAX, WIND_STEP, WORLD_W } from '../../src/config/balance';
import type { MatchSetup, PlayerIndex } from '../../src/logic/types';
import { FLAT_Y, flatten } from './helpers';

const SETUP: MatchSetup = { seed: 2, style: 'hills', firstPlayer: 0 };
const UP = { weapon: 'basic', angleDeg: 90, power: 30 } as const;
const OFF_MAP = { weapon: 'basic', angleDeg: 20, power: 100 } as const; // 오른쪽 끝 탱크가 오른쪽 맵 밖으로

/** 평평한 지형에 탱크 두 대를 원하는 x에 놓은 Match */
function flatMatch(x0 = 200, x1 = 1000, first: PlayerIndex = 0): Match {
  const m = new Match({ ...SETUP, firstPlayer: first });
  flatten(m.terrain);
  m.tanks[0].x = x0; m.tanks[0].y = FLAT_Y - TANK_RADIUS;
  m.tanks[1].x = x1; m.tanks[1].y = FLAT_Y - TANK_RADIUS;
  m.wind = 0; // 결과를 예측할 수 있게 바람 없음
  return m;
}

test('tanks start on the terrain spawn columns', () => {
  const m = new Match(SETUP);
  m.tanks.forEach((t, i) => {
    expect(t.x).toBe(m.terrain.spawnX[i]);
    expect(t.y).toBe(m.terrain.surfaceY(t.x)! - TANK_RADIUS);
  });
});

test('first player follows setup', () => {
  expect(new Match({ ...SETUP, firstPlayer: 1 }).current).toBe(1);
});

test('same seed gives same wind sequence', () => {
  const winds = (m: Match) => { const w = [m.wind]; for (let i = 0; i < 3; i++) { m.skipTurn(); w.push(m.wind); } return w; };
  expect(winds(new Match(SETUP))).toEqual(winds(new Match(SETUP)));
});

test('fire switches turn and refuels next player', () => {
  const m = flatMatch();
  m.tanks[1].fuel = 0;
  m.fire(UP);
  expect(m.current).toBe(1);
  expect(m.tanks[1].fuel).toBe(FUEL_MAX);
  expect(m.turnNumber).toBe(2);
});

test('closer explosion deals more damage', () => {
  const t = flatMatch().tanks[1];
  const near = explosionDamage(t, { x: t.x + 10, y: t.y }, 'basic', false);
  const far = explosionDamage(t, { x: t.x + 35, y: t.y }, 'basic', false);
  expect(near).toBeGreaterThan(far);
  expect(far).toBeGreaterThan(0);
});

test('explosion out of reach deals no damage', () => {
  const t = flatMatch().tanks[1];
  const reach = WEAPONS.basic.radius + TANK_RADIUS;
  expect(explosionDamage(t, { x: t.x + reach + 1, y: t.y }, 'basic', false)).toBe(0);
});

test('direct hit deals full weapon damage', () => {
  const t = flatMatch().tanks[1];
  expect(explosionDamage(t, { x: t.x + 12, y: t.y }, 'blast', true)).toBe(WEAPONS.blast.damage);
});

test('shooter takes self damage', () => {
  const m = flatMatch();
  const r = m.fire(UP);
  expect(r.damage[0]).toBeGreaterThan(0);
  expect(m.tanks[0].hp).toBeLessThan(100);
});

test('special ammo decrements and blocks at zero', () => {
  const m = flatMatch();
  m.tanks[0].ammo.blast = 1;
  m.fire({ weapon: 'blast', angleDeg: 90, power: 30 });
  expect(m.tanks[0].ammo.blast).toBe(0);
  m.skipTurn();
  expect(m.canFire('blast')).toBe(false);
  expect(() => m.fire({ weapon: 'blast', angleDeg: 90, power: 30 })).toThrow('no ammo');
});

test('basic ammo is unlimited', () => {
  const m = flatMatch();
  m.fire(UP);
  expect(m.tanks[0].ammo.basic).toBe(-1);
});

test('ground removed under a tank makes it fall and take fall damage', () => {
  const m = flatMatch();
  m.terrain.carve({ x: 200, y: 660, r: 45 }); // 지면 아래 빈 공간
  const y0 = m.tanks[0].y;
  const r = m.fire({ weapon: 'drill', angleDeg: 90, power: 30 }); // 자기 위로 떨어져 지면을 뚫음
  expect(m.tanks[0].y).toBeGreaterThan(y0 + FALL_SAFE_PX);
  expect(100 - m.tanks[0].hp).toBe(r.damage[0]); // damage = 폭발 + 낙하 합계
  expect(r.damage[0]).toBeGreaterThan(WEAPONS.drill.damage); // 낙하 피해가 더해짐
});

test('tank with no ground below falls out and loses', () => {
  const m = flatMatch(200, WORLD_W - 100, 1);
  for (let y = 0; y < 720; y += 20) m.terrain.carve({ x: 200, y, r: 30 });
  m.fire(OFF_MAP);
  expect(m.tanks[0].fellOut).toBe(true);
  expect(m.tanks[0].alive).toBe(false);
  expect(m.winner).toBe(1);
});

test('both tanks dead is a draw', () => {
  const m = flatMatch(600, 660);
  m.tanks[0].hp = 1; m.tanks[1].hp = 1;
  m.fire({ weapon: 'blast', angleDeg: 90, power: 30 });
  expect(m.winner).toBe('draw');
});

test('winner stops the turn from advancing', () => {
  const m = flatMatch(600, 660);
  m.tanks[1].hp = 1;
  m.fire({ weapon: 'blast', angleDeg: 90, power: 30 });
  expect(m.winner).toBe(0);
  expect(m.current).toBe(0);
});

test('shot out of map passes turn without damage', () => {
  const m = flatMatch(200, WORLD_W - 100, 1);
  const r = m.fire(OFF_MAP);
  expect(r.impact).toBeNull();
  expect(r.damage).toEqual([0, 0]);
  expect(r.carves).toEqual([]);
  expect(m.current).toBe(0);
});

test('computeShot does not mutate state', () => {
  const m = flatMatch();
  const tanksBefore = structuredClone(m.tanks);
  const v = m.terrain.version;
  const maskBefore = m.terrain.mask.slice();
  m.computeShot({ weapon: 'drill', angleDeg: 90, power: 30 });
  expect(m.tanks).toEqual(tanksBefore);
  expect(m.terrain.version).toBe(v);
  expect(m.terrain.mask).toEqual(maskBefore);
  expect(m.current).toBe(0);
});

test('applyShot of a computed result equals fire', () => {
  const a = flatMatch(), b = flatMatch();
  const input = { weapon: 'blast', angleDeg: 70, power: 60 } as const;
  a.applyShot(a.computeShot(input));
  b.fire(input);
  expect(a.tanks).toEqual(b.tanks);
  expect(a.terrain.mask).toEqual(b.terrain.mask);
  expect(a.current).toBe(b.current);
});

test('move consumes fuel, follows ground and stops at zero fuel', () => {
  const m = flatMatch();
  m.move(1, 10);
  expect(m.tanks[0].fuel).toBe(0);
  expect(m.tanks[0].x).toBeCloseTo(200 + FUEL_MAX);
  expect(m.tanks[0].y).toBe(FLAT_Y - TANK_RADIUS);
  m.move(1, 1);
  expect(m.tanks[0].x).toBeCloseTo(200 + FUEL_MAX);
});

test('move only moves the current player', () => {
  const m = flatMatch();
  m.move(1, 0.5);
  expect(m.tanks[1].x).toBe(1000);
});

test('move cannot leave the map', () => {
  const m = flatMatch(20);
  m.move(-1, 1);
  expect(m.tanks[0].x).toBe(TANK_RADIUS);
});

test('move does not walk into a bottomless hole', () => {
  const m = flatMatch();
  for (let y = 0; y <= 720; y += 10) m.terrain.carve({ x: 240, y, r: 20 });
  m.move(1, 10);
  expect(m.tanks[0].x).toBeLessThan(240);
  expect(supportY(m.terrain, m.tanks[0].x)).not.toBeNull();
  expect(m.tanks[0].alive).toBe(true);
});

/** 열 [x0, x1]의 땅 윗면을 y로 만든다 (아래는 모두 땅) */
function raise(m: Match, x0: number, x1: number, y: number): void {
  for (let x = x0; x <= x1; x++) for (let yy = y; yy < 720; yy++) m.terrain.mask[yy * m.terrain.width + x] = 1;
  m.terrain.version++;
}

test('move cannot climb a tall wall', () => {
  const m = flatMatch();
  raise(m, 220, 240, 284);
  m.move(1, 1);
  expect(m.tanks[0].x).toBeLessThan(220);
  expect(m.tanks[0].y).toBe(FLAT_Y - TANK_RADIUS);
});

test('move does not walk off a high ledge', () => {
  const m = flatMatch();
  raise(m, 150, 250, 500);
  m.tanks[0].y = 500 - TANK_RADIUS;
  m.move(1, 2);
  expect(m.tanks[0].x).toBeLessThanOrEqual(250 + TANK_RADIUS / 2); // 탱크 폭 절반까지는 걸쳐 설 수 있음
  expect(m.tanks[0].y).toBe(500 - TANK_RADIUS);
});

test('fire is refused after the match is over', () => {
  const m = flatMatch(600, 660);
  m.tanks[1].hp = 1;
  m.fire({ weapon: 'blast', angleDeg: 90, power: 30 });
  expect(m.winner).toBe(0);
  expect(m.canFire('basic')).toBe(false);
  expect(() => m.fire(UP)).toThrow('match over');
});

test('tank half on a ledge does not fall out', () => {
  const m = flatMatch(200, WORLD_W - 100, 1);
  for (let x = 160; x <= 200; x++) for (let y = 0; y < 720; y++) m.terrain.mask[y * m.terrain.width + x] = 0;
  m.terrain.version++;
  m.fire(OFF_MAP);
  expect(m.tanks[0].fellOut).toBe(false);
  expect(m.tanks[0].alive).toBe(true);
});

test('wind shifts only a little each turn and stays within its limit', () => {
  const seen = new Set<number>();
  for (let seed = 1; seed <= 20; seed++) {
    const m = new Match({ ...SETUP, seed });
    for (let i = 0; i < 30; i++) {
      const before = m.wind;
      m.skipTurn();
      expect(Math.abs(m.wind - before)).toBeLessThanOrEqual(WIND_STEP);
      expect(Math.abs(m.wind)).toBeLessThanOrEqual(WIND_MAX);
      seen.add(m.wind - before);
    }
  }
  expect(seen.size).toBe(WIND_STEP * 2 + 1);
});

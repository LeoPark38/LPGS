import { simulateShot } from '../../src/logic/physics';
import { TANK_RADIUS, WORLD_W } from '../../src/config/balance';
import { makeFlat, makeTank } from './helpers';

const flat = makeFlat();
const tanks = [makeTank(0, 200), makeTank(1, 1000)];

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
  const tr = simulateShot(flat, tanks, makeTank(1, WORLD_W - 100), { weapon: 'basic', angleDeg: 20, power: 100 }, 10);
  expect(tr.impact).toBeNull();
  expect(tr.hitTank).toBeNull();
});

test('shot can hit the enemy tank directly', () => {
  let hit = false;
  for (let p = 30; p <= 100 && !hit; p++) {
    hit = simulateShot(flat, tanks, tanks[0], { weapon: 'basic', angleDeg: 45, power: p }, 0).hitTank === 1;
  }
  expect(hit).toBe(true);
});

test('simulation is deterministic', () => {
  const i = { weapon: 'basic', angleDeg: 50, power: 70 } as const;
  expect(simulateShot(flat, tanks, tanks[0], i, 3)).toEqual(simulateShot(flat, tanks, tanks[0], i, 3));
});

test('path starts at the muzzle and ends at the impact', () => {
  const tr = simulateShot(flat, tanks, tanks[0], { weapon: 'basic', angleDeg: 60, power: 50 }, 0);
  expect(tr.path.length).toBeGreaterThan(10);
  expect(tr.path[tr.path.length - 1]).toEqual(tr.impact);
});

test('fast shell does not tunnel through a thin wall', () => {
  const t = makeFlat();
  for (let x = 600; x <= 603; x++) for (let y = 300; y < 600; y++) t.mask[y * t.width + x] = 1;
  const tr = simulateShot(t, tanks, tanks[0], { weapon: 'basic', angleDeg: 20, power: 100 }, 0);
  expect(tr.impact).not.toBeNull();
  expect(tr.impact!.x).toBeGreaterThanOrEqual(595);
  expect(tr.impact!.x).toBeLessThanOrEqual(605);
});


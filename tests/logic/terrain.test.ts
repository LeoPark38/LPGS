import { Terrain } from '../../src/logic/terrain';
import { SPAWN_X, WORLD_W, WORLD_H } from '../../src/config/balance';

test('same seed and style give identical masks', () => {
  expect(Terrain.generate(5, 'hills').mask).toEqual(Terrain.generate(5, 'hills').mask);
});

test('different seeds give different terrain', () => {
  expect(Terrain.generate(5, 'hills').mask).not.toEqual(Terrain.generate(6, 'hills').mask);
});

test.each(['hills', 'valley', 'mountain'] as const)('%s has ground at both spawn columns within limits', (style) => {
  const t = Terrain.generate(9, style);
  for (const fx of SPAWN_X) {
    const y = t.surfaceY(Math.round(fx * WORLD_W))!;
    expect(y).toBeGreaterThanOrEqual(0.35 * WORLD_H);
    expect(y).toBeLessThanOrEqual(0.85 * WORLD_H);
  }
});

test('carve removes ground inside radius only and bumps version', () => {
  const t = Terrain.generate(1, 'hills');
  const x = 640;
  const y = t.surfaceY(x)! + 10;
  const v = t.version;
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
  expect(t.isSolid(-1, 700)).toBe(false);
  expect(t.isSolid(WORLD_W, 700)).toBe(false);
  expect(t.isSolid(10, WORLD_H)).toBe(false);
});

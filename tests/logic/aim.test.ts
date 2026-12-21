import { gaugePower, pointerToAngle } from '../../src/input/aim';
import { GAUGE_CYCLE_SEC, MIN_POWER } from '../../src/config/balance';

test('touching straight above the tank gives 90 degrees', () => {
  expect(pointerToAngle(0, -100)).toBeCloseTo(90);
});

test('touching right gives 0 and left gives 180', () => {
  expect(pointerToAngle(100, 0)).toBeCloseTo(0);
  expect(pointerToAngle(-100, 0)).toBeCloseTo(180);
});

test('touching below the tank clamps to the nearest side', () => {
  expect(pointerToAngle(100, 50)).toBe(0);
  expect(pointerToAngle(-100, 50)).toBe(180);
});

test('touching exactly on the tank keeps a valid angle', () => {
  const a = pointerToAngle(0, 0);
  expect(a).toBeGreaterThanOrEqual(0);
  expect(a).toBeLessThanOrEqual(180);
});

test('gauge starts at MIN_POWER and reaches 100 after one cycle', () => {
  expect(gaugePower(0)).toBe(MIN_POWER);
  expect(gaugePower(GAUGE_CYCLE_SEC)).toBe(100);
});

test('gauge goes back down after the top and repeats', () => {
  expect(gaugePower(GAUGE_CYCLE_SEC * 1.5)).toBeLessThan(100);
  expect(gaugePower(GAUGE_CYCLE_SEC * 2)).toBe(MIN_POWER);
  expect(gaugePower(GAUGE_CYCLE_SEC * 0.5)).toBe(gaugePower(GAUGE_CYCLE_SEC * 2.5));
});

test('gauge stays within MIN_POWER..100', () => {
  for (let t = 0; t < 10; t += 0.037) {
    const p = gaugePower(t);
    expect(p).toBeGreaterThanOrEqual(MIN_POWER);
    expect(p).toBeLessThanOrEqual(100);
  }
});

import { dragToShot } from '../../src/input/aim';
import { MAX_DRAG_PX } from '../../src/config/balance';

test('dragToShot returns null below MIN_POWER', () => {
  expect(dragToShot(3, -3)).toBeNull();
});

test('dragging straight up gives 90 degrees', () => {
  expect(dragToShot(0, -100)!.angleDeg).toBeCloseTo(90);
});

test('dragging right gives 0 and left gives 180', () => {
  expect(dragToShot(100, 0)!.angleDeg).toBeCloseTo(0);
  expect(dragToShot(-100, 0)!.angleDeg).toBeCloseTo(180);
});

test('dragging downward clamps to the nearest side', () => {
  expect(dragToShot(100, 50)!.angleDeg).toBe(0);
  expect(dragToShot(-100, 50)!.angleDeg).toBe(180);
});

test('power scales with drag length and is capped at 100', () => {
  expect(dragToShot(0, -MAX_DRAG_PX / 2)!.power).toBe(50);
  expect(dragToShot(0, -MAX_DRAG_PX * 3)!.power).toBe(100);
});

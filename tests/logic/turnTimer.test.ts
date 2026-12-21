import { TurnTimer } from '../../src/logic/turnTimer';

test('expires once after the full duration', () => {
  const t = new TurnTimer(30);
  expect(t.tick(29.9)).toBe(false);
  expect(t.tick(0.2)).toBe(true);
  expect(t.tick(1)).toBe(false);
  expect(t.remaining).toBe(0);
});

test('paused timer does not expire', () => {
  const t = new TurnTimer(30);
  t.pause();
  expect(t.tick(100)).toBe(false);
  expect(t.remaining).toBe(30);
});

test('resume continues from remaining time', () => {
  const t = new TurnTimer(30);
  t.tick(10); t.pause(); t.tick(50); t.resume();
  expect(t.remaining).toBeCloseTo(20);
});

test('reset restores full time and unpauses', () => {
  const t = new TurnTimer(30);
  t.tick(10); t.pause(); t.reset();
  expect(t.remaining).toBe(30);
  expect(t.paused).toBe(false);
});

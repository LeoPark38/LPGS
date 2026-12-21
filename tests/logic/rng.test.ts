import { Rng } from '../../src/logic/rng';

test('same seed gives same sequence', () => {
  const a = new Rng(42), b = new Rng(42);
  expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
});

test('different seeds differ', () => {
  expect(new Rng(1).next()).not.toBe(new Rng(2).next());
});

test('int stays in inclusive range', () => {
  const r = new Rng(7);
  for (let i = 0; i < 1000; i++) {
    const v = r.int(-3, 3);
    expect(v).toBeGreaterThanOrEqual(-3);
    expect(v).toBeLessThanOrEqual(3);
    expect(Number.isInteger(v)).toBe(true);
  }
});

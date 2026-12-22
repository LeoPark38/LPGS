import { retry } from '../../src/online/retry';

test('retries after an error until the write goes through', async () => {
  let n = 0;
  const ok = await retry(async () => { if (++n < 3) throw new Error('network'); return true; }, () => true, 1);
  expect([ok, n]).toEqual([true, 3]);
});

test('a write that lost the race is not retried', async () => {
  let n = 0;
  expect(await retry(async () => { n++; return false; }, () => true, 1)).toBe(false);
  expect(n).toBe(1);
});

test('keeps trying until it is no longer needed', async () => {
  let n = 0;
  const fail = async (): Promise<boolean> => { n++; throw new Error('x'); };
  expect(await retry(fail, () => n < 12, 1)).toBeNull();
  expect(n).toBe(12);
});

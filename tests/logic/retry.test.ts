import { retryWrite } from '../../src/online/retry';

test('retries after an error until the write goes through', async () => {
  let n = 0;
  const ok = await retryWrite(async () => { if (++n < 3) throw new Error('network'); return true; }, () => true, 1);
  expect([ok, n]).toEqual([true, 3]);
});

test('a write that lost the race is not retried', async () => {
  let n = 0;
  expect(await retryWrite(async () => { n++; return false; }, () => true, 1)).toBe(false);
  expect(n).toBe(1);
});

test('gives up when no longer needed or after several tries', async () => {
  let n = 0;
  const fail = async () => { n++; throw new Error('x'); };
  expect(await retryWrite(fail, () => n < 2, 1)).toBe(false);
  expect(n).toBe(2);
  n = 0;
  expect(await retryWrite(fail, () => true, 1)).toBe(false);
  expect(n).toBe(5);
});

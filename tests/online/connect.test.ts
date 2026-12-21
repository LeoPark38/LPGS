import { get, ref, set } from 'firebase/database';
import { connectOnline } from '../../src/online/firebase';

test('anonymous sign-in and a round-trip write/read on the emulator', async () => {
  const { db, uid } = await connectOnline();
  expect(uid).toMatch(/.+/);
  await set(ref(db, `smoke/${uid}`), { ok: 1 });
  expect((await get(ref(db, `smoke/${uid}`))).val()).toEqual({ ok: 1 });
});

test('connectOnline returns the same session when called twice', async () => {
  expect((await connectOnline()).uid).toBe((await connectOnline()).uid);
});

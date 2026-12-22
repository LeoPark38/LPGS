import { get, ref, set } from 'firebase/database';
import { connectOnline } from '../../src/online/firebase';

test('anonymous sign-in and a round-trip write/read on the emulator', async () => {
  const { db, uid } = await connectOnline();
  expect(uid).toMatch(/.+/);
  const meta = ref(db, `rooms/smoke-${uid}/meta`); // 내가 방장인 방은 만들고 읽을 수 있다
  await set(meta, { status: 'waiting', players: { 0: uid } });
  expect((await get(meta)).val().status).toBe('waiting');
});

test('connectOnline returns the same session when called twice', async () => {
  expect((await connectOnline()).uid).toBe((await connectOnline()).uid);
});

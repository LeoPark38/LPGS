import { get, goOffline, ref } from 'firebase/database';
import {
  createRoom, joinByCode, quickMatch, startPresence, submitTurn, watchRoom,
} from '../../src/online/rooms';
import type { RoomDoc, TurnRecord } from '../../src/online/protocol';
import { clearDb, closeUsers, makeUser, sleep } from './helpers';

beforeEach(clearDb);
afterEach(closeUsers);

const skip = (n: number, by: 0 | 1): TurnRecord => ({ kind: 'skip', n, by, pos: { x: 100, y: 400, fuel: 50 } });

async function roomOf(o: { db: import('firebase/database').Database }, roomId: string): Promise<RoomDoc> {
  return (await get(ref(o.db, `rooms/${roomId}/meta`))).val();
}

test('create with code and join by code', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const { roomId, code } = await createRoom(a, true);
  expect(code).toMatch(/^[A-Z2-9]{5}$/);
  const joined = await joinByCode(b, code!);
  expect(joined).toEqual({ roomId });
  const room = await roomOf(a, roomId);
  expect(room.status).toBe('playing');
  expect(room.players[1]).toBe(b.uid);
});

test('joinByCode reports not-found and full', async () => {
  const a = await makeUser('a'), b = await makeUser('b'), c = await makeUser('c');
  expect(await joinByCode(b, 'ZZZZZ')).toEqual({ error: 'not-found' });
  const { code } = await createRoom(a, true);
  await joinByCode(b, code!);
  expect(await joinByCode(c, code!)).toEqual({ error: 'full' });
});

test('quick match pairs two users into one room', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const qa = quickMatch(a);
  await sleep(300);
  const qb = quickMatch(b);
  const [ra, rb] = await Promise.all([qa.result, qb.result]);
  expect(ra.roomId).toBe(rb.roomId);
  expect([ra.me, rb.me].sort()).toEqual([0, 1]);
});

test('three quick-matchers make exactly one pair', async () => {
  const users = await Promise.all(['a', 'b', 'c'].map(makeUser));
  const qs = users.map((u) => quickMatch(u));
  const settled: ({ roomId: string } | null)[] = [null, null, null];
  qs.forEach((q, i) => q.result.then((r) => { settled[i] = r; }, () => {}));
  await sleep(4000);
  const done = settled.filter((r) => r !== null) as { roomId: string }[];
  expect(done).toHaveLength(2);
  expect(done[0].roomId).toBe(done[1].roomId);
  await Promise.all(qs.map((q, i) => (settled[i] ? null : q.cancel())));
});

test('cancel removes the waiting slot', async () => {
  const a = await makeUser('a');
  const q = quickMatch(a);
  q.result.catch(() => {});
  await sleep(500);
  expect((await get(ref(a.db, 'lobby/waiting'))).val()?.uid).toBe(a.uid);
  await q.cancel();
  expect((await get(ref(a.db, 'lobby/waiting'))).exists()).toBe(false);
  await expect(q.result).rejects.toThrow('cancelled');
});

test('second write to the same turn is rejected', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const { roomId, code } = await createRoom(a, true);
  await joinByCode(b, code!);
  expect(await submitTurn(a, roomId, skip(1, 0))).toBe(true);
  expect(await submitTurn(b, roomId, { ...skip(1, 0), pos: { x: 999, y: 1, fuel: 0 } })).toBe(false);
  expect((await get(ref(a.db, `rooms/${roomId}/turns/1/pos/x`))).val()).toBe(100);
});

test('watchRoom delivers room and turns in order', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const { roomId, code } = await createRoom(a, true);
  await joinByCode(b, code!);
  for (const n of [1, 2, 3]) await submitTurn(a, roomId, skip(n, (n % 2 === 1 ? 0 : 1)));
  const seen: number[] = [];
  let room: RoomDoc | null = null;
  const stop = watchRoom(b, roomId, { onRoom: (r) => { room = r; }, onTurn: (t) => seen.push(t.n), onPresence: () => {} });
  await sleep(500);
  await submitTurn(b, roomId, skip(4, 1));
  await sleep(500);
  stop();
  expect(seen).toEqual([1, 2, 3, 4]);
  expect(room!.status).toBe('playing');
});

test('presence goes offline when a user disconnects', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const { roomId, code } = await createRoom(a, true);
  await joinByCode(b, code!);
  startPresence(a, roomId, 0);
  startPresence(b, roomId, 1);
  const states: { 0: boolean; 1: boolean }[] = [];
  const stop = watchRoom(a, roomId, { onRoom: () => {}, onTurn: () => {}, onPresence: (p) => states.push(p) });
  await sleep(800);
  expect(states.at(-1)).toEqual({ 0: true, 1: true });
  goOffline(b.db);
  await sleep(1500);
  stop();
  expect(states.at(-1)).toEqual({ 0: true, 1: false });
});

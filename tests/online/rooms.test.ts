import { get, goOffline, goOnline, ref } from 'firebase/database';
import {
  createRoom, joinByCode, quickMatch, startPresence, submitTurn, watchRoom,
} from '../../src/online/rooms';
import { RULES_VERSION, type RoomDoc, type TurnRecord } from '../../src/online/protocol';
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
  expect((await get(ref(a.db, `lobby/v${RULES_VERSION}`))).val()?.uid).toBe(a.uid);
  await q.cancel();
  expect((await get(ref(a.db, `lobby/v${RULES_VERSION}`))).exists()).toBe(false);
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

// ---- 검토에서 나온 문제 재현 ----
import { set as dbSet } from 'firebase/database';
import { declareWinner } from '../../src/online/rooms';
import { ONLINE } from '../../src/config/balance';

test('the losing turn writer never sees its own record', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const { roomId, code } = await createRoom(a, true);
  await joinByCode(b, code!);
  const seenByA: number[] = [];
  const stop = watchRoom(a, roomId, { onRoom: () => {}, onTurn: (t) => seenByA.push(t.pos.x), onPresence: () => {} });
  await sleep(300);
  // 상대(B) 기록이 서버에는 있지만 A에게는 아직 안 온 상태(A가 잠깐 끊김)에서 A가 쓴다
  goOffline(a.db);
  const bOk = await submitTurn(b, roomId, { ...skip(1, 0), pos: { x: 2, y: 1, fuel: 0 } });
  const aWrite = submitTurn(a, roomId, { ...skip(1, 0), pos: { x: 1, y: 1, fuel: 0 } });
  await sleep(300);
  goOnline(a.db);
  const aOk = await aWrite;
  await sleep(500);
  stop();
  const stored = (await get(ref(a.db, `rooms/${roomId}/turns/1/pos/x`))).val();
  expect(bOk !== aOk).toBe(true);
  expect(seenByA).toEqual([stored]); // A는 서버에 남은 기록 하나만 본다
});

test('cancel right after starting leaves no lobby entry and no room', async () => {
  const a = await makeUser('a');
  const q = quickMatch(a);
  q.result.catch(() => {});
  await q.cancel();
  await sleep(1500);
  expect((await get(ref(a.db, `lobby/v${RULES_VERSION}`))).exists()).toBe(false);
  const admin = await fetch(`http://127.0.0.1:9000/rooms.json?ns=demo-boomcrash-default-rtdb`, { headers: { Authorization: 'Bearer owner' } });
  expect(await admin.json()).toBeNull();
});

test('a cancelled matcher does not steal a waiting host', async () => {
  const h = await makeUser('h'), x = await makeUser('x');
  const qh = quickMatch(h);
  qh.result.catch(() => {});
  await sleep(800);
  const qx = quickMatch(x);
  qx.result.catch(() => {});
  await qx.cancel();
  await sleep(1500);
  const waiting = (await get(ref(h.db, `lobby/v${RULES_VERSION}`))).val();
  const matched = await Promise.race([qh.result.then(() => true, () => false), sleep(10).then(() => false)]);
  expect(waiting?.uid === h.uid || matched).toBe(true);
  await qh.cancel();
});

test('a host whose lobby slot was taken re-queues and gets matched', async () => {
  const saved = ONLINE.LOBBY_REFRESH_SEC;
  ONLINE.LOBBY_REFRESH_SEC = 1;
  try {
    const a = await makeUser('a'), c = await makeUser('c');
    const qa = quickMatch(a);
    await sleep(800);
    const { roomId } = await createRoom(c, false);
    await dbSet(ref(c.db, `lobby/v${RULES_VERSION}`), { uid: c.uid, roomId, at: Date.now() + 10_000 }); // A의 자리를 덮어씀
    const r = await Promise.race([qa.result, sleep(6000).then(() => null)]);
    expect(r).toEqual({ roomId, me: 1 });
  } finally {
    ONLINE.LOBBY_REFRESH_SEC = saved;
  }
});

test('the first declared result is final', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const { roomId, code } = await createRoom(a, true);
  await joinByCode(b, code!);
  expect(await declareWinner(b, roomId, 1, 0)).toBe(true);
  expect(await declareWinner(a, roomId, 0, null)).toBe(false);
  const raw = (await get(ref(a.db, `rooms/${roomId}/meta`))).val();
  expect(raw.result).toEqual({ winner: 1, forfeitBy: 0 });
  expect(raw.status).toBe('over');
});

// ---- 버전이 다른 앱 ----
test('a room made by another rules version cannot be joined', async () => {
  const a = await makeUser('a'), b = await makeUser('b');
  const { roomId, code } = await createRoom(a, true);
  const url = `http://127.0.0.1:9000/rooms/${roomId}/meta/version.json?ns=demo-boomcrash-default-rtdb`;
  await fetch(url, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: String(RULES_VERSION + 1) });
  expect(await joinByCode(b, code!)).toEqual({ error: 'version' });
  expect((await roomOf(a, roomId)).players[1]).toBeUndefined();
});

test('quick match ignores people waiting on another rules version', async () => {
  const a = await makeUser('a'), old = await makeUser('old');
  await dbSet(ref(old.db, `lobby/v${RULES_VERSION + 1}`), { uid: old.uid, roomId: 'other', at: Date.now() });
  const q = quickMatch(a);
  q.result.catch(() => {});
  await sleep(700);
  expect((await get(ref(a.db, `lobby/v${RULES_VERSION}`))).val()?.uid).toBe(a.uid);
  await q.cancel();
});

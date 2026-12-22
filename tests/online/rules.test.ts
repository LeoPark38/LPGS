import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { get, ref, set } from 'firebase/database';

let env: RulesTestEnvironment;
const ROOM = 'r1';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-boomcrash',
    database: { rules: readFileSync('database.rules.json', 'utf8'), host: '127.0.0.1', port: 9000 },
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await set(ref(ctx.database(), `rooms/${ROOM}/meta`), {
      status: 'playing', createdAt: 1, setup: { seed: 1, style: 'hills', firstPlayer: 0 }, players: { 0: 'alice', 1: 'bob' },
    });
    await set(ref(ctx.database(), `rooms/${ROOM}/turns/1`), { kind: 'skip', n: 1, by: 0 });
  });
});

const db = (uid: string | null) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).database();

test('outsider cannot write turns or presence of a room', async () => {
  await assertFails(set(ref(db('eve'), `rooms/${ROOM}/turns/2`), { kind: 'skip' }));
  await assertFails(set(ref(db('eve'), `rooms/${ROOM}/presence/1`), { online: true }));
});

test('outsider cannot take an occupied player slot or read a playing room', async () => {
  await assertFails(set(ref(db('eve'), `rooms/${ROOM}/meta/players/1`), 'eve'));
  await assertFails(get(ref(db('eve'), `rooms/${ROOM}`)));
});

test('a turn cannot be overwritten', async () => {
  await assertFails(set(ref(db('alice'), `rooms/${ROOM}/turns/1`), { kind: 'skip', n: 1, by: 1 }));
});

test('unauthenticated users cannot read rooms or codes', async () => {
  await assertFails(get(ref(db(null), `rooms/${ROOM}`)));
  await assertFails(get(ref(db(null), 'codes/ABCDE')));
});

test('members can write turns and their own presence only', async () => {
  await assertSucceeds(set(ref(db('bob'), `rooms/${ROOM}/turns/2`), { kind: 'skip', n: 2, by: 1 }));
  await assertSucceeds(set(ref(db('bob'), `rooms/${ROOM}/presence/1`), { online: true }));
  await assertFails(set(ref(db('bob'), `rooms/${ROOM}/presence/0`), { online: false }));
});

test('only the host can delete the room', async () => {
  await assertFails(set(ref(db('bob'), `rooms/${ROOM}`), null));
  await assertSucceeds(set(ref(db('alice'), `rooms/${ROOM}`), null));
});

test('a result is write-once and freezes the turns', async () => {
  await assertSucceeds(set(ref(db('bob'), `rooms/${ROOM}/meta/result`), { winner: 1 }));
  await assertFails(set(ref(db('alice'), `rooms/${ROOM}/meta/result`), { winner: 0 }));
  await assertFails(set(ref(db('alice'), `rooms/${ROOM}/turns/2`), { kind: 'skip', n: 2, by: 0 }));
});

test('the quick-match slot only accepts version keys and well-formed entries', async () => {
  const entry = { uid: 'alice', roomId: 'r9', at: 1 };
  await assertSucceeds(set(ref(db('alice'), 'lobby/v1'), entry));
  await assertFails(set(ref(db('alice'), 'lobby/anything'), entry));
  await assertFails(set(ref(db('alice'), 'lobby/v2'), { uid: 'alice', at: 1 }));
  await assertSucceeds(set(ref(db('alice'), 'lobby/v1'), null));
});

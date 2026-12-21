import { Match } from '../../src/logic/match';
import { Rng } from '../../src/logic/rng';
import type { MatchSetup, ShotInput } from '../../src/logic/types';
import { applyRecord, makeCode, makeSetup, replay, shotRecord, skipRecord, type TurnRecord } from '../../src/online/protocol';
import { ONLINE } from '../../src/config/balance';

const SETUP: MatchSetup = { seed: 77, style: 'hills', firstPlayer: 0 };

type Step = { move?: -1 | 1; shot?: ShotInput };
const STEPS: Step[] = [
  { move: 1, shot: { weapon: 'basic', angleDeg: 55, power: 70 } },
  { move: -1 },                                                   // 이동만 하고 시간 초과
  { shot: { weapon: 'blast', angleDeg: 125, power: 65 } },
  { move: 1, shot: { weapon: 'drill', angleDeg: 70, power: 40 } },
  {},                                                             // 아무것도 안 하고 시간 초과
  { shot: { weapon: 'basic', angleDeg: 110, power: 75 } },
];

/** 실제 대전처럼 진행하며 기록을 모은다 */
function playLive(): { live: Match; records: TurnRecord[] } {
  const live = new Match(SETUP);
  const records: TurnRecord[] = [];
  for (const s of STEPS) {
    if (live.winner !== null) break;
    if (s.move) live.move(s.move, 0.5);
    if (s.shot) {
      const r = live.computeShot(s.shot);
      records.push(shotRecord(live, r));
      live.applyShot(r);
    } else {
      records.push(skipRecord(live));
      live.skipTurn();
    }
  }
  return { live, records };
}

function snapshot(m: Match) {
  return { tanks: m.tanks, mask: m.terrain.mask, current: m.current, turnNumber: m.turnNumber, wind: m.wind, winner: m.winner };
}

/** Firebase처럼 null 값과 빈 배열을 지운다 */
function firebaseShape<T>(v: T): T {
  return JSON.parse(JSON.stringify(v), (_k, x) => (x === null || (Array.isArray(x) && x.length === 0) ? undefined : x));
}

test('makeCode uses only the safe alphabet and length', () => {
  const rng = new Rng(3);
  for (let i = 0; i < 200; i++) {
    const c = makeCode(rng);
    expect(c).toHaveLength(ONLINE.CODE_LENGTH);
    for (const ch of c) expect(ONLINE.CODE_ALPHABET).toContain(ch);
    expect(c).not.toMatch(/[0O1IL]/);
  }
});

test('makeSetup is deterministic for the same rng seed', () => {
  expect(makeSetup(new Rng(5))).toEqual(makeSetup(new Rng(5)));
});

test('replaying the same records gives identical state', () => {
  const { live, records } = playLive();
  expect(records.length).toBeGreaterThanOrEqual(4);
  expect(snapshot(replay(SETUP, records))).toEqual(snapshot(live));
});

test('records survive the Firebase storage shape', () => {
  const { live, records } = playLive();
  expect(snapshot(replay(SETUP, firebaseShape(records)))).toEqual(snapshot(live));
});

test('shot records carry no path', () => {
  const { records } = playLive();
  for (const r of records) if (r.kind === 'shot') expect('path' in r.result).toBe(false);
});

test('applyRecord rejects out-of-order records', () => {
  const { records } = playLive();
  const m = new Match(SETUP);
  expect(() => applyRecord(m, records[1])).toThrow('out of order');
  expect(() => applyRecord(m, { ...records[0], by: 1 })).toThrow('out of order');
});

test('opponent move is applied from pos before the shot', () => {
  const live = new Match(SETUP);
  live.move(1, 0.5);
  const movedX = live.tanks[0].x;
  const r = live.computeShot({ weapon: 'basic', angleDeg: 55, power: 70 });
  const rec = shotRecord(live, r);
  expect(rec.pos.x).toBe(movedX);
  const other = new Match(SETUP);
  applyRecord(other, rec);
  live.applyShot(r);
  expect(other.tanks).toEqual(live.tanks);
});

test('skip record keeps moved position', () => {
  const live = new Match(SETUP);
  live.move(1, 0.5);
  const rec = skipRecord(live);
  const other = new Match(SETUP);
  applyRecord(other, rec);
  expect(other.tanks[0].x).toBe(live.tanks[0].x);
  expect(other.tanks[0].fuel).toBe(live.tanks[0].fuel);
  expect(other.current).toBe(1);
});

test('replay ignores holes from a Firebase array read', () => {
  const { live, records } = playLive();
  const sparse = [undefined, ...records] as unknown as TurnRecord[]; // get(turns).val() 은 0번이 빈 배열
  expect(snapshot(replay(SETUP, sparse))).toEqual(snapshot(live));
});

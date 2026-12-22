// 온라인 대전 동기화 규칙 (순수 로직, Firebase 모름)
import { Match, type ShotResult } from '../logic/match';
import type { Rng } from '../logic/rng';
import type { MatchSetup, PlayerIndex, ShotInput, TerrainStyle, Winner } from '../logic/types';
import { ONLINE } from '../config/balance';

/**
 * 온라인에서 함께 할 수 있는 버전. 규칙·수치·지형 생성이 바뀌면 1 올린다
 * (잊으면 tests/logic/rulesVersion.test.ts 가 실패한다). 다른 버전끼리는 매칭되지 않는다.
 */
export const RULES_VERSION = 1;

export type RoomStatus = 'waiting' | 'playing' | 'over';
export interface TankPos { x: number; y: number; fuel: number }
export type ShotOutcome = Omit<ShotResult, 'path'>;

/** 한 턴의 기록. 방마다 turns/{n} 에 한 번만 쓴다. at 은 서버가 받은 시각(ms). */
export type TurnRecord =
  | { kind: 'shot'; n: number; by: PlayerIndex; pos: TankPos; input: ShotInput; result: ShotOutcome; at?: number }
  | { kind: 'skip'; n: number; by: PlayerIndex; pos: TankPos; at?: number };

export interface RoomDoc {
  version: number;
  status: RoomStatus;
  createdAt: number;
  code: string | null;
  setup: MatchSetup;
  players: { 0: string; 1: string | null };
  winner: Winner;
  forfeitBy: PlayerIndex | null;
}

const STYLES: TerrainStyle[] = ['hills', 'valley', 'mountain'];

export function makeSetup(rng: Rng): MatchSetup {
  return {
    seed: rng.int(0, 2 ** 31 - 1),
    style: STYLES[rng.int(0, STYLES.length - 1)],
    firstPlayer: rng.int(0, 1) as PlayerIndex,
  };
}

export function makeCode(rng: Rng): string {
  let code = '';
  for (let i = 0; i < ONLINE.CODE_LENGTH; i++) code += ONLINE.CODE_ALPHABET[rng.int(0, ONLINE.CODE_ALPHABET.length - 1)];
  return code;
}

function currentPos(m: Match): TankPos {
  const t = m.tanks[m.current];
  return { x: t.x, y: t.y, fuel: t.fuel };
}

/** applyShot 하기 전에 만든다 (n·by·pos 가 쏘는 순간 기준). */
export function shotRecord(m: Match, result: ShotResult): TurnRecord {
  const { path: _path, ...outcome } = result;
  return { kind: 'shot', n: m.turnNumber, by: m.current, pos: currentPos(m), input: result.input, result: outcome };
}

/** skipTurn 하기 전에 만든다. */
export function skipRecord(m: Match): TurnRecord {
  return { kind: 'skip', n: m.turnNumber, by: m.current, pos: currentPos(m) };
}

/** 기록 하나를 Match에 적용. Firebase는 null·빈 배열을 저장하지 않으므로 기본값을 채운다. */
export function applyRecord(m: Match, r: TurnRecord): void {
  if (r.n !== m.turnNumber || r.by !== m.current) throw new Error('out of order');
  m.placeTank(r.pos);
  if (r.kind === 'skip') {
    m.skipTurn();
    return;
  }
  const o = r.result;
  m.applyShot({
    input: r.input, shooter: o.shooter, path: [],
    impact: o.impact ?? null, carves: o.carves ?? [], damage: o.damage ?? [0, 0],
    tanksAfter: o.tanksAfter, winner: o.winner ?? null,
  });
}

/** 처음부터 기록을 순서대로 적용한 Match (재접속 복원용) */
export function replay(setup: MatchSetup, records: TurnRecord[]): Match {
  const m = new Match(setup);
  // Firebase에서 배열로 읽으면 0번 칸이 비어 있으므로 빈 칸은 건너뛴다
  for (const r of records.filter(Boolean).sort((a, b) => a.n - b.n)) applyRecord(m, r);
  return m;
}

import type { Match } from './match';
import { moveTank } from './match';
import { simulateShot } from './physics';
import type { Rng } from './rng';
import type { ShotInput, TankState } from './types';
import { AI, MIN_POWER, MOVE_SPEED, TANK_RADIUS } from '../config/balance';

export type Difficulty = 'easy' | 'normal' | 'hard';
export interface AiAction { moveDir: -1 | 0 | 1; moveSeconds: number; shot: ShotInput }

interface Aim { angleDeg: number; power: number; miss: number }

/** 컴퓨터 차례의 행동을 고른다. match는 바꾸지 않는다. */
export function chooseAction(match: Match, difficulty: Difficulty, rng: Rng): AiAction {
  const meIdx = match.current, enemyIdx = meIdx === 0 ? 1 : 0;
  const me = match.tanks[meIdx];

  let best = bestAim(match, match.tanks, meIdx, enemyIdx);
  let moveDir: -1 | 0 | 1 = 0, moveSeconds = 0;

  // 잘 안 맞으면 상대 쪽으로 연료만큼 이동한 위치에서 다시 찾아 더 나은 쪽을 고른다.
  if (best.miss > TANK_RADIUS * 3 && me.fuel > 0) {
    const dir: -1 | 1 = match.tanks[enemyIdx].x > me.x ? 1 : -1;
    const seconds = me.fuel / MOVE_SPEED;
    const moved = moveTank(match.terrain, me, dir, seconds);
    if (moved.x !== me.x) {
      const tanks = match.tanks.map((t, i) => (i === meIdx ? moved : t));
      const after = bestAim(match, tanks, meIdx, enemyIdx);
      if (after.miss < best.miss) { best = after; moveDir = dir; moveSeconds = seconds; }
    }
  }

  const weapon = match.canFire('blast') && rng.next() < 0.3 ? 'blast' : 'basic';
  const noise = AI[difficulty];
  const angleDeg = clamp(best.angleDeg + rng.range(-noise.angleNoise, noise.angleNoise), 0, 180);
  const power = Math.round(clamp(best.power + rng.range(-noise.powerNoise, noise.powerNoise), MIN_POWER, 100));
  return { moveDir, moveSeconds, shot: { weapon, angleDeg, power } };
}

/**
 * 상대 방향의 각도·힘 중 착탄이 상대에 가장 가까운 조합.
 * 계산을 줄이려고 먼저 성기게(10°, 힘 5) 훑은 뒤, 가장 좋은 곳 주변만 촘촘히(1°, 힘 1) 다시 본다.
 */
function bestAim(match: Match, tanks: TankState[], meIdx: number, enemyIdx: number): Aim {
  const me = tanks[meIdx], enemy = tanks[enemyIdx];
  const [a0, a1] = enemy.x > me.x ? [15, 85] : [95, 165];
  const missOf = (angleDeg: number, power: number): number => {
    const tr = simulateShot(match.terrain, tanks, me, { weapon: 'basic', angleDeg, power }, match.wind);
    if (tr.hitTank === enemy.id) return 0;
    return tr.impact ? Math.hypot(tr.impact.x - enemy.x, tr.impact.y - enemy.y) : Infinity;
  };
  const search = (angles: number[], powers: number[], start: Aim): Aim => {
    let best = start;
    for (const angleDeg of angles) {
      for (const power of powers) {
        const miss = missOf(angleDeg, power);
        if (miss < best.miss) best = { angleDeg, power, miss };
      }
    }
    return best;
  };
  const coarse = search(range(a0, a1, 10), range(20, 100, 5), { angleDeg: (a0 + a1) / 2, power: 60, miss: Infinity });
  if (coarse.miss === 0) return coarse;
  return search(
    range(Math.max(a0, coarse.angleDeg - 5), Math.min(a1, coarse.angleDeg + 5), 1),
    range(Math.max(20, coarse.power - 5), Math.min(100, coarse.power + 5), 1),
    coarse,
  );
}

function range(from: number, to: number, step: number): number[] {
  const out: number[] = [];
  for (let v = from; v <= to; v += step) out.push(v);
  return out;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

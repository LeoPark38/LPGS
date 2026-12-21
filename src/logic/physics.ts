import type { Terrain } from './terrain';
import type { PlayerIndex, ShotInput, TankState, Vec } from './types';
import {
  GRAVITY, POWER_TO_SPEED, SIM_DT, SIM_MAX_STEPS, SIM_SUBSTEPS, TANK_RADIUS, WIND_ACCEL, WORLD_H, WORLD_W,
} from '../config/balance';

const MUZZLE_OFFSET = TANK_RADIUS + 10;
const SELF_HIT_GRACE_STEPS = 5;

export interface Trajectory { path: Vec[]; impact: Vec | null; hitTank: PlayerIndex | null }

/** 탱크 중심에서 각도 방향으로 포신 끝 위치 */
export function muzzlePosition(shooter: TankState, angleDeg: number): Vec {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: shooter.x + Math.cos(rad) * MUZZLE_OFFSET, y: shooter.y - Math.sin(rad) * MUZZLE_OFFSET };
}

/** 포탄 비행을 고정 시간 간격으로 계산한다. 상태를 바꾸지 않는다. */
export function simulateShot(
  terrain: Terrain, tanks: readonly TankState[], shooter: TankState, input: ShotInput, wind: number,
): Trajectory {
  const rad = (input.angleDeg * Math.PI) / 180;
  const speed = input.power * POWER_TO_SPEED;
  let { x, y } = muzzlePosition(shooter, input.angleDeg);
  let vx = Math.cos(rad) * speed, vy = -Math.sin(rad) * speed;
  const path: Vec[] = [{ x, y }];
  const r2 = TANK_RADIUS * TANK_RADIUS;

  for (let step = 1; step <= SIM_MAX_STEPS; step++) {
    vx += wind * WIND_ACCEL * SIM_DT;
    vy += GRAVITY * SIM_DT;
    const px = x, py = y;
    x += vx * SIM_DT;
    y += vy * SIM_DT;

    // 이전 위치와 새 위치 사이를 나눠서 충돌을 검사한다.
    for (let s = 1; s <= SIM_SUBSTEPS; s++) {
      const k = s / SIM_SUBSTEPS;
      const qx = px + (x - px) * k, qy = py + (y - py) * k;
      if (qx < 0 || qx >= WORLD_W || qy >= WORLD_H) return { path, impact: null, hitTank: null };
      for (const t of tanks) {
        if (!t.alive) continue;
        if (t.id === shooter.id && step <= SELF_HIT_GRACE_STEPS) continue;
        const dx = qx - t.x, dy = qy - t.y;
        if (dx * dx + dy * dy <= r2) return hitAt(path, qx, qy, t.id);
      }
      if (terrain.isSolid(qx, qy)) return hitAt(path, qx, qy, null);
    }
    path.push({ x, y });
  }
  return { path, impact: null, hitTank: null };
}

function hitAt(path: Vec[], x: number, y: number, hitTank: PlayerIndex | null): Trajectory {
  const impact = { x, y };
  path.push(impact);
  return { path, impact, hitTank };
}

import { Rng } from './rng';
import { Terrain } from './terrain';
import { simulateShot } from './physics';
import type { Carve, MatchSetup, PlayerIndex, ShotInput, TankState, Vec, WeaponId, Winner } from './types';
import {
  FALL_DMG_PER_PX, FALL_SAFE_PX, FUEL_MAX, MAX_CLIMB_PX, MAX_HP, MAX_STEP_DROP_PX, MOVE_SPEED, TANK_RADIUS, WEAPONS,
  WIND_MAX, WIND_STEP, WORLD_W,
} from '../config/balance';

export interface ShotResult {
  input: ShotInput;
  shooter: PlayerIndex;
  path: Vec[];
  impact: Vec | null;
  carves: Carve[];
  /** 이번 발사로 각 탱크가 잃은 체력 (폭발 + 낙하) */
  damage: [number, number];
  tanksAfter: [TankState, TankState];
  winner: Winner;
}

/** 폭발 한 번이 탱크 하나에 주는 피해. 직격이면 무기 피해 전부. */
export function explosionDamage(t: TankState, impact: Vec, weapon: WeaponId, direct: boolean): number {
  const w = WEAPONS[weapon];
  if (direct) return w.damage;
  const d = Math.hypot(t.x - impact.x, t.y - impact.y);
  const reach = w.radius + TANK_RADIUS;
  return d < reach ? Math.round(w.damage * (1 - d / reach)) : 0;
}

/**
 * 탱크가 x에 있을 때 딛는 지면 y: 탱크 아래 가운데 절반 폭의 열 중 가장 높은 지면.
 * 모든 열에 땅이 없으면 null (낙사).
 */
export function supportY(terrain: Terrain, x: number): number | null {
  let best: number | null = null;
  for (let cx = Math.round(x - TANK_RADIUS / 2); cx <= Math.round(x + TANK_RADIUS / 2); cx++) {
    const s = terrain.surfaceY(cx);
    if (s !== null && (best === null || s < best)) best = s;
  }
  return best;
}

/** 탱크를 dt초 동안 dir 방향으로 움직인 결과 (원본은 바꾸지 않음). 연료·경사·구멍·맵 끝 규칙 적용. */
export function moveTank(terrain: Terrain, tank: TankState, dir: -1 | 1, dt: number): TankState {
  const t = { ...tank };
  if (!t.alive) return t;
  let left = Math.min(t.fuel, MOVE_SPEED * dt);
  while (left > 0) {
    const step = Math.min(1, left);
    const nx = Math.min(WORLD_W - TANK_RADIUS, Math.max(TANK_RADIUS, t.x + dir * step));
    if (nx === t.x) break;
    const surface = supportY(terrain, nx);
    if (surface === null) break; // 바닥 없는 구멍으로는 걸어가지 않는다
    const rise = t.y + TANK_RADIUS - surface; // +: 오르막, -: 내리막
    if (rise > MAX_CLIMB_PX || -rise > MAX_STEP_DROP_PX) break; // 벽은 못 오르고, 낭떠러지로는 안 내려감
    t.fuel -= Math.abs(nx - t.x);
    t.x = nx;
    t.y = surface - TANK_RADIUS;
    left -= step;
  }
  t.fuel = Math.max(0, t.fuel);
  return t;
}

/** 탱크 복사 (structuredClone 은 업데이트가 안 된 오래된 폰의 웹뷰에 없다) */
function copyTanks(tanks: [TankState, TankState]): [TankState, TankState] {
  const copy = (t: TankState): TankState => ({ ...t, ammo: { ...t.ammo } });
  return [copy(tanks[0]), copy(tanks[1])];
}

/** 한 판의 진행 상태와 규칙 */
export class Match {
  readonly setup: MatchSetup;
  readonly terrain: Terrain;
  tanks: [TankState, TankState];
  current: PlayerIndex;
  wind: number;
  turnNumber = 1;
  winner: Winner = null;
  private readonly rng: Rng;

  constructor(setup: MatchSetup) {
    this.setup = setup;
    this.terrain = Terrain.generate(setup.seed, setup.style);
    this.rng = new Rng(setup.seed);
    this.tanks = [this.spawnTank(0), this.spawnTank(1)];
    this.current = setup.firstPlayer;
    this.wind = this.rng.int(-WIND_MAX, WIND_MAX);
  }

  /** 온라인 기록 적용 전용: 현재 플레이어 탱크 위치·연료를 그대로 설정한다(검증 없음). */
  placeTank(pos: { x: number; y: number; fuel: number }): void {
    const t = this.tanks[this.current];
    t.x = pos.x;
    t.y = pos.y;
    t.fuel = pos.fuel;
  }

  canFire(weapon: WeaponId): boolean {
    if (this.winner !== null) return false;
    const ammo = this.tanks[this.current].ammo[weapon];
    return ammo === -1 || ammo > 0;
  }

  move(dir: -1 | 1, dt: number): void {
    if (this.winner !== null) return;
    this.tanks[this.current] = moveTank(this.terrain, this.tanks[this.current], dir, dt);
  }

  computeShot(input: ShotInput): ShotResult {
    const shooter = this.current;
    const tanks = copyTanks(this.tanks);
    const ammo = tanks[shooter].ammo;
    if (ammo[input.weapon] > 0) ammo[input.weapon]--;

    const tr = simulateShot(this.terrain, this.tanks, this.tanks[shooter], input, this.wind);
    const damage: [number, number] = [0, 0];
    const carves: Carve[] = [];
    const terrain = this.terrain.clone();

    if (tr.impact) {
      for (const t of tanks) {
        if (!t.alive) continue;
        damage[t.id] += explosionDamage(t, tr.impact, input.weapon, tr.hitTank === t.id);
      }
      const carve = { x: tr.impact.x, y: tr.impact.y, r: WEAPONS[input.weapon].carve };
      carves.push(carve);
      terrain.carve(carve);
    }

    for (const t of tanks) {
      if (!t.alive) continue;
      const surface = supportY(terrain, t.x);
      if (surface === null) { t.fellOut = true; continue; }
      const fall = surface - TANK_RADIUS - t.y;
      if (fall > 0) {
        t.y += fall;
        if (fall > FALL_SAFE_PX) damage[t.id] += Math.round((fall - FALL_SAFE_PX) * FALL_DMG_PER_PX);
      }
    }

    for (const t of tanks) {
      if (!t.alive) continue;
      t.hp = Math.max(0, t.hp - damage[t.id]);
      if (t.hp <= 0 || t.fellOut) t.alive = false;
    }

    const [a, b] = [tanks[0].alive, tanks[1].alive];
    const winner: Winner = !a && !b ? 'draw' : !a ? 1 : !b ? 0 : null;
    return { input, shooter, path: tr.path, impact: tr.impact, carves, damage, tanksAfter: tanks, winner };
  }

  applyShot(result: ShotResult): void {
    for (const c of result.carves) this.terrain.carve(c);
    this.tanks = copyTanks(result.tanksAfter);
    this.winner = result.winner;
    if (this.winner === null) this.nextTurn();
  }

  fire(input: ShotInput): ShotResult {
    if (this.winner !== null) throw new Error('match over');
    if (!this.canFire(input.weapon)) throw new Error('no ammo');
    const result = this.computeShot(input);
    this.applyShot(result);
    return result;
  }

  skipTurn(): void {
    if (this.winner === null) this.nextTurn();
  }

  private nextTurn(): void {
    this.current = this.current === 0 ? 1 : 0;
    this.turnNumber++;
    this.tanks[this.current].fuel = FUEL_MAX;
    this.wind = Math.max(-WIND_MAX, Math.min(WIND_MAX, this.wind + this.rng.int(-WIND_STEP, WIND_STEP)));
  }

  private spawnTank(id: PlayerIndex): TankState {
    const x = this.terrain.spawnX[id];
    return {
      id, x, y: this.terrain.surfaceY(x)! - TANK_RADIUS, hp: MAX_HP, fuel: FUEL_MAX,
      ammo: { basic: WEAPONS.basic.ammo, blast: WEAPONS.blast.ammo, drill: WEAPONS.drill.ammo },
      alive: true, fellOut: false,
    };
  }
}

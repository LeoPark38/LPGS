import { Terrain } from '../../src/logic/terrain';
import type { PlayerIndex, TankState } from '../../src/logic/types';
import { FUEL_MAX, MAX_HP, TANK_RADIUS, WEAPONS } from '../../src/config/balance';

export const FLAT_Y = 600;

/** y >= FLAT_Y 가 모두 땅인 평평한 지형 */
export function makeFlat(): Terrain {
  const t = Terrain.generate(1, 'hills');
  for (let y = 0; y < t.height; y++) t.mask.fill(y >= FLAT_Y ? 1 : 0, y * t.width, (y + 1) * t.width);
  t.version++;
  return t;
}

export function makeTank(id: PlayerIndex, x: number, y = FLAT_Y - TANK_RADIUS): TankState {
  return {
    id, x, y, hp: MAX_HP, fuel: FUEL_MAX,
    ammo: { basic: WEAPONS.basic.ammo, blast: WEAPONS.blast.ammo, drill: WEAPONS.drill.ammo },
    alive: true, fellOut: false,
  };
}

/** 기존 지형을 그 자리에서 평평하게 만든다 (y >= FLAT_Y 가 땅). */
export function flatten(t: Terrain): void {
  for (let y = 0; y < t.height; y++) t.mask.fill(y >= FLAT_Y ? 1 : 0, y * t.width, (y + 1) * t.width);
  t.version++;
}

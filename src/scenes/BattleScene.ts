import * as Phaser from 'phaser';
import { Terrain } from '../logic/terrain';
import type { PlayerIndex, TankState } from '../logic/types';
import { TerrainView } from '../render/terrainView';
import { TankView } from '../render/tankView';
import { FUEL_MAX, MAX_HP, SPAWN_X, TANK_RADIUS, WEAPONS, WORLD_W } from '../config/balance';

export class BattleScene extends Phaser.Scene {
  constructor() {
    super('Battle');
  }

  create(): void {
    const seed = Date.now() >>> 0;
    const terrain = Terrain.generate(seed, 'hills');
    const terrainView = new TerrainView(this, terrain);

    // 임시: Match(Task 5)가 생기기 전까지 탱크를 여기서 직접 배치한다.
    const tanks = ([0, 1] as PlayerIndex[]).map((id): TankState => {
      const x = Math.round(SPAWN_X[id] * WORLD_W);
      return {
        id, x, y: terrain.surfaceY(x)! - TANK_RADIUS, hp: MAX_HP, fuel: FUEL_MAX,
        ammo: { basic: WEAPONS.basic.ammo, blast: WEAPONS.blast.ammo, drill: WEAPONS.drill.ammo },
        alive: true, fellOut: false,
      };
    });
    const views = tanks.map((t) => new TankView(this, t.id));
    views.forEach((v, i) => v.sync(tanks[i], null));

    // 임시 동작 확인용: 클릭한 곳의 땅을 파낸다. (Task 8에서 제거)
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      terrain.carve({ x: p.worldX, y: p.worldY, r: 40 });
      terrainView.sync();
    });
  }
}

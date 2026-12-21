import * as Phaser from 'phaser';
import type { PlayerIndex, TankState } from '../logic/types';
import { COLORS } from '../config/assets';
import { TANK_RADIUS } from '../config/balance';

const BARREL_LENGTH = 26;
const DEFAULT_ANGLE: Record<PlayerIndex, number> = { 0: 45, 1: 135 };

/** 임시 탱크 그래픽: 동그란 몸통 + 포신. */
export class TankView {
  private readonly g: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene, private readonly id: PlayerIndex) {
    this.g = scene.add.graphics();
  }

  sync(t: TankState, aimAngleDeg: number | null): void {
    this.g.clear();
    this.g.setVisible(t.alive);
    if (!t.alive) return;
    const rad = Phaser.Math.DegToRad(aimAngleDeg ?? DEFAULT_ANGLE[this.id]);
    this.g.lineStyle(6, 0x333333, 1)
      .lineBetween(t.x, t.y, t.x + Math.cos(rad) * BARREL_LENGTH, t.y - Math.sin(rad) * BARREL_LENGTH);
    this.g.fillStyle(COLORS.tanks[this.id], 1).fillCircle(t.x, t.y, TANK_RADIUS);
    this.g.lineStyle(2, 0x000000, 0.4).strokeCircle(t.x, t.y, TANK_RADIUS);
  }
}

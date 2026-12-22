import type * as Phaser from 'phaser';
import { WORLD_W } from '../config/balance';

const EASE_PER_SEC = 7; // 클수록 빨리 따라감

/** 넓은 맵에서 보이는 부분을 좌우로 옮긴다: 자동으로 따라가기 + 손으로 끌기 */
export class BattleCamera {
  private x = 0;
  /** 화면 가운데에 두려는 맵 x (없으면 그대로 멈춤) */
  private target: number | null = null;

  constructor(private readonly cam: Phaser.Cameras.Scene2D.Camera) {}

  /** 부드럽게 이 위치를 화면 가운데로 */
  focus(worldX: number): void { this.target = worldX; }

  /** 바로 이 위치를 화면 가운데로 */
  jump(worldX: number): void {
    this.target = null;
    this.x = this.clamp(worldX - this.cam.width / 2);
    this.apply();
  }

  /** 손으로 끌기: 자동으로 따라가던 것은 멈춘다 */
  pan(dx: number): void {
    this.target = null;
    this.x = this.clamp(this.x + dx);
    this.apply();
  }

  update(dt: number): void {
    if (this.target !== null) {
      const goal = this.clamp(this.target - this.cam.width / 2);
      this.x += (goal - this.x) * Math.min(1, 1 - Math.exp(-EASE_PER_SEC * dt));
      if (Math.abs(goal - this.x) < 1) { this.x = goal; this.target = null; }
    }
    this.x = this.clamp(this.x); // 화면 폭이 바뀌었을 수 있다
    this.apply();
  }

  get scrollX(): number { return Math.round(this.x); }
  get moving(): boolean { return this.target !== null; }

  private clamp(x: number): number { return Math.max(0, Math.min(WORLD_W - this.cam.width, x)); }
  private apply(): void { this.cam.scrollX = this.scrollX; }
}

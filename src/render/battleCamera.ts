import type * as Phaser from 'phaser';
import { WORLD_H, WORLD_W } from '../config/balance';

const EASE_PER_SEC = 7; // 클수록 빨리 따라감
const EASE_TOP_PER_SEC = 10;
const TOP_MARGIN = 220; // 높이 뜬 포탄을 화면 위에서 이만큼 아래에 둔다
const GLIDE_DECAY_PER_SEC = 4; // 손을 뗀 뒤 미끄러짐이 줄어드는 빠르기
const GLIDE_MIN = 30, GLIDE_MAX = 3500; // px/s
const HOLD_MS = 80; // 떼기 전에 이만큼 멈춰 있었으면 미끄러지지 않음

/** 넓은 맵에서 보이는 부분을 좌우로 옮긴다: 자동으로 따라가기 + 손으로 끌기 */
export class BattleCamera {
  private x = 0;
  /** 화면 가운데에 두려는 맵 x (없으면 그대로 멈춤) */
  private target: number | null = null;
  /** 손을 뗀 뒤 미끄러지는 속도 (px/s) */
  private glide = 0;
  private speed = 0;
  private lastPanAt = 0;
  /** 맵 위쪽으로 올라간 만큼 (0 이하) */
  private top = 0;
  private topGoal = 0;
  private hold = 0;

  constructor(private readonly cam: Phaser.Cameras.Scene2D.Camera) {}

  /** 부드럽게 이 위치를 화면 가운데로. worldY 가 화면 위쪽을 벗어나면 위로도 따라간다 (없으면 원래 높이로) */
  focus(worldX: number, worldY = WORLD_H): void {
    this.target = worldX;
    this.glide = 0;
    this.topGoal = Math.min(0, worldY - TOP_MARGIN);
  }

  /** 바로 이 위치를 화면 가운데로. holdSec 동안은 다른 곳으로 따라가지 않고 보여 준다 */
  jump(worldX: number, holdSec = 0): void {
    this.hold = holdSec;
    this.target = null;
    this.glide = 0;
    this.x = this.clamp(worldX - this.cam.width / 2);
    this.apply();
  }

  /** 그 자리에 멈춘다 */
  stop(): void {
    this.target = null;
    this.glide = 0;
  }

  /** 손으로 잡음: 미끄러지던 것을 멈춘다 (자동으로 따라가던 것은 실제로 끌 때 멈춘다) */
  grab(nowMs: number): void {
    this.glide = 0;
    this.speed = 0;
    this.lastPanAt = nowMs;
  }

  /** 손을 뗌: 휙 넘겼으면 그 속도로 조금 더 미끄러진다 */
  release(nowMs: number): void {
    if (nowMs - this.lastPanAt > HOLD_MS || Math.abs(this.speed) < GLIDE_MIN) return;
    this.glide = Math.max(-GLIDE_MAX, Math.min(GLIDE_MAX, this.speed));
  }

  /** 손으로 끌기 */
  pan(dx: number, nowMs: number): void {
    this.target = null;
    const dt = Math.max(1, nowMs - this.lastPanAt) / 1000;
    this.speed = this.speed * 0.4 + (dx / dt) * 0.6;
    this.lastPanAt = nowMs;
    this.x = this.clamp(this.x + dx);
    this.apply();
  }

  update(dt: number): void {
    if (this.hold > 0) this.hold -= dt;
    else if (this.target !== null) {
      const goal = this.clamp(this.target - this.cam.width / 2);
      this.x += (goal - this.x) * Math.min(1, 1 - Math.exp(-EASE_PER_SEC * dt));
      if (Math.abs(goal - this.x) < 1) { this.x = goal; this.target = null; }
    }
    if (this.glide !== 0) {
      const before = this.x;
      this.x = this.clamp(this.x + this.glide * dt);
      this.glide *= Math.exp(-GLIDE_DECAY_PER_SEC * dt);
      if (Math.abs(this.glide) < GLIDE_MIN || this.x === before) this.glide = 0; // 멈췄거나 맵 끝
    }
    this.top += (this.topGoal - this.top) * (1 - Math.exp(-EASE_TOP_PER_SEC * dt));
    if (Math.abs(this.topGoal - this.top) < 1) this.top = this.topGoal;
    this.x = this.clamp(this.x); // 화면 폭이 바뀌었을 수 있다
    this.apply();
  }

  get scrollX(): number { return Math.round(this.x); }
  get scrollY(): number { return Math.round(this.top); }
  get moving(): boolean { return this.target !== null || this.glide !== 0 || this.top !== 0; }

  private clamp(x: number): number { return Math.max(0, Math.min(WORLD_W - this.cam.width, x)); }
  private apply(): void { this.cam.scrollX = this.scrollX; this.cam.scrollY = this.scrollY; }
}

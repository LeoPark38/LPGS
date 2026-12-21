import * as Phaser from 'phaser';
import type { Match } from '../logic/match';
import type { WeaponId } from '../logic/types';
import { COLORS, FONT } from '../config/assets';
import { FUEL_MAX, MAX_HP, WEAPONS, WORLD_H, WORLD_W } from '../config/balance';

const M = 24; // 화면 가장자리 여백 (노치 대비)
const BAR_W = 300, BAR_H = 22;
const BOTTOM_Y = WORLD_H - M - 26;
const WEAPON_IDS: WeaponId[] = ['basic', 'blast', 'drill'];

export interface HudHandlers {
  onWeapon(w: WeaponId): void;
  onMoveStart(dir: -1 | 1): void;
  onMoveEnd(): void;
}

export interface HudState {
  match: Match;
  remaining: number;
  selected: WeaponId;
  aim: { angleDeg: number; power: number } | null;
}

interface Button { bg: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text; enabled: boolean }

function text(scene: Phaser.Scene, x: number, y: number, s: string, size = 20): Phaser.GameObjects.Text {
  return scene.add.text(x, y, s, { fontFamily: FONT, fontSize: `${size}px`, color: COLORS.uiText, stroke: '#000000', strokeThickness: 3 });
}

/** 체력, 바람, 시간, 이동·연료, 포탄 버튼, 각도·힘 표시 */
export class Hud {
  private readonly bars: Phaser.GameObjects.Graphics;
  private readonly wind: Phaser.GameObjects.Text;
  private readonly timer: Phaser.GameObjects.Text;
  private readonly aim: Phaser.GameObjects.Text;
  private readonly weapons: Record<WeaponId, Button>;
  private readonly moves: Button[];
  private inputEnabled = true;

  constructor(scene: Phaser.Scene, names: [string, string], private readonly handlers: HudHandlers) {
    this.bars = scene.add.graphics();
    text(scene, M, M + BAR_H + 4, names[0], 18);
    text(scene, WORLD_W - M, M + BAR_H + 4, names[1], 18).setOrigin(1, 0);
    this.wind = text(scene, WORLD_W / 2, M, '', 24).setOrigin(0.5, 0);
    this.timer = text(scene, WORLD_W / 2, M + 32, '', 22).setOrigin(0.5, 0);
    this.aim = text(scene, WORLD_W - M, BOTTOM_Y, '', 22).setOrigin(1, 0.5);

    this.moves = ([-1, 1] as const).map((dir, i) => {
      const b = this.button(scene, M + 32 + i * 76, BOTTOM_Y, 64, 52, dir < 0 ? '◀' : '▶');
      b.bg.on('pointerdown', () => { if (b.enabled) handlers.onMoveStart(dir); });
      b.bg.on('pointerup', () => handlers.onMoveEnd());
      b.bg.on('pointerout', () => handlers.onMoveEnd());
      return b;
    });

    this.weapons = {} as Record<WeaponId, Button>;
    WEAPON_IDS.forEach((w, i) => {
      const b = this.button(scene, WORLD_W / 2 + (i - 1) * 124, BOTTOM_Y, 116, 52, '');
      b.bg.on('pointerdown', () => { if (b.enabled) handlers.onWeapon(w); });
      this.weapons[w] = b;
    });
  }

  /** HUD 버튼 위인지 (조준 시작을 막을 때 사용) */
  isHudObject(obj: Phaser.GameObjects.GameObject): boolean {
    return [...this.moves, ...Object.values(this.weapons)].some((b) => b.bg === obj);
  }

  setInputEnabled(v: boolean): void {
    this.inputEnabled = v;
    if (!v) this.handlers.onMoveEnd();
  }

  update(s: HudState): void {
    const { match } = s;
    const cur = match.tanks[match.current];

    // 체력바: 현재 차례 쪽 테두리 강조
    const g = this.bars.clear();
    match.tanks.forEach((t, i) => {
      const x = i === 0 ? M : WORLD_W - M - BAR_W;
      g.fillStyle(0x000000, 0.5).fillRect(x, M, BAR_W, BAR_H);
      g.fillStyle(COLORS.tanks[i], 1).fillRect(x + 2, M + 2, (BAR_W - 4) * (t.hp / MAX_HP), BAR_H - 4);
      if (i === match.current && match.winner === null) g.lineStyle(3, 0xffffff, 1).strokeRect(x - 2, M - 2, BAR_W + 4, BAR_H + 4);
    });
    // 연료바
    const fx = M + 180, fy = BOTTOM_Y - 8;
    g.fillStyle(0x000000, 0.5).fillRect(fx, fy, 120, 16);
    g.fillStyle(0xffd93d, 1).fillRect(fx + 2, fy + 2, 116 * (cur.fuel / FUEL_MAX), 12);

    const arrow = match.wind > 0 ? '→' : match.wind < 0 ? '←' : '·';
    this.wind.setText(`바람 ${arrow} ${Math.abs(match.wind)}`);
    this.timer.setText(`⏱ ${Math.ceil(s.remaining)}`);
    this.aim.setText(s.aim ? `각도 ${Math.round(s.aim.angleDeg)}°  힘 ${s.aim.power}` : '');

    const active = this.inputEnabled && match.winner === null;
    this.moves.forEach((b) => this.setButton(b, active && cur.fuel > 0, false));
    for (const w of WEAPON_IDS) {
      const ammo = cur.ammo[w];
      this.weapons[w].label.setText(`${WEAPONS[w].name} ${ammo === -1 ? '∞' : ammo}`);
      this.setButton(this.weapons[w], active && match.canFire(w), s.selected === w);
    }
  }

  private button(scene: Phaser.Scene, x: number, y: number, w: number, h: number, label: string): Button {
    const bg = scene.add.rectangle(x, y, w, h, COLORS.ui, 0.75).setStrokeStyle(2, 0xffffff, 0.6).setInteractive();
    return { bg, label: text(scene, x, y, label, 18).setOrigin(0.5), enabled: true };
  }

  private setButton(b: Button, enabled: boolean, selected: boolean): void {
    b.enabled = enabled;
    b.bg.setAlpha(enabled ? 1 : 0.4);
    b.label.setAlpha(enabled ? 1 : 0.5);
    b.bg.setStrokeStyle(selected ? 4 : 2, selected ? 0xffd93d : 0xffffff, selected ? 1 : 0.6);
  }
}

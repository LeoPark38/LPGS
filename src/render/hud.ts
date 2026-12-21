import * as Phaser from 'phaser';
import type { Match } from '../logic/match';
import type { WeaponId } from '../logic/types';
import { COLORS, FONT } from '../config/assets';
import { FUEL_MAX, MAX_HP, WEAPONS, WORLD_H, WORLD_W } from '../config/balance';
import { MENU } from '../scenes/layout';

const M = 24; // 화면 가장자리 여백 (노치 대비)
const BAR_W = 300, BAR_H = 22;
const BOTTOM_Y = WORLD_H - M - 26;
const WEAPON_IDS: WeaponId[] = ['basic', 'blast', 'drill'];
const GAUGE_W = 200, GAUGE_X = MENU.fire.x - 60 - 16 - GAUGE_W; // [발사] 버튼 바로 왼쪽

export interface HudHandlers {
  onWeapon(w: WeaponId): void;
  onMoveStart(dir: -1 | 1): void;
  onMoveEnd(): void;
  /** [발사]를 누름 (떼는 것은 씬이 화면 전체에서 받는다) */
  onFireDown(): void;
}

export interface HudState {
  match: Match;
  remaining: number;
  selected: WeaponId;
  /** 내 차례일 때 포신 각도 */
  angleDeg: number | null;
  /** [발사]를 누르고 있는 동안의 힘 */
  power: number | null;
  /** "내 차례" 같은 안내 (빈 문자열이면 숨김) */
  turnLabel: string;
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
  private readonly turn: Phaser.GameObjects.Text;
  private readonly aim: Phaser.GameObjects.Text;
  private readonly weapons: Record<WeaponId, Button>;
  private readonly moves: Button[];
  private readonly fireButton: Button;
  private inputEnabled = true;

  constructor(scene: Phaser.Scene, names: [string, string], private readonly handlers: HudHandlers) {
    this.bars = scene.add.graphics();
    text(scene, M, M + BAR_H + 4, names[0], 18);
    text(scene, WORLD_W - M, M + BAR_H + 4, names[1], 18).setOrigin(1, 0);
    this.wind = text(scene, WORLD_W / 2, M, '', 24).setOrigin(0.5, 0);
    this.timer = text(scene, WORLD_W / 2, M + 32, '', 22).setOrigin(0.5, 0);
    this.turn = text(scene, WORLD_W / 2, M + 60, '', 22).setOrigin(0.5, 0).setColor('#ffd93d');
    this.aim = text(scene, GAUGE_X + GAUGE_W, BOTTOM_Y - 14, '', 20).setOrigin(1, 0.5);

    this.moves = ([-1, 1] as const).map((dir, i) => {
      const b = this.button(scene, M + 32 + i * 76, BOTTOM_Y, 64, 52, dir < 0 ? '◀' : '▶');
      b.bg.on('pointerdown', () => { if (b.enabled) handlers.onMoveStart(dir); });
      b.bg.on('pointerup', () => handlers.onMoveEnd());
      b.bg.on('pointerout', () => handlers.onMoveEnd());
      return b;
    });

    this.fireButton = this.button(scene, MENU.fire.x, MENU.fire.y, 120, 60, '발사');
    this.fireButton.label.setFontSize(26);
    this.fireButton.bg.on('pointerdown', () => { if (this.fireButton.enabled) handlers.onFireDown(); });

    this.weapons = {} as Record<WeaponId, Button>;
    WEAPON_IDS.forEach((w, i) => {
      const b = this.button(scene, WORLD_W / 2 + (i - 1) * 124, BOTTOM_Y, 116, 52, '');
      b.bg.on('pointerdown', () => { if (b.enabled) handlers.onWeapon(w); });
      this.weapons[w] = b;
    });
  }

  /** HUD 버튼 위인지 (조준 시작을 막을 때 사용) */
  isHudObject(obj: Phaser.GameObjects.GameObject): boolean {
    return [...this.moves, ...Object.values(this.weapons), this.fireButton].some((b) => b.bg === obj);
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
    this.turn.setText(s.turnLabel);
    this.aim.setText(s.angleDeg === null ? '' : `각도 ${Math.round(s.angleDeg)}°${s.power === null ? '' : `  힘 ${s.power}`}`);
    // 힘 게이지: 누르고 있는 동안 차오른다
    if (s.angleDeg !== null) {
      g.fillStyle(0x000000, 0.5).fillRect(GAUGE_X, BOTTOM_Y + 2, GAUGE_W, 16);
      if (s.power !== null) g.fillStyle(0xff6b3d, 1).fillRect(GAUGE_X + 2, BOTTOM_Y + 4, (GAUGE_W - 4) * (s.power / 100), 12);
    }

    const active = this.inputEnabled && match.winner === null;
    this.moves.forEach((b) => this.setButton(b, active && cur.fuel > 0, false));
    this.setButton(this.fireButton, active, s.power !== null);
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

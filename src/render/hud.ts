import * as Phaser from 'phaser';
import type { Match } from '../logic/match';
import type { WeaponId } from '../logic/types';
import { COLORS, FONT } from '../config/assets';
import { FUEL_MAX, MAX_HP, UI_W, WEAPONS } from '../config/balance';
import { HUD_BTN, MENU } from '../scenes/layout';
import type { PinnedUi } from './view';

const M = 24; // 화면 가장자리 여백 (노치 대비)
const BAR_W = 300, BAR_H = 28;
const BOTTOM_Y = MENU.moveLeft.y;
const WEAPON_IDS: WeaponId[] = ['basic', 'blast', 'drill'];
const WEAPON_POS = { basic: MENU.weaponBasic, blast: MENU.weaponBlast, drill: MENU.weaponDrill };
const GAUGE_W = 200, GAUGE_X = MENU.fire.x - HUD_BTN.fireW / 2 - 16 - GAUGE_W; // [발사] 버튼 바로 왼쪽
const FUEL_X = MENU.moveRight.x + HUD_BTN.moveW / 2 + 16, FUEL_W = 120;

export interface HudHandlers {
  onWeapon(w: WeaponId): void;
  onMoveStart(dir: -1 | 1, pointerId: number): void;
  /** pointerId 가 없으면 누가 누르고 있든 멈춘다 (입력 잠금) */
  onMoveEnd(pointerId?: number): void;
  /** [발사]를 누름 (떼는 것은 씬이 화면 전체에서 받는다) */
  onFireDown(pointerId: number): void;
}

export interface HudState {
  match: Match;
  /** 아래쪽 버튼·연료에 보여 줄 탱크: 상대 차례에도 내 것 */
  mine: 0 | 1;
  remaining: number;
  selected: WeaponId;
  /** 내 차례일 때 포신 각도 */
  angleDeg: number | null;
  /** [발사]를 누르고 있는 동안의 힘 */
  power: number | null;
  /** "내 차례" 같은 안내 (빈 문자열이면 숨김) */
  turnLabel: string;
  /** 지난번에 쏜 힘 (게이지에 눈금으로 표시) */
  lastPower: number | null;
  /** 손을 떼면 발사가 취소되는 상태 */
  cancelling: boolean;
  /** 내 차례 시간이 얼마 안 남음 */
  hurry: boolean;
}

interface Button { bg: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text; enabled: boolean }

function text(scene: Phaser.Scene, x: number, y: number, s: string, size = 24): Phaser.GameObjects.Text {
  return scene.add.text(x, y, s, { fontFamily: FONT, fontSize: `${size}px`, color: COLORS.uiText, stroke: '#000000', strokeThickness: 3 });
}

/** 체력, 바람, 시간, 이동·연료, 포탄 버튼, 각도·힘 표시 */
export class Hud {
  private readonly bars: Phaser.GameObjects.Graphics;
  private readonly hp: Phaser.GameObjects.Text[];
  private readonly wind: Phaser.GameObjects.Text;
  private readonly timer: Phaser.GameObjects.Text;
  private readonly turn: Phaser.GameObjects.Text;
  private readonly aim: Phaser.GameObjects.Text;
  private readonly weapons: Record<WeaponId, Button>;
  private readonly moves: Button[];
  private readonly fireButton: Button;
  private readonly info: Phaser.GameObjects.Text;
  private infoTimer?: Phaser.Time.TimerEvent;
  private inputEnabled = true;

  constructor(scene: Phaser.Scene, private readonly ui: PinnedUi, names: [string, string], private readonly handlers: HudHandlers) {
    this.bars = scene.add.graphics().setScrollFactor(0);
    ui.pin(text(scene, M, M + BAR_H + 4, names[0], 24), 'left');
    ui.pin(text(scene, UI_W - M, M + BAR_H + 4, names[1], 24).setOrigin(1, 0), 'right');
    const hpText = (x: number) => text(scene, x, M + BAR_H / 2, '', 22).setOrigin(0.5);
    this.hp = [ui.pin(hpText(M + BAR_W / 2), 'left'), ui.pin(hpText(UI_W - M - BAR_W / 2), 'right')];
    this.wind = ui.pin(text(scene, UI_W / 2, M - 4, '', 30).setOrigin(0.5, 0), 'center');
    this.timer = ui.pin(text(scene, UI_W / 2, M + 32, '', 28).setOrigin(0.5, 0), 'center');
    this.turn = ui.pin(text(scene, UI_W / 2, M + 66, '', 28).setOrigin(0.5, 0).setColor('#ffd93d'), 'center');
    this.aim = ui.pin(text(scene, GAUGE_X + GAUGE_W, BOTTOM_Y - 20, '', 26).setOrigin(1, 0.5), 'right');

    this.moves = ([-1, 1] as const).map((dir) => {
      const p = dir < 0 ? MENU.moveLeft : MENU.moveRight;
      const b = this.button(scene, 'left', p.x, p.y, HUD_BTN.moveW, HUD_BTN.moveH, dir < 0 ? '◀' : '▶');
      b.label.setFontSize(34);
      b.bg.on('pointerdown', (p: Phaser.Input.Pointer) => { if (b.enabled) handlers.onMoveStart(dir, p.id); });
      b.bg.on('pointerup', (p: Phaser.Input.Pointer) => handlers.onMoveEnd(p.id));
      b.bg.on('pointerout', (p: Phaser.Input.Pointer) => handlers.onMoveEnd(p.id));
      return b;
    });

    this.fireButton = this.button(scene, 'right', MENU.fire.x, MENU.fire.y, HUD_BTN.fireW, HUD_BTN.fireH, '발사');
    this.fireButton.label.setFontSize(36);
    this.fireButton.bg.on('pointerdown', (p: Phaser.Input.Pointer) => { if (this.fireButton.enabled) handlers.onFireDown(p.id); });

    // 포탄을 고르면 잠깐 설명을 보여 준다 (포탄 버튼 바로 위)
    this.info = ui.pin(text(scene, MENU.weaponBlast.x, MENU.weaponBlast.y - HUD_BTN.weaponH / 2 - 26, '', 24).setOrigin(0.5).setVisible(false), 'center');
    this.scene = scene;

    this.weapons = {} as Record<WeaponId, Button>;
    WEAPON_IDS.forEach((w) => {
      const b = this.button(scene, 'center', WEAPON_POS[w].x, WEAPON_POS[w].y, HUD_BTN.weaponW, HUD_BTN.weaponH, '');
      b.label.setFontSize(26);
      b.bg.on('pointerdown', () => { if (b.enabled) handlers.onWeapon(w); });
      this.weapons[w] = b;
    });
  }

  private readonly scene: Phaser.Scene;

  /** 잠깐 보였다 사라지는 안내 (포탄 설명 등) */
  flashInfo(s: string): void {
    this.info.setText(s).setVisible(true);
    this.infoTimer?.remove();
    this.infoTimer = this.scene.time.delayedCall(2200, () => this.info.setVisible(false));
  }

  getInfo(): string {
    return this.info.visible ? this.info.text : '';
  }

  setInputEnabled(v: boolean): void {
    this.inputEnabled = v;
    if (!v) this.handlers.onMoveEnd();
  }

  update(s: HudState): void {
    const { match } = s;
    const mine = match.tanks[s.mine];

    // 체력바: 현재 차례 쪽 테두리 강조
    const g = this.bars.clear();
    const right = this.ui.offset('right');
    match.tanks.forEach((t, i) => {
      const x = i === 0 ? M : UI_W + right - M - BAR_W;
      g.fillStyle(0x000000, 0.5).fillRect(x, M, BAR_W, BAR_H);
      g.fillStyle(COLORS.tanks[i], 1).fillRect(x + 2, M + 2, (BAR_W - 4) * (t.hp / MAX_HP), BAR_H - 4);
      this.hp[i].setText(String(t.hp));
      if (i === match.current && match.winner === null) g.lineStyle(3, 0xffffff, 1).strokeRect(x - 2, M - 2, BAR_W + 4, BAR_H + 4);
    });
    // 연료바
    const fy = BOTTOM_Y - 10;
    const fuel = match.current === s.mine ? mine.fuel : FUEL_MAX; // 내 차례가 되면 다시 가득 찬다
    g.fillStyle(0x000000, 0.5).fillRect(FUEL_X, fy, FUEL_W, 20);
    g.fillStyle(0xffd93d, 1).fillRect(FUEL_X + 2, fy + 2, (FUEL_W - 4) * (fuel / FUEL_MAX), 16);

    const arrow = match.wind > 0 ? '→' : match.wind < 0 ? '←' : '·';
    this.wind.setText(`바람 ${arrow} ${Math.abs(match.wind)}`);
    this.timer.setText(`⏱ ${Math.ceil(s.remaining)}`).setColor(s.hurry ? '#ff5a5a' : COLORS.uiText);
    this.turn.setText(s.turnLabel);
    this.aim.setText(s.cancelling ? '손을 떼면 취소' : s.angleDeg === null ? '' : `각도 ${Math.round(s.angleDeg)}°${s.power === null ? '' : `  힘 ${s.power}`}`);
    // 힘 게이지: 누르고 있는 동안 차오른다
    if (s.angleDeg !== null) {
      const gx = GAUGE_X + right;
      g.fillStyle(0x000000, 0.5).fillRect(gx, BOTTOM_Y + 4, GAUGE_W, 22);
      if (s.power !== null) g.fillStyle(s.cancelling ? 0x888888 : 0xff6b3d, 1).fillRect(gx + 2, BOTTOM_Y + 6, (GAUGE_W - 4) * (s.power / 100), 18);
      if (s.lastPower !== null) { // 지난번 힘: 흰 눈금
        const lx = gx + 2 + (GAUGE_W - 4) * (s.lastPower / 100);
        g.fillStyle(0xffffff, 1).fillRect(lx - 2, BOTTOM_Y, 4, 30);
      }
    }

    const active = this.inputEnabled && match.winner === null;
    this.moves.forEach((b) => this.setButton(b, active && mine.fuel > 0, false));
    this.setButton(this.fireButton, active, s.power !== null);
    this.fireButton.label.setText(s.cancelling ? '취소' : '발사');
    for (const w of WEAPON_IDS) {
      const ammo = mine.ammo[w];
      this.weapons[w].label.setText(`${WEAPONS[w].name} ${ammo === -1 ? '∞' : ammo}`);
      this.setButton(this.weapons[w], active && match.canFire(w), s.selected === w);
    }
  }

  /** 테스트용: 포탄 버튼에 적힌 글자 */
  weaponLabels(): string[] { return WEAPON_IDS.map((w) => this.weapons[w].label.text); }

  private button(scene: Phaser.Scene, side: 'left' | 'center' | 'right', x: number, y: number, w: number, h: number, label: string): Button {
    const bg = this.ui.pin(scene.add.rectangle(x, y, w, h, COLORS.ui, 0.75).setStrokeStyle(2, 0xffffff, 0.6).setInteractive(), side);
    return { bg, label: this.ui.pin(text(scene, x, y, label, 24).setOrigin(0.5), side), enabled: true };
  }

  private setButton(b: Button, enabled: boolean, selected: boolean): void {
    b.enabled = enabled;
    b.bg.setAlpha(enabled ? 1 : 0.4);
    b.label.setAlpha(enabled ? 1 : 0.5);
    b.bg.setStrokeStyle(selected ? 4 : 2, selected ? 0xffd93d : 0xffffff, selected ? 1 : 0.6);
  }
}

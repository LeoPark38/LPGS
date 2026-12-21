import * as Phaser from 'phaser';
import { Match, type ShotResult } from '../logic/match';
import { chooseAction, type AiAction } from '../logic/ai';
import { Rng } from '../logic/rng';
import { TurnTimer } from '../logic/turnTimer';
import type { PlayerIndex, ShotInput, TankState, TerrainStyle, WeaponId, Winner } from '../logic/types';
import { dragToShot } from '../input/aim';
import { sfx } from '../audio/sfx';
import { TerrainView } from '../render/terrainView';
import { TankView } from '../render/tankView';
import { Hud } from '../render/hud';
import { COLORS, FONT } from '../config/assets';
import { SIM_DT, TAP_CANCEL_PX, TURN_SECONDS, WEAPONS, WORLD_H, WORLD_W } from '../config/balance';

export type BattleMode =
  | { kind: 'local' }
  | { kind: 'ai'; difficulty: 'easy' | 'normal' }
  | { kind: 'online'; roomId: string; me: PlayerIndex; from: 'quick' | 'invite' };
type Phase = 'overlay' | 'aiming' | 'flying' | 'over';

const AIM_GRAB_RADIUS = 120;
const STYLES: TerrainStyle[] = ['hills', 'valley', 'mountain'];

export class BattleScene extends Phaser.Scene {
  private mode: BattleMode = { kind: 'local' };
  private seed = 0;
  private match!: Match;
  private timer!: TurnTimer;
  private terrainView!: TerrainView;
  private tankViews!: TankView[];
  private hud!: Hud;
  private aimLine!: Phaser.GameObjects.Graphics;
  private shell!: Phaser.GameObjects.Graphics;
  private overlay?: Phaser.GameObjects.Container;
  private hint!: Phaser.GameObjects.Text;

  private phase: Phase = 'aiming';
  private selected: WeaponId = 'basic';
  private aim: { angleDeg: number; power: number } | null = null;
  private dragging = false;
  private pressAt = { x: 0, y: 0 };
  private moveDir: -1 | 0 | 1 = 0;
  private lastAngle: [number, number] = [45, 135];
  private aiRng = new Rng(0);
  private aiMove: { action: AiAction; left: number } | null = null;
  /** 낙하 애니메이션 중 표시용 y (없으면 실제 y) */
  private displayY: [number | null, number | null] = [null, null];

  constructor() {
    super('Battle');
  }

  init(data: { mode?: BattleMode; seed?: number }): void {
    this.mode = data.mode ?? { kind: 'local' };
    this.seed = data.seed ?? Math.floor(Math.random() * 2 ** 32);
    this.phase = 'aiming';
    this.selected = 'basic';
    this.aim = null;
    this.dragging = false;
    this.moveDir = 0;
    this.lastAngle = [45, 135];
    this.displayY = [null, null];
    this.overlay = undefined;
    this.aiRng = new Rng(this.seed ^ 0x5bd1e995);
    this.aiMove = null;
  }

  create(): void {
    const rng = new Rng(this.seed);
    const style = STYLES[rng.int(0, STYLES.length - 1)];
    const firstPlayer = rng.int(0, 1) as PlayerIndex;
    this.match = new Match({ seed: this.seed, style, firstPlayer });
    this.timer = new TurnTimer(TURN_SECONDS);

    this.terrainView = new TerrainView(this, this.match.terrain);
    this.tankViews = [new TankView(this, 0), new TankView(this, 1)];
    this.aimLine = this.add.graphics();
    this.shell = this.add.graphics();
    this.hint = this.add.text(WORLD_W / 2, 100, '탱크 주변을 끌어서 조준하고, 손을 떼면 발사!', {
      fontFamily: FONT, fontSize: '20px', color: COLORS.uiText, stroke: '#000000', strokeThickness: 3,
    }).setOrigin(0.5);

    this.hud = new Hud(this, this.playerNames(), {
      onWeapon: (w) => { this.selected = w; },
      onMoveStart: (dir) => { if (this.canAct()) this.moveDir = dir; },
      onMoveEnd: () => { this.moveDir = 0; },
    });

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);

    const onVisibility = () => {
      if (document.hidden) this.timer.pause();
      else if (this.phase === 'aiming' && this.isHumanTurn()) this.timer.resume();
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => document.removeEventListener('visibilitychange', onVisibility));

    this.startTurn();
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.1);
    if (this.moveDir !== 0 && this.canAct()) this.match.move(this.moveDir, dt);
    if (this.aiMove) {
      const step = Math.min(dt, this.aiMove.left);
      this.match.move(this.aiMove.action.moveDir as -1 | 1, step);
      this.aiMove.left -= step;
      if (this.aiMove.left <= 0) {
        const { action } = this.aiMove;
        this.aiMove = null;
        this.aiAimAndFire(action);
      }
    }

    if (this.timer.tick(dt) && this.phase === 'aiming') {
      this.dragging = false;
      this.aim = null;
      this.match.skipTurn();
      this.startTurn();
    }
    this.render();
  }

  // ---- 테스트 훅에서 쓰는 공개 메서드 ----
  getState() {
    const m = this.match;
    return {
      current: m.current, hp: [m.tanks[0].hp, m.tanks[1].hp] as [number, number], winner: m.winner, turnNumber: m.turnNumber,
      phase: this.phase, remaining: this.timer.remaining, selected: this.selected,
      tanks: m.tanks.map((t) => ({ x: t.x, y: t.y, fuel: t.fuel, ammo: { ...t.ammo } })),
    };
  }

  hookFire(input: ShotInput): void {
    if (this.phase === 'overlay') this.hideOverlay();
    if (this.canAct()) this.fire(input);
  }

  hookSkipOverlay(): void {
    if (this.phase === 'overlay') this.hideOverlay();
  }

  // ---- 턴 진행 ----
  protected startTurn(): void {
    this.timer.reset();
    this.aim = null;
    this.selected = 'basic'; // 같은 폰 대전에서 앞 사람이 고른 포탄이 넘어가지 않게
    this.hint.setVisible(this.match.turnNumber <= 2 && this.isHumanTurn());
    if (this.mode.kind === 'local') {
      this.hud.setInputEnabled(true);
      this.showOverlay();
    } else if (this.isHumanTurn()) {
      this.hud.setInputEnabled(true);
      this.phase = 'aiming';
    } else {
      this.startAiTurn();
    }
  }

  protected isHumanTurn(): boolean {
    return !(this.mode.kind === 'ai' && this.match.current === 1);
  }

  // ---- 컴퓨터 차례: 생각 → (이동) → 조준 보여주기 → 발사 ----
  private startAiTurn(): void {
    if (this.mode.kind !== 'ai') return;
    const difficulty = this.mode.difficulty;
    this.phase = 'aiming';
    this.hud.setInputEnabled(false);
    this.timer.pause();
    this.time.delayedCall(800, () => {
      const action = chooseAction(this.match, difficulty, this.aiRng);
      if (action.moveDir !== 0 && action.moveSeconds > 0) this.aiMove = { action, left: action.moveSeconds };
      else this.aiAimAndFire(action);
    });
  }

  private aiAimAndFire(action: AiAction): void {
    this.lastAngle[this.match.current] = action.shot.angleDeg;
    this.time.delayedCall(500, () => this.fire(action.shot));
  }

  private canAct(): boolean {
    return this.phase === 'aiming' && this.isHumanTurn() && this.match.winner === null;
  }

  protected fire(input: ShotInput): void {
    if (!this.match.canFire(input.weapon)) return;
    this.phase = 'flying';
    this.dragging = false;
    this.aim = null;
    this.moveDir = 0;
    this.hint.setVisible(false);
    this.hud.setInputEnabled(false);
    this.timer.pause();
    this.lastAngle[this.match.current] = input.angleDeg;
    sfx.play('fire');

    const result = this.match.computeShot(input);
    const duration = Phaser.Math.Clamp(result.path.length * SIM_DT * 1000, 600, 2500);
    this.tweens.addCounter({
      from: 0, to: result.path.length - 1, duration,
      onUpdate: (tw) => this.drawShell(result, Math.floor(tw.getValue() ?? 0)),
      onComplete: () => this.onImpact(result),
    });
  }

  private onImpact(result: ShotResult): void {
    this.shell.clear();
    const before = this.match.tanks.map((t) => t.y);
    this.match.applyShot(result);
    this.terrainView.sync();

    if (result.impact) {
      sfx.play('boom');
      const r = WEAPONS[result.input.weapon].radius;
      const boom = this.add.circle(result.impact.x, result.impact.y, r, 0xffa94d, 0.8);
      this.tweens.add({ targets: boom, scale: { from: 0.3, to: 1.2 }, alpha: 0, duration: 400, onComplete: () => boom.destroy() });
    }
    result.damage.forEach((d, i) => {
      const t = this.match.tanks[i];
      if (d > 0) this.floatText(t.x, t.y - 40, `-${d}`);
      if (t.y !== before[i]) {
        this.displayY[i] = before[i];
        this.tweens.addCounter({
          from: before[i], to: t.y, duration: 300,
          onUpdate: (tw) => { this.displayY[i] = tw.getValue(); },
          onComplete: () => { this.displayY[i] = null; },
        });
      }
    });

    this.time.delayedCall(500, () => {
      if (this.match.winner !== null) this.finish(this.match.winner);
      else this.startTurn();
    });
  }

  private finish(winner: Winner): void {
    this.phase = 'over';
    sfx.play('win');
    this.time.delayedCall(1000, () => this.scene.start('Result', { winner, mode: this.mode }));
  }

  // ---- 입력 ----
  private onPointerDown(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
    sfx.unlock();
    if (!this.canAct() || over.some((o) => this.hud.isHudObject(o))) return;
    const t = this.match.tanks[this.match.current];
    if (Math.hypot(p.worldX - t.x, p.worldY - t.y) > AIM_GRAB_RADIUS) return;
    this.dragging = true;
    this.pressAt = { x: p.worldX, y: p.worldY };
    this.onPointerMove(p);
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (!this.dragging || !this.canAct()) return;
    const t = this.match.tanks[this.match.current];
    this.aim = dragToShot(p.worldX - t.x, p.worldY - t.y);
    if (this.aim) this.lastAngle[this.match.current] = this.aim.angleDeg;
  }

  private onPointerUp(p: Phaser.Input.Pointer): void {
    this.moveDir = 0;
    if (!this.dragging) return;
    this.dragging = false;
    const aim = this.aim;
    this.aim = null;
    const tapped = Math.hypot(p.worldX - this.pressAt.x, p.worldY - this.pressAt.y) < TAP_CANCEL_PX;
    if (aim && !tapped && this.canAct()) this.fire({ weapon: this.selected, ...aim });
  }

  // ---- 같은 폰 차례 덮개 ----
  private showOverlay(): void {
    this.phase = 'overlay';
    this.timer.pause();
    const n = this.match.current + 1;
    const bg = this.add.rectangle(WORLD_W / 2, WORLD_H / 2, WORLD_W, WORLD_H, 0x000000, 0.6).setInteractive();
    const label = this.add.text(WORLD_W / 2, WORLD_H / 2, `플레이어 ${n} 차례\n화면을 터치하세요`, {
      fontFamily: FONT, fontSize: '40px', color: COLORS.uiText, align: 'center', stroke: '#000000', strokeThickness: 4,
    }).setOrigin(0.5);
    this.overlay = this.add.container(0, 0, [bg, label]);
    // 손을 뗄 때 닫는다: 누르는 순간 닫으면 같은 터치가 조준·발사로 이어진다
    bg.once('pointerup', () => this.hideOverlay());
  }

  private hideOverlay(): void {
    this.overlay?.destroy();
    this.overlay = undefined;
    this.phase = 'aiming';
    if (!document.hidden) this.timer.resume();
  }

  // ---- 그리기 ----
  private render(): void {
    this.match.tanks.forEach((t, i) => {
      const shown: TankState = this.displayY[i] === null ? t : { ...t, y: this.displayY[i]! };
      this.tankViews[i].sync(shown, this.lastAngle[i]);
    });
    this.aimLine.clear();
    if (this.aim && this.dragging) {
      const t = this.match.tanks[this.match.current];
      const rad = Phaser.Math.DegToRad(this.aim.angleDeg);
      const len = 30 + this.aim.power * 1.2;
      for (let d = 30; d < len; d += 12) {
        this.aimLine.fillStyle(0xffffff, 0.9).fillCircle(t.x + Math.cos(rad) * d, t.y - Math.sin(rad) * d, 3);
      }
    }
    this.hud.update({ match: this.match, remaining: this.timer.remaining, selected: this.selected, aim: this.aim });
  }

  private drawShell(result: ShotResult, i: number): void {
    const g = this.shell.clear();
    for (let k = Math.max(0, i - 12); k < i; k++) {
      const p = result.path[k];
      g.fillStyle(0xffffff, (k - (i - 12)) / 12 * 0.6).fillCircle(p.x, p.y, 2);
    }
    const p = result.path[i];
    g.fillStyle(0x222222, 1).fillCircle(p.x, p.y, 6);
  }

  private floatText(x: number, y: number, s: string): void {
    const t = this.add.text(x, y, s, { fontFamily: FONT, fontSize: '26px', color: '#ff4d4d', stroke: '#000000', strokeThickness: 4 }).setOrigin(0.5);
    this.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 1000, onComplete: () => t.destroy() });
  }

  private playerNames(): [string, string] {
    if (this.mode.kind === 'ai') return ['나', '컴퓨터'];
    if (this.mode.kind === 'online') return this.mode.me === 0 ? ['나', '상대'] : ['상대', '나'];
    return ['플레이어 1', '플레이어 2'];
  }
}

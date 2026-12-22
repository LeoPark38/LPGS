import * as Phaser from 'phaser';
import { Match } from '../logic/match';
import { chooseAction, type AiAction, type Difficulty } from '../logic/ai';
import { simulateShot } from '../logic/physics';
import { Rng } from '../logic/rng';
import { shotNote } from '../logic/shotNote';
import { TurnTimer } from '../logic/turnTimer';
import type { MatchStats, PlayerIndex, ShotInput, TankState, TerrainStyle, Vec, WeaponId, Winner } from '../logic/types';
import type { OnlineBattle } from '../online/onlineBattle';
import type { TurnRecord } from '../online/protocol';
import { clearSession } from '../online/session';
import { gaugePower, pointerToAngle } from '../input/aim';
import { sfx } from '../audio/sfx';
import { vibrate } from '../platform/haptics';
import { TerrainView } from '../render/terrainView';
import { TankView } from '../render/tankView';
import { Hud } from '../render/hud';
import { addButton } from '../render/button';
import { addSoundButton, addVibrationButton } from '../render/settingButtons';
import { BattleCamera } from '../render/battleCamera';
import { explosion } from '../render/effects';
import { PinnedUi } from '../render/view';
import { COLORS, FONT } from '../config/assets';
import { ONLINE, PREVIEW_PART, SIM_DT, TURN_SECONDS, UI_W, WEAPONS, WORLD_H, WORLD_W } from '../config/balance';
import { devOverrides } from '../config/devOverrides';
import type { BackHandler } from '../platform/back';
import { BTN, HUD_BTN, MENU } from './layout';

export type BattleMode =
  | { kind: 'local' }
  | { kind: 'ai'; difficulty: Difficulty }
  | { kind: 'online'; roomId: string; me: PlayerIndex; from: 'quick' | 'invite' };
/** waiting: 온라인에서 내 기록을 보내고 서버 응답을 기다리는 중 */
type Phase = 'loading' | 'overlay' | 'aiming' | 'waiting' | 'flying' | 'over';
type Protocol = typeof import('../online/protocol');
interface LastShot { power: number; angleDeg: number; impact: Vec | null; note: string }

const AIM_LINE = 110; // 포신 방향 점선 길이
/** 내 탱크에서 이 안쪽을 누르면 각도 조절, 바깥을 끌면 맵 둘러보기 */
const AIM_ZONE = 140;
/** [발사]를 누른 손가락이 버튼에서 왼쪽이나 위로 이만큼 벗어나면 발사 취소 */
const CANCEL_DX = HUD_BTN.fireW / 2 + 35, CANCEL_DY = HUD_BTN.fireH / 2 + 35;
const HURRY_SEC = 5; // 내 차례 시간이 이만큼 남으면 빨갛게 + 똑딱 소리
const STYLES: TerrainStyle[] = ['hills', 'valley', 'mountain'];
const OPPONENT_MOVE_MS = 400;
const AFTER_IMPACT_MS = 1100; // 터진 곳을 보고 나서 다음 차례로
const HINT = '탱크 근처를 끌어 각도를 맞추고, [발사]를 누르고 있다가 떼세요!';
const SERVER_RESULT_WAIT_MS = 3000;
const SHOW_FOE_SEC = 0.6; // 대전이 시작될 때 상대를 보여 주는 시간
const WAIT_NOTICE_MS = 2000; // 내 기록이 서버에 이만큼 안 닿으면 연결 안내
/** 기록을 보여 주는 데 걸리는 시간의 상한. 재접속 등으로 늦게 봤으면 내 차례 시간은 이때부터 센다 (상대 폰의 계산과 맞게) */
const SHOW_MAX_MS = { shot: 5000, skip: 2000 };

export class BattleScene extends Phaser.Scene implements BackHandler {
  private mode: BattleMode = { kind: 'local' };
  private seed = 0;
  private match: Match | null = null;
  private timer!: TurnTimer;
  private terrainView!: TerrainView;
  private tankViews!: TankView[];
  private hud!: Hud;
  private ui!: PinnedUi;
  private view!: BattleCamera;
  // 손가락마다 하는 일이 다르다 (양손 조작): 각 일을 시작한 손가락 번호
  private aimId: number | null = null;
  private panId: number | null = null;
  private fireId: number | null = null;
  private moveId: number | null = null;
  /** 맵을 끌고 있을 때 직전 손가락 x (화면 좌표) */
  private panFrom: number | null = null;
  private aimLine!: Phaser.GameObjects.Graphics;
  private shell!: Phaser.GameObjects.Graphics;
  private shellY = 0;
  private overlay?: Phaser.GameObjects.Container;
  private dialog?: Phaser.GameObjects.Container;
  private hint!: Phaser.GameObjects.Text;
  private banner!: Phaser.GameObjects.Text;

  private phase: Phase = 'aiming';
  private selected: WeaponId = 'basic';
  /** 탱크 근처를 누르고 움직여 각도를 맞추는 중 */
  private aiming = false;
  /** [발사]를 누르고 있는 동안: 누르기 시작한 시각(ms) */
  private chargeStart: number | null = null;
  /** 힘을 모으다가 손가락을 버튼 밖으로 밀어 둔 상태: 떼면 취소 */
  private cancelling = false;
  private lastTick = 0;
  private noticeText = '';
  private stats: MatchStats = newStats();
  private moveDir: -1 | 0 | 1 = 0;
  private lastAngle: [number, number] = [45, 135];
  private aiRng = new Rng(0);
  private aiMove: { action: AiAction; left: number } | null = null;
  /** 예상 궤적 점선이 끝나는 x (안 보이면 null) */
  private previewEnd: number | null = null;
  /** 플레이어별 지난번 발사 (조준을 고쳐 쏘기 쉽게 표시) */
  private lastShot: [LastShot | null, LastShot | null] = [null, null];
  /** 애니메이션 중 표시용 위치 (없으면 실제 위치) */
  private displayPos: [Vec | null, Vec | null] = [null, null];

  // ---- 온라인 ----
  private dialogKind: 'tutorial' | 'leave' | null = null;
  /** 창을 닫을 때 할 일 (첫 조작 안내를 닫으면 게임 시작) */
  private dialogOnClose: (() => void) | null = null;
  /** 창이 열려 있는 동안 미뤄 둔 일 (컴퓨터 차례 진행 등) */
  private afterDialog: (() => void)[] = [];
  /** 씬을 새로 시작할 때마다 바뀜: 이전 대전의 늦은 비동기 결과를 무시하기 위해 */
  private generation = 0;
  private connectError = false;
  private online: OnlineBattle | null = null;
  private proto: Protocol | null = null;
  private pending: TurnRecord[] = [];
  private busy = false;
  private turnStartedAt = 0;
  /** 이번 차례의 시간이 늦어도 이때부터는 흐른다 (이 기기 시계) */
  private turnStartLimit = Infinity;
  private waitingSince = 0;
  private skipSent = false;
  private forfeitSent = false;
  private finished = false;

  constructor() {
    super('Battle');
  }

  init(data: { mode?: BattleMode; seed?: number }): void {
    this.mode = data.mode ?? { kind: 'local' };
    this.seed = data.seed ?? Math.floor(Math.random() * 2 ** 32);
    this.match = null;
    this.phase = 'aiming';
    this.selected = 'basic';
    this.releaseInput();
    this.stats = newStats();
    this.turnStartLimit = Infinity;
    this.lastAngle = [45, 135];
    this.displayPos = [null, null];
    this.lastShot = [null, null];
    this.overlay = undefined;
    this.dialog = undefined;
    this.dialogKind = null;
    this.dialogOnClose = null;
    this.afterDialog = [];
    this.generation++;
    this.connectError = false;
    this.aiRng = new Rng(this.seed ^ 0x5bd1e995);
    this.aiMove = null;
    this.online = null;
    this.proto = null;
    this.pending = [];
    this.busy = false;
    this.skipSent = false;
    this.forfeitSent = false;
    this.finished = false;
  }

  private turnSeconds(): number {
    return devOverrides.turnSeconds ?? TURN_SECONDS;
  }

  create(): void {
    this.timer = new TurnTimer(this.turnSeconds());
    this.ui = new PinnedUi(this);
    this.view = new BattleCamera(this.cameras.main);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.finished) this.online?.scheduleCleanup();
      this.online?.leave();
    });
    if (this.mode.kind === 'online') {
      void this.startOnline(this.mode);
      return;
    }
    const rng = new Rng(this.seed);
    const style = STYLES[rng.int(0, STYLES.length - 1)];
    const firstPlayer = rng.int(0, 1) as PlayerIndex;
    this.setupBattle(new Match({ seed: this.seed, style, firstPlayer }));
    // 처음 하는 사람에게는 조작 안내부터 (닫으면 게임 시작)
    if (!tutorialSeen() && !devOverrides.skipTutorial) this.showTutorial(() => this.startTurn());
    else this.startTurn();
  }

  /** 화면 구성 (온라인은 서버에서 기록을 받은 뒤에 호출) */
  private setupBattle(match: Match): void {
    this.match = match;
    this.view.jump(match.tanks[match.current === 0 ? 1 : 0].x, SHOW_FOE_SEC); // 상대가 어디 있는지 먼저 보이고, 차례인 탱크로 넘어간다
    this.terrainView = new TerrainView(this, match.terrain);
    this.tankViews = [new TankView(this, 0), new TankView(this, 1)];
    this.aimLine = this.add.graphics();
    this.shell = this.add.graphics();
    this.hint = this.ui.pin(this.add.text(UI_W / 2, 150, HINT, textStyle(30)).setOrigin(0.5), 'center');
    this.banner = this.ui.pin(this.add.text(UI_W / 2, 190, '', textStyle(28, '#ffd93d')).setOrigin(0.5).setVisible(false), 'center');

    this.hud = new Hud(this, this.ui, this.playerNames(), {
      onWeapon: (w) => { this.selected = w; this.hud.flashInfo(`${WEAPONS[w].name}: ${WEAPONS[w].desc}`); },
      onMoveStart: (dir, id) => { if (this.canAct() && this.chargeStart === null) { this.moveDir = dir; this.moveId = id; this.stopPan(); } },
      onMoveEnd: (id) => { if (id === undefined || id === this.moveId) { this.moveDir = 0; this.moveId = null; } },
      onFireDown: (id) => {
        if (!this.canAct() || this.chargeStart !== null) return;
        this.moveDir = 0;
        this.stopPan();
        this.fireId = id;
        this.cancelling = false;
        this.chargeStart = this.time.now;
        this.focusCurrent(); // 상대를 보고 있었어도 내 탱크로
      },
    });
    this.ui.pin(addButton(this, MENU.exit.x, MENU.exit.y, '나가기', () => this.confirmExit(), 120, 60), 'left');
    this.ui.pin(addButton(this, MENU.help.x, MENU.help.y, '?', () => this.showTutorial(), 64, 60), 'left');

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('pointerupoutside', this.onPointerUp, this); // 화면 밖에서 손을 떼도 발사·조준 종료
    // 시스템이 터치를 가져가면(알림창, 가장자리 쓸기 등) 또는 앱이 가려지면 쏘지 않고 힘 모으기만 취소한다.
    // Phaser 는 touchcancel 을 손 뗌으로 처리하므로, 그보다 먼저(캡처 단계) 받아서 취소해 둔다.
    const cancelCharge = () => this.releaseInput();
    const onHidden = () => { if (document.hidden) cancelCharge(); };
    window.addEventListener('touchcancel', cancelCharge, { capture: true });
    document.addEventListener('visibilitychange', onHidden);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('touchcancel', cancelCharge, { capture: true });
      document.removeEventListener('visibilitychange', onHidden);
    });

    if (this.mode.kind !== 'online') {
      // 로컬 대전만: 앱이 백그라운드로 가면 턴 시간을 멈춘다 (온라인은 상대가 있으니 멈추지 않음)
      const onVisibility = () => {
        if (document.hidden) this.timer.pause();
        else if (this.phase === 'aiming' && this.isHumanTurn() && !this.dialog) this.timer.resume();
      };
      document.addEventListener('visibilitychange', onVisibility);
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => document.removeEventListener('visibilitychange', onVisibility));
    }
  }

  update(_time: number, delta: number): void {
    const m = this.match;
    if (!m) return;
    const dt = Math.min(delta / 1000, 0.1);
    if (this.moveDir !== 0 && this.canAct()) {
      m.move(this.moveDir, dt);
      this.view.focus(m.tanks[m.current].x); // 이동하는 탱크를 따라감
    }
    if (this.aiMove && !this.dialog) {
      const step = Math.min(dt, this.aiMove.left);
      m.move(this.aiMove.action.moveDir as -1 | 1, step);
      this.aiMove.left -= step;
      if (this.panFrom === null) this.focusCurrent(); // 손으로 둘러보는 중이면 방해하지 않음
      if (this.aiMove.left <= 0) {
        const { action } = this.aiMove;
        this.aiMove = null;
        this.aiAimAndFire(action);
      }
    }

    if (this.mode.kind === 'online') this.updateOnlineClock();
    else if (!this.dialog && this.timer.tick(dt) && this.phase === 'aiming') { // 창이 열려 있으면 시간이 흐르지 않음
      m.skipTurn();
      this.startTurn();
      this.notice('시간 초과! 차례가 넘어갔어요');
    }
    this.tickHurry();
    this.view.update(dt);
    this.render();
  }

  // ---- 테스트 훅에서 쓰는 공개 메서드 ----
  getState() {
    const m = this.match;
    if (!m) return null;
    return {
      current: m.current, hp: [m.tanks[0].hp, m.tanks[1].hp] as [number, number], winner: m.winner, turnNumber: m.turnNumber,
      phase: this.phase, remaining: this.timer.remaining, selected: this.selected,
      cancelling: this.cancelling, notice: this.noticeText, banner: this.banner.visible ? this.banner.text : '', hurry: this.hurry(),
      angle: this.lastAngle[m.current], power: this.chargePower(),
      tanks: m.tanks.map((t) => ({ x: t.x, y: t.y, fuel: t.fuel, ammo: { ...t.ammo } })),
      me: this.mode.kind === 'online' ? this.mode.me : null,
      opponentOnline: this.online ? this.online.opponentOfflineMs() === null : null,
      ended: this.finished,
      dialog: !!this.dialog,
      tutorial: this.dialogKind === 'tutorial',
      info: this.hud.getInfo(),
      weaponLabels: this.hud.weaponLabels(),
      lastShot: this.lastShot[m.current],
      connectError: this.connectError,
      turnLabel: this.turnLabel(),
      hint: this.hint.text,
      previewEnd: this.previewEnd,
      camX: this.view.scrollX,
      camY: this.view.scrollY,
      shellY: this.shellY,
      camMoving: this.view.moving,
    };
  }

  hookFire(input: ShotInput): void {
    if (this.phase === 'overlay') this.hideOverlay();
    if (this.canAct()) this.fire(input);
  }

  hookSkipOverlay(): void {
    if (this.phase === 'overlay') this.hideOverlay();
  }

  /** 내 차례 시간이 얼마 안 남았는지 */
  private hurry(): boolean {
    const open = this.dialog && this.mode.kind !== 'online'; // 온라인은 창을 열어 둬도 시간이 흐른다
    return this.phase === 'aiming' && this.isHumanTurn() && this.match!.winner === null && !open && this.timer.remaining <= HURRY_SEC;
  }

  /** 남은 5초 동안 1초마다 똑딱 */
  private tickHurry(): void {
    const sec = this.hurry() ? Math.ceil(this.timer.remaining) : 0;
    if (sec > 0 && sec !== this.lastTick) sfx.play('tick');
    this.lastTick = sec;
  }

  // ---- 턴 진행 ----
  protected startTurn(): void {
    const m = this.match!;
    this.timer.reset();
    if (this.dialog && this.mode.kind !== 'online') this.timer.pause(); // 창이 닫히면 다시 흐름
    this.releaseInput();
    this.focusCurrent(); // 이번 차례 탱크를 보여 줌
    this.selected = 'basic'; // 같은 폰 대전에서 앞 사람이 고른 포탄이 넘어가지 않게
    const last = this.lastShot[m.current];
    this.hint.setText(last ? `지난번: 각도 ${Math.round(last.angleDeg)}° · 힘 ${last.power} → ${last.note}` : HINT);
    if (this.mode.kind !== 'local' && this.isHumanTurn() && this.pending.length === 0) sfx.play('turn'); // 같은 폰은 덮개가 알려 준다
    if (this.mode.kind === 'online') {
      this.turnStartedAt = Math.min(Date.now(), this.turnStartLimit);
      this.skipSent = false;
      this.phase = 'aiming';
      this.hud.setInputEnabled(this.isHumanTurn());
    } else if (this.mode.kind === 'local') {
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
    const m = this.match!;
    if (this.mode.kind === 'online') return m.current === this.mode.me;
    return !(this.mode.kind === 'ai' && m.current === 1);
  }

  // ---- 컴퓨터 차례: 생각 → (이동) → 조준 보여주기 → 발사 ----
  private startAiTurn(): void {
    if (this.mode.kind !== 'ai') return;
    const difficulty = this.mode.difficulty;
    this.phase = 'aiming';
    this.hud.setInputEnabled(false);
    this.timer.pause();
    this.time.delayedCall(800, () => this.whenNoDialog(() => {
      const action = chooseAction(this.match!, difficulty, this.aiRng);
      if (action.moveDir !== 0 && action.moveSeconds > 0) this.aiMove = { action, left: action.moveSeconds };
      else this.aiAimAndFire(action);
    }));
  }

  private aiAimAndFire(action: AiAction): void {
    this.lastAngle[this.match!.current] = action.shot.angleDeg;
    this.time.delayedCall(500, () => this.whenNoDialog(() => this.fire(action.shot)));
  }

  /** 도움말·나가기 창이 열려 있으면 닫힐 때까지 미룬다 (온라인은 상대가 있으니 미루지 않음) */
  private whenNoDialog(fn: () => void): void {
    if (this.dialog && this.mode.kind !== 'online') this.afterDialog.push(fn);
    else fn();
  }

  private canAct(): boolean {
    return this.phase === 'aiming' && !!this.match && this.isHumanTurn() && this.match.winner === null && !this.dialog;
  }

  private focusCurrent(): void {
    const m = this.match!;
    this.view.focus(m.tanks[m.current].x);
  }

  /** 맵에 올려둔 손가락이 화면을 붙잡지 않게 (다시 끌려면 손을 뗐다가) */
  private stopPan(): void {
    this.panId = null;
    this.panFrom = null;
  }

  /** 누르고 있던 조작을 모두 놓은 것으로 (창이 열릴 때 등) */
  private releaseInput(): void {
    this.aiming = false;
    this.panFrom = null;
    this.chargeStart = null;
    this.cancelling = false;
    this.moveDir = 0;
    this.aimId = this.panId = this.fireId = this.moveId = null;
  }

  private lockInput(): void {
    this.releaseInput();
    this.hud.setInputEnabled(false);
  }

  private waitForServer(): void {
    this.phase = 'waiting';
    this.waitingSince = Date.now();
  }

  protected fire(input: ShotInput): void {
    const m = this.match!;
    if (!m.canFire(input.weapon)) return;
    this.lastAngle[m.current] = input.angleDeg;
    this.lockInput();

    if (this.mode.kind === 'online') {
      // 서버가 받아들인 기록만 화면에 반영한다 (onTurn 으로 돌아옴)
      this.waitForServer();
      const result = m.computeShot(input);
      void this.online!.submit(this.proto!.shotRecord(m, result));
      return;
    }

    this.phase = 'flying';
    this.timer.pause();
    sfx.play('fire');
    if (this.isMine(m.current)) vibrate('light');
    const result = m.computeShot(input);
    this.countShot(m.current, result.damage);
    this.rememberShot(m.current, input, result.impact, result.damage);
    this.animateShell(result.path, () => {
      const before = m.tanks.map((t) => ({ x: t.x, y: t.y }));
      m.applyShot(result);
      this.showImpact(input.weapon, result.impact, result.damage, before);
      this.time.delayedCall(AFTER_IMPACT_MS, () => {
        if (m.winner !== null) this.finish(m.winner);
        else this.startTurn();
      });
    });
  }

  private limitTurnStart(last: TurnRecord | undefined): void {
    this.turnStartLimit = last?.at === undefined ? Infinity : last.at + SHOW_MAX_MS[last.kind];
  }

  private countRecord(r: TurnRecord): void {
    if (r.kind === 'shot') this.countShot(r.by, r.result.damage ?? [0, 0]);
  }

  private countShot(by: PlayerIndex, damage: [number, number]): void {
    this.stats.shots[by]++;
    if (damage[by === 0 ? 1 : 0] > 0) this.stats.hits[by]++;
  }

  /** 포탄을 적용하기 전에 부른다 (탱크 위치가 쏠 때 기준) */
  private rememberShot(by: PlayerIndex, { power, angleDeg }: ShotInput, impact: Vec | null, damage: [number, number]): void {
    const foe = by === 0 ? 1 : 0, { tanks } = this.match!;
    this.lastShot[by] = { power, angleDeg, impact, note: shotNote(tanks[by].x, tanks[foe].x, impact, damage[foe]) };
  }

  private animateShell(path: Vec[], onDone: () => void): void {
    const duration = Phaser.Math.Clamp(path.length * SIM_DT * 1000, 600, 3000);
    this.tweens.addCounter({
      from: 0, to: path.length - 1, duration,
      onUpdate: (tw) => {
        const i = Math.floor(tw.getValue() ?? 0);
        this.view.focus(path[i].x, path[i].y); // 포탄을 따라감
        this.drawShell(path, i);
      },
      onComplete: () => {
        this.shell.clear();
        this.view.focus(path[path.length - 1].x); // 높은 곳에서 맵 밖으로 나갔어도 화면은 내려온다
        onDone();
      },
    });
  }

  /** 착탄 연출: 폭발, 지형 갱신, 피해 숫자, 낙하 */
  private showImpact(weapon: WeaponId, impact: Vec | null, damage: [number, number], before: Vec[]): void {
    const m = this.match!;
    this.terrainView.sync();
    if (impact) {
      sfx.play('boom');
      explosion(this, impact.x, impact.y, WEAPONS[weapon].radius);
      if (damage.every((d) => d === 0)) this.floatText(impact.x, impact.y - 40, '빗나감', '#ffffff');
    }
    if (damage.some((d) => d > 0)) sfx.play('hit');
    if (damage.some((d, i) => d > 0 && this.isMine(i))) vibrate('heavy'); // 내 탱크가 맞았을 때
    damage.forEach((d, i) => {
      const t = m.tanks[i];
      if (d > 0) this.floatText(t.x, t.y - 40, `-${d}`);
      if (t.y !== before[i].y) this.tweenTank(i, before[i], { x: t.x, y: t.y }, 300);
    });
  }

  private tweenTank(i: number, from: Vec, to: Vec, duration: number, onDone?: () => void): void {
    this.displayPos[i] = from;
    this.tweens.addCounter({
      from: 0, to: 1, duration,
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        this.displayPos[i] = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
      },
      onComplete: () => { this.displayPos[i] = null; onDone?.(); },
    });
  }

  private finish(winner: Winner): void {
    this.phase = 'over';
    this.showResult(winner, null);
  }

  // ---- 온라인 ----
  private async startOnline(mode: Extract<BattleMode, { kind: 'online' }>): Promise<void> {
    this.phase = 'loading';
    const loading = this.ui.pin(this.add.container(0, 0, [
      this.add.text(UI_W / 2, WORLD_H / 2, '상대와 연결 중...', textStyle(36)).setOrigin(0.5),
      addButton(this, MENU.lobbyCancel.x, MENU.lobbyCancel.y, '메인으로', () => this.scene.start('Title')),
    ]), 'center');
    const gen = this.generation;
    const current = () => gen === this.generation && this.sys.isActive(); // 이 대전 화면이 아직 그대로인지
    try {
      const [{ OnlineBattle }, proto] = await Promise.all([import('../online/onlineBattle'), import('../online/protocol')]);
      if (!current()) return;
      this.proto = proto;
      const ob = await OnlineBattle.start(mode.roomId, mode.me, {
        onReady: (room, records) => {
          if (!current()) return;
          loading.destroy();
          this.setupBattle(proto.replay(room.setup, records));
          for (const r of records) this.countRecord(r); // 다시 접속했을 때
          this.limitTurnStart(records[records.length - 1]);
          if (room.winner !== null) this.phase = 'over'; // 결과는 onOver 로 온다
          else if (this.match!.winner !== null) this.onOnlineMatchDecided(this.match!.winner); // 결과 기록 전에 끊겼던 판
          else this.startTurn();
        },
        onTurn: (rec) => { if (current()) { this.countRecord(rec); this.pending.push(rec); this.processNext(); } },
        onOpponentOnline: () => {},
        onOver: (winner, forfeitBy) => { if (current()) this.finishOnline(winner, forfeitBy); },
        onGone: () => { if (current()) this.onRoomGone(); },
        onError: () => { if (current()) this.showOnlineError(); },
      });
      if (!current()) { ob.leave(); return; } // 그사이 화면을 떠났거나 다른 대전이 시작됐으면
      this.online = ob;
      const decided = this.match?.winner ?? null;
      if (decided !== null && !this.finished) void ob.declareWinner(decided, null); // 결과를 기록하기 전에 끊겼던 판
      this.time.addEvent({ delay: 500, loop: true, callback: () => this.checkOpponent() });
    } catch (e) {
      if (!current()) return;
      loading.destroy();
      if (/room not found|version mismatch/.test((e as Error).message)) clearSession(); // 연결 문제면 남겨 두고 이어하기
      this.showOnlineError();
    }
  }

  /** 온라인 턴 시간: 기기 시계로 흐른다 (백그라운드여도 멈추지 않음) */
  private updateOnlineClock(): void {
    const m = this.match!;
    if (this.phase !== 'aiming' || m.winner !== null || this.finished || !this.online) return;
    const elapsed = (Date.now() - this.turnStartedAt) / 1000;
    this.timer.remaining = Math.max(0, this.turnSeconds() - elapsed);
    if (this.skipSent) return;
    if (this.isHumanTurn() && this.timer.remaining === 0) {
      this.skipSent = true;
      this.lockInput();
      this.waitForServer();
      void this.online.submit(this.proto!.skipRecord(m));
    } else if (!this.isHumanTurn() && elapsed >= this.turnSeconds() + ONLINE.TURN_GRACE_SEC) {
      // 상대가 시간 안에 아무것도 보내지 않음: 내가 대신 턴을 넘긴다 (먼저 쓴 기록 하나만 남는다)
      this.skipSent = true;
      void this.online.submit(this.proto!.skipRecord(m));
    }
  }

  /** 서버가 받아들인 기록을 순서대로 화면에 적용한다. 밀린 기록이 있으면 애니메이션 없이 바로. */
  private processNext(): void {
    const m = this.match;
    const proto = this.proto;
    if (!m || !proto || this.busy || this.pending.length === 0 || this.finished) return;
    const rec = this.pending.shift()!;
    if (rec.n < m.turnNumber) { this.processNext(); return; }
    this.busy = true;
    this.lockInput();
    this.phase = 'flying';
    const instant = this.pending.length > 0;
    const me = (this.mode as Extract<BattleMode, { kind: 'online' }>).me;

    const land = () => {
      const before = m.tanks.map((t) => ({ x: t.x, y: t.y }));
      if (rec.kind === 'shot') this.rememberShot(rec.by, rec.input, rec.result.impact ?? null, rec.result.damage ?? [0, 0]);
      proto.applyRecord(m, rec);
      if (rec.kind === 'shot') {
        const r = rec.result;
        this.showImpact(rec.input.weapon, r.impact ?? null, r.damage ?? [0, 0], before);
      }
      this.limitTurnStart(rec);
      this.time.delayedCall(instant ? 0 : rec.kind === 'shot' ? AFTER_IMPACT_MS : 500, () => {
        this.busy = false;
        if (this.finished) return; // 그사이 대전이 끝남 (상대가 나감 등)
        if (m.winner !== null) this.onOnlineMatchDecided(m.winner);
        else this.startTurn();
        if (rec.kind === 'skip' && !instant) this.notice(this.isMine(rec.by) ? '시간 초과! 차례가 넘어갔어요' : '상대 시간 초과!');
        this.processNext();
      });
    };

    const fly = () => {
      m.placeTank(rec.pos);
      if (rec.kind === 'skip' || instant) { land(); return; }
      this.lastAngle[rec.by] = rec.input.angleDeg;
      const shooter = m.tanks[rec.by];
      const path = simulateShot(m.terrain, m.tanks, shooter, rec.input, m.wind).path; // 연출용 (결과는 기록을 따름)
      sfx.play('fire');
      if (this.isMine(rec.by)) vibrate('light');
      this.animateShell(path, land);
    };

    if (!instant) this.view.focus(rec.pos.x);
    const t = m.tanks[rec.by];
    const moved = t.x !== rec.pos.x || t.y !== rec.pos.y;
    if (rec.by !== me && moved && !instant) this.tweenTank(rec.by, { x: t.x, y: t.y }, rec.pos, OPPONENT_MOVE_MS, fly);
    else fly();
  }

  /** 기록으로 승부가 났다: 두 기기 모두 결과를 기록한다(처음 것만 남음). 화면은 서버 결과를 최종으로 따른다 */
  private onOnlineMatchDecided(winner: Winner): void {
    this.phase = 'over';
    void this.online?.declareWinner(winner, null);
    this.time.delayedCall(SERVER_RESULT_WAIT_MS, () => this.finishOnline(winner, null));
  }

  /** 상대가 끝내고 방을 정리함 (내가 잠깐 끊겨 있던 사이) */
  private onRoomGone(): void {
    const m = this.match;
    if (this.finished) return;
    if (m && m.winner !== null) { this.finishOnline(m.winner, null); return; }
    this.finished = true;
    this.phase = 'over';
    this.lockInputIfReady();
    clearSession();
    this.ui.pin(this.shade(0.6).setInteractive(), 'center');
    this.showEnded('상대가 대전을 끝냈어요');
  }

  private finishOnline(winner: Winner, forfeitBy: PlayerIndex | null): void {
    if (this.finished) return;
    this.finished = true;
    this.phase = 'over';
    this.lockInputIfReady();
    clearSession();
    this.showResult(winner, forfeitBy);
  }

  private showResult(winner: Winner, forfeitBy: PlayerIndex | null): void {
    const lost = this.mode.kind !== 'local' && (winner === 0 || winner === 1) && !this.isMine(winner);
    if (winner !== 'draw') sfx.play(lost ? 'lose' : 'win');
    const turns = (this.match?.turnNumber ?? 0) - (forfeitBy === null ? 0 : 1); // 기권으로 끝난 턴은 하지 않은 턴
    const stats = { ...this.stats, turns };
    this.time.delayedCall(1000, () => this.scene.start('Result', { winner, mode: this.mode, forfeitBy, stats }));
  }

  private lockInputIfReady(): void {
    if (this.match) this.lockInput();
  }

  /** 상대 연결 끊김 안내와 기권 처리 */
  private checkOpponent(): void {
    const ob = this.online;
    if (!ob || !this.match || this.finished || this.phase === 'over' || this.match.winner !== null) {
      this.banner?.setVisible(false);
      return;
    }
    if (!ob.isConnected() || (this.phase === 'waiting' && Date.now() - this.waitingSince > WAIT_NOTICE_MS)) {
      this.banner.setText('인터넷 연결이 불안해요 — 다시 연결하는 중...').setVisible(true);
      return;
    }
    const ms = ob.opponentOfflineMs();
    if (ms === null) { this.banner.setVisible(false); return; }
    const left = Math.max(0, ONLINE.FORFEIT_SEC * 1000 - ms);
    if (ob.wasOpponentOnline() || ms > 3000) {
      const s = Math.ceil(left / 1000);
      this.banner.setText(`상대 연결 끊김 — ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} 후 기권 처리`).setVisible(true);
    }
    if (left === 0 && !this.forfeitSent) {
      this.forfeitSent = true;
      const me = (this.mode as Extract<BattleMode, { kind: 'online' }>).me;
      void ob.declareWinner(me, me === 0 ? 1 : 0); // 결과는 onOver 로 돌아온다
    }
  }

  private showOnlineError(): void {
    this.connectError = true;
    this.finished = true; // 뒤로가기로 바로 메인으로
    this.showEnded('대전에 연결할 수 없어요');
  }

  private showEnded(message: string): void {
    this.ui.pin(this.add.text(UI_W / 2, MENU.endedHome.y - 100, message, textStyle(40)).setOrigin(0.5), 'center');
    this.ui.pin(addButton(this, MENU.endedHome.x, MENU.endedHome.y, '메인으로', () => this.scene.start('Title')), 'center');
  }

  /** 화면 전체를 덮는 어두운 막 (화면 폭이 어떻든 다 덮도록 맵 폭만큼) */
  private shade(alpha: number): Phaser.GameObjects.Rectangle {
    return this.add.rectangle(UI_W / 2, WORLD_H / 2, WORLD_W, WORLD_H, 0x000000, alpha);
  }

  /** 폰 뒤로가기: 나가기 확인 창을 열고, 열려 있으면 닫는다 */
  onBack(): void {
    if (this.dialog) {
      if (this.dialogKind === 'tutorial') markTutorialSeen(); // 뒤로가기로 닫아도 본 것으로
      this.closeDialog();
      return;
    }
    // 온라인 연결 중·연결 실패·상대가 끝낸 화면: 바로 메인으로
    if (!this.match || (this.mode.kind === 'online' && this.finished)) { this.scene.start('Title'); return; }
    this.confirmExit();
  }

  // ---- 나가기 ----
  private confirmExit(): void {
    if (this.dialog || this.phase === 'over') return;
    this.releaseInput();
    const online = this.mode.kind === 'online';
    if (!online) this.timer.pause();
    const bg = this.shade(0.6).setInteractive();
    const label = this.add.text(UI_W / 2, MENU.leaveYes.y - 110, online ? '나가면 기권패가 됩니다. 나갈까요?\n(시간은 계속 흘러가요)' : '대전을 그만두고 메인으로 갈까요?',
      { ...textStyle(38), align: 'center' }).setOrigin(0.5);
    const yes = addButton(this, MENU.leaveYes.x, MENU.leaveYes.y, '나가기', () => this.exit(), BTN.halfW);
    const no = addButton(this, MENU.leaveNo.x, MENU.leaveNo.y, '계속하기', () => this.closeDialog(), BTN.halfW);
    this.dialog = this.ui.pin(this.add.container(0, 0, [bg, label, yes, no]), 'center');
    this.dialogKind = 'leave';
  }

  private closeDialog(): void {
    this.dialog?.destroy();
    this.dialog = undefined;
    this.dialogKind = null;
    const after = this.dialogOnClose;
    this.dialogOnClose = null;
    if (this.mode.kind !== 'online' && this.phase === 'aiming' && this.isHumanTurn()) this.timer.resume();
    after?.();
    for (const fn of this.afterDialog.splice(0)) fn();
  }

  // ---- 조작 안내 ----
  private showTutorial(onClose?: () => void): void {
    if (this.dialog) return;
    this.releaseInput();
    if (this.mode.kind !== 'online') this.timer.pause();
    const bg = this.shade(0.78).setInteractive();
    const title = this.add.text(UI_W / 2, 110, '조작 방법', textStyle(48, '#ffd93d')).setOrigin(0.5);
    const lines = [
      '① 내 탱크 근처(흰 원)를 누르고 끌면  →  포신 각도가 바뀌어요',
      '② [발사]를 누르고 있으면 힘이 차올라요  →  떼면 발사, 왼쪽·위로 밀면 취소',
      '③ 그 밖의 곳을 좌우로 끌면  →  맵을 둘러볼 수 있어요',
      '④ ◀ ▶ 이동 (노란 막대 = 연료) · 포탄은 아래 버튼 · 바람을 보세요',
    ];
    const body = this.add.text(UI_W / 2, 330, lines.join('\n\n'), { ...textStyle(30), align: 'left', lineSpacing: 4 }).setOrigin(0.5);
    // [발사] 버튼 위치를 노란 테두리와 화살표로 가리킨다
    const mark = this.add.graphics();
    mark.lineStyle(5, 0xffd93d, 1).strokeRect(-82, -54, 164, 108);
    mark.fillStyle(0xffd93d, 1).fillTriangle(-16, -92, 16, -92, 0, -64);
    const pointer = this.add.container(MENU.fire.x, MENU.fire.y, [mark, this.add.text(0, 0, '발사', textStyle(36)).setOrigin(0.5)]);
    const ok = addButton(this, MENU.tutorialOk.x, MENU.tutorialOk.y, '알겠어요', () => {
      markTutorialSeen();
      this.closeDialog();
    }, BTN.halfW);
    const sound = addSoundButton(this, MENU.helpSound.x, MENU.helpSound.y), vib = addVibrationButton(this, MENU.helpVibration.x, MENU.helpVibration.y);
    this.dialog = this.ui.pin(this.add.container(0, 0, [bg, title, body, ok, sound, vib]), 'center');
    this.children.bringToTop(this.ui.pin(pointer, 'right')); // [발사] 버튼과 함께 오른쪽 끝에, 어두운 막 위로
    this.dialog.once(Phaser.GameObjects.Events.DESTROY, () => pointer.destroy());
    this.dialogKind = 'tutorial';
    this.dialogOnClose = onClose ?? null;
  }

  private exit(): void {
    if (this.mode.kind === 'online' && this.online && !this.finished) {
      const me = this.mode.me;
      this.finished = true; // 결과 화면 대신 메인으로
      void this.online.declareWinner(me === 0 ? 1 : 0, me); // 인터넷이 끊겨 있어도 기다리지 않는다 (연결되면 전송됨)
      clearSession();
    }
    this.scene.start('Title');
  }

  // ---- 입력: 탱크 근처를 끌면 각도, 다른 곳을 끌면 맵 이동, [발사]를 누르고 있다가 떼면 발사 ----
  private onPointerDown(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
    sfx.unlock();
    if (over.length > 0 || this.dialog) return; // 버튼·덮개·창 위
    const m = this.match!;
    const t = m.tanks[m.current];
    if (this.aimId === null && this.canAct() && Math.hypot(p.x + this.view.scrollX - t.x, p.y + this.view.scrollY - t.y) <= AIM_ZONE) {
      this.aiming = true;
      this.aimId = p.id;
      this.view.stop(); // 맵이 움직이는 중이면 손가락과 포신이 어긋난다
      this.onPointerMove(p);
    } else if (this.panId === null && this.phase === 'aiming') { // 상대가 생각하는 동안에도 둘러볼 수 있다
      this.panId = p.id;
      this.panFrom = p.x;
      this.view.grab(p.event.timeStamp);
    }
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (p.id === this.fireId) {
      this.cancelling = p.x < MENU.fire.x + this.ui.offset('right') - CANCEL_DX || p.y < MENU.fire.y - CANCEL_DY;
      return;
    }
    if (p.id === this.panId && this.panFrom !== null) {
      if (p.x !== this.panFrom) this.view.pan(this.panFrom - p.x, p.event.timeStamp);
      this.panFrom = p.x;
      return;
    }
    if (p.id !== this.aimId || !this.canAct()) return;
    const m = this.match!;
    const t = m.tanks[m.current];
    this.lastAngle[m.current] = pointerToAngle(p.x + this.view.scrollX - t.x, p.y + this.view.scrollY - t.y);
  }

  private onPointerUp(p: Phaser.Input.Pointer): void {
    if (p.id === this.moveId) { this.moveDir = 0; this.moveId = null; }
    if (p.id === this.aimId) { this.aiming = false; this.aimId = null; }
    if (p.id === this.panId) { this.view.release(p.event.timeStamp); this.panFrom = null; this.panId = null; }
    if (p.id !== this.fireId || this.chargeStart === null) return;
    this.fireId = null;
    const power = this.chargePower()!;
    this.chargeStart = null;
    if (this.cancelling) { this.cancelling = false; return; }
    if (this.canAct()) this.fire({ weapon: this.selected, angleDeg: this.lastAngle[this.match!.current], power });
  }

  /** [발사]를 누르고 있는 동안의 힘 (안 누르고 있으면 null) */
  private chargePower(): number | null {
    return this.chargeStart === null ? null : gaugePower((this.time.now - this.chargeStart) / 1000);
  }

  // ---- 같은 폰 차례 덮개 ----
  private showOverlay(): void {
    this.phase = 'overlay';
    this.timer.pause();
    const n = this.match!.current + 1;
    const bg = this.shade(0.6).setInteractive();
    const label = this.add.text(UI_W / 2, WORLD_H / 2, `플레이어 ${n} 차례\n화면을 터치하세요`,
      { ...textStyle(40), align: 'center' }).setOrigin(0.5);
    this.overlay = this.ui.pin(this.add.container(0, 0, [bg, label]), 'center');
    if (this.dialog) this.children.bringToTop(this.dialog); // 열린 창이 덮개 위에 오게
    // 덮개 위에서 눌렀다가 뗄 때 닫는다: 앞 사람이 대고 있던 손가락을 떼는 것으로는 닫히지 않게
    let pressed = false;
    bg.on('pointerdown', () => { pressed = true; });
    bg.on('pointerup', (p: Phaser.Input.Pointer) => { if (pressed && p.event.type !== 'touchcancel') this.hideOverlay(); });
  }

  private hideOverlay(): void {
    this.overlay?.destroy();
    this.overlay = undefined;
    this.phase = 'aiming';
    if (!document.hidden && !this.dialog) this.timer.resume();
  }

  // ---- 그리기 ----
  private render(): void {
    const m = this.match!;
    m.tanks.forEach((t, i) => {
      const d = this.displayPos[i];
      const shown: TankState = d === null ? t : { ...t, x: d.x, y: d.y };
      this.tankViews[i].sync(shown, this.lastAngle[i]);
    });
    this.overlay?.setVisible(!this.dialog); // 창 뒤로 덮개 글자가 겹쳐 보이지 않게
    this.aimLine.clear();
    this.previewEnd = null;
    const myTurn = this.canAct();
    const power = this.chargePower();
    const last = myTurn ? this.lastShot[m.current] : null;
    if (myTurn) {
      const t = m.tanks[m.current];
      this.aimLine.lineStyle(2, 0xffffff, this.aiming ? 0.6 : 0.25).strokeCircle(t.x, t.y, AIM_ZONE); // 각도를 조절하는 범위
      const angleDeg = this.lastAngle[m.current];
      if (power === null) { // 조준만 하는 동안: 포신 방향
        const rad = Phaser.Math.DegToRad(angleDeg);
        for (let d = 30; d < AIM_LINE; d += 12) {
          this.aimLine.fillStyle(0xffffff, 0.9).fillCircle(t.x + Math.cos(rad) * d, t.y - Math.sin(rad) * d, 3);
        }
      } else { // 힘을 모으는 동안: 지금 놓으면 날아갈 길의 앞부분 (바람 포함)
        const { path } = simulateShot(m.terrain, m.tanks, t, { weapon: this.selected, angleDeg, power }, m.wind);
        const end = Math.floor(path.length * PREVIEW_PART);
        this.previewEnd = path[end].x;
        for (let k = 3; k < end; k += 4) this.aimLine.fillStyle(0xffffff, 1 - 0.75 * (k / end)).fillCircle(path[k].x, path[k].y, 3.5);
      }
    }
    this.hint.setVisible(myTurn && power === null && (m.turnNumber <= 2 || last !== null)); // 힘을 모을 때는 궤적을 가리지 않게
    // 지금 쏠 탱크 위 화살표 (위아래로 살짝 움직임)
    const cur = m.tanks[m.current];
    if (m.winner === null && cur.alive && this.phase !== 'loading') {
      const d = this.displayPos[m.current];
      const x = d?.x ?? cur.x, y = (d?.y ?? cur.y) - 40 + Math.sin(this.time.now / 200) * 4;
      this.aimLine.fillStyle(0xffd93d, 1).fillTriangle(x - 9, y - 10, x + 9, y - 10, x, y);
    }
    // 내 차례: 지난번 착탄 위치에 ✕
    if (last?.impact) {
      const { x, y } = last.impact, r = 9;
      this.aimLine.lineStyle(7, 0x000000, 0.6).lineBetween(x - r, y - r, x + r, y + r).lineBetween(x - r, y + r, x + r, y - r);
      this.aimLine.lineStyle(3, 0xffffff, 1).lineBetween(x - r, y - r, x + r, y + r).lineBetween(x - r, y + r, x + r, y - r);
    }
    this.hud.update({
      match: m, mine: this.mode.kind === 'online' ? this.mode.me : this.mode.kind === 'ai' ? 0 : m.current,
      remaining: this.timer.remaining, selected: this.selected,
      angleDeg: myTurn ? this.lastAngle[m.current] : null, power, turnLabel: this.turnLabel(),
      lastPower: last?.power ?? null, cancelling: this.cancelling, hurry: this.hurry(),
    });
  }

  private drawShell(path: Vec[], i: number): void {
    const g = this.shell.clear();
    for (let k = Math.max(0, i - 12); k < i; k++) {
      const p = path[k];
      g.fillStyle(0xffffff, (k - (i - 12)) / 12 * 0.6).fillCircle(p.x, p.y, 2);
    }
    const p = path[i];
    g.fillStyle(0x222222, 1).fillCircle(p.x, p.y, 6);
    this.shellY = p.y;
  }

  /** 화면 가운데 위쪽에 잠깐 보이는 안내 */
  private notice(s: string): void {
    this.noticeText = s;
    const t = this.ui.pin(this.add.text(UI_W / 2, 250, s, textStyle(36, '#ffd93d')).setOrigin(0.5), 'center');
    this.tweens.add({ targets: t, alpha: 0, delay: 1500, duration: 400, onComplete: () => { t.destroy(); this.noticeText = ''; } });
  }

  private floatText(x: number, y: number, s: string, color = '#ff4d4d'): void {
    const t = this.add.text(x, y, s, textStyle(36, color)).setOrigin(0.5);
    this.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 1000, onComplete: () => t.destroy() });
  }

  /** 이 기기에서 조작하는 탱크인지 (진동용) */
  private isMine(i: number): boolean {
    if (this.mode.kind === 'local') return true;
    if (this.mode.kind === 'ai') return i === 0;
    return i === this.mode.me;
  }

  /** 화면 위쪽에 보여 줄 "누구 차례" 안내 */
  private turnLabel(): string {
    const m = this.match;
    if (!m || m.winner !== null || this.phase === 'over') return '';
    if (this.mode.kind === 'local') return `플레이어 ${m.current + 1} 차례`;
    if (this.isHumanTurn()) return '내 차례';
    return this.mode.kind === 'ai' ? '컴퓨터 차례' : '상대 차례';
  }

  private playerNames(): [string, string] {
    if (this.mode.kind === 'ai') return ['나', '컴퓨터'];
    if (this.mode.kind === 'online') return this.mode.me === 0 ? ['나', '상대'] : ['상대', '나'];
    return ['플레이어 1', '플레이어 2'];
  }
}

function newStats(): MatchStats {
  return { turns: 0, shots: [0, 0], hits: [0, 0] };
}

function textStyle(size: number, color = COLORS.uiText): Phaser.Types.GameObjects.Text.TextStyle {
  return { fontFamily: FONT, fontSize: `${size}px`, color, stroke: '#000000', strokeThickness: size >= 36 ? 4 : 3 };
}

const TUTORIAL_KEY = 'boomcrash.tutorialSeen';

function tutorialSeen(): boolean {
  try { return localStorage.getItem(TUTORIAL_KEY) === '1'; } catch { return false; }
}

function markTutorialSeen(): void {
  try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch { /* 저장 불가: 다음에 또 보여 줌 */ }
}

import * as Phaser from 'phaser';
import type { Online } from '../online/firebase';
import type { PlayerIndex } from '../logic/types';
import { saveSession } from '../online/session';
import type { BackHandler } from '../platform/back';
import { setupMenuView } from '../render/view';
import { addButton, toast } from '../render/button';
import { BTN, MENU } from './layout';
import { COLORS, FONT } from '../config/assets';
import { ONLINE, WORLD_H, UI_W } from '../config/balance';

const JOIN_ERROR = {
  'not-found': '코드를 찾을 수 없어요',
  full: '이미 시작된 방이에요',
  version: '앱 버전이 서로 달라요. 둘 다 최신 버전으로 업데이트해 주세요',
};

type Kind = 'quick' | 'invite';
type Phase = 'connecting' | 'searching' | 'choose' | 'hosting' | 'entering' | 'error';
type Rooms = typeof import('../online/rooms');

/** 온라인 로비: 빠른 대전 대기 / 방 만들기(코드 표시·공유) / 코드 입력 */
export class LobbyScene extends Phaser.Scene implements BackHandler {
  private kind: Kind = 'quick';
  private phase: Phase = 'connecting';
  private code: string | null = null;
  private ui: Phaser.GameObjects.GameObject[] = [];
  private cleanup: (() => Promise<void> | void) | null = null;
  private leaving = false;

  constructor() {
    super('Lobby');
  }

  init(data: { kind?: Kind }): void {
    this.kind = data.kind ?? 'quick';
    this.phase = 'connecting';
    this.code = null;
    this.ui = [];
    this.cleanup = null;
    this.leaving = false;
  }

  /** 폰 뒤로가기: 메인으로 (대기 중이던 방·자리는 정리됨) */
  onBack(): void {
    this.backToTitle();
  }

  getLobbyState(): { phase: string; code: string | null } {
    return { phase: this.phase, code: this.code };
  }

  create(): void {
    setupMenuView(this);
    this.add.text(UI_W / 2, 110, this.kind === 'quick' ? 'vs 온라인' : 'vs 친구 (초대코드)', style(56)).setOrigin(0.5);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { void this.cleanup?.(); });
    this.show('connecting', [this.label('연결 중...'), this.button(MENU.lobbyCancel, '취소', () => this.backToTitle())]);
    void this.connect();
  }

  private async connect(): Promise<void> {
    try {
      const [{ connectOnline }, rooms] = await Promise.all([import('../online/firebase'), import('../online/rooms')]);
      const o = await connectOnline();
      if (this.leaving) return;
      if (this.kind === 'quick') this.startQuick(o, rooms);
      else this.showChoose(o, rooms);
    } catch (e) {
      if (!this.leaving) this.showError(e);
    }
  }

  // ---- 빠른 대전 ----
  private startQuick(o: Online, rooms: Rooms): void {
    const q = rooms.quickMatch(o);
    const started = this.time.now;
    const status = this.label('상대 찾는 중... 0초');
    const timer = this.time.addEvent({
      delay: 1000, loop: true,
      callback: () => status.setText(`상대 찾는 중... ${Math.floor((this.time.now - started) / 1000)}초`),
    });
    this.cleanup = () => { timer.remove(); return q.cancel(); };
    this.show('searching', [status, this.button(MENU.lobbyCancel, '취소', () => this.backToTitle())]);
    q.result.then(
      ({ roomId, me }) => { this.cleanup = null; this.goBattle(roomId, me); },
      (e: Error) => { timer.remove(); if (e.message !== 'cancelled') this.showError(e); },
    );
  }

  // ---- 초대코드 ----
  private showChoose(o: Online, rooms: Rooms): void {
    this.show('choose', [
      this.button(MENU.createRoom, '방 만들기', () => void this.host(o, rooms), BTN.halfW),
      this.button(MENU.enterCode, '코드 입력', () => this.enterCode(o, rooms), BTN.halfW),
      this.button(MENU.lobbyCancel, '돌아가기', () => this.backToTitle()),
    ]);
  }

  private async host(o: Online, rooms: Rooms): Promise<void> {
    this.show('connecting', [this.label('방 만드는 중...'), this.button(MENU.lobbyCancel, '취소', () => this.backToTitle())]);
    let created: { roomId: string; code: string | null };
    try {
      created = await rooms.createRoom(o, true);
    } catch (e) {
      if (!this.leaving) this.showError(e);
      return;
    }
    const { roomId, code } = created;
    if (this.leaving) { void rooms.removeRoom(o, roomId, code).catch(() => {}); return; } // 만드는 사이 취소함
    this.code = code;
    const stopWatch = rooms.watchRoom(o, roomId, {
      onRoom: (r) => { if (r?.players[1]) { stopWatch(); this.cleanup = null; this.goBattle(roomId, 0); } },
      onTurn: () => {}, onPresence: () => {},
    });
    this.cleanup = async () => { stopWatch(); await rooms.removeRoom(o, roomId, code).catch(() => {}); };
    const shareText = `BoomCrash 같이 하자! 초대코드: ${code}`;
    this.show('hosting', [
      this.label('친구에게 이 코드를 알려 주세요', 230, 30),
      this.add.text(UI_W / 2, 330, code ?? '', style(96)).setOrigin(0.5).setColor('#ffd93d'),
      this.button(MENU.share, '공유하기', () => void this.share(shareText)),
      this.label('친구를 기다리는 중...', 530, 28),
      this.button(MENU.lobbyCancel, '취소', () => this.backToTitle()),
    ]);
  }

  private enterCode(o: Online, rooms: Rooms): void {
    const input = this.add.dom(UI_W / 2, 330, 'input', [
      'width:300px', 'height:72px', 'font-size:44px', 'text-align:center', 'letter-spacing:10px',
      'text-transform:uppercase', 'border-radius:8px', 'border:3px solid #222',
    ].join(';'));
    const el = input.node as HTMLInputElement;
    el.maxLength = ONLINE.CODE_LENGTH;
    el.setAttribute('autocapitalize', 'characters');
    el.setAttribute('aria-label', '초대코드');
    el.addEventListener('input', () => {
      el.value = [...el.value.toUpperCase()].filter((c) => ONLINE.CODE_ALPHABET.includes(c)).join('');
    });
    let busy = false;
    const submit = async () => {
      if (busy) return;
      if (el.value.length !== ONLINE.CODE_LENGTH) { toast(this, UI_W / 2, WORLD_H - 60, '5자리 코드를 입력해 주세요'); return; }
      busy = true;
      try {
        const r = await rooms.joinByCode(o, el.value);
        if ('roomId' in r) { this.goBattle(r.roomId, 1); return; }
        toast(this, UI_W / 2, WORLD_H - 60, JOIN_ERROR[r.error]);
      } catch {
        toast(this, UI_W / 2, WORLD_H - 60, '인터넷 연결을 확인해 주세요');
      } finally {
        busy = false;
      }
    };
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') void submit(); });
    this.show('entering', [
      this.label('친구에게 받은 코드를 입력하세요', 230, 30),
      input,
      this.button(MENU.join, '입장', () => void submit()),
      this.button(MENU.lobbyCancel, '돌아가기', () => this.showChoose(o, rooms)),
    ]);
    el.focus();
  }

  private async share(text: string): Promise<void> {
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      toast(this, UI_W / 2, WORLD_H - 60, '복사했어요');
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return; // 공유 창을 그냥 닫은 것
      toast(this, UI_W / 2, WORLD_H - 60, '코드를 직접 알려 주세요');
    }
  }

  // ---- 공통 ----
  private goBattle(roomId: string, me: PlayerIndex): void {
    if (this.leaving) return;
    this.leaving = true;
    saveSession({ roomId, me, from: this.kind });
    this.scene.start('Battle', { mode: { kind: 'online', roomId, me, from: this.kind } });
  }

  private backToTitle(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start('Title'); // cleanup은 SHUTDOWN에서
  }

  private showError(e: unknown): void {
    if (this.leaving || !this.sys.isActive()) return; // 이미 다른 화면으로 떠남
    this.cleanup = null;
    this.show('error', [
      this.label(errorText(e)),
      this.button(MENU.lobbyCancel, '돌아가기', () => this.backToTitle()),
    ]);
  }

  private show(phase: Phase, objs: Phaser.GameObjects.GameObject[]): void {
    this.ui.forEach((o) => o.destroy());
    this.ui = objs;
    this.phase = phase;
  }

  private label(s: string, y = 330, size = 32): Phaser.GameObjects.Text {
    return this.add.text(UI_W / 2, y, s, { ...style(size), align: 'center' }).setOrigin(0.5);
  }

  private button(p: { x: number; y: number }, s: string, onClick: () => void, w?: number) {
    return addButton(this, p.x, p.y, s, onClick, w);
  }
}

/** 서버가 거절한 것이면(설정 문제) 원인 코드를 함께 보여 준다. 예: auth/admin-restricted-operation = 익명 로그인이 꺼져 있음 */
function errorText(e: unknown): string {
  const code = (e as { code?: string })?.code;
  if (!code || code === 'auth/network-request-failed') return '인터넷 연결을 확인해 주세요';
  return `서버에 연결하지 못했어요\n(${code})`;
}

function style(size: number): Phaser.Types.GameObjects.Text.TextStyle {
  return { fontFamily: FONT, fontSize: `${size}px`, fontStyle: 'bold', color: COLORS.uiText, stroke: '#000000', strokeThickness: Math.max(3, size / 10) };
}

// Battle 씬과 Firebase 사이의 연결. 씬은 이 객체만 알고 Firebase는 모른다.
import { get, ref } from 'firebase/database';
import { connectOnline, type Online } from './firebase';
import * as rooms from './rooms';
import { RULES_VERSION, type RoomDoc, type TurnRecord } from './protocol';
import { retry } from './retry';
import type { PlayerIndex, Winner } from '../logic/types';
import { ONLINE } from '../config/balance';

const LEFT_RETRY_MS = 60_000;

export interface OnlineHandlers {
  /** 기록의 at 은 이 기기 시계로 바꿔서 준다. 처음 한 번: 방 정보와 지금까지의 기록 (재접속이면 여러 개) */
  onReady(room: RoomDoc, records: TurnRecord[]): void;
  /** 이후 새 기록 (서버가 받아들인 것만) */
  onTurn(rec: TurnRecord): void;
  onOpponentOnline(online: boolean): void;
  /** 서버에 결과가 기록됨 (최종) */
  onOver(winner: Winner, forfeitBy: PlayerIndex | null): void;
  /** 방이 지워짐 (상대가 끝내고 정리함) */
  onGone(): void;
  onError(msg: string): void;
}


export class OnlineBattle {
  private stopWatch: (() => void) | null = null;
  private stopPresence: (() => void) | null = null;
  private lastN = 0;
  private overSent = false;
  private opponentOnline = false;
  private opponentEverOnline = false;
  /** 상대가 끊긴 시각(서버 시계 ms). 온라인이면 null */
  private offlineSince: number | null = null;
  private serverOffset = 0;
  /** 내가 이 대전 화면에 들어온 시각(서버 시계) */
  private startedAt = 0;
  private room: RoomDoc | null = null;
  private selfConnected = true;
  private stopConnected: (() => void) | null = null;

  private constructor(private readonly o: Online, readonly roomId: string, readonly me: PlayerIndex) {}

  static async start(roomId: string, me: PlayerIndex, h: OnlineHandlers): Promise<OnlineBattle> {
    const o = await connectOnline();
    const ob = new OnlineBattle(o, roomId, me);
    ob.serverOffset = (await rooms.serverNow(o)) - Date.now();
    ob.startedAt = ob.serverNow();

    const [room, turnsSnap] = await Promise.all([rooms.readRoom(o, roomId), get(ref(o.db, `rooms/${roomId}/turns`))]);
    if (!room) throw new Error('room not found');
    if (room.version !== RULES_VERSION) throw new Error('version mismatch');
    ob.room = room;
    const records = Object.values((turnsSnap.val() ?? {}) as Record<string, TurnRecord>)
      .filter(Boolean).sort((a, b) => a.n - b.n).map((r) => ob.toLocalTime(r));
    ob.lastN = records.length ? records[records.length - 1].n : 0;

    let ready = false;
    ob.stopConnected = rooms.watchConnection(o, (c) => { ob.selfConnected = c; });
    ob.stopPresence = rooms.startPresence(o, roomId, me);
    ob.stopWatch = rooms.watchRoom(o, roomId, {
      onRoom: (r) => {
        if (r === null) { if (ready && !ob.overSent) { ob.overSent = true; h.onGone(); } return; }
        ob.room = r;
        if (!ready) return;
        if (r.winner !== null && !ob.overSent) { ob.overSent = true; h.onOver(r.winner, r.forfeitBy); }
      },
      onTurn: (rec) => {
        if (rec.n <= ob.lastN) return; // 처음 읽은 기록과 겹치는 것
        ob.lastN = rec.n;
        h.onTurn(ob.toLocalTime(rec));
      },
      onPresence: (p) => {
        const online = p[me === 0 ? 1 : 0];
        if (online) {
          ob.opponentEverOnline = true;
          ob.opponentOnline = true;
          ob.offlineSince = null;
        } else if (ob.opponentOnline || ob.offlineSince === null) {
          ob.opponentOnline = false;
          void ob.markOffline();
        }
        h.onOpponentOnline(online);
      },
    });

    h.onReady(room, records);
    ready = true;
    if (room.winner !== null) { ob.overSent = true; h.onOver(room.winner, room.forfeitBy); }
    return ob;
  }

  /**
   * 상대가 끊긴 시각: 마지막 접속 기록. 한 번도 접속하지 않았으면 내가 대전에 들어온 시각
   * (방을 만든 시각으로 세면, 오래 기다린 방에 느린 폰이 들어오자마자 기권패가 된다)
   */
  private async markOffline(): Promise<void> {
    const seen = await rooms.lastSeen(this.o, this.roomId, this.me === 0 ? 1 : 0).catch(() => null);
    if (this.opponentOnline) return;
    this.offlineSince = seen ?? this.startedAt;
  }

  private toLocalTime(rec: TurnRecord): TurnRecord {
    return rec.at === undefined ? rec : { ...rec, at: rec.at - this.serverOffset };
  }

  /** 이 기기가 서버에 연결되어 있는지 */
  isConnected(): boolean {
    return this.selfConnected;
  }

  serverNow(): number {
    return Date.now() + this.serverOffset;
  }

  /** 상대가 끊긴 지 몇 ms. 접속 중이면 null */
  opponentOfflineMs(): number | null {
    if (this.opponentOnline || this.offlineSince === null) return null;
    return Math.max(0, this.serverNow() - this.offlineSince);
  }

  /** 상대가 한 번이라도 접속 표시를 남겼는지 (처음 '끊김' 안내 깜빡임 방지용) */
  wasOpponentOnline(): boolean {
    return this.opponentEverOnline;
  }

  async submit(rec: TurnRecord): Promise<boolean> {
    return (await retry(() => rooms.submitTurn(this.o, this.roomId, rec), () => this.stopWatch !== null && !this.overSent && this.lastN < rec.n)) ?? false;
  }

  /** 대전 화면을 떠난 뒤(나가기)에도 잠깐은 계속 보낸다 */
  async declareWinner(winner: Winner, forfeitBy: PlayerIndex | null): Promise<boolean> {
    const until = Date.now() + LEFT_RETRY_MS;
    const needed = () => !this.overSent && (this.stopWatch !== null || Date.now() < until);
    return (await retry(() => rooms.declareWinner(this.o, this.roomId, winner, forfeitBy), needed)) ?? false;
  }

  /** 방장만: 상대가 결과를 받을 시간을 두고 방과 코드를 지운다 (씬을 떠난 뒤에도 실행) */
  scheduleCleanup(): void {
    if (this.me !== 0) return;
    const { o, roomId } = this;
    const code = this.room?.code ?? null;
    setTimeout(() => { void rooms.removeRoom(o, roomId, code).catch(() => {}); }, ONLINE.ROOM_CLEANUP_SEC * 1000);
  }

  leave(): void {
    this.stopWatch?.();
    this.stopPresence?.();
    this.stopConnected?.();
    this.stopWatch = null;
    this.stopPresence = null;
  }
}

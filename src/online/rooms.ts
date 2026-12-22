// Firebase 읽기/쓰기: 방, 초대코드, 빠른 매칭, 턴 기록, 접속 상태
import {
  get, onChildAdded, onDisconnect, onValue, push, ref, remove, runTransaction, serverTimestamp, set, update,
  type DatabaseReference, type Unsubscribe,
} from 'firebase/database';
import { Rng } from '../logic/rng';
import type { PlayerIndex, Winner } from '../logic/types';
import type { Online } from './firebase';
import { retry } from './retry';
import { RULES_VERSION, makeCode, makeSetup, type RoomDoc, type TurnRecord } from './protocol';
import { ONLINE } from '../config/balance';

const DAY_MS = 24 * 60 * 60 * 1000;

interface LobbyEntry { uid: string; roomId: string; at: number }

// DB 구조: rooms/{id}/meta(RoomDoc), rooms/{id}/turns/{n}, rooms/{id}/presence/{0|1}, codes/{code}, lobby/v{버전}
const metaRef = (o: Online, id: string) => ref(o.db, `rooms/${id}/meta`);
const lobbyRef = (o: Online) => ref(o.db, `lobby/v${RULES_VERSION}`); // 버전마다 따로 줄을 선다

function randomRng(): Rng {
  return new Rng(Math.floor(Math.random() * 2 ** 32));
}

/** 서버 시계 기준 현재 시각(ms). 기기마다 시계가 달라도 같은 기준으로 비교하기 위해 쓴다. */
export function serverNow(o: Online): Promise<number> {
  // .info 경로는 get()을 지원하지 않아 한 번만 구독해서 읽는다
  return new Promise((resolve) => {
    onValue(ref(o.db, '.info/serverTimeOffset'), (snap) => resolve(Date.now() + (snap.val() ?? 0)), { onlyOnce: true });
  });
}

type MetaValue = Omit<Partial<RoomDoc>, 'players'> & {
  players?: Partial<RoomDoc['players']>;
  result?: { winner: Winner; forfeitBy?: PlayerIndex };
};

/** Firebase는 null을 저장하지 않으므로 읽을 때 채운다. 결과(result)가 있으면 그것이 최종이다. */
function toRoomDoc(v: MetaValue): RoomDoc {
  return {
    version: v.version ?? 0,
    status: v.result ? 'over' : v.status ?? 'waiting', createdAt: v.createdAt ?? 0, code: v.code ?? null, setup: v.setup!,
    players: { 0: v.players?.[0] ?? '', 1: v.players?.[1] ?? null },
    winner: v.result?.winner ?? null, forfeitBy: v.result?.forfeitBy ?? null,
  };
}

/** 방 정보를 한 번 읽는다. 없으면 null */
export async function readRoom(o: Online, roomId: string): Promise<RoomDoc | null> {
  const snap = await get(metaRef(o, roomId));
  return snap.exists() ? toRoomDoc(snap.val()) : null;
}

export async function createRoom(o: Online, withCode: boolean): Promise<{ roomId: string; code: string | null }> {
  const roomId = push(ref(o.db, 'rooms')).key!;
  const code = withCode ? await claimCode(o, roomId) : null;
  await set(metaRef(o, roomId), {
    version: RULES_VERSION, status: 'waiting', createdAt: serverTimestamp(), code, setup: makeSetup(randomRng()), players: { 0: o.uid },
  });
  return { roomId, code };
}

/** 비어 있거나 24시간 지난 코드를 이 방에 묶는다 */
async function claimCode(o: Online, roomId: string): Promise<string> {
  const rng = randomRng();
  const now = await serverNow(o); // 보안 규칙은 서버 시계로 24시간을 판단한다
  for (let i = 0; i < 5; i++) {
    const code = makeCode(rng);
    const tx = await runTransaction(ref(o.db, `codes/${code}`), (cur: { createdAt: number } | null) => {
      if (cur === null || cur.createdAt < now - DAY_MS) return { roomId, createdAt: now };
      return undefined; // 사용 중: 중단
    });
    if (tx.committed) return code;
  }
  throw new Error('no free code');
}

export type JoinResult = { roomId: string } | { error: 'not-found' | 'full' | 'version' };

/** 보안 규칙이 막은 것인지 (연결 오류와 구분) */
function isDenied(e: unknown): boolean {
  return /permission.denied/i.test(`${(e as { code?: string })?.code} ${(e as Error)?.message}`);
}

export async function joinByCode(o: Online, code: string): Promise<JoinResult> {
  const snap = await get(ref(o.db, `codes/${code}`));
  if (!snap.exists()) return { error: 'not-found' };
  return join(o, snap.val().roomId as string);
}

/** players/1 자리를 차지한다. 방장 본인이거나 이미 내 자리면 그대로 성공(재접속). */
async function join(o: Online, roomId: string): Promise<JoinResult> {
  let meta: RoomDoc;
  try {
    const snap = await get(metaRef(o, roomId));
    if (!snap.exists()) return { error: 'not-found' };
    meta = toRoomDoc(snap.val());
  } catch (e) {
    if (!isDenied(e)) throw e; // 인터넷 오류: 화면에서 따로 안내
    return { error: 'full' }; // 이미 시작된 남의 방은 읽기도 막혀 있다
  }
  if (meta.version !== RULES_VERSION) return { error: 'version' };
  if (meta.players[0] === o.uid || meta.players[1] === o.uid) return { roomId };
  if (meta.status !== 'waiting') return { error: 'full' };
  try {
    const tx = await runTransaction(ref(o.db, `rooms/${roomId}/meta/players/1`), (cur: string | null) =>
      (cur === null ? o.uid : undefined));
    if (!tx.committed) return { error: 'full' };
  } catch (e) {
    if (!isDenied(e)) throw e;
    return { error: 'full' };
  }
  await set(ref(o.db, `rooms/${roomId}/meta/status`), 'playing');
  return { roomId };
}

/** 대기 자리가 내 것이면 지운다 (캐시가 비어 있어도 서버까지 확인) */
function clearOwnLobby(o: Online) {
  return runTransaction(lobbyRef(o), (cur: LobbyEntry | null) =>
    (cur === null || cur.uid === o.uid ? null : undefined), { applyLocally: false });
}

/** 내가 가져갔던 남의 대기 자리를 (비어 있으면) 되돌려 놓는다 */
function restoreLobby(o: Online, entry: LobbyEntry) {
  return runTransaction(lobbyRef(o), (cur: LobbyEntry | null) =>
    (cur === null ? entry : undefined), { applyLocally: false });
}

async function removeIfUnjoined(o: Online, roomId: string) {
  if (!(await get(ref(o.db, `rooms/${roomId}/meta/players/1`))).exists()) await remove(ref(o.db, `rooms/${roomId}`));
}

/**
 * 빠른 매칭: 대기 한 자리를 트랜잭션으로 주고받는다.
 * 비어 있거나 오래됐거나 내 것 → 내가 방장으로 대기. 남의 것 → 자리를 비우고 그 방에 참가.
 * 방장은 주기적으로 자리를 갱신하고, 자리를 빼앗겼으면 처음부터 다시 줄을 선다.
 * 취소는 어느 단계에서 눌러도 대기 자리·빈 방을 정리하고, 가져간 남의 자리는 되돌려 놓는다.
 */
export function quickMatch(o: Online): { result: Promise<{ roomId: string; me: PlayerIndex }>; cancel(): Promise<void> } {
  let cancelled = false;
  let currentRoom: string | null = null;
  let stopHosting: (() => void) | null = null;
  let rejectResult: (e: Error) => void = () => {};

  /** 방장으로 기다린다: 상대가 들어오면 'matched', 자리를 빼앗기면 'lost', 취소되면 'cancelled' */
  const waitAsHost = (myRoom: string) => new Promise<'matched' | 'lost' | 'cancelled'>((done) => {
    let finished = false;
    const finish = (r: 'matched' | 'lost' | 'cancelled') => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      stopWatch();
      stopHosting = null;
      void onDisconnect(lobbyRef(o)).cancel();
      done(r);
    };
    const stopWatch = onValue(ref(o.db, `rooms/${myRoom}/meta/players/1`), (snap) => { if (snap.exists()) finish('matched'); });
    const timer = setInterval(() => {
      void (async () => {
        const now = await serverNow(o);
        let lost = false;
        await runTransaction(lobbyRef(o), (cur: LobbyEntry | null) => {
          if (cur === null || cur.uid === o.uid) { lost = false; return { uid: o.uid, roomId: myRoom, at: now }; }
          lost = true;
          return undefined;
        }, { applyLocally: false });
        if (lost && !finished) finish('lost');
      })().catch(() => {});
    }, ONLINE.LOBBY_REFRESH_SEC * 1000);
    stopHosting = () => finish('cancelled');
  });

  const run = async (): Promise<{ roomId: string; me: PlayerIndex } | null> => {
    while (!cancelled) {
      const now = await serverNow(o);
      const { roomId: myRoom } = await createRoom(o, false);
      currentRoom = myRoom;
      if (cancelled) { await remove(ref(o.db, `rooms/${myRoom}`)); return null; }

      let target: LobbyEntry | null = null;
      const tx = await runTransaction(lobbyRef(o), (cur: LobbyEntry | null) => {
        if (cur && cur.uid !== o.uid && cur.at > now - ONLINE.LOBBY_STALE_SEC * 1000) { target = cur; return null; }
        target = null;
        return { uid: o.uid, roomId: myRoom, at: now };
      }, { applyLocally: false });
      const taken = target as LobbyEntry | null;

      if (cancelled) { // cancel()이 이 트랜잭션보다 먼저 끝났을 수 있으므로 여기서도 되돌린다
        if (tx.committed && taken) await restoreLobby(o, taken);
        else if (tx.committed) await clearOwnLobby(o);
        await remove(ref(o.db, `rooms/${myRoom}`));
        return null;
      }
      if (!tx.committed) { await remove(ref(o.db, `rooms/${myRoom}`)); currentRoom = null; continue; }

      if (taken) {
        await remove(ref(o.db, `rooms/${myRoom}`));
        currentRoom = null;
        if (cancelled) { await restoreLobby(o, taken); return null; }
        // 응답만 못 받고 이미 들어가 있을 수도 있으니, 연결 오류면 같은 방에 다시 (다시 불러도 안전하다)
        const joined = await retry(() => join(o, taken.roomId), () => !cancelled);
        if (!joined) return null;
        if ('roomId' in joined) return { roomId: joined.roomId, me: 1 };
        continue; // 그새 다른 사람이 들어갔으면 처음부터
      }

      await onDisconnect(lobbyRef(o)).remove();
      if (cancelled) { await clearOwnLobby(o); await removeIfUnjoined(o, myRoom); return null; }
      const outcome = await waitAsHost(myRoom);
      if (outcome === 'matched') return { roomId: myRoom, me: 0 };
      if (outcome === 'cancelled') return null;
      await removeIfUnjoined(o, myRoom); // 자리를 빼앗김: 다시 줄을 선다
      currentRoom = null;
    }
    return null;
  };

  const result = new Promise<{ roomId: string; me: PlayerIndex }>((resolve, reject) => {
    rejectResult = reject;
    run().then((r) => { if (r) resolve(r); }, reject);
  });

  return {
    result,
    async cancel() {
      cancelled = true;
      const room = currentRoom;
      stopHosting?.();
      void onDisconnect(lobbyRef(o)).cancel();
      await clearOwnLobby(o);
      if (room) await removeIfUnjoined(o, room);
      rejectResult(new Error('cancelled'));
    },
  };
}

export function watchRoom(o: Online, roomId: string, h: {
  /** 방이 지워졌으면 null */
  onRoom(r: RoomDoc | null): void;
  onTurn(rec: TurnRecord): void;
  onPresence(p: { 0: boolean; 1: boolean }): void;
}): () => void {
  const subs: Unsubscribe[] = [
    onValue(metaRef(o, roomId), (s) => h.onRoom(s.exists() ? toRoomDoc(s.val()) : null)),
    onChildAdded(ref(o.db, `rooms/${roomId}/turns`), (s) => h.onTurn(s.val() as TurnRecord)),
    onValue(ref(o.db, `rooms/${roomId}/presence`), (s) => {
      const v = s.val() ?? {};
      h.onPresence({ 0: !!v[0]?.online, 1: !!v[1]?.online });
    }),
  ];
  return () => subs.forEach((u) => u());
}

/** turns/{n}에 한 번만 쓴다. 이미 있으면 false. */
export async function submitTurn(o: Online, roomId: string, rec: TurnRecord): Promise<boolean> {
  // applyLocally: false — 서버가 받아들이기 전에는 내 리스너에 내 기록이 보이지 않게 한다.
  // (기본값이면 거절될 기록이 잠깐 onChildAdded 로 들어와 두 기기 상태가 갈라진다)
  const tx = await runTransaction(ref(o.db, `rooms/${roomId}/turns/${rec.n}`), (cur: unknown) =>
    (cur === null ? { ...rec, at: serverTimestamp() } : undefined), { applyLocally: false });
  return tx.committed;
}

/** 이 기기의 서버 연결 상태가 바뀔 때마다 알려 준다 */
export function watchConnection(o: Online, cb: (connected: boolean) => void): () => void {
  return onValue(ref(o.db, '.info/connected'), (s) => cb(s.val() === true));
}

/** 접속 중 표시. 연결이 끊기면 서버가 offline + lastSeen 으로 바꾼다. 반환 함수로 해제. */
export function startPresence(o: Online, roomId: string, me: PlayerIndex): () => void {
  const pref: DatabaseReference = ref(o.db, `rooms/${roomId}/presence/${me}`);
  const stop = onValue(ref(o.db, '.info/connected'), (s) => {
    if (s.val() !== true) return;
    void onDisconnect(pref).set({ online: false, lastSeen: serverTimestamp() })
      .then(() => set(pref, { online: true, lastSeen: serverTimestamp() }))
      .catch(() => { /* 방이 이미 지워짐 등: 무시 */ });
  });
  return () => {
    stop();
    void onDisconnect(pref).cancel();
    void set(pref, { online: false, lastSeen: serverTimestamp() }).catch(() => {});
  };
}

/** 결과는 처음 기록한 것 하나만 남는다(이후는 false). 화면은 서버의 결과를 최종으로 따른다. */
export async function declareWinner(o: Online, roomId: string, winner: Winner, forfeitBy: PlayerIndex | null): Promise<boolean> {
  const value = forfeitBy === null ? { winner } : { winner, forfeitBy };
  const tx = await runTransaction(ref(o.db, `rooms/${roomId}/meta/result`), (cur: unknown) =>
    (cur === null ? value : undefined), { applyLocally: false });
  if (tx.committed) await update(metaRef(o, roomId), { status: 'over' }).catch(() => {});
  return tx.committed;
}

export async function lastSeen(o: Online, roomId: string, who: PlayerIndex): Promise<number | null> {
  return (await get(ref(o.db, `rooms/${roomId}/presence/${who}/lastSeen`))).val() ?? null;
}

/** 방장만: 방과 코드를 지운다 */
export async function removeRoom(o: Online, roomId: string, code: string | null): Promise<void> {
  if (code) {
    const c = await get(ref(o.db, `codes/${code}`));
    if (c.exists() && c.val().roomId === roomId) await remove(ref(o.db, `codes/${code}`));
  }
  await remove(ref(o.db, `rooms/${roomId}`));
}

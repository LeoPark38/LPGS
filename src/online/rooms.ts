// Firebase 읽기/쓰기: 방, 초대코드, 빠른 매칭, 턴 기록, 접속 상태
import {
  get, onChildAdded, onDisconnect, onValue, push, ref, remove, runTransaction, serverTimestamp, set, update,
  type DatabaseReference, type Unsubscribe,
} from 'firebase/database';
import { Rng } from '../logic/rng';
import type { PlayerIndex, Winner } from '../logic/types';
import type { Online } from './firebase';
import { makeCode, makeSetup, type RoomDoc, type TurnRecord } from './protocol';
import { ONLINE } from '../config/balance';

const DAY_MS = 24 * 60 * 60 * 1000;
const LOBBY_REFRESH_MS = 20_000;

// DB 구조: rooms/{id}/meta(RoomDoc), rooms/{id}/turns/{n}, rooms/{id}/presence/{0|1}, codes/{code}, lobby/waiting
const metaRef = (o: Online, id: string) => ref(o.db, `rooms/${id}/meta`);
const lobbyRef = (o: Online) => ref(o.db, 'lobby/waiting');

function randomRng(): Rng {
  return new Rng(Math.floor(Math.random() * 2 ** 32));
}

/** Firebase는 null을 저장하지 않으므로 읽을 때 채운다 */
function toRoomDoc(v: Partial<RoomDoc> & { players?: Partial<RoomDoc['players']> }): RoomDoc {
  return {
    status: v.status ?? 'waiting', createdAt: v.createdAt ?? 0, code: v.code ?? null, setup: v.setup!,
    players: { 0: v.players?.[0] ?? '', 1: v.players?.[1] ?? null },
    winner: v.winner ?? null, forfeitBy: v.forfeitBy ?? null,
  };
}

export async function createRoom(o: Online, withCode: boolean): Promise<{ roomId: string; code: string | null }> {
  const roomId = push(ref(o.db, 'rooms')).key!;
  const code = withCode ? await claimCode(o, roomId) : null;
  await set(metaRef(o, roomId), {
    status: 'waiting', createdAt: serverTimestamp(), code, setup: makeSetup(randomRng()), players: { 0: o.uid },
  });
  return { roomId, code };
}

/** 비어 있거나 24시간 지난 코드를 이 방에 묶는다 */
async function claimCode(o: Online, roomId: string): Promise<string> {
  const rng = randomRng();
  for (let i = 0; i < 5; i++) {
    const code = makeCode(rng);
    const tx = await runTransaction(ref(o.db, `codes/${code}`), (cur: { createdAt: number } | null) => {
      if (cur === null || cur.createdAt < Date.now() - DAY_MS) return { roomId, createdAt: Date.now() };
      return undefined; // 사용 중: 중단
    });
    if (tx.committed) return code;
  }
  throw new Error('no free code');
}

export async function joinByCode(o: Online, code: string): Promise<{ roomId: string } | { error: 'not-found' | 'full' }> {
  const snap = await get(ref(o.db, `codes/${code}`));
  if (!snap.exists()) return { error: 'not-found' };
  return join(o, snap.val().roomId as string);
}

/** players/1 자리를 차지한다. 방장 본인이거나 이미 내 자리면 그대로 성공(재접속). */
async function join(o: Online, roomId: string): Promise<{ roomId: string } | { error: 'not-found' | 'full' }> {
  let meta: RoomDoc;
  try {
    const snap = await get(metaRef(o, roomId));
    if (!snap.exists()) return { error: 'not-found' };
    meta = toRoomDoc(snap.val());
  } catch {
    return { error: 'full' }; // 이미 시작된 남의 방은 읽기도 막혀 있다
  }
  if (meta.players[0] === o.uid || meta.players[1] === o.uid) return { roomId };
  if (meta.status !== 'waiting') return { error: 'full' };
  try {
    const tx = await runTransaction(ref(o.db, `rooms/${roomId}/meta/players/1`), (cur: string | null) =>
      (cur === null ? o.uid : undefined));
    if (!tx.committed) return { error: 'full' };
  } catch {
    return { error: 'full' };
  }
  await set(ref(o.db, `rooms/${roomId}/meta/status`), 'playing');
  return { roomId };
}

/**
 * 빠른 매칭: lobby/waiting 한 자리를 트랜잭션으로 주고받는다.
 * 비어 있거나 오래됐거나 내 것 → 내가 방장으로 대기. 남의 것 → 자리를 비우고 그 방에 참가.
 */
export function quickMatch(o: Online): { result: Promise<{ roomId: string; me: PlayerIndex }>; cancel(): Promise<void> } {
  let cancelled = false;
  let currentRoom: string | null = null; // 내가 만든(대기 중인) 방
  let stopHosting: (() => void) | null = null;
  let rejectResult: (e: Error) => void = () => {};

  const result = new Promise<{ roomId: string; me: PlayerIndex }>((resolve, reject) => {
    rejectResult = reject;
    void (async () => {
      while (!cancelled) {
        const { roomId: myRoom } = await createRoom(o, false);
        currentRoom = myRoom;
        let target: string | null = null;
        const tx = await runTransaction(lobbyRef(o), (cur: { uid: string; roomId: string; at: number } | null) => {
          if (cur && cur.uid !== o.uid && cur.at > Date.now() - ONLINE.LOBBY_STALE_SEC * 1000) {
            target = cur.roomId;
            return null; // 남의 대기 자리를 가져간다
          }
          target = null;
          return { uid: o.uid, roomId: myRoom, at: Date.now() };
        });
        if (cancelled) return; // 정리는 cancel()이 한다

        if (tx.committed && target) {
          await remove(ref(o.db, `rooms/${myRoom}`));
          currentRoom = null;
          const joined = await join(o, target);
          if ('roomId' in joined) { resolve({ roomId: joined.roomId, me: 1 }); return; }
          continue; // 그새 다른 사람이 들어갔으면 처음부터
        }
        if (!tx.committed) { await remove(ref(o.db, `rooms/${myRoom}`)); currentRoom = null; continue; }

        // 방장으로 대기
        await onDisconnect(lobbyRef(o)).remove();
        if (cancelled) return;
        const refresh = setInterval(() => {
          void runTransaction(lobbyRef(o), (cur: { uid: string } | null) =>
            (cur && cur.uid === o.uid ? { ...cur, at: Date.now() } : undefined));
        }, LOBBY_REFRESH_MS);
        const stopWatch = onValue(ref(o.db, `rooms/${myRoom}/meta/players/1`), (s) => {
          if (!s.exists()) return;
          cleanup();
          resolve({ roomId: myRoom, me: 0 });
        });
        const cleanup = () => {
          clearInterval(refresh);
          stopWatch();
          void onDisconnect(lobbyRef(o)).cancel();
          stopHosting = null;
          currentRoom = null;
        };
        stopHosting = cleanup;
        return;
      }
    })().catch(reject);
  });

  return {
    result,
    async cancel() {
      // 어느 단계에서 눌러도 정리되게: 대기 자리(내 것이면)와 내가 만든 빈 방을 지운다
      cancelled = true;
      const room = currentRoom;
      stopHosting?.();
      void onDisconnect(lobbyRef(o)).cancel();
      // 트랜잭션은 처음에 로컬 캐시(비어 있을 수 있음)로 실행되므로 null이면 '지우기'로 답해 서버 값을 확인하게 한다
      await runTransaction(lobbyRef(o), (cur: { uid: string } | null) => (cur === null || cur.uid === o.uid ? null : undefined));
      if (room && !(await get(ref(o.db, `rooms/${room}/meta/players/1`))).exists()) await remove(ref(o.db, `rooms/${room}`));
      rejectResult(new Error('cancelled'));
    },
  };
}

export function watchRoom(o: Online, roomId: string, h: {
  onRoom(r: RoomDoc): void;
  onTurn(rec: TurnRecord): void;
  onPresence(p: { 0: boolean; 1: boolean }): void;
}): () => void {
  const subs: Unsubscribe[] = [
    onValue(metaRef(o, roomId), (s) => { if (s.exists()) h.onRoom(toRoomDoc(s.val())); }),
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
  const tx = await runTransaction(ref(o.db, `rooms/${roomId}/turns/${rec.n}`), (cur: unknown) =>
    (cur === null ? rec : undefined));
  return tx.committed;
}

/** 접속 중 표시. 연결이 끊기면 서버가 offline + lastSeen 으로 바꾼다. 반환 함수로 해제. */
export function startPresence(o: Online, roomId: string, me: PlayerIndex): () => void {
  const pref: DatabaseReference = ref(o.db, `rooms/${roomId}/presence/${me}`);
  const stop = onValue(ref(o.db, '.info/connected'), (s) => {
    if (s.val() !== true) return;
    void onDisconnect(pref).set({ online: false, lastSeen: serverTimestamp() })
      .then(() => set(pref, { online: true, lastSeen: serverTimestamp() }));
  });
  return () => {
    stop();
    void onDisconnect(pref).cancel();
    void set(pref, { online: false, lastSeen: serverTimestamp() }).catch(() => {});
  };
}

export async function declareWinner(o: Online, roomId: string, winner: Winner, forfeitBy: PlayerIndex | null): Promise<void> {
  await update(metaRef(o, roomId), { status: 'over', winner, forfeitBy });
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

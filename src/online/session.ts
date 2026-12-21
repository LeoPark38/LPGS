// 참가 중인 온라인 대전 (앱을 껐다 켜도 이어하기 위해 기기에 저장)
import type { PlayerIndex } from '../logic/types';

export interface Session { roomId: string; me: PlayerIndex; from: 'quick' | 'invite' }
const KEY = 'boomcrash.session';

export function saveSession(s: Session): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 저장 불가 환경: 이어하기만 안 됨 */ }
}

export function loadSession(): Session | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as Session) : null;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try { localStorage.removeItem(KEY); } catch { /* 무시 */ }
}

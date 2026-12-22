import type { Vec } from './types';

const CLOSE_PX = 200; // 이 안쪽으로 빗나가면 "조금"

/** 지난 발사가 어땠는지 한마디 (다음에 고쳐 쏘기 쉽게) */
export function shotNote(shooterX: number, foeX: number, impact: Vec | null, foeDamage: number): string {
  if (foeDamage > 0) return '맞혔어요!';
  if (!impact) return '맵 밖으로 나갔어요';
  const past = (impact.x - foeX) * Math.sign(foeX - shooterX); // +면 상대를 지나침
  return `${Math.abs(past) <= CLOSE_PX ? '조금' : '많이'} ${past > 0 ? '멀리 갔어요' : '짧았어요'}`;
}

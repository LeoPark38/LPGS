import { MAX_DRAG_PX, MIN_POWER } from '../config/balance';

/**
 * 탱크 중심 → 포인터 벡터(화면 좌표, y 아래가 +)를 각도·힘으로 바꾼다.
 * 각도는 위쪽 반원(0~180)으로 제한하고, 힘이 MIN_POWER 미만이면 null(발사 취소).
 */
export function dragToShot(dx: number, dy: number): { angleDeg: number; power: number } | null {
  const power = Math.round(Math.min(100, (Math.hypot(dx, dy) / MAX_DRAG_PX) * 100));
  if (power < MIN_POWER) return null;
  let angleDeg = (Math.atan2(-dy, dx) * 180) / Math.PI; // -180 ~ 180, 위쪽이 +
  if (angleDeg < 0) angleDeg = dx >= 0 ? 0 : 180;
  return { angleDeg, power };
}

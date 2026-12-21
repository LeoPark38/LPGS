import { GAUGE_CYCLE_SEC, MIN_POWER } from '../config/balance';

/**
 * 탱크 중심 → 터치 위치 벡터(화면 좌표, y 아래가 +)를 포신 각도로 바꾼다.
 * 위쪽 반원(0~180)으로 제한: 탱크보다 아래를 누르면 가까운 쪽 수평(0 또는 180).
 */
export function pointerToAngle(dx: number, dy: number): number {
  const angleDeg = (Math.atan2(-dy, dx) * 180) / Math.PI; // -180 ~ 180, 위쪽이 +
  if (angleDeg >= 0) return angleDeg;
  return dx >= 0 ? 0 : 180;
}

/** [발사]를 누르고 있은 시간(초) → 힘. MIN_POWER→100→MIN_POWER 로 오르내리며 반복한다. */
export function gaugePower(heldSec: number): number {
  const phase = (heldSec / GAUGE_CYCLE_SEC) % 2; // 0~2
  const k = phase <= 1 ? phase : 2 - phase;       // 0→1→0
  return Math.round(MIN_POWER + (100 - MIN_POWER) * k);
}

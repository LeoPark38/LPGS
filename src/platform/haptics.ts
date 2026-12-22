// 앱(안드로이드)에서만 진동. 웹에서는 아무것도 하지 않는다.
type Strength = 'light' | 'heavy';

const STORAGE_KEY = 'boomcrash.noVibration';

function loadOff(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

/** 진동 켜기/끄기 설정 (폰에 저장) */
export const vibration = {
  off: loadOff(),
  setOff(v: boolean): void {
    this.off = v;
    try { localStorage.setItem(STORAGE_KEY, v ? '1' : '0'); } catch { /* 저장 불가 환경: 이번 실행 동안만 유지 */ }
  },
};

let native: boolean | null = null;

async function isNative(): Promise<boolean> {
  if (native === null) native = (await import('@capacitor/core')).Capacitor.isNativePlatform();
  return native;
}

export function vibrate(strength: Strength): void {
  if (vibration.off) return;
  void (async () => {
    if (!(await isNative())) return;
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    await Haptics.impact({ style: strength === 'heavy' ? ImpactStyle.Heavy : ImpactStyle.Light });
  })().catch(() => { /* 진동 미지원 기기: 무시 */ });
}

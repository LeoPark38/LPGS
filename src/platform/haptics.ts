// 앱(안드로이드)에서만 진동. 웹에서는 아무것도 하지 않는다.
type Strength = 'light' | 'heavy';

let native: boolean | null = null;

async function isNative(): Promise<boolean> {
  if (native === null) native = (await import('@capacitor/core')).Capacitor.isNativePlatform();
  return native;
}

export function vibrate(strength: Strength): void {
  void (async () => {
    if (!(await isNative())) return;
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    await Haptics.impact({ style: strength === 'heavy' ? ImpactStyle.Heavy : ImpactStyle.Light });
  })().catch(() => { /* 진동 미지원 기기: 무시 */ });
}

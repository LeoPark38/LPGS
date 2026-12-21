import type * as Phaser from 'phaser';

/** 안드로이드 뒤로가기 버튼을 처리하는 씬 */
export interface BackHandler { onBack(): void }

function isBackHandler(s: unknown): s is BackHandler {
  return typeof (s as BackHandler | null)?.onBack === 'function';
}

/** 지금 보이는 씬에 뒤로가기를 전달한다 */
export function handleBack(game: Phaser.Game): void {
  const scene = game.scene.getScenes(true)[0];
  if (isBackHandler(scene)) scene.onBack();
}

/** 앱(안드로이드)에서만: 뒤로가기 버튼을 게임이 직접 처리한다 (기본 동작 = 앱 종료를 막음) */
export async function listenBackButton(game: Phaser.Game): Promise<void> {
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return;
  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', () => handleBack(game));
}

/** 메인 화면에서 뒤로가기: 앱을 닫는다 (웹에서는 아무것도 안 함) */
export async function exitApp(): Promise<void> {
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return;
  const { App } = await import('@capacitor/app');
  await App.exitApp();
}

import * as Phaser from 'phaser';
import { COLORS, FONT } from '../config/assets';
import { BTN } from '../scenes/layout';

export type MenuButton = Phaser.GameObjects.Container & { setLabel(s: string): void };

/** 메뉴용 큰 버튼 (가운데 기준 좌표) */
export function addButton(
  scene: Phaser.Scene, x: number, y: number, label: string, onClick: () => void, w = BTN.w, h = BTN.h,
): MenuButton {
  const bg = scene.add.rectangle(0, 0, w, h, COLORS.ui, 0.85).setStrokeStyle(3, 0xffffff, 0.8);
  const text = scene.add.text(0, 0, label, {
    fontFamily: FONT, fontSize: `${Math.round(h * 0.4)}px`, color: COLORS.uiText, stroke: '#000000', strokeThickness: 3,
  }).setOrigin(0.5);
  const c = scene.add.container(x, y, [bg, text]) as MenuButton;
  c.setSize(w, h).setInteractive({ useHandCursor: true });
  // 버튼 위에서 눌렀다가 버튼 위에서 뗐을 때만 동작 (다른 곳을 누른 손가락이 지나가며 떼는 것은 무시)
  let pressed = false;
  c.on('pointerdown', () => { pressed = true; bg.setFillStyle(0x444444, 0.9); });
  c.on('pointerout', () => { pressed = false; bg.setFillStyle(COLORS.ui, 0.85); });
  c.on('pointerup', (p: Phaser.Input.Pointer) => {
    bg.setFillStyle(COLORS.ui, 0.85);
    if (!pressed) return;
    pressed = false;
    if (p.event.type === 'touchcancel') return; // 시스템이 터치를 가져간 것 (알림창 등)
    onClick();
  });
  c.setLabel = (s: string) => { text.setText(s); };
  return c;
}

/** 화면 아래에 잠깐 보였다 사라지는 안내 문구 */
export function toast(scene: Phaser.Scene, x: number, y: number, s: string): void {
  const t = scene.add.text(x, y, s, {
    fontFamily: FONT, fontSize: '30px', color: COLORS.uiText, backgroundColor: '#000000aa', padding: { x: 16, y: 8 },
  }).setOrigin(0.5);
  scene.tweens.add({ targets: t, alpha: 0, delay: 1200, duration: 400, onComplete: () => t.destroy() });
}

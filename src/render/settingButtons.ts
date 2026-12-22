import type * as Phaser from 'phaser';
import { addButton, type MenuButton } from './button';
import { sfx } from '../audio/sfx';
import { vibrate, vibration } from '../platform/haptics';

const W = 240, H = 64;

/** [소리 켜짐/꺼짐] (메인 화면과 대전 중 [?] 창) */
export function addSoundButton(scene: Phaser.Scene, x: number, y: number): MenuButton {
  const label = () => (sfx.muted ? '🔇 소리 꺼짐' : '🔊 소리 켜짐');
  const b = addButton(scene, x, y, label(), () => {
    sfx.setMuted(!sfx.muted);
    b.setLabel(label());
  }, W, H);
  return b;
}

/** [진동 켜짐/꺼짐] */
export function addVibrationButton(scene: Phaser.Scene, x: number, y: number): MenuButton {
  const label = () => (vibration.off ? '📴 진동 꺼짐' : '📳 진동 켜짐');
  const b = addButton(scene, x, y, label(), () => {
    vibration.setOff(!vibration.off);
    vibrate('light'); // 켰을 때 바로 느껴지게
    b.setLabel(label());
  }, W, H);
  return b;
}

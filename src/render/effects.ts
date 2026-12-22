import type * as Phaser from 'phaser';
import { COLORS } from '../config/assets';

/** 폭발: 번쩍임, 퍼지는 고리, 튀어 오르는 흙 파편, 화면 흔들림. 클수록 요란하다. */
export function explosion(scene: Phaser.Scene, x: number, y: number, radius: number): void {
  const g = scene.add.graphics();
  const debris = Array.from({ length: Math.round(8 + radius / 5) }, () => {
    const a = Math.PI * (0.1 + 0.8 * Math.random()), v = radius * (3 + 5 * Math.random()); // 위쪽 부채꼴로
    return { vx: Math.cos(a) * v, vy: -Math.sin(a) * v, r: 2 + Math.random() * 4, color: COLORS.ground[Math.random() < 0.5 ? 0 : 1] };
  });
  scene.tweens.addCounter({
    from: 0, to: 1, duration: 700,
    onUpdate: (tw) => {
      const k = tw.getValue() ?? 1, t = k * 0.7;
      g.clear();
      const flash = 1 - Math.min(1, k * 2.5);
      if (flash > 0) {
        g.fillStyle(0xffa94d, 0.85 * flash).fillCircle(x, y, radius * (0.5 + 0.8 * (1 - flash)));
        g.fillStyle(0xfff3bf, 0.9 * flash).fillCircle(x, y, radius * 0.6 * flash);
      }
      g.lineStyle(4 * (1 - k), 0xffffff, 0.8 * (1 - k)).strokeCircle(x, y, radius * (0.6 + 1.2 * k));
      for (const d of debris) g.fillStyle(d.color, 1 - k).fillCircle(x + d.vx * t, y + d.vy * t + 450 * t * t, d.r);
    },
    onComplete: () => g.destroy(),
  });
  scene.cameras.main.shake(180, 0.0025 + radius / 14000);
}

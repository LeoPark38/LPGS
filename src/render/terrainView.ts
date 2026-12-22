import * as Phaser from 'phaser';
import type { Terrain } from '../logic/terrain';
import { COLORS } from '../config/assets';

const TEXTURE_KEY = 'terrain';

/** 옅은 구름: 포탄을 따라 하늘 위로 올라갔을 때 움직임이 보이게 */
function drawClouds(scene: Phaser.Scene, width: number): void {
  const g = scene.add.graphics().fillStyle(0xffffff, 0.35);
  for (let i = 0; i < 18; i++) {
    const x = (i * 0.618 % 1) * width, y = 150 - i * 55, w = 90 + (i * 37) % 70;
    g.fillRoundedRect(x, y, w, 22, 11).fillRoundedRect(x + w * 0.2, y - 14, w * 0.5, 26, 13);
  }
}

/** 하늘 배경과 지형을 그린다. 지형은 terrain.version이 바뀔 때만 다시 칠한다. */
export class TerrainView {
  private readonly texture: Phaser.Textures.CanvasTexture;
  private readonly imageData: ImageData;
  private readonly rowColors: Uint8ClampedArray; // 행마다 RGB
  private drawnVersion = -1;

  constructor(scene: Phaser.Scene, private readonly terrain: Terrain) {
    const { width, height } = terrain;
    scene.add.graphics()
      .fillGradientStyle(COLORS.sky[0], COLORS.sky[0], COLORS.sky[1], COLORS.sky[1], 1)
      .fillRect(0, 0, width, height);
    drawClouds(scene, width);

    if (scene.textures.exists(TEXTURE_KEY)) scene.textures.remove(TEXTURE_KEY);
    this.texture = scene.textures.createCanvas(TEXTURE_KEY, width, height)!;
    this.imageData = this.texture.getContext().createImageData(width, height);
    scene.add.image(0, 0, TEXTURE_KEY).setOrigin(0, 0);

    const [top, bottom] = COLORS.ground;
    this.rowColors = new Uint8ClampedArray(height * 3);
    for (let y = 0; y < height; y++) {
      const k = y / (height - 1);
      for (let c = 0; c < 3; c++) {
        const shift = 16 - c * 8;
        const a = (top >> shift) & 0xff, b = (bottom >> shift) & 0xff;
        this.rowColors[y * 3 + c] = a + (b - a) * k;
      }
    }
    this.sync();
  }

  sync(): void {
    if (this.terrain.version === this.drawnVersion) return;
    const { width, height, mask } = this.terrain;
    // 처음에는 전부, 그다음부터는 파인 부분만 다시 칠한다
    const d = this.terrain.takeDirty();
    const { x0, y0, x1, y1 } = this.drawnVersion < 0 || !d ? { x0: 0, y0: 0, x1: width - 1, y1: height - 1 } : d;
    const px = this.imageData.data;
    for (let y = y0; y <= y1; y++) {
      const r = this.rowColors[y * 3], g = this.rowColors[y * 3 + 1], b = this.rowColors[y * 3 + 2];
      for (let x = x0; x <= x1; x++) {
        const i = y * width + x, p = i * 4;
        if (mask[i]) { px[p] = r; px[p + 1] = g; px[p + 2] = b; px[p + 3] = 255; }
        else px[p + 3] = 0;
      }
    }
    this.texture.putData(this.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    this.texture.refresh();
    this.drawnVersion = this.terrain.version;
  }
}

import * as Phaser from 'phaser';
import type { Terrain } from '../logic/terrain';
import { COLORS } from '../config/assets';

const TEXTURE_KEY = 'terrain';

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
    const px = this.imageData.data;
    for (let y = 0; y < height; y++) {
      const r = this.rowColors[y * 3], g = this.rowColors[y * 3 + 1], b = this.rowColors[y * 3 + 2];
      for (let x = 0; x < width; x++) {
        const i = y * width + x, p = i * 4;
        if (mask[i]) { px[p] = r; px[p + 1] = g; px[p + 2] = b; px[p + 3] = 255; }
        else px[p + 3] = 0;
      }
    }
    this.texture.putData(this.imageData, 0, 0);
    this.texture.refresh();
    this.drawnVersion = this.terrain.version;
  }
}

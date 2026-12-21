import { Rng } from './rng';
import type { Carve, TerrainStyle } from './types';
import { SPAWN_X, WORLD_H, WORLD_W } from '../config/balance';

const SPAWN_FLAT_PX = 24;
const SPAWN_BLEND_PX = 24;

/** 파괴 가능한 지형. mask[y * width + x] === 1 이면 땅. */
export class Terrain {
  readonly width: number;
  readonly height: number;
  readonly mask: Uint8Array;
  version = 0;

  private constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.mask = new Uint8Array(width * height);
  }

  static generate(seed: number, style: TerrainStyle, width = WORLD_W, height = WORLD_H): Terrain {
    const t = new Terrain(width, height);
    const heights = groundHeights(new Rng(seed), style, width, height);
    for (let x = 0; x < width; x++) {
      for (let y = heights[x]; y < height; y++) t.mask[y * width + x] = 1;
    }
    return t;
  }

  isSolid(x: number, y: number): boolean {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return false;
    return this.mask[iy * this.width + ix] === 1;
  }

  surfaceY(x: number): number | null {
    const ix = Math.floor(x);
    if (ix < 0 || ix >= this.width) return null;
    for (let y = 0; y < this.height; y++) {
      if (this.mask[y * this.width + ix] === 1) return y;
    }
    return null;
  }

  carve(c: Carve): void {
    const r2 = c.r * c.r;
    const x0 = Math.max(0, Math.floor(c.x - c.r)), x1 = Math.min(this.width - 1, Math.ceil(c.x + c.r));
    const y0 = Math.max(0, Math.floor(c.y - c.r)), y1 = Math.min(this.height - 1, Math.ceil(c.y + c.r));
    for (let y = y0; y <= y1; y++) {
      const dy = y - c.y;
      for (let x = x0; x <= x1; x++) {
        const dx = x - c.x;
        if (dx * dx + dy * dy <= r2) this.mask[y * this.width + x] = 0;
      }
    }
    this.version++;
  }
}

/** 열마다 지면 y (위쪽 땅의 시작 y). */
function groundHeights(rng: Rng, style: TerrainStyle, width: number, height: number): number[] {
  const waves = [
    { amp: 0.08, freq: rng.range(1, 2), phase: rng.range(0, Math.PI * 2) },
    { amp: 0.04, freq: rng.range(3, 5), phase: rng.range(0, Math.PI * 2) },
    { amp: 0.015, freq: rng.range(8, 12), phase: rng.range(0, Math.PI * 2) },
  ];
  const minY = 0.35 * height, maxY = 0.85 * height;

  const raw: number[] = [];
  for (let x = 0; x < width; x++) {
    const fx = x / width;
    const u = (fx - 0.5) * 2;     // -1 ~ 1
    const bump = 1 - u * u;       // 가운데 1, 양끝 0
    let base: number, waveScale: number;
    if (style === 'hills') { base = 0.65; waveScale = 1; }
    else if (style === 'valley') { base = 0.5 + 0.25 * bump; waveScale = 0.5; }
    else { base = 0.78 - 0.33 * bump; waveScale = 0.5; }
    let y = base;
    for (const w of waves) y += w.amp * waveScale * Math.sin(fx * w.freq * Math.PI * 2 + w.phase);
    raw.push(Math.min(maxY, Math.max(minY, y * height)));
  }

  // 출발 지점 주변을 평탄하게 만들고, 바깥쪽으로 부드럽게 이어 붙인다.
  const out = raw.slice();
  for (const sx of SPAWN_X) {
    const cx = Math.round(sx * width);
    const flatY = raw[cx];
    for (let x = cx - SPAWN_FLAT_PX - SPAWN_BLEND_PX; x <= cx + SPAWN_FLAT_PX + SPAWN_BLEND_PX; x++) {
      if (x < 0 || x >= width) continue;
      const d = Math.abs(x - cx);
      const k = d <= SPAWN_FLAT_PX ? 1 : 1 - (d - SPAWN_FLAT_PX) / SPAWN_BLEND_PX;
      out[x] = flatY * k + raw[x] * (1 - k);
    }
  }
  return out.map(Math.round);
}

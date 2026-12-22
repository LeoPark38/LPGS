import { Rng } from './rng';
import type { Carve, TerrainStyle } from './types';
import {
  SPAWN_BLEND_PX, SPAWN_FLAT_PX, SPAWN_MAX_HEIGHT_DIFF, SPAWN_PREFERRED, SPAWN_RANGES, WORLD_H, WORLD_W,
} from '../config/balance';

/** 파괴 가능한 지형. mask[y * width + x] === 1 이면 땅. */
export class Terrain {
  readonly width: number;
  readonly height: number;
  readonly mask: Uint8Array;
  /** 두 탱크의 시작 열 (x) */
  spawnX: [number, number] = [0, 0];
  version = 0;

  private constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.mask = new Uint8Array(width * height);
  }

  static generate(seed: number, style: TerrainStyle, width = WORLD_W, height = WORLD_H): Terrain {
    const t = new Terrain(width, height);
    const { heights, spawnX } = groundHeights(new Rng(seed), style, width, height);
    t.spawnX = spawnX;
    for (let x = 0; x < width; x++) {
      for (let y = heights[x]; y < height; y++) t.mask[y * width + x] = 1;
    }
    return t;
  }

  /** 같은 모양의 독립된 복사본 (결과 미리 계산용) */
  clone(): Terrain {
    const t = new Terrain(this.width, this.height);
    t.mask.set(this.mask);
    t.spawnX = [...this.spawnX];
    t.version = this.version;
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

  /** 마지막으로 그린 뒤 파인 범위 (그리는 쪽이 가져가면 비워진다) */
  private dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;

  takeDirty() {
    const d = this.dirty;
    this.dirty = null;
    return d;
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
    if (x1 >= x0 && y1 >= y0) {
      const d = this.dirty;
      this.dirty = d
        ? { x0: Math.min(d.x0, x0), y0: Math.min(d.y0, y0), x1: Math.max(d.x1, x1), y1: Math.max(d.y1, y1) }
        : { x0, y0, x1, y1 };
    }
    this.version++;
  }
}

/** 열마다 지면 y (위쪽 땅의 시작 y). */
function groundHeights(rng: Rng, style: TerrainStyle, width: number, height: number): { heights: number[]; spawnX: [number, number] } {
  const waves = [
    { amp: 0.08, freq: rng.range(1.5, 3), phase: rng.range(0, Math.PI * 2) },
    { amp: 0.04, freq: rng.range(5, 8), phase: rng.range(0, Math.PI * 2) },
    { amp: 0.015, freq: rng.range(13, 20), phase: rng.range(0, Math.PI * 2) },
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

  // 두 시작 지점: 높이가 가장 비슷한 열 쌍을 고른다. 비슷하면 선호 위치에 가까운 쪽.
  const [rangeL, rangeR] = SPAWN_RANGES.map(([a, b]) => [Math.round(a * width), Math.round(b * width)]);
  const prefL = SPAWN_PREFERRED[0] * width, prefR = SPAWN_PREFERRED[1] * width;
  let best = { l: rangeL[0], r: rangeR[0], score: Infinity };
  for (let l = rangeL[0]; l <= rangeL[1]; l += 2) {
    for (let r = rangeR[0]; r <= rangeR[1]; r += 2) {
      const score = Math.abs(raw[l] - raw[r]) + 0.05 * (Math.abs(l - prefL) + Math.abs(r - prefR));
      if (score < best.score) best = { l, r, score };
    }
  }
  const spawnX: [number, number] = [best.l, best.r];

  // 그래도 높이 차가 크면 두 지점을 서로 쪽으로 같은 만큼 끌어당긴다.
  let [yL, yR] = [raw[best.l], raw[best.r]];
  const excess = Math.abs(yL - yR) - SPAWN_MAX_HEIGHT_DIFF;
  if (excess > 0) {
    const shift = excess / 2 + 0.5; // 반올림 여유
    if (yL > yR) { yL -= shift; yR += shift; } else { yL += shift; yR -= shift; }
  }

  // 시작 지점 주변을 평탄하게 만들고, 바깥쪽으로 부드럽게 이어 붙인다.
  const out = raw.slice();
  spawnX.forEach((cx, i) => {
    const flatY = i === 0 ? yL : yR;
    for (let x = cx - SPAWN_FLAT_PX - SPAWN_BLEND_PX; x <= cx + SPAWN_FLAT_PX + SPAWN_BLEND_PX; x++) {
      if (x < 0 || x >= width) continue;
      const d = Math.abs(x - cx);
      const k = d <= SPAWN_FLAT_PX ? 1 : 1 - (d - SPAWN_FLAT_PX) / SPAWN_BLEND_PX;
      out[x] = flatY * k + raw[x] * (1 - k);
    }
  });
  return { heights: out.map(Math.round), spawnX };
}

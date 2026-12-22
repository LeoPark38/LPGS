import * as Phaser from 'phaser';
import { COLORS } from '../config/assets';
import { UI_W, WORLD_H, WORLD_W } from '../config/balance';

/**
 * 화면에 보이는 폭. 높이는 항상 720이고, 폭은 기기 비율에 맞춘다(폰은 약 1600).
 * 화면 배치(layout.ts)는 폭 1280 기준이므로, 넓은 화면에서는 가운데·오른쪽 기준으로 밀어서 놓는다.
 */
export function viewWidthFor(parentW: number, parentH: number): number {
  if (parentW <= 0 || parentH <= 0) return UI_W;
  return Math.min(WORLD_W, Math.max(UI_W, Math.round((WORLD_H * parentW) / parentH)));
}

/** 게임 화면을 기기 비율에 맞춘다. 비율이 바뀌면(시스템 막대가 숨는 등) 다시 맞춘다. */
export function fitGameToParent(game: Phaser.Game, parent: HTMLElement): void {
  new ResizeObserver(() => {
    const w = viewWidthFor(parent.clientWidth, parent.clientHeight);
    game.scale.getParentBounds(); // Phaser가 기억하는 부모 크기를 먼저 갱신해야 새 크기에 맞춰진다 (창 크기는 그대로고 안전 영역만 바뀔 때)
    if (w !== game.scale.width) game.scale.setGameSize(w, WORLD_H);
    else game.scale.refresh();
  }).observe(parent);
}

/** 메뉴 화면: 1280 기준 배치를 화면 가운데에 놓고, 하늘 배경을 화면 끝까지 그린다 */
export function setupMenuView(scene: Phaser.Scene): void {
  const center = () => { scene.cameras.main.scrollX = -(scene.scale.width - UI_W) / 2; };
  center();
  scene.scale.on(Phaser.Scale.Events.RESIZE, center);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.scale.off(Phaser.Scale.Events.RESIZE, center));
  const margin = (WORLD_W - UI_W) / 2;
  scene.add.graphics()
    .fillGradientStyle(COLORS.sky[0], COLORS.sky[0], COLORS.sky[1], COLORS.sky[1], 1)
    .fillRect(-margin, 0, WORLD_W, WORLD_H);
}

type Side = 'left' | 'center' | 'right';
type Pinned = Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform & { setScrollFactor(x: number): unknown };

/**
 * 맵이 움직여도 화면에 고정. 창 안의 버튼까지 하나하나 적용해야 터치 위치가 맞는다
 * (Container.setScrollFactor 의 updateChildren 은 하위 요소에 적용되지 않는 경우가 있다).
 */
function fixToScreen(obj: Phaser.GameObjects.GameObject): void {
  (obj as Pinned).setScrollFactor(0);
  if (obj instanceof Phaser.GameObjects.Container) obj.list.forEach(fixToScreen);
}

/** 대전 화면 위에 고정되는 UI: 맵이 움직여도 제자리에 있고, 화면 폭에 따라 왼쪽·가운데·오른쪽에 붙는다 */
export class PinnedUi {
  private items: { obj: Pinned; x: number; side: Side }[] = [];

  constructor(private readonly scene: Phaser.Scene) {
    const relayout = () => this.relayout();
    scene.scale.on(Phaser.Scale.Events.RESIZE, relayout);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.scale.off(Phaser.Scale.Events.RESIZE, relayout));
  }

  /** 1280 기준 배치에서 그 쪽 요소를 얼마나 밀지 */
  offset(side: Side): number {
    const extra = this.scene.scale.width - UI_W;
    return side === 'left' ? 0 : side === 'center' ? extra / 2 : extra;
  }

  pin<T extends Pinned>(obj: T, side: Side): T {
    fixToScreen(obj);
    this.items = this.items.filter((i) => i.obj.active); // 닫힌 창은 잊는다
    this.items.push({ obj, x: obj.x, side });
    obj.x += this.offset(side);
    return obj;
  }

  private relayout(): void {
    this.items = this.items.filter((i) => i.obj.active);
    for (const i of this.items) i.obj.x = i.x + this.offset(i.side);
  }
}

import * as Phaser from 'phaser';
import { WORLD_H } from './config/balance';
import { fitGameToParent, viewWidthFor } from './render/view';
import { COLORS } from './config/assets';
import { BattleScene } from './scenes/BattleScene';
import { ResultScene } from './scenes/ResultScene';
import { TitleScene } from './scenes/TitleScene';
import { LobbyScene } from './scenes/LobbyScene';
import { registerTestHooks } from './testHooks';
import { listenBackButton } from './platform/back';

const parent = document.getElementById('app')!;
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent,
  width: viewWidthFor(parent.clientWidth, parent.clientHeight),
  height: WORLD_H,
  backgroundColor: COLORS.sky[0],
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  fps: { smoothStep: false }, // 켜 두면 시작·복귀 직후 느린 폰에서 게임 시간이 실제보다 느리게 흐른다
  input: { activePointers: 3 }, // 양손 조작: 한 손가락이 닿아 있어도 다른 손가락이 눌리게
  dom: { createContainer: true }, // 로비의 코드 입력칸
  scene: [TitleScene, LobbyScene, BattleScene, ResultScene],
});

fitGameToParent(game, parent);
registerTestHooks(game);
void listenBackButton(game);

import * as Phaser from 'phaser';
import { WORLD_W, WORLD_H } from './config/balance';
import { COLORS } from './config/assets';
import { BattleScene } from './scenes/BattleScene';
import { ResultScene } from './scenes/ResultScene';
import { TitleScene } from './scenes/TitleScene';
import { LobbyScene } from './scenes/LobbyScene';
import { registerTestHooks } from './testHooks';
import { listenBackButton } from './platform/back';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  width: WORLD_W,
  height: WORLD_H,
  backgroundColor: COLORS.sky[0],
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  dom: { createContainer: true }, // 로비의 코드 입력칸
  scene: [TitleScene, LobbyScene, BattleScene, ResultScene],
});

registerTestHooks(game);
void listenBackButton(game);

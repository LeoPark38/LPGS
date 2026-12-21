import * as Phaser from 'phaser';
import { WORLD_W, WORLD_H } from './config/balance';
import { COLORS } from './config/assets';
import { BattleScene } from './scenes/BattleScene';
import { ResultScene } from './scenes/ResultScene';
import { registerTestHooks } from './testHooks';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  width: WORLD_W,
  height: WORLD_H,
  backgroundColor: COLORS.sky[0],
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [BattleScene, ResultScene], // Task 10에서 Title이 첫 씬이 된다
});

registerTestHooks(game);

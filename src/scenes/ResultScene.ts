import * as Phaser from 'phaser';
import type { Winner } from '../logic/types';
import type { BattleMode } from './BattleScene';
import { COLORS, FONT } from '../config/assets';
import { WORLD_H, WORLD_W } from '../config/balance';

/** 임시 결과 화면 (Task 10에서 버튼 추가) */
export class ResultScene extends Phaser.Scene {
  private winner: Winner = null;
  private mode: BattleMode = { kind: 'local' };

  constructor() {
    super('Result');
  }

  init(data: { winner: Winner; mode: BattleMode }): void {
    this.winner = data.winner;
    this.mode = data.mode;
  }

  create(): void {
    this.add.text(WORLD_W / 2, WORLD_H / 2, resultText(this.winner, this.mode), {
      fontFamily: FONT, fontSize: '56px', color: COLORS.uiText, stroke: '#000000', strokeThickness: 6,
    }).setOrigin(0.5);
  }
}

export function resultText(winner: Winner, mode: BattleMode): string {
  if (winner === 'draw' || winner === null) return '무승부';
  if (mode.kind === 'ai') return winner === 0 ? '승리!' : '컴퓨터 승리!';
  return `플레이어 ${winner + 1} 승리!`;
}

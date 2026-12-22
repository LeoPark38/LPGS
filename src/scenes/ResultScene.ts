import * as Phaser from 'phaser';
import type { PlayerIndex, Winner } from '../logic/types';
import type { BattleMode } from './BattleScene';
import { addButton } from '../render/button';
import type { BackHandler } from '../platform/back';
import { BTN, MENU } from './layout';
import { COLORS, FONT } from '../config/assets';
import { WORLD_H, WORLD_W } from '../config/balance';

/** 결과 화면: 다시하기(같은 모드, 새 맵 / 온라인은 로비) / 메인으로 */
export class ResultScene extends Phaser.Scene implements BackHandler {
  /** 폰 뒤로가기: 메인으로 */
  onBack(): void {
    this.scene.start('Title');
  }

  /** 테스트 훅용 */
  getResultState() {
    return { winner: this.winner, forfeitBy: this.forfeitBy };
  }

  private winner: Winner = null;
  private mode: BattleMode = { kind: 'local' };
  private forfeitBy: PlayerIndex | null = null;

  constructor() {
    super('Result');
  }

  init(data: { winner: Winner; mode: BattleMode; forfeitBy?: PlayerIndex | null }): void {
    this.winner = data.winner;
    this.mode = data.mode;
    this.forfeitBy = data.forfeitBy ?? null;
  }

  create(): void {
    // 메인·로비와 같은 하늘 배경 + 가운데 패널
    this.add.graphics()
      .fillGradientStyle(COLORS.sky[0], COLORS.sky[0], COLORS.sky[1], COLORS.sky[1], 1)
      .fillRect(0, 0, WORLD_W, WORLD_H);
    this.add.rectangle(WORLD_W / 2, 375, 640, 350, COLORS.ui, 0.82).setStrokeStyle(4, 0xffffff, 0.7);
    this.add.text(WORLD_W / 2, 280, resultText(this.winner, this.mode), {
      fontFamily: FONT, fontSize: '72px', fontStyle: 'bold', color: '#ffd93d', stroke: '#000000', strokeThickness: 8,
    }).setOrigin(0.5);
    const note = forfeitText(this.forfeitBy, this.mode);
    if (note) {
      this.add.text(WORLD_W / 2, 365, note, {
        fontFamily: FONT, fontSize: '28px', color: '#ffffff', stroke: '#000000', strokeThickness: 4,
      }).setOrigin(0.5);
    }
    const retry = () => {
      if (this.mode.kind === 'online') this.scene.start('Lobby', { kind: this.mode.from });
      else this.scene.start('Battle', { mode: this.mode });
    };
    addButton(this, MENU.retry.x, MENU.retry.y, '다시하기', retry, BTN.halfW);
    addButton(this, MENU.home.x, MENU.home.y, '메인으로', () => this.scene.start('Title'), BTN.halfW);
  }
}

export function resultText(winner: Winner, mode: BattleMode): string {
  if (winner === 'draw' || winner === null) return '무승부';
  if (mode.kind === 'online') return winner === mode.me ? '승리!' : '패배';
  if (mode.kind === 'ai') return winner === 0 ? '승리!' : '컴퓨터 승리!';
  return `플레이어 ${winner + 1} 승리!`;
}

function forfeitText(forfeitBy: PlayerIndex | null, mode: BattleMode): string | null {
  if (forfeitBy === null || mode.kind !== 'online') return null;
  return forfeitBy === mode.me ? '(기권패)' : '(상대 기권)';
}

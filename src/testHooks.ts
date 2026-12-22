import type * as Phaser from 'phaser';
import type { BattleMode, BattleScene } from './scenes/BattleScene';
import type { LobbyScene } from './scenes/LobbyScene';
import type { TitleScene } from './scenes/TitleScene';
import type { ResultScene } from './scenes/ResultScene';
import type { MatchStats, ShotInput, Winner } from './logic/types';
import { devOverrides } from './config/devOverrides';
import { handleBack } from './platform/back';
import { ONLINE } from './config/balance';

declare global {
  interface Window {
    __BOOM__?: {
      scene(): string;
      state(): ReturnType<BattleScene['getState']> | null;
      fire(input: ShotInput): void;
      skipOverlay(): void;
      startBattle(mode: BattleMode, seed?: number): void;
      showResult(winner: Winner, mode: BattleMode, forfeitBy?: 0 | 1 | null): void;
      lobbyState(): { phase: string; code: string | null } | null;
      back(): void;
      titleState(): { resumeShown: boolean } | null;
      resultState(): { winner: Winner; forfeitBy: 0 | 1 | null; stats: MatchStats | null } | null;
    };
  }
}

/** 개발·테스트 빌드에서만 window.__BOOM__ 으로 게임 상태를 노출한다. */
export function registerTestHooks(game: Phaser.Game): void {
  if (import.meta.env.PROD) return;
  // E2E용: ?turnSec=3&forfeitSec=5 처럼 시간을 줄인다
  const q = new URLSearchParams(location.search);
  if (q.has('turnSec')) devOverrides.turnSeconds = Number(q.get('turnSec'));
  devOverrides.skipTutorial = !q.has('tutorial'); // 테스트가 조작 안내 창에 막히지 않게 (?tutorial=1 이면 표시)
  if (q.has('forfeitSec')) ONLINE.FORFEIT_SEC = Number(q.get('forfeitSec'));
  if (q.has('cleanupSec')) ONLINE.ROOM_CLEANUP_SEC = Number(q.get('cleanupSec'));
  const battle = () => {
    const s = game.scene.getScene('Battle') as BattleScene | null;
    return s && game.scene.isActive('Battle') ? s : null;
  };
  window.__BOOM__ = {
    scene: () => game.scene.getScenes(true)[0]?.scene.key ?? '',
    state: () => battle()?.getState() ?? null,
    fire: (input) => battle()?.hookFire(input),
    skipOverlay: () => battle()?.hookSkipOverlay(),
    startBattle: (mode, seed) => {
      const active = game.scene.getScenes(true)[0];
      if (active) active.scene.start('Battle', { mode, seed }); // 같은 씬이면 다시 시작
      else game.scene.start('Battle', { mode, seed });
    },
    resultState: () => (game.scene.isActive('Result') ? (game.scene.getScene('Result') as ResultScene).getResultState() : null),
    titleState: () => (game.scene.isActive('Title') ? { resumeShown: (game.scene.getScene('Title') as TitleScene).resumeShown } : null),
    back: () => handleBack(game),
    lobbyState: () => (game.scene.isActive('Lobby') ? (game.scene.getScene('Lobby') as LobbyScene).getLobbyState() : null),
    showResult: (winner, mode, forfeitBy = null) => {
      game.scene.getScenes(true)[0]?.scene.start('Result', { winner, mode, forfeitBy });
    },
  };
}

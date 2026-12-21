import type * as Phaser from 'phaser';
import type { BattleMode, BattleScene } from './scenes/BattleScene';
import type { LobbyScene } from './scenes/LobbyScene';
import type { ShotInput, Winner } from './logic/types';

declare global {
  interface Window {
    __BOOM__?: {
      scene(): string;
      state(): ReturnType<BattleScene['getState']> | null;
      fire(input: ShotInput): void;
      skipOverlay(): void;
      startBattle(mode: BattleMode, seed?: number): void;
      showResult(winner: Winner, mode: BattleMode): void;
      lobbyState(): { phase: string; code: string | null } | null;
    };
  }
}

/** 개발·테스트 빌드에서만 window.__BOOM__ 으로 게임 상태를 노출한다. */
export function registerTestHooks(game: Phaser.Game): void {
  if (import.meta.env.PROD) return;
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
    lobbyState: () => (game.scene.isActive('Lobby') ? (game.scene.getScene('Lobby') as LobbyScene).getLobbyState() : null),
    showResult: (winner, mode) => {
      game.scene.getScenes(true)[0]?.scene.start('Result', { winner, mode });
    },
  };
}

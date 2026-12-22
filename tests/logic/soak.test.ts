import { chooseAction } from '../../src/logic/ai';
import { Match } from '../../src/logic/match';
import { Rng } from '../../src/logic/rng';
import type { PlayerIndex, TerrainStyle } from '../../src/logic/types';

// 컴퓨터끼리 여러 판을 끝까지 둔다: 오류·끝나지 않는 판이 없고, 선공이 크게 유리하지 않아야 한다
test('AI vs AI matches always finish without errors and fairly', () => {
  const styles: TerrainStyle[] = ['hills', 'valley', 'mountain'];
  const N = 40, MAX_TURNS = 200;
  let firstWins = 0, decided = 0;
  for (let s = 1; s <= N; s++) {
    const first = (s % 2) as PlayerIndex;
    const m = new Match({ seed: s * 7919, style: styles[s % 3], firstPlayer: first });
    const rngs = [new Rng(s), new Rng(s + 99999)];
    while (m.winner === null && m.turnNumber <= MAX_TURNS) {
      const a = chooseAction(m, s % 4 === 0 ? 'easy' : 'normal', rngs[m.current]);
      if (a.moveDir) m.move(a.moveDir, a.moveSeconds);
      m.fire(a.shot);
    }
    expect(m.winner).not.toBeNull();
    if (m.winner !== 'draw') { decided++; if (m.winner === first) firstWins++; }
  }
  const rate = firstWins / decided;
  expect(rate).toBeGreaterThan(0.3);
  expect(rate).toBeLessThan(0.7);
}, 30_000);

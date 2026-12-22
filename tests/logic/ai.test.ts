import { chooseAction, type AiAction, type Difficulty } from '../../src/logic/ai';
import { Match } from '../../src/logic/match';
import { Rng } from '../../src/logic/rng';
import { MIN_POWER, TANK_RADIUS } from '../../src/config/balance';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/** AI 차례(플레이어 2, 바람 0)인 Match */
function aiTurn(seed: number): Match {
  const m = new Match({ seed, style: (['hills', 'valley', 'mountain'] as const)[seed % 3], firstPlayer: 1 });
  m.wind = 0;
  return m;
}

/** AI 행동을 실제로 적용했을 때 착탄~상대 중심 거리 (맵 밖이면 Infinity) */
function missDistance(m: Match, a: AiAction): number {
  if (a.moveDir !== 0) m.move(a.moveDir, a.moveSeconds);
  const r = m.computeShot(a.shot);
  const enemy = m.tanks[0];
  if (!r.impact) return Infinity;
  return Math.max(0, Math.hypot(r.impact.x - enemy.x, r.impact.y - enemy.y) - TANK_RADIUS);
}

function distances(d: Difficulty): number[] {
  return SEEDS.map((s) => { const m = aiTurn(s); return missDistance(m, chooseAction(m, d, new Rng(s))); });
}

test('normal AI lands close to the enemy most of the time', () => {
  // 사람과 비슷하게 맞붙도록 일부러 오차를 둔다 (balance.ts 의 AI): 화면 너비의 1/10 남짓 안에는 떨어진다
  const close = distances('normal').filter((d) => d < 150).length;
  expect(close / SEEDS.length).toBeGreaterThanOrEqual(0.6);
});

test('easy AI is less accurate than normal on average', () => {
  const avg = (xs: number[]) => xs.reduce((a, b) => a + Math.min(b, 1000), 0) / xs.length;
  expect(avg(distances('easy'))).toBeGreaterThan(avg(distances('normal')));
});

test('AI only picks weapons it has ammo for', () => {
  for (let i = 0; i < 20; i++) {
    const m = aiTurn(3);
    m.tanks[1].ammo.blast = 0;
    expect(chooseAction(m, 'normal', new Rng(i)).shot.weapon).not.toBe('blast');
  }
});

test('AI angle and power stay in valid ranges', () => {
  for (const s of SEEDS) {
    const { shot, moveSeconds } = chooseAction(aiTurn(s), 'easy', new Rng(s));
    expect(shot.angleDeg).toBeGreaterThanOrEqual(0);
    expect(shot.angleDeg).toBeLessThanOrEqual(180);
    expect(shot.power).toBeGreaterThanOrEqual(MIN_POWER);
    expect(shot.power).toBeLessThanOrEqual(100);
    expect(moveSeconds).toBeGreaterThanOrEqual(0);
  }
});

test('chooseAction does not change the match', () => {
  const m = aiTurn(5);
  const before = structuredClone(m.tanks);
  chooseAction(m, 'normal', new Rng(1));
  expect(m.tanks).toEqual(before);
});

test('each harder level lands closer to the target', () => {
  const average = (difficulty: Difficulty) => {
    const misses = SEEDS.flatMap((s) => [0, 1].map((k) => {
      const m = aiTurn(s);
      return Math.min(800, missDistance(m, chooseAction(m, difficulty, new Rng(s * 100 + k))));
    }));
    return misses.reduce((a, b) => a + b, 0) / misses.length;
  };
  const [easy, normal, hard] = [average('easy'), average('normal'), average('hard')];
  expect(normal).toBeLessThan(easy * 0.8);
  expect(hard).toBeLessThan(normal * 0.9);
}, 20_000);

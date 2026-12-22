import { Match } from '../../src/logic/match';
import { RULES_VERSION } from '../../src/online/protocol';

/** 같은 시드로 정해진 판을 두고 상태를 숫자 하나로 요약한다. 지형·수치·규칙이 바뀌면 값이 달라진다. */
function fingerprint(): number {
  let h = 2166136261;
  const add = (v: number) => { h = Math.imul(h ^ Math.round(v * 100), 16777619) >>> 0; };
  for (const style of ['hills', 'valley', 'mountain'] as const) {
    const m = new Match({ seed: 4242, style, firstPlayer: 0 });
    for (let x = 0; x < m.terrain.width; x += 40) add(m.terrain.surfaceY(x) ?? -1);
    for (const [i, weapon] of (['basic', 'blast', 'drill', 'basic'] as const).entries()) {
      m.move(i % 2 ? -1 : 1, 0.5);
      m.fire({ weapon, angleDeg: m.current === 0 ? 50 : 130, power: 70 });
      add(m.wind);
      m.tanks.forEach((t) => { add(t.x); add(t.y); add(t.hp); add(t.fuel); });
    }
  }
  return h;
}

// 실패했다면: 게임 규칙이나 수치가 바뀐 것이다. 온라인에서 옛 버전과 어긋나지 않도록
// src/online/protocol.ts 의 RULES_VERSION 을 1 올리고, 아래 두 값을 새 값으로 바꾼다.
test('changing the rules requires a new RULES_VERSION', () => {
  expect({ version: RULES_VERSION, fingerprint: fingerprint() }).toEqual({ version: 1, fingerprint: 3874130153 });
});

import { shotNote } from '../../src/logic/shotNote';

test('tells how far a miss was, from the shooter\'s point of view', () => {
  expect(shotNote(500, 1900, { x: 1800, y: 0 }, 0)).toBe('조금 짧았어요');
  expect(shotNote(500, 1900, { x: 1200, y: 0 }, 0)).toBe('많이 짧았어요');
  expect(shotNote(500, 1900, { x: 2000, y: 0 }, 0)).toBe('조금 멀리 갔어요');
  expect(shotNote(1900, 500, { x: 100, y: 0 }, 0)).toBe('많이 멀리 갔어요'); // 왼쪽으로 쏠 때는 반대
  expect(shotNote(1900, 500, { x: 600, y: 0 }, 0)).toBe('조금 짧았어요');
});

test('a hit and a shot that left the map have their own notes', () => {
  expect(shotNote(500, 1900, { x: 1890, y: 0 }, 25)).toBe('맞혔어요!');
  expect(shotNote(500, 1900, null, 0)).toBe('맵 밖으로 나갔어요');
});

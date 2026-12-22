import { BattleCamera } from '../../src/render/battleCamera';
import { WORLD_W } from '../../src/config/balance';

const make = () => {
  const cam = { width: 1280, scrollX: 0 };
  const view = new BattleCamera(cam as never);
  view.jump(WORLD_W / 2);
  return view;
};
const run = (v: BattleCamera, sec: number) => { for (let t = 0; t < sec; t += 1 / 60) v.update(1 / 60); };

test('a quick swipe keeps gliding and then stops', () => {
  const v = make();
  v.grab(0);
  for (let i = 1; i <= 5; i++) v.pan(20, i * 16);
  const atRelease = v.scrollX;
  v.release(5 * 16);
  expect(v.moving).toBe(true);
  run(v, 3);
  expect(v.scrollX).toBeGreaterThan(atRelease + 50);
  expect(v.moving).toBe(false);
});

test('holding still before letting go does not glide', () => {
  const v = make();
  v.grab(0);
  for (let i = 1; i <= 5; i++) v.pan(20, i * 16);
  const at = v.scrollX;
  v.release(5 * 16 + 300);
  run(v, 1);
  expect(v.scrollX).toBe(at);
});

test('touching again stops the glide, and automatic following takes over from it', () => {
  const v = make();
  v.grab(0); v.pan(40, 16); v.release(16);
  v.grab(40);
  const at = v.scrollX;
  run(v, 0.5);
  expect(v.scrollX).toBe(at);
  v.pan(40, 56); v.release(56);
  v.focus(640);
  run(v, 3);
  expect(v.scrollX).toBe(0);
});

test('a tap without dragging does not stop the automatic follow, but stop() does', () => {
  const v = make();
  v.focus(640);
  v.update(1 / 60);
  v.grab(0); v.release(10);
  run(v, 3);
  expect(v.scrollX).toBe(0);
  v.focus(WORLD_W / 2);
  v.update(1 / 60);
  v.stop();
  const at = v.scrollX;
  run(v, 1);
  expect(v.scrollX).toBe(at);
});

test('a jump can hold the view for a moment before following', () => {
  const v = make();
  v.jump(WORLD_W / 2, 0.5);
  v.focus(640);
  const at = v.scrollX;
  run(v, 0.4);
  expect(v.scrollX).toBe(at);
  run(v, 2);
  expect(v.scrollX).toBe(0);
});

test('a high shell pulls the view up, and focusing without a height brings it back', () => {
  const v = make();
  v.focus(1200, -500);
  run(v, 1);
  expect(v.scrollY).toBeLessThan(-600);
  v.focus(1200);
  run(v, 1);
  expect(v.scrollY).toBe(0);
});

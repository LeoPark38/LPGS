import { test, expect, type Page } from '@playwright/test';
import { MENU } from '../../src/scenes/layout';

const state = (page: Page) => page.evaluate(() => window.__BOOM__!.state());
const click = (page: Page, p: { x: number; y: number }) => page.mouse.click(p.x, p.y);

async function openTitle(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
}

test('menu → same-phone battle → shots change state', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.friend);
  await click(page, MENU.localPlay);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Battle');
  await page.evaluate(() => window.__BOOM__!.skipOverlay());
  const before = (await state(page))!;
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 90, power: 30 }));
  await page.waitForFunction((t) => window.__BOOM__!.state()!.turnNumber > t, before.turnNumber, { timeout: 10_000 });
  await page.screenshot({ path: 'test-results/battle.png' });
});

test('vs computer: AI takes its turn', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.ai);
  await click(page, MENU.normal);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Battle');
  // 사람(플레이어 1) 차례가 될 때까지 기다린 뒤 한 발 쏘고, AI가 쏴서 다시 사람 차례가 오는지 확인
  await page.waitForFunction(() => { const s = window.__BOOM__!.state(); return s && s.current === 0 && s.phase === 'aiming'; }, null, { timeout: 20_000 });
  const before = (await state(page))!.turnNumber;
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 60, power: 20 }));
  await page.waitForFunction((t) => { const s = window.__BOOM__!.state(); return !!s && (s.turnNumber >= t + 2 || s.winner !== null); }, before, { timeout: 20_000 });
});

test('online and invite open the lobby and can go back', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.online);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Lobby');
  // 에뮬레이터 없이 실행하면 연결 실패 화면이 뜬다: 어느 화면이든 아래 버튼으로 메인에 돌아온다
  await page.waitForFunction(() => ['searching', 'error'].includes(window.__BOOM__!.lobbyState()?.phase ?? ''));
  await click(page, MENU.lobbyCancel);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
  await click(page, MENU.friend);
  await click(page, MENU.invite);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Lobby');
});

test('result screen: retry starts a new battle and home returns to Title', async ({ page }) => {
  await openTitle(page);
  await page.evaluate(() => window.__BOOM__!.showResult(1, { kind: 'ai', difficulty: 'easy' }));
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Result');
  await page.screenshot({ path: 'test-results/result.png' });
  await click(page, MENU.retry);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Battle');
  await page.evaluate(() => window.__BOOM__!.showResult('draw', { kind: 'local' }));
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Result');
  await click(page, MENU.home);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
});

// ---- 실제 마우스 조작으로 확인 (테스트 훅으로 발사하지 않음) ----
async function localBattle(page: Page) {
  await openTitle(page);
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 1234));
  await page.waitForFunction(() => window.__BOOM__!.state()?.phase === 'overlay');
  return (await state(page))!;
}

test('tapping the turn overlay near the tank does not fire', async ({ page }) => {
  const s = await localBattle(page);
  const t = s.tanks[s.current];
  await page.mouse.click(t.x + 50, t.y - 50);
  await page.waitForTimeout(300);
  const after = (await state(page))!;
  expect(after.phase).toBe('aiming');
  expect(after.turnNumber).toBe(s.turnNumber);
});

test('touching the screen sets the angle without firing', async ({ page }) => {
  const s = await localBattle(page);
  await page.mouse.click(640, 200); // 덮개 닫기
  const t = s.tanks[s.current];
  await page.mouse.move(t.x + 100, t.y - 100);
  await page.mouse.down();
  await page.mouse.move(t.x, t.y - 150, { steps: 4 }); // 끌면 포신이 따라 돈다
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = (await state(page))!;
  expect(after.phase).toBe('aiming');
  expect(after.turnNumber).toBe(s.turnNumber);
  expect(after.angle).toBeCloseTo(90, 0);
});

test('holding the fire button charges power and releasing fires', async ({ page }) => {
  await localBattle(page);
  await page.mouse.click(640, 200);
  await page.mouse.move(MENU.fire.x, MENU.fire.y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  const charging = (await state(page))!;
  expect(charging.phase).toBe('aiming');
  expect(charging.power).toBeGreaterThan(5);
  await page.mouse.up();
  await page.waitForTimeout(100);
  expect((await state(page))!.phase).toBe('flying');
});

test('weapon selection resets to basic for the next player', async ({ page }) => {
  const s = await localBattle(page);
  await page.mouse.click(640, 200);
  await page.mouse.click(640, 670); // 폭발탄 버튼
  expect((await state(page))!.selected).toBe('blast');
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'blast', angleDeg: 90, power: 30 }));
  // 다음 차례 덮개가 뜰 때(= 다음 턴 준비 완료)까지 기다린다
  await page.waitForFunction((n) => { const st = window.__BOOM__!.state()!; return st.turnNumber > n && st.phase === 'overlay'; }, s.turnNumber, { timeout: 10_000 });
  expect((await state(page))!.selected).toBe('basic');
});

// ---- 폰 뒤로가기 버튼 (웹에서는 테스트 훅으로 같은 동작을 실행) ----
test('back button in battle asks before leaving, and back again closes the question', async ({ page }) => {
  await localBattle(page);
  await page.mouse.click(640, 200);
  await page.evaluate(() => window.__BOOM__!.back());
  expect((await state(page))!.dialog).toBe(true);
  await page.evaluate(() => window.__BOOM__!.back());
  expect((await state(page))!.dialog).toBe(false);
  expect(await page.evaluate(() => window.__BOOM__!.scene())).toBe('Battle');
});

test('back button on lobby and result goes to the title', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.online);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Lobby');
  await page.evaluate(() => window.__BOOM__!.back());
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
  await page.evaluate(() => window.__BOOM__!.showResult(0, { kind: 'local' }));
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Result');
  await page.evaluate(() => window.__BOOM__!.back());
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
});

test('the screen says whose turn it is', async ({ page }) => {
  const s = await localBattle(page);
  expect((await state(page))!.turnLabel).toBe(`플레이어 ${s.current + 1} 차례`);
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'ai', difficulty: 'easy' }, 42));
  await page.waitForFunction(() => { const st = window.__BOOM__!.state(); return !!st && st.phase === 'aiming'; });
  const ai = (await state(page))!;
  expect(ai.turnLabel).toBe(ai.current === 0 ? '내 차례' : '컴퓨터 차례');
});

test('a finger that lands elsewhere and lifts over a button does not press it', async ({ page }) => {
  await openTitle(page);
  await page.evaluate(() => window.__BOOM__!.showResult(0, { kind: 'local' }));
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Result');
  await page.mouse.move(100, 100);
  await page.mouse.down(); // 결과 화면이 뜰 때 이미 화면을 누르고 있던 손가락
  await page.mouse.move(MENU.home.x, MENU.home.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__BOOM__!.scene())).toBe('Result');
  await click(page, MENU.home); // 제대로 누르면 동작
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
});

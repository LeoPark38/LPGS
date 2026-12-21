import { test, expect, type Page } from '@playwright/test';
import { MENU } from '../../src/scenes/layout';

const scene = (page: Page) => page.evaluate(() => window.__BOOM__?.scene() ?? '');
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

test('online and invite show coming-soon and stay on Title', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.online);
  await page.waitForTimeout(300);
  expect(await scene(page)).toBe('Title');
  await click(page, MENU.friend);
  await click(page, MENU.invite);
  await page.waitForTimeout(300);
  expect(await scene(page)).toBe('Title');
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

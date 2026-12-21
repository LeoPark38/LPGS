import { test, expect, type Browser, type Page } from '@playwright/test';
import { MENU } from '../../src/scenes/layout';

const DB = 'http://127.0.0.1:9000/.json?ns=demo-boomcrash-default-rtdb';

const opened: import('@playwright/test').BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close().catch(() => {}))); // 다음 테스트에 끼어들지 않게
});

test.beforeEach(async () => {
  await fetch(DB, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } }); // 이전 테스트의 대기 자리·방 정리
});

async function player(browser: Browser, query = ''): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  opened.push(ctx);
  const page = await ctx.newPage();
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  return page;
}

const click = (p: Page, xy: { x: number; y: number }) => p.mouse.click(xy.x, xy.y);
const state = (p: Page) => p.evaluate(() => window.__BOOM__!.state()!);
const inBattle = (p: Page) => p.waitForFunction(() => { const s = window.__BOOM__!.state(); return !!s && s.phase !== 'loading'; }, null, { timeout: 20_000 });
const atTurn = (p: Page, n: number) => p.waitForFunction((n) => { const s = window.__BOOM__!.state(); return !!s && s.turnNumber >= n && s.phase === 'aiming'; }, n, { timeout: 20_000 });

async function quickPair(browser: Browser, query = ''): Promise<[Page, Page]> {
  const a = await player(browser, query), b = await player(browser, query);
  await click(a, MENU.online);
  await a.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'searching', null, { timeout: 15_000 });
  await click(b, MENU.online);
  await Promise.all([inBattle(a), inBattle(b)]);
  return [a, b];
}

async function shooterFirst(a: Page, b: Page): Promise<[Page, Page]> {
  const s = await state(a);
  return s.current === s.me ? [a, b] : [b, a];
}

test('quick match: two players exchange shots and see the same state', async ({ browser }) => {
  const [a, b] = await quickPair(browser);
  expect((await state(a)).tanks).toEqual((await state(b)).tanks);
  const [first, second] = await shooterFirst(a, b);
  await first.evaluate(() => window.__BOOM__!.fire({ weapon: 'blast', angleDeg: 90, power: 25 }));
  await Promise.all([atTurn(a, 2), atTurn(b, 2)]);
  expect((await state(a)).hp).toEqual((await state(b)).hp);
  await second.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 80, power: 30 }));
  await Promise.all([atTurn(a, 3), atTurn(b, 3)]);
  const [sa, sb] = [await state(a), await state(b)];
  expect(sa.hp).toEqual(sb.hp);
  expect(sa.tanks).toEqual(sb.tanks);
});

test('invite code: create, share code, join', async ({ browser }) => {
  const host = await player(browser), guest = await player(browser);
  await click(host, MENU.friend);
  await click(host, MENU.invite);
  await host.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'choose', null, { timeout: 15_000 });
  await click(host, MENU.createRoom);
  await host.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'hosting', null, { timeout: 15_000 });
  const code = (await host.evaluate(() => window.__BOOM__!.lobbyState()!.code))!;
  await click(guest, MENU.friend);
  await click(guest, MENU.invite);
  await guest.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'choose', null, { timeout: 15_000 });
  await click(guest, MENU.enterCode);
  await guest.locator('input').fill(code);
  await click(guest, MENU.join);
  await Promise.all([inBattle(host), inBattle(guest)]);
  expect((await state(host)).me).toBe(0);
  expect((await state(guest)).me).toBe(1);
});

test('unknown code shows a message and stays in the lobby', async ({ browser }) => {
  const p = await player(browser);
  await click(p, MENU.friend);
  await click(p, MENU.invite);
  await p.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'choose', null, { timeout: 15_000 });
  await click(p, MENU.enterCode);
  await p.locator('input').fill('ZZZZZ');
  await click(p, MENU.join);
  await p.waitForTimeout(1500);
  expect(await p.evaluate(() => window.__BOOM__!.scene())).toBe('Lobby');
  expect(await p.evaluate(() => window.__BOOM__!.lobbyState()!.phase)).toBe('entering');
});

test('reload resumes the same match', async ({ browser }) => {
  const [a, b] = await quickPair(browser);
  const [first] = await shooterFirst(a, b);
  await first.evaluate(() => window.__BOOM__!.fire({ weapon: 'drill', angleDeg: 90, power: 25 }));
  await Promise.all([atTurn(a, 2), atTurn(b, 2)]);
  const before = await state(a);
  await b.reload();
  await b.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await b.waitForFunction(() => window.__BOOM__!.titleState()?.resumeShown === true, null, { timeout: 15_000 });
  await click(b, MENU.resume);
  await inBattle(b);
  const after = await state(b);
  expect(after.turnNumber).toBe(before.turnNumber);
  expect(after.hp).toEqual(before.hp);
  expect(after.tanks).toEqual(before.tanks);
});

test('opponent disconnect leads to forfeit win', async ({ browser }) => {
  const [a, b] = await quickPair(browser, '?turnSec=5&forfeitSec=5');
  await b.context().close();
  await a.waitForFunction(() => window.__BOOM__!.scene() === 'Result', null, { timeout: 40_000 });
});

test('turn timeout passes the turn on both screens', async ({ browser }) => {
  const [a, b] = await quickPair(browser, '?turnSec=3');
  await Promise.all([atTurn(a, 2), atTurn(b, 2)]);
  expect((await state(a)).current).toBe((await state(b)).current);
});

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

// 방금 열린 창·버튼이 한 번 그려진 뒤에 누른다 (그 전에는 눌러도 닿지 않는다)
const drawn = (p: Page) => p.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const click = async (p: Page, xy: { x: number; y: number }) => { await drawn(p); await p.mouse.click(xy.x, xy.y); };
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
  const [ma, mb] = [(await state(a)).me, (await state(b)).me];
  await b.context().close();
  await a.waitForFunction(() => window.__BOOM__!.scene() === 'Result', null, { timeout: 40_000 });
  expect(await a.evaluate(() => window.__BOOM__!.resultState())).toMatchObject({ winner: ma, forfeitBy: mb });
});

test('turn timeout passes the turn on both screens', async ({ browser }) => {
  const [a, b] = await quickPair(browser, '?turnSec=3');
  await Promise.all([atTurn(a, 2), atTurn(b, 2)]);
  expect((await state(a)).current).toBe((await state(b)).current);
});

// ---- 검토에서 나온 문제 재현 ----
const ADMIN = { Authorization: 'Bearer owner' };
const dbUrl = (path: string) => `http://127.0.0.1:9000/${path}.json?ns=demo-boomcrash-default-rtdb`;
const roomIdOf = async (p: Page) => JSON.parse((await p.evaluate(() => localStorage.getItem('boomcrash.session')))!).roomId as string;

async function hostInvite(p: Page): Promise<string> {
  await click(p, MENU.friend);
  await click(p, MENU.invite);
  await p.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'choose', null, { timeout: 15_000 });
  await click(p, MENU.createRoom);
  await p.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'hosting', null, { timeout: 15_000 });
  return (await p.evaluate(() => window.__BOOM__!.lobbyState()!.code))!;
}

test('a host who waited long does not win instantly against a slow joiner', async ({ browser }) => {
  const host = await player(browser, '?forfeitSec=6');
  const code = await hostInvite(host);
  await host.waitForTimeout(8000); // 친구가 코드를 입력하는 동안 forfeitSec 보다 오래 기다림
  const { roomId } = await (await fetch(dbUrl(`codes/${code}`), { headers: ADMIN })).json();
  // 접속 표시를 아직 못 남긴 (느린 폰) 상대가 들어온다
  await fetch(dbUrl(`rooms/${roomId}/meta/players/1`), { method: 'PUT', headers: ADMIN, body: JSON.stringify('slow-phone') });
  await inBattle(host);
  await host.waitForTimeout(3000);
  expect(await host.evaluate(() => window.__BOOM__!.scene())).toBe('Battle'); // 바로 기권승 처리되면 안 됨
  await host.waitForFunction(() => window.__BOOM__!.scene() === 'Result', null, { timeout: 20_000 }); // forfeitSec 뒤에는 기권승
});

test('resuming a decided match without a server result shows the real result', async ({ browser }) => {
  const [a, b] = await quickPair(browser, '?forfeitSec=5');
  const sa = await state(a);
  const [aSeat, bSeat] = [sa.me!, (await state(b)).me!];
  const roomId = await roomIdOf(a);
  await b.context().close();
  await a.reload();
  await a.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  // 마지막 한 방(b 승리)이 기록됐지만 결과(meta/result)는 기록되지 못한 상황을 만든다
  const tanks = sa.tanks.map((t, i) => ({ id: i, x: t.x, y: t.y, hp: i === aSeat ? 0 : 100, fuel: t.fuel, ammo: t.ammo, alive: i !== aSeat, fellOut: false }));
  const by = sa.current;
  const rec = {
    kind: 'shot', n: 1, by, pos: { x: sa.tanks[by].x, y: sa.tanks[by].y, fuel: sa.tanks[by].fuel },
    input: { weapon: 'basic', angleDeg: 90, power: 10 },
    result: { input: { weapon: 'basic', angleDeg: 90, power: 10 }, shooter: by, damage: [0, 0], tanksAfter: tanks, winner: bSeat },
  };
  await fetch(dbUrl(`rooms/${roomId}/turns/1`), { method: 'PUT', headers: ADMIN, body: JSON.stringify(rec) });
  await a.waitForFunction(() => window.__BOOM__!.titleState()?.resumeShown === true, null, { timeout: 15_000 });
  await click(a, MENU.resume);
  await a.waitForFunction(() => window.__BOOM__!.scene() === 'Result', null, { timeout: 15_000 });
  expect(await a.evaluate(() => window.__BOOM__!.resultState())).toMatchObject({ winner: bSeat, forfeitBy: null });
});

test('a player who was away when the room was cleaned up is not stuck', async ({ browser }) => {
  const [a, b] = await quickPair(browser, '?cleanupSec=1');
  await b.context().setOffline(true);
  await click(a, MENU.exit); // 나가기
  await click(a, MENU.leaveYes); // 확인
  await a.waitForFunction(() => window.__BOOM__!.scene() === 'Title', null, { timeout: 10_000 });
  await b.waitForTimeout(4000); // 그사이 방이 지워진다
  await b.context().setOffline(false);
  // "상대가 대전을 끝냈어요" 안내가 뜨고, [메인으로]로 나갈 수 있어야 한다
  await b.waitForFunction(() => window.__BOOM__!.scene() !== 'Battle' || window.__BOOM__!.state()?.ended === true, null, { timeout: 20_000 });
  if ((await b.evaluate(() => window.__BOOM__!.scene())) === 'Battle') {
    await click(b, MENU.endedHome);
    await b.waitForFunction(() => window.__BOOM__!.scene() === 'Title', null, { timeout: 5_000 });
  }
});

test('the room-creating screen can be cancelled when the network drops', async ({ browser }) => {
  const p = await player(browser);
  await click(p, MENU.friend);
  await click(p, MENU.invite);
  await p.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'choose', null, { timeout: 15_000 });
  await p.context().setOffline(true);
  await click(p, MENU.createRoom);
  await p.waitForTimeout(500);
  await click(p, MENU.lobbyCancel);
  await p.waitForFunction(() => window.__BOOM__!.scene() === 'Title', null, { timeout: 5_000 });
});

test('exit works while offline', async ({ browser }) => {
  const [a] = await quickPair(browser);
  await a.context().setOffline(true);
  await click(a, MENU.exit);
  await click(a, MENU.leaveYes);
  await a.waitForFunction(() => window.__BOOM__!.scene() === 'Title', null, { timeout: 5_000 });
});

test('back button in the lobby goes to the title', async ({ browser }) => {
  const p = await player(browser);
  await click(p, MENU.online);
  await p.waitForFunction(() => window.__BOOM__!.scene() === 'Lobby');
  await p.evaluate(() => window.__BOOM__!.back());
  await p.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
});

test('losing my own connection is explained and the shot goes through after reconnecting', async ({ browser }) => {
  const [a, b] = await quickPair(browser);
  const [first] = await shooterFirst(a, b);
  await first.context().setOffline(true);
  await first.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 90, power: 25 }));
  await first.waitForFunction(() => window.__BOOM__!.state()!.banner.includes('인터넷'), null, { timeout: 8_000 });
  await first.context().setOffline(false);
  await Promise.all([atTurn(a, 2), atTurn(b, 2)]);
  await first.waitForFunction(() => !window.__BOOM__!.state()!.banner.includes('인터넷'), null, { timeout: 8_000 });
});

test('coming back late to my turn shows the time that is really left', async ({ browser }) => {
  const [a, b] = await quickPair(browser);
  const [first, second] = await shooterFirst(a, b);
  await first.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 90, power: 25 }));
  await atTurn(second, 2);
  await second.waitForTimeout(10_000);
  await second.reload();
  await second.waitForFunction(() => window.__BOOM__?.titleState()?.resumeShown === true, null, { timeout: 15_000 });
  await click(second, MENU.resume);
  await inBattle(second);
  await second.waitForTimeout(500);
  const s = await state(second);
  expect(s.remaining).toBeLessThan(24);
  expect(s.remaining).toBeGreaterThan(5);
});

test('a refused quick match shows the reason and lets me go back', async ({ browser }) => {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await p.route('**/src/online/rooms.ts*', (r) => r.fulfill({ // 서버가 거절하는 상황
    contentType: 'text/javascript',
    body: `export const quickMatch = () => ({ cancel() {}, result: new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' })), 300)) });`,
  }));
  await p.goto('/');
  await p.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await click(p, MENU.online);
  await p.waitForFunction(() => window.__BOOM__!.lobbyState()?.phase === 'error', null, { timeout: 15_000 });
  await p.waitForTimeout(1500); // 1초마다 돌던 "찾는 중" 타이머가 멈췄는지
  await click(p, MENU.lobbyCancel);
  await p.waitForFunction(() => window.__BOOM__!.scene() === 'Title', null, { timeout: 5_000 });
});

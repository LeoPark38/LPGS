import { test, expect, type Page } from '@playwright/test';
import { MENU } from '../../src/scenes/layout';
import { WORLD_W } from '../../src/config/balance';

const state = (page: Page) => page.evaluate(() => window.__BOOM__!.state());
// 방금 열린 창·버튼이 한 번 그려진 뒤에 누른다 (그 전에는 눌러도 닿지 않는다)
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const click = async (page: Page, p: { x: number; y: number }) => { await drawn(page); await page.mouse.click(p.x, p.y); };

/** 화면 이동이 멈출 때까지 기다린 뒤, 맵 좌표를 화면 좌표로 바꾼다 (맵이 화면보다 넓다) */
async function settled(page: Page) {
  await page.waitForFunction(() => window.__BOOM__!.state()?.camMoving === false, null, { timeout: 5_000 });
  const s = (await state(page))!;
  return { s, at: (x: number, y: number) => ({ x: x - s.camX, y }) };
}

async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
}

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
  await page.waitForTimeout(400);
  await click(page, MENU.normal);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Battle');
  // 사람(플레이어 1) 차례가 될 때까지 기다린 뒤 한 발 쏘고, AI가 쏴서 다시 사람 차례가 오는지 확인
  await page.waitForFunction(() => { const s = window.__BOOM__!.state(); return s && s.current === 0 && s.phase === 'aiming'; }, null, { timeout: 20_000 });
  const before = (await state(page))!.turnNumber;
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 60, power: 20 }));
  await page.waitForFunction((t) => { const s = window.__BOOM__!.state(); return !!s && (s.turnNumber >= t + 2 || s.winner !== null); }, before, { timeout: 20_000 });
});

test('without a Firebase setup, online and invite say coming soon and stay on Title', async ({ page }) => {
  // 이 테스트 서버는 Firebase 설정(.env.local)도 에뮬레이터도 없이 뜬다
  await openTitle(page);
  await click(page, MENU.online);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__BOOM__!.scene())).toBe('Title');
  await click(page, MENU.friend);
  await click(page, MENU.invite);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__BOOM__!.scene())).toBe('Title');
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
  await click(page, (await settled(page)).at(t.x + 50, t.y - 50));
  await page.waitForTimeout(300);
  const after = (await state(page))!;
  expect(after.phase).toBe('aiming');
  expect(after.turnNumber).toBe(s.turnNumber);
});

test('dragging near my tank sets the angle, without firing or moving the view', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap); // 덮개 닫기
  const { s, at } = await settled(page);
  const t = s.tanks[s.current];
  await drag(page, at(t.x + 60, t.y - 60), at(t.x, t.y - 250)); // 시작만 탱크 근처면 멀리 끌어도 각도 조절
  const after = (await state(page))!;
  expect(after.phase).toBe('aiming');
  expect(after.turnNumber).toBe(s.turnNumber);
  expect(after.angle).toBeCloseTo(90, 0);
  expect(after.camX).toBe(s.camX);
});

test('dragging elsewhere looks around the map, without changing the angle or firing', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  const { s } = await settled(page);
  const right = s.camX === 0 || s.tanks[s.current].x < WORLD_W / 2; // 왼쪽 탱크 차례면 오른쪽을 둘러본다
  await page.mouse.move(right ? 1000 : 300, 200);
  await page.mouse.down();
  await page.mouse.move(right ? 700 : 600, 200, { steps: 5 });
  const after = (await state(page))!; // 손을 떼면 조금 더 미끄러지므로 떼기 전에 잰다
  await page.mouse.up();
  expect(Math.abs(after.camX - s.camX)).toBeCloseTo(300, -1);
  expect(after.angle).toBe(s.angle);
  expect(after.phase).toBe('aiming');
  for (let i = 0; i < 6; i++) await drag(page, { x: 1200, y: 200 }, { x: 100, y: 200 });
  expect((await state(page))!.camX).toBe(WORLD_W - 1280); // 맵 끝에서 멈춘다
});

test('the view follows the shell and then shows whoever is next', async ({ page }) => {
  const first = await localBattle(page);
  await click(page, MENU.overlayTap);
  const { s } = await settled(page);
  const dir = first.current === 0 ? 45 : 135;
  await page.evaluate((a) => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: a, power: 80 }), dir);
  await page.waitForFunction((x) => Math.abs(window.__BOOM__!.state()!.camX - x) > 200 && window.__BOOM__!.state()!.phase === 'flying', s.camX, { timeout: 5_000 });
  await page.waitForFunction((n) => window.__BOOM__!.state()!.turnNumber > n && window.__BOOM__!.state()!.phase === 'overlay', s.turnNumber, { timeout: 10_000 });
  const next = (await settled(page)).s;
  const x = next.tanks[next.current].x - next.camX;
  expect(x).toBeGreaterThan(100);
  expect(x).toBeLessThan(1180);
});

test('a wide phone is filled edge to edge and the fire button sits at the right edge', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 863, height: 360 }, hasTouch: true });
  const page = await ctx.newPage();
  await localBattle(page);
  const box = await page.evaluate(() => { const c = document.querySelector('canvas')!.getBoundingClientRect(); return { w: c.width, h: c.height }; });
  expect(box.w).toBeGreaterThan(855);
  expect(box.h).toBeGreaterThan(355);
  await page.touchscreen.tap(430, 100); // 덮개
  await settled(page);
  await page.mouse.move(863 - (1280 - MENU.fire.x) / 2, MENU.fire.y / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  expect((await state(page))!.power).not.toBeNull();
  await page.mouse.up();
  // 화면 비율이 바뀌어도(시스템 막대가 숨는 등) 다시 꽉 찬다
  await page.setViewportSize({ width: 740, height: 360 });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => document.querySelector('canvas')!.getBoundingClientRect().width)).toBeGreaterThan(732);
  await ctx.close();
});

test('holding the fire button charges power and releasing fires', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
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
  await click(page, MENU.overlayTap);
  await click(page, MENU.weaponBlast); // 폭발탄 버튼
  expect((await state(page))!.selected).toBe('blast');
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'blast', angleDeg: 90, power: 30 }));
  // 다음 차례 덮개가 뜰 때(= 다음 턴 준비 완료)까지 기다린다
  await page.waitForFunction((n) => { const st = window.__BOOM__!.state()!; return st.turnNumber > n && st.phase === 'overlay'; }, s.turnNumber, { timeout: 10_000 });
  expect((await state(page))!.selected).toBe('basic');
});

// ---- 폰 뒤로가기 버튼 (웹에서는 테스트 훅으로 같은 동작을 실행) ----
test('back button in battle asks before leaving, and back again closes the question', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  await page.evaluate(() => window.__BOOM__!.back());
  expect((await state(page))!.dialog).toBe(true);
  await page.evaluate(() => window.__BOOM__!.back());
  expect((await state(page))!.dialog).toBe(false);
  expect(await page.evaluate(() => window.__BOOM__!.scene())).toBe('Battle');
});

test('back button on result goes to the title', async ({ page }) => {
  await openTitle(page);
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

// ---- 첫 대전 조작 안내 · 포탄 설명 ----
test('first battle shows how to play once, and [?] shows it again', async ({ page }) => {
  await page.goto('/?tutorial=1'); // 테스트에서는 기본으로 안내를 끄고, 이 테스트만 켠다
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'ai', difficulty: 'easy' }, 42));
  await page.waitForFunction(() => window.__BOOM__!.state()?.tutorial === true);
  const turnBefore = (await state(page))!.turnNumber;
  await page.waitForTimeout(2500); // 안내가 떠 있는 동안 게임(컴퓨터 차례 포함)은 진행되지 않는다
  expect((await state(page))!.turnNumber).toBe(turnBefore);
  await page.screenshot({ path: 'test-results/tutorial.png' });
  await click(page, MENU.tutorialOk);
  expect((await state(page))!.tutorial).toBe(false);
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 7)); // 두 번째 대전: 다시 안 뜸
  await page.waitForFunction(() => window.__BOOM__!.state()?.phase === 'overlay');
  expect((await state(page))!.tutorial).toBe(false);
  await click(page, MENU.overlayTap);
  await click(page, MENU.help);
  expect((await state(page))!.tutorial).toBe(true);
});

test('choosing a shell explains it briefly', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  await click(page, MENU.weaponDrill);
  expect((await state(page))!.info).toContain('굴착탄');
});

test('your last shot (landing spot and power) is remembered for your next turn', async ({ page }) => {
  const s = await localBattle(page);
  const me = s.current;
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 70, power: 40 }));
  await page.waitForFunction((n) => window.__BOOM__!.state()!.turnNumber > n && window.__BOOM__!.state()!.phase === 'overlay', s.turnNumber, { timeout: 10_000 });
  expect((await state(page))!.lastShot).toBeNull(); // 상대 차례에는 상대 기록(없음)
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 110, power: 35 }));
  await page.waitForFunction((n) => window.__BOOM__!.state()!.turnNumber > n + 1 && window.__BOOM__!.state()!.phase === 'overlay', s.turnNumber, { timeout: 10_000 });
  const back = (await state(page))!;
  expect(back.current).toBe(me);
  expect(back.lastShot?.power).toBe(40);
});

// ---- 검토에서 나온 문제 재현 (창·덮개·취소된 터치) ----
async function aiBattleWhereComputerStarts(page: Page) {
  await openTitle(page);
  for (let seed = 1; seed < 40; seed++) {
    await page.evaluate((s) => window.__BOOM__!.startBattle({ kind: 'ai', difficulty: 'easy' }, s), seed);
    await page.waitForFunction(() => !!window.__BOOM__!.state());
    if ((await state(page))!.current === 1) return;
  }
  throw new Error('no seed where the computer starts');
}

test('the computer waits while the help is open', async ({ page }) => {
  await aiBattleWhereComputerStarts(page);
  await click(page, MENU.help);
  await page.waitForTimeout(6000); // 컴퓨터가 생각·발사·착탄까지 끝낼 만큼 기다림
  expect((await state(page))!.turnNumber).toBe(1);
  await click(page, MENU.tutorialOk);
  await page.waitForFunction(() => window.__BOOM__!.state()!.turnNumber >= 2, null, { timeout: 15_000 });
});

test('my turn timer stops while a dialog is open', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  await click(page, MENU.help);
  const before = (await state(page))!.remaining;
  await page.waitForTimeout(2000);
  expect((await state(page))!.remaining).toBeCloseTo(before, 0);
});

test('a finger held when the turn ends does not dismiss the next player screen', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/?turnSec=2');
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 1234));
  await page.waitForFunction(() => window.__BOOM__!.state()?.phase === 'overlay');
  await click(page, MENU.overlayTap);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 640, y: 300 }] }); // 조준하던 손가락
  await page.waitForFunction(() => window.__BOOM__!.state()?.phase === 'overlay', null, { timeout: 5_000 }); // 시간 초과
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  expect((await state(page))!.phase).toBe('overlay');
  await ctx.close();
});

test('a cancelled touch while charging does not fire', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  const page = await ctx.newPage();
  await localBattle(page);
  await click(page, MENU.overlayTap);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: MENU.fire.x, y: MENU.fire.y }] });
  await page.waitForTimeout(500);
  expect((await state(page))!.power).not.toBeNull();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); // 알림창을 내리는 등 시스템이 터치를 가져감
  await page.waitForTimeout(300);
  const s = (await state(page))!;
  expect(s.phase).toBe('aiming');
  expect(s.power).toBeNull();
  await ctx.close();
});

test('closing the first tutorial with back also counts as seen', async ({ page }) => {
  await page.goto('/?tutorial=1');
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 3));
  await page.waitForFunction(() => window.__BOOM__!.state()?.tutorial === true);
  await page.evaluate(() => window.__BOOM__!.back());
  expect((await state(page))!.tutorial).toBe(false);
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 4));
  await page.waitForFunction(() => !!window.__BOOM__!.state());
  expect((await state(page))!.tutorial).toBe(false);
});

test('a slow online start abandoned with back does not disturb the next battle', async ({ page }) => {
  await openTitle(page);
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'online', roomId: 'nope', me: 0, from: 'quick' }));
  await page.evaluate(() => window.__BOOM__!.back());
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 9));
  await page.waitForTimeout(3000); // 늦게 실패한 온라인 연결이 새 대전에 끼어들지 않아야 한다
  const s = (await state(page))!;
  expect(s.connectError).toBe(false);
  expect(s.phase).toBe('overlay');
});

// ---- 넓은 맵 검토에서 나온 문제 ----
test('the game refits when only the safe area changes', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 360 } });
  const page = await ctx.newPage();
  await openTitle(page);
  const rects = () => page.evaluate(() => ['canvas', '#app'].map((q) => { const r = document.querySelector(q)!.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const inset = (css: string) => page.evaluate((c) => { document.getElementById('app')!.style.inset = c; }, css);
  for (const css of ['0px 40px 24px 40px', '0px']) { // 시스템 막대가 나타났다가 사라짐 (창 크기는 그대로)
    await inset(css);
    await page.waitForTimeout(900);
    const [canvas, app] = await rects();
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(canvas[k] - app[k])).toBeLessThan(3);
  }
  await ctx.close();
});

test('the map stops following the finger when a dialog opens', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  await settled(page);
  await page.mouse.move(700, 200);
  await page.mouse.down();
  await page.mouse.move(650, 200);
  await page.evaluate(() => window.__BOOM__!.back());
  const before = (await state(page))!.camX;
  for (const x of [300, 1100]) { // 맵 끝에 있어도 한쪽으로는 움직일 수 있으니 양쪽으로
    await page.mouse.move(x, 200, { steps: 3 });
    await page.waitForTimeout(150);
    expect((await state(page))!.camX).toBe(before);
  }
  await page.mouse.up();
});

test('pressing fire while looking elsewhere comes back to my tank', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  const { s } = await settled(page);
  const mine = s.tanks[s.current].x;
  const inView = (cam: number) => mine > cam && mine < cam + 1280;
  const away = mine < WORLD_W / 2 ? [1100, 100] : [100, 1100];
  for (let i = 0; i < 2; i++) await drag(page, { x: away[0], y: 160 }, { x: away[1], y: 160 });
  expect(inView((await state(page))!.camX)).toBe(false);
  await page.mouse.move(MENU.fire.x, MENU.fire.y);
  await page.mouse.down();
  const back = (await settled(page)).s;
  expect(inView(back.camX)).toBe(true);
  expect(back.power).not.toBeNull();
  await page.mouse.up();
});

test('charging shows where the shell will start flying, a little further as power grows', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  await settled(page);
  expect((await state(page))!.previewEnd).toBeNull();
  await page.mouse.move(MENU.fire.x, MENU.fire.y);
  await page.mouse.down();
  await page.waitForFunction(() => (window.__BOOM__!.state()!.power ?? 0) > 20);
  const s1 = (await state(page))!;
  await page.waitForFunction(() => (window.__BOOM__!.state()!.power ?? 0) > 60);
  const s2 = (await state(page))!;
  const from = s1.tanks[s1.current].x;
  expect(Math.abs(s1.previewEnd! - from)).toBeGreaterThan(20);
  expect(Math.abs(s2.previewEnd! - from)).toBeGreaterThan(Math.abs(s1.previewEnd! - from) + 50);
  await page.screenshot({ path: 'test-results/preview.png' });
  await page.mouse.up();
});

test('touching the tank to aim stops a map that is still gliding', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  const { s } = await settled(page);
  const t = s.tanks[s.current], dir = t.x < WORLD_W / 2 ? 1 : -1; // 맵이 더 움직일 수 있는 쪽으로 넘긴다
  await page.evaluate((d) => { // 컴퓨터가 바빠도 늘 같은 빠르기로 휙 넘기도록 화면 안에서 직접 보낸다
    const canvas = document.querySelector('canvas')!;
    const send = (type: string, x: number, buttons: number) => {
      canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 200, buttons, bubbles: true }));
      for (const t = performance.now(); performance.now() - t < 10;);
    };
    send('mousedown', 640, 1);
    for (let i = 1; i <= 4; i++) send('mousemove', 640 - d * 15 * i, 1); // 탱크가 화면 안에 남을 만큼만
    send('mouseup', 640 - d * 60, 0);
  }, dir);
  expect((await state(page))!.camMoving).toBe(true);
  const cam = (await state(page))!.camX;
  await page.mouse.move(t.x - cam, t.y - 60);
  await page.mouse.down();
  const a = (await state(page))!;
  await page.waitForTimeout(300);
  const b = (await state(page))!;
  expect(a.camMoving).toBe(false);
  expect(b.camX).toBe(a.camX);
  await page.mouse.up();
});

// ---- 발사 취소, 시간 임박, 기록, 진동 설정 ----
test('sliding the finger off the fire button cancels the shot', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  const { s } = await settled(page);
  const charge = async () => {
    await page.mouse.move(MENU.fire.x, MENU.fire.y);
    await page.mouse.down();
    await page.waitForFunction(() => (window.__BOOM__!.state()!.power ?? 0) > 15);
  };
  await charge();
  await page.mouse.move(MENU.fire.x - 60, MENU.fire.y - 40); // 조금 밀린 것은 취소가 아니다
  expect((await state(page))!.cancelling).toBe(false);
  await page.mouse.move(MENU.fire.x - 100, MENU.fire.y - 250, { steps: 3 });
  expect((await state(page))!.cancelling).toBe(true);
  await page.screenshot({ path: 'test-results/cancel.png' });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = (await state(page))!;
  expect([after.phase, after.turnNumber, after.power]).toEqual(['aiming', s.turnNumber, null]);
  await charge();
  await page.mouse.up(); // 버튼 위에서 떼면 발사
  await page.waitForFunction(() => window.__BOOM__!.state()!.phase === 'flying');
});

test('the last seconds of my turn are highlighted', async ({ page }) => {
  await page.goto('/?turnSec=7');
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 11));
  await page.waitForFunction(() => window.__BOOM__!.state()?.phase === 'overlay');
  await click(page, MENU.overlayTap);
  await page.waitForFunction(() => window.__BOOM__!.state()!.phase === 'aiming');
  expect((await state(page))!.hurry).toBe(false);
  await page.waitForFunction(() => window.__BOOM__!.state()!.remaining < 4.5);
  expect((await state(page))!.hurry).toBe(true);
});

test('the result screen shows turns and hits of the match', async ({ page }) => {
  await localBattle(page);
  for (let i = 0; i < 12 && (await page.evaluate(() => window.__BOOM__!.scene())) === 'Battle'; i++) {
    await page.waitForFunction(() => window.__BOOM__!.scene() === 'Result' || window.__BOOM__!.state()?.phase === 'overlay', null, { timeout: 15_000 });
    await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 90, power: 6 })); // 자기 머리 위로
  }
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Result', null, { timeout: 15_000 });
  const r = await page.evaluate(() => window.__BOOM__!.resultState());
  expect(r!.stats!.shots[0] + r!.stats!.shots[1]).toBe(r!.stats!.turns);
  expect(r!.stats!.hits).toEqual([0, 0]);
  await page.screenshot({ path: 'test-results/result-stats.png' });
});

test('vibration can be turned off and stays off', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.vibration);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => localStorage.getItem('boomcrash.noVibration'))).toBe('1');
  await page.reload();
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await page.screenshot({ path: 'test-results/title.png' });
  await click(page, MENU.vibration);
  expect(await page.evaluate(() => localStorage.getItem('boomcrash.noVibration'))).toBe('0');
});

// ---- 양손 조작과 시간 초과 ----
type Finger = { x: number; y: number; id: number };
async function touchBattle(browser: import('@playwright/test').Browser, query = '') {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__BOOM__?.scene() === 'Title');
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'local' }, 11));
  await page.waitForFunction(() => window.__BOOM__!.state()?.phase === 'overlay');
  await page.touchscreen.tap(MENU.overlayTap.x, MENU.overlayTap.y);
  await page.waitForFunction(() => window.__BOOM__!.state()!.phase === 'aiming' && !window.__BOOM__!.state()!.camMoving);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Finger[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  return { ctx, page, touch };
}

test('two hands: holding the move button does not block the fire button', async ({ browser }) => {
  const { ctx, page, touch } = await touchBattle(browser);
  const turn = (await state(page))!.turnNumber;
  const move = { ...MENU.moveRight, id: 1 }, fire = { ...MENU.fire, id: 2 };
  await touch('touchStart', [move]);
  await page.waitForTimeout(200);
  await touch('touchStart', [move, fire]);
  await page.waitForFunction(() => (window.__BOOM__!.state()!.power ?? 0) > 15);
  await touch('touchEnd', [move]); // 이동하던 손가락을 떼도 발사되지 않는다
  await page.waitForTimeout(200);
  const s = (await state(page))!;
  expect(s.phase).toBe('aiming');
  expect(s.power).not.toBeNull();
  await touch('touchEnd', []);
  await page.waitForFunction((n) => window.__BOOM__!.state()!.phase === 'flying' || window.__BOOM__!.state()!.turnNumber > n, turn);
  await ctx.close();
});

test('two hands: the angle can be adjusted while charging', async ({ browser }) => {
  const { ctx, page, touch } = await touchBattle(browser);
  const s = (await state(page))!, t = s.tanks[s.current];
  const fire = { ...MENU.fire, id: 1 }, aim = { x: t.x - s.camX, y: t.y - 60, id: 2 };
  await touch('touchStart', [fire]);
  await page.waitForFunction(() => window.__BOOM__!.state()!.power !== null);
  await touch('touchStart', [fire, aim]);
  await touch('touchMove', [fire, { ...aim, x: aim.x + 100 }]);
  await page.waitForTimeout(100);
  const now = (await state(page))!;
  expect(now.angle).not.toBe(s.angle);
  expect(now.power).not.toBeNull();
  expect(now.cancelling).toBe(false);
  await touch('touchCancel', []);
  await ctx.close();
});

test('running out of time while cancelling leaves nothing behind and says why the turn passed', async ({ browser }) => {
  const { ctx, page, touch } = await touchBattle(browser, '?turnSec=2');
  const turn = (await state(page))!.turnNumber;
  await touch('touchStart', [{ ...MENU.fire, id: 1 }]);
  await touch('touchMove', [{ x: MENU.fire.x - 160, y: MENU.fire.y, id: 1 }]); // 버튼 바로 바깥
  await page.waitForTimeout(100);
  expect((await state(page))!.cancelling).toBe(true);
  await page.waitForFunction((n) => window.__BOOM__!.state()!.turnNumber > n, turn, { timeout: 5_000 });
  const s = (await state(page))!;
  expect(s.cancelling).toBe(false);
  expect(s.notice).toContain('시간 초과');
  await touch('touchEnd', []);
  await ctx.close();
});

test('a touch taken over by the system does not press a menu button', async ({ browser }) => {
  const { ctx, page, touch } = await touchBattle(browser);
  await page.evaluate(() => window.__BOOM__!.back());
  await page.waitForTimeout(100);
  await touch('touchStart', [{ ...MENU.leaveYes, id: 1 }]);
  await touch('touchCancel', []);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__BOOM__!.scene())).toBe('Battle');
  await page.touchscreen.tap(MENU.leaveYes.x, MENU.leaveYes.y);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Title');
  await ctx.close();
});

test('two hands: a thumb left on the map does not keep the view away from my tank when firing', async ({ browser }) => {
  const { ctx, page, touch } = await touchBattle(browser);
  const home = (await state(page))!.camX, dir = home > 500 ? 1 : -1;
  const thumb = { x: 640, y: 220, id: 1 }, held = { x: 640 + dir * 420, y: 220, id: 1 }, fire = { ...MENU.fire, id: 2 };
  await touch('touchStart', [thumb]);
  await touch('touchMove', [held]);
  await page.waitForTimeout(150);
  expect(Math.abs((await state(page))!.camX - home)).toBeGreaterThan(200);
  await touch('touchStart', [held, fire]);
  for (let i = 0; i < 12; i++) { // 올려둔 엄지는 조금씩 흔들린다
    await touch('touchMove', [{ ...held, x: held.x + (i % 2) }, fire]);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(600);
  expect(Math.abs((await state(page))!.camX - home)).toBeLessThan(30);
  await touch('touchCancel', []);
  await ctx.close();
});

test('two hands: lifting one move button keeps the other one moving', async ({ browser }) => {
  const { ctx, page, touch } = await touchBattle(browser);
  const right = { ...MENU.moveRight, id: 1 }, left = { ...MENU.moveLeft, id: 2 };
  await touch('touchStart', [right]);
  await page.waitForTimeout(100);
  await touch('touchStart', [right, left]);
  await touch('touchEnd', [right]);
  const x = async () => { const s = (await state(page))!; return s.tanks[s.current].x; };
  const before = await x();
  await page.waitForTimeout(400);
  expect(await x()).toBeLessThan(before - 5);
  await touch('touchCancel', []);
  await ctx.close();
});

test('on a slow phone the turn clock still follows real time', async ({ page }) => {
  await page.addInitScript(() => { // 초당 20장만 그리는 폰
    window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 50);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
  await localBattle(page);
  await click(page, MENU.overlayTap);
  const { game, real } = await page.evaluate(async () => {
    const left = () => window.__BOOM__!.state()!.remaining;
    const from = left(), t0 = performance.now();
    await new Promise((r) => setTimeout(r, 2000));
    return { game: from - left(), real: (performance.now() - t0) / 1000 };
  });
  expect(game).toBeGreaterThan(real * 0.8);
  expect(game).toBeLessThan(real * 1.2);
});

test('the weapon buttons keep showing my shells during the computer turn', async ({ page }) => {
  await openTitle(page);
  await page.evaluate(() => window.__BOOM__!.startBattle({ kind: 'ai', difficulty: 'easy' }, 1234));
  await page.waitForFunction(() => { const s = window.__BOOM__!.state(); return s?.phase === 'aiming' && s.current === 0; }, null, { timeout: 20_000 });
  await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'drill', angleDeg: 90, power: 20 }));
  await page.waitForFunction(() => { const s = window.__BOOM__!.state()!; return s.current === 1 && s.phase === 'aiming'; }, null, { timeout: 15_000 });
  await page.waitForTimeout(100);
  const s = (await state(page))!;
  expect(s.current).toBe(1);
  expect(s.tanks[1].ammo.drill).toBe(2);
  expect(s.weaponLabels[2]).toContain('1');
});

test('the view follows a high shell above the map and comes back down', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  const s = (await state(page))!;
  const right = s.tanks[s.current].x < WORLD_W / 2;
  await page.evaluate((angleDeg) => window.__BOOM__!.fire({ weapon: 'basic', angleDeg, power: 85 }), right ? 70 : 110);
  const seen = await page.evaluate(async () => {
    const out: { shell: number; cam: number }[] = [];
    await new Promise((r) => setTimeout(r, 300));
    for (let q = window.__BOOM__!.state()!; q.phase === 'flying'; q = window.__BOOM__!.state()!) {
      out.push({ shell: q.shellY, cam: q.camY });
      await new Promise((r) => setTimeout(r, 30));
    }
    return out;
  });
  expect(Math.min(...seen.map((q) => q.shell))).toBeLessThan(-200); // 화면 위로 한참 올라감
  for (const q of seen) expect(q.shell - q.cam).toBeGreaterThan(0); // 그래도 늘 화면 안에 보인다
  await settled(page);
  expect((await state(page))!.camY).toBe(0);
});

test('the hard computer can be chosen from the menu', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.ai);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/difficulty.png' });
  await click(page, MENU.hard);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Battle');
});

test('sound can be turned off during a battle from the help window', async ({ page }) => {
  await localBattle(page);
  await click(page, MENU.overlayTap);
  await click(page, MENU.help);
  await page.waitForTimeout(100);
  await click(page, MENU.helpSound);
  expect(await page.evaluate(() => localStorage.getItem('boomcrash.muted'))).toBe('1');
  expect((await state(page))!.tutorial).toBe(true); // 창은 그대로 열려 있다
  await page.waitForTimeout(100);
  await page.screenshot({ path: 'test-results/help.png' });
  await click(page, MENU.tutorialOk);
  expect((await state(page))!.phase).toBe('aiming');
});

test('double-tapping vs computer does not start a match before choosing a level', async ({ page }) => {
  await openTitle(page);
  await click(page, MENU.ai);
  await click(page, MENU.ai);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__BOOM__!.scene())).toBe('Title');
  await click(page, MENU.normal);
  await page.waitForFunction(() => window.__BOOM__!.scene() === 'Battle');
});

test('my next turn tells me the angle and power of my last shot', async ({ page }) => {
  await localBattle(page);
  for (let i = 0; i < 2; i++) { // 나 → 상대
    await click(page, MENU.overlayTap);
    await page.evaluate(() => window.__BOOM__!.fire({ weapon: 'basic', angleDeg: 90, power: 30 }));
    await page.waitForFunction(() => window.__BOOM__!.state()!.phase === 'overlay', null, { timeout: 15_000 });
  }
  expect((await state(page))!.hint).toContain('각도 90° · 힘 30');
});

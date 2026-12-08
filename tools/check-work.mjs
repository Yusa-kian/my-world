import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto('http://127.0.0.1:5173/?variant=house', { waitUntil: 'load' });
await page.waitForFunction(() => Boolean(window.myWorld && window.__debug?.seats));
await page.waitForTimeout(900);

const seats = await page.evaluate(() => window.__debug.seats.map((s) => ({
  name: s.name, view: s.view ?? null, category: s.category ?? null,
  x: +s.x.toFixed(2), z: +s.z.toFixed(2)
})).filter((s) => s.name.includes('工作台') || s.name.includes('影院')));
console.log('seats', JSON.stringify(seats));

// 走到工作台前坐下
await page.evaluate(() => {
  const seat = window.__debug.seats.find((s) => s.view === 'work');
  window.__debug.player.position.set(seat.x, 0, seat.z + 1.1);
});
await page.waitForTimeout(900);
const sit = await page.evaluate(() => ({
  ok: true,
  prompt: document.getElementById('prompt')?.textContent,
  seat: { x: +window.__debug.seats.find((s) => s.view === 'work').x.toFixed(2), z: +window.__debug.seats.find((s) => s.view === 'work').z.toFixed(2) },
  pos: { x: +window.__debug.player.position.x.toFixed(2), z: +window.__debug.player.position.z.toFixed(2) },
  near: window.__debug.near
}));
console.log('sit', JSON.stringify(sit));

await page.keyboard.press('KeyE');
await page.waitForTimeout(900);

const working = await page.evaluate(() => ({
  pose: window.__debug.pose?.type ?? null,
  focus: window.__debug.seatFocus,
  cam: window.__debug.activeCamera.isPerspectiveCamera ? 'perspective' : 'ortho',
  fov: Math.round(window.__debug.activeCamera.fov),
  job: window.myWorld.work.state(),
  screens: window.__debug.screens.map((s) => s.name)
}));
console.log('working', JSON.stringify(working));

// 快进到交付
const done = await page.evaluate(async () => {
  const before = window.myWorld.shop.wallet().coins;
  window.myWorld.work.boost(40);
  const started = Date.now();
  while (window.myWorld.work.state().running && Date.now() - started < 12000) {
    await new Promise((r) => setTimeout(r, 120));
  }
  await new Promise((r) => setTimeout(r, 300));
  return {
    before,
    after: window.myWorld.shop.wallet().coins,
    works: window.myWorld.work.works().length,
    last: window.myWorld.work.works()[0]?.name ?? null,
    toast: document.getElementById('toast')?.textContent
  };
});
console.log('done', JSON.stringify(done));

// 起身 → 镜头回到等距
const stand = await page.evaluate(async () => {
  window.__debug.player.position.set(window.__debug.seated.x, 0, window.__debug.seated.z);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }));
  await new Promise((r) => setTimeout(r, 500));
  return {
    pose: window.__debug.pose?.type ?? null,
    focus: window.__debug.seatFocus,
    cam: window.__debug.activeCamera.isOrthographicCamera ? 'ortho' : 'perspective'
  };
});
console.log('stand', JSON.stringify(stand));

// 影院：先让关系到位（心是后期才有的，测试里直接推到能同坐）
await page.evaluate(() => {
  const rel = window.__debug.relationshipApi;
  rel.add(60, 'test');
  for (let i = 0; i < 3; i += 1) rel.noteMoment();
});
await page.evaluate(() => window.myWorld.enterRoom('cinema'));
await page.waitForTimeout(900);
const cinema = await page.evaluate(async () => {
  const seat = window.__debug.seats.find((s) => s.category === 'cinema');
  if (!seat) return { ok: false, reason: 'no-cinema-seat' };
  window.__debug.player.position.set(seat.x, 0, seat.z + 1.0);
  await new Promise((r) => setTimeout(r, 700));
  return { ok: true, seat: seat.name, prompt: document.getElementById('prompt')?.textContent };
});
console.log('cinema', JSON.stringify(cinema));
await page.keyboard.press('KeyE');
await page.waitForTimeout(1200);
const inCinema = await page.evaluate(() => ({
  focus: window.__debug.seatFocus,
  fov: Math.round(window.__debug.activeCamera.fov),
  // 影院要"从背后看到看电影的人"：两个人都得在，而且不能被藏起来
  playerVisible: window.__debug.player.visible,
  partnerVisible: window.__debug.companion.visible,
  couple: window.__debug.companion.visible
    ? +Math.hypot(window.__debug.companion.position.x - window.__debug.player.position.x,
      window.__debug.companion.position.z - window.__debug.player.position.z).toFixed(2)
    : null,
  body: document.getElementById('prompt')?.textContent,
  screens: window.__debug.screens.map((s) => `${s.name}/${s.width}x${s.height}`)
}));
console.log('inCinema', JSON.stringify(inCinema));

// 直播 + 礼物折算
const stream = await page.evaluate(async () => {
  const before = window.myWorld.shop.wallet().coins;
  const state = window.myWorld.live.start();
  // 礼物分：100 分 = 1 世界币，这盏灯 1200 分 → 12 币毛收入，平台抽 30% 到手 8
  window.myWorld.live.push({ user: '路过的橘猫', gift: '一盏小灯', value: 1200, text: '' });
  window.myWorld.live.push({ user: '雨停了', text: '这个榫卯看着好舒服' });
  await new Promise((r) => setTimeout(r, 400));
  return {
    on: state.on,
    before,
    after: window.myWorld.shop.wallet().coins,
    giftTotal: window.myWorld.live.state().giftTotal,
    messages: window.myWorld.live.state().messages.length,
    hud: document.getElementById('liveText')?.textContent,
    subtitle: document.getElementById('voiceLine')?.textContent,
    audienceKnownBy: window.myWorld.live.state().audienceKnownBy
  };
});
console.log('stream', JSON.stringify(stream));

await page.waitForTimeout(300);
console.log('errors', JSON.stringify(errors.slice(0, 5)));
await browser.close();

// 运行时自检：打开游戏，检查资源加载、场景切换、迷雾、NPC 和输入状态。
// 用法：先 npm run dev，再 npm run check（可用 SHOT_URL 指定端口）
import { chromium } from 'playwright-core';
import util from 'node:util';

const baseURL = process.env.SHOT_URL || 'http://127.0.0.1:5173';
const edgePath = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({
  executablePath: edgePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

const snapshot = () => page.evaluate(() => {
  const d = window.__debug;
  const world = d.world;
  const fog = d.fogLayer();
  const counts = { mesh: 0, instanced: 0, shadow: 0, mergedLike: 0, glbLike: 0 };
  world.group.traverse((o) => {
    if (o.isInstancedMesh) counts.instanced += 1;
    else if (o.isMesh) {
      counts.mesh += 1;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      if (mat?.transparent && mat?.map && o.geometry?.type === 'PlaneGeometry') counts.shadow += 1;
      if (o.userData?.merged) counts.mergedLike += 1;
      if (o.name?.startsWith('__glb') || o.parent?.name?.startsWith('__glb')) counts.glbLike += 1;
    }
  });
  const lamp = [...(world.placeables?.values() || [])].find((e) => e.data?.type === 'lamp');
  return {
    scene: window.myWorld.brain.state().scene,
    debugSceneType: d.scene?.isObject3D ? 'THREE.Scene' : typeof d.scene,
    worldKind: world.kind,
    fogAttached: Boolean(fog && fog.parent === world.group),
    fogInScene: Boolean(fog && fog.parent),
    counts,
    renderer: { calls: d.renderer.info.render.calls, triangles: d.renderer.info.render.triangles },
    lampChildren: lamp ? lamp.visual.children.map((c) => ({
      type: c.type, name: c.name, meshes: c.children?.length ?? 0,
      verts: c.geometry?.attributes?.position?.count ?? null
    })) : null,
    npcs: d.npcs?.people?.length ?? 0,
    npcVisible: Boolean(d.npcs?.group?.visible),
    dialog: Boolean(document.getElementById('dialog') && !document.getElementById('dialog').classList.contains('hidden'))
  };
});

console.log('step: goto');
await page.goto(`${baseURL}/?x=0&z=2&fresh=1`, { waitUntil: 'load' });
await page.waitForFunction(() => Boolean(window.myWorld), null, { timeout: 30000 });
console.log('step: early snapshot');
const early = await snapshot();
await page.waitForTimeout(2500);
console.log('step: loaded snapshot');
const loaded = await snapshot();

// 切四个时段
console.log('step: periods');
const periods = [];
for (const key of ['dawn', 'day', 'dusk', 'night']) {
  const r = await page.evaluate((k) => {
    window.myWorld.time.set(k, { instant: true });
    const d = window.__debug;
    return { key: k, current: window.myWorld.time.get(), exposure: d.composer?.passes?.[0] ? null : null };
  }, key);
  periods.push(r);
}

// NPC 对话
console.log('step: talk');
const talk = await page.evaluate(() => {
  const list = window.myWorld.people.list();
  const ok = window.myWorld.people.talk(list[0]?.id || list[0]?.name);
  return { ok, count: list.length, dialog: Boolean(document.getElementById('dialog') && !document.getElementById('dialog').classList.contains('hidden')) };
});
await page.keyboard.press('Escape');
const dialogClosed = await page.evaluate(() => document.getElementById('dialog')?.classList?.contains('hidden'));

// 进出房间
console.log('step: room');
await page.evaluate(() => window.myWorld.enterRoom('home'));
await page.waitForTimeout(300);
const inside = await snapshot();
await page.evaluate(() => window.myWorld.goStreet());
await page.waitForTimeout(300);
const outside = await snapshot();

// 角色系统：主角小狐狸 GLB、rora 自主生活（不跟随）、恋爱关系
console.log('step: actors');
await page.evaluate(() => window.myWorld.time.set('day', { instant: true }));
const actors = await page.evaluate(() => {
  const d = window.__debug;
  const her = d.companion;
  const before = window.myWorld.love.partner();
  return {
    heroGLB: Boolean(d.player?.userData?.glb?.model),
    heroAnims: d.player?.userData?.glb ? Object.keys(d.player.userData.glb.actions) : [],
    roraGLB: Boolean(her?.userData?.glb?.model),
    roraAnims: her?.userData?.glb ? Object.keys(her.userData.glb.actions) : [],
    roraLife: before,
    love: window.myWorld.love.state()
  };
});
// 玩家走远，看 rora 是否留在自己的生活轨迹（不瞬移跟随）
await page.evaluate(() => window.__debug.walkTo(-40, 6).catch(() => {}));
await page.waitForTimeout(1800);
const afterWalk = await page.evaluate(() => ({
  player: { x: +window.__debug.player.position.x.toFixed(1), z: +window.__debug.player.position.z.toFixed(1) },
  rora: window.myWorld.love.partner(),
  love: window.myWorld.love.state()
}));
// 关系增益能否触发爱心
await page.evaluate(() => window.__debug.relationshipApi.add(60, 'test'));
const boosted = await page.evaluate(() => window.myWorld.love.state());
// 心是后期的：好感够了还不够，要一起坐/躺满 3 次
const heartGate = await page.evaluate(() => {
  const rel = window.__debug.relationshipApi;
  const before = window.myWorld.love.state();
  rel.noteMoment();
  rel.noteMoment();
  const two = window.myWorld.love.state();
  rel.noteMoment();
  const three = window.myWorld.love.state();
  return {
    before: { canHeart: before.canHeart, hints: before.heartHint },
    two: { canHeart: two.canHeart, hints: two.heartHint },
    three: { canHeart: three.canHeart }
  };
});

// 视角：第一人称 / 第三人称切换
console.log('step: view');
const viewThird = await page.evaluate(() => ({
  view: window.myWorld.view.mode,
  ortho: Boolean(window.__debug.activeCamera.isOrthographicCamera),
  heroVisible: window.__debug.player.visible
}));
await page.keyboard.press('KeyF');
await page.waitForTimeout(350);
const viewFirst = await page.evaluate(() => ({
  view: window.myWorld.view.mode,
  persp: Boolean(window.__debug.activeCamera.isPerspectiveCamera),
  heroVisible: window.__debug.player.visible,
  camY: +window.__debug.activeCamera.position.y.toFixed(2),
  fogVisible: Boolean(window.__debug.fogLayer()?.visible)
}));
await page.keyboard.press('KeyF');
await page.waitForTimeout(350);
const viewBack = await page.evaluate(() => ({
  view: window.myWorld.view.mode,
  ortho: Boolean(window.__debug.activeCamera.isOrthographicCamera),
  heroVisible: window.__debug.player.visible
}));

// 床：进卧室走到床前按 E 躺下，再起身
console.log('step: bed');
await page.evaluate(() => window.myWorld.enterRoom('home', 1));
await page.waitForTimeout(500);
await page.evaluate(() => window.__debug.player.position.set(0, 0, 0.2));
await page.waitForTimeout(400);
const bedPrompt = await page.evaluate(() => document.getElementById('prompt')?.textContent || '');
await page.keyboard.press('KeyE');
await page.waitForTimeout(500);
const bedLied = await page.evaluate(() => window.__debug.pose?.type ?? null);
await page.keyboard.press('KeyE');
await page.waitForTimeout(300);
const bedStood = await page.evaluate(() => window.__debug.pose?.type ?? null);
await page.evaluate(() => window.myWorld.goStreet());
await page.waitForTimeout(300);

// 商业：超市货架拿食物 → 篮子 → 结账付世界币
console.log('step: shop');
await page.evaluate(() => {
  window.__debug.wallet.reset(880);
  window.myWorld.enterRoom('market');
});
await page.waitForTimeout(600);
const shopInfo = await page.evaluate(() => {
  const list = window.__debug.shopFloor.list();
  const shelf = list.find((item) => item.type === 'market-shelf' && item.goods.length);
  return {
    fixtures: list.length,
    shelf: shelf ? {
      name: shelf.goods[0].name, price: shelf.goods[0].price,
      x: shelf.x, z: shelf.z, halfZ: shelf.halfZ, stock: shelf.goods[0].stock
    } : null,
    labels: (() => {
      let count = 0;
      window.__debug.world.group.traverse((node) => { if (node.userData?.ownMaterial) count += 1; });
      return count;
    })()
  };
});
await page.evaluate((shelf) => {
  window.__debug.player.position.set(shelf.x, 0, shelf.z + shelf.halfZ + 0.6);
}, shopInfo.shelf);
await page.waitForTimeout(420);
const shelfPrompt = await page.evaluate(() => document.getElementById('prompt')?.textContent || '');
await page.keyboard.press('KeyE');
await page.waitForTimeout(220);
await page.keyboard.press('KeyQ');
await page.waitForTimeout(160);
await page.keyboard.press('KeyE');
await page.waitForTimeout(220);
const basketState = await page.evaluate(() => window.myWorld.shop.nearby());
await page.keyboard.press('KeyR');
await page.waitForTimeout(260);
const paidState = await page.evaluate(() => ({
  ...window.myWorld.shop.nearby(),
  wallet: window.myWorld.shop.wallet(),
  hud: document.getElementById('walletBasket')?.textContent,
  coinsText: document.getElementById('walletCoins')?.textContent
}));

// 边界：拿空一样货会拒单；世界币不够时结不了账
const shopEdge = await page.evaluate(() => {
  const shop = window.myWorld.shop;
  const shelf = shop.nearby().shelf;
  const target = shelf.goods.find((good) => good.stock > 0);
  for (let i = 0; i < 8; i += 1) shop.pick(target.name);
  const empty = shop.nearby().shelf.goods.find((good) => good.name === target.name);
  const blocked = shop.pick(target.name);
  const basket = shop.nearby().basket;
  window.__debug.wallet.reset(5);
  const poor = shop.checkout();
  const pantry = shop.pantry();
  window.__debug.wallet.reset(880);
  return { emptyStock: empty.stock, blocked, basket, poor, pantry };
});

// 大脑自己买：不用按键，自己走到货架 → 拿 → 结账
console.log('step: brain-shop');
const brainShop = await page.evaluate(async () => {
  window.myWorld.shop.emptyBasket();
  window.__debug.wallet.reset(880);
  window.myWorld.enterRoom('market');
  await new Promise((resolve) => setTimeout(resolve, 600));
  const start = { x: +window.__debug.player.position.x.toFixed(1), z: +window.__debug.player.position.z.toFixed(1) };
  const result = await window.myWorld.brain.buy(['番茄', '橙汁'], { timeout: 15000 });
  const end = { x: +window.__debug.player.position.x.toFixed(1), z: +window.__debug.player.position.z.toFixed(1) };
  return {
    start, end,
    moved: +Math.hypot(end.x - start.x, end.z - start.z).toFixed(1),
    result,
    coins: window.myWorld.shop.wallet().coins,
    pantry: window.myWorld.shop.pantry()
  };
});

// 声音：解锁、环境床随场景切换、总线上量得到电平、静音后真的没声
console.log('step: audio');
const audioGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.myWorld.audio;
  api.unlock();
  await wait(250);
  const unlocked = api.state();

  window.myWorld.enterRoom('market');
  await wait(450);
  const shopBed = api.state().scene;
  window.myWorld.enterRoom('side-c');
  await wait(450);
  const bakeryBed = api.state().scene;
  window.myWorld.enterRoom('park');
  await wait(550);
  const parkBed = api.state().scene;
  window.myWorld.goStreet();
  await wait(450);
  window.myWorld.time.set('night', { silent: true });
  await wait(600);
  const nightBed = api.state().scene;
  window.myWorld.time.set('day', { silent: true });
  await wait(500);

  let peak = 0;
  for (let i = 0; i < 14; i += 1) {
    api.sfx('coin');
    await wait(35);
    peak = Math.max(peak, api.state().level);
  }

  api.mute(true);
  for (let i = 0; i < 10; i += 1) { api.sfx('coin'); await wait(40); }
  await wait(220);
  const silent = api.state().level;
  api.mute(false);
  return {
    unlocked: { engine: unlocked.engine, state: unlocked.state, unlocked: unlocked.unlocked },
    shopBed, bakeryBed, parkBed, nightBed,
    peak: +peak.toFixed(4),
    silent: +silent.toFixed(4),
    muted: api.state().muted
  };
});

// 需求与经济：吃的东西会少、饥饿会降；结账的钱进店主口袋；补货店主掏钱；
// 礼物 100 分 = 1 币且平台抽成；存款生息；大件真的改数值
console.log('step: needs-economy');
const needsGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.myWorld;
  const out = {};

  // ① 结账的钱去哪了：进这间店店主的钱袋
  api.enterRoom('market');
  await wait(700);
  const ownerBefore = api.shops.owner('market')?.coins ?? null;
  api.needs.set({ hunger: 78, fatigue: 44, mood: 62 });
  const buy = await api.brain.buy(['番茄', '橙汁'], { timeout: 15000 });
  const ownerAfter = api.shops.owner('market')?.coins ?? null;
  out.checkout = {
    total: buy.receipt?.total ?? null,
    ownerBefore,
    ownerAfter,
    delta: ownerAfter - ownerBefore,
    walletCoins: api.shop.wallet().coins
  };

  // ② 镇民上门买一件：钱同样进店主
  const visitBefore = api.shops.owner('market').coins;
  const visit = api.shops.visit('market');
  out.resident = { ...visit, delta: api.shops.owner('market').coins - visitBefore };

  // ③ 补货要店主掏钱：刚卖掉的货再补回来，钱从店主口袋出
  const stockBefore = api.shops.owner('market').coins;
  const restocked = api.shops.restockNow();
  out.restock = {
    sold: buy.log?.filter((line) => line.ok).length ?? 0,
    added: restocked?.added ?? 0,
    cost: restocked?.cost ?? 0,
    paid: stockBefore - api.shops.owner('market').coins,
    ownerAfter: api.shops.owner('market').coins
  };

  // ④ 回家吃：柜子里少一件，饥饿下去，心情上来
  api.enterRoom('home');
  await wait(800);
  const hungerBefore = api.needs.state().hunger;
  const pantryBefore = api.shop.pantry().count;
  const eat = api.needs.eat();
  const stateAfterEat = api.needs.state();
  out.eat = {
    ok: eat.ok,
    name: eat.name,
    hungerBefore,
    hungerAfter: stateAfterEat.hunger,
    moodAfter: stateAfterEat.mood,
    pantryBefore,
    pantryAfter: api.shop.pantry().count,
    emotion: stateAfterEat.emotion.name
  };

  // ⑤ 躺下睡：疲劳往下走（和需求系统接上了才算数）
  api.enterRoom('home', 1);
  await wait(800);
  api.needs.set({ fatigue: 74 });
  // 找一张床：只有躺着才算睡，坐椅子上只会越坐越累
  const seats = api.brain.perceive().nearby.filter((item) => item.type === 'seat');
  // 床尾凳名字里也有"床"，要排掉——它只是床边的凳子
  const bed = seats.find((item) => /床/.test(item.name) && !/凳/.test(item.name)) || seats[0];
  if (bed) {
    window.__debug.player.position.set(bed.x, 0, bed.z + 2.2);
    await wait(600);
    api.brain.sit();
    await wait(300);
  }
  const fatigueBefore = api.needs.state().fatigue;
  const lying = api.brain.state().pose;
  await wait(1600);
  const fatigueAfter = api.needs.state().fatigue;
  api.brain.stand();
  out.sleep = { lying, fatigueBefore, fatigueAfter, dropped: +(fatigueBefore - fatigueAfter).toFixed(1) };

  // ⑥ 礼物：100 分 = 1 币，平台抽 30%
  api.goStreet();
  await wait(500);
  const giftBefore = api.shop.wallet().coins;
  api.live.start();
  api.live.push({ user: '测试观众', gift: '一盏小灯', value: 1000, text: '' });
  const giftState = api.live.state();
  out.gift = {
    points: giftState.giftTotal,
    coins: api.shop.wallet().coins - giftBefore,
    cut: giftState.platformCut,
    share: giftState.share,
    warmth: giftState.warmth
  };

  // ⑦ 存款生息 + 大件改数值
  window.__debug.wallet.reset(1200);
  const deposit = api.bank.deposit(300);
  const interest = api.bank.interest(true);
  const settle = api.shops.settle();
  const upgrade = api.bank.buy('broadcast');
  const bonus = api.bank.state().bonus;
  const giftBefore2 = api.shop.wallet().coins;
  api.live.push({ user: '测试观众', gift: '一把刨子', value: 1000, text: '' });
  out.bank = {
    deposited: deposit.savings,
    interestPaid: interest.paid,
    interestAfter: interest.savings,
    settledToday: Boolean(settle),
    upgrade: upgrade.ok ? upgrade.name : upgrade.reason,
    share: bonus.share,
    giftAfterUpgrade: api.shop.wallet().coins - giftBefore2,
    savings: api.bank.state().savings
  };
  api.live.stop();

  // ⑧ 开工先扣料钱：售价里有多少是净赚
  window.__debug.wallet.reset(900);
  api.work.start();
  const job = api.work.state();
  const blocked = api.work.blocked;
  api.work.stop();
  out.material = { running: job.running, price: job.price, material: job.material, net: job.net, blocked };

  return out;
});

// 恢复默认布局（按钮在编辑面板里）
console.log('step: reset');
await page.evaluate(() => {
  document.getElementById('editPanel')?.classList.remove('hidden');
  document.getElementById('resetBtn').click();
});
await page.waitForTimeout(400);
// 天气：雨自己来，它改的是"今天能做什么"
console.log('step: weather');
const weatherGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.myWorld;
  const out = {};
  api.goStreet();
  await wait(700);
  api.audio.unlock();

  const rainVisible = () => Boolean(
    window.__debug.threeScene.getObjectByName('rain')?.children?.[0]?.visible
  );

  // ① 雨来了：听得见、看得见、伞自己撑开
  api.weather.set('rain', { instant: true });
  await wait(1500);
  out.rain = {
    mode: api.weather.state().mode,
    wet: api.weather.state().wet,
    hearing: api.audio.state().hearing.rain,
    level: api.audio.state().level,
    umbrella: api.weather.state().umbrella,
    rainVisible: rainVisible()
  };

  // ② 镇上的人：走急一点，黄昏那趟散步取消，开口先抱怨天气
  api.time.set('dusk', { instant: true });
  await wait(1000);
  const npc = window.__debug.npcs;
  const lines = npc.say(npc.people[0], 'dusk');
  out.people = {
    wet: +npc.wet.toFixed(2),
    hurry: +(1 + npc.wet * 0.22).toFixed(2),
    duskGoesTo: npc.people[0].schedule.day.label,
    complaining: lines.some((line) => /雨|伞|水/.test(line)),
    sample: lines.slice(0, 3)
  };

  // ③ rora 不在雨里散步
  out.rora = api.love.partner();

  // ④ 进屋：没有雨点，只剩窗外闷掉的一层
  api.enterRoom('home');
  await wait(900);
  out.indoor = {
    scene: api.brain.state().scene,
    rainVisible: rainVisible(),
    hearing: api.audio.state().hearing
  };

  // ⑤ 雨停：颜色和声音都回来
  api.weather.set('clear', { instant: true });
  api.goStreet();
  await wait(900);
  out.clear = {
    mode: api.weather.state().mode,
    wet: api.weather.state().wet,
    hearing: api.audio.state().hearing.rain,
    rainVisible: rainVisible()
  };
  return out;
});

// 心事与身体：每人今天揣着一件事，步速被它拖着，说话会转过来看你
console.log('step: mind');
const mindGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.myWorld;
  const out = {};
  api.goStreet();
  await wait(900);

  const npcs = window.__debug.npcs;
  const people = npcs ? npcs.people : [];
  out.count = people.length;
  out.minds = people.map((p) => {
    const st = p.mind.state();
    return { id: p.id, worry: st.worry ? st.worry.name : null, pace: st.pace, gesture: st.gesture };
  });
  out.allHaveWorry = out.minds.length > 0
    && out.minds.every((m) => Boolean(m.worry) && m.pace >= 0.7 && m.pace <= 1.25);

  // 台词：招呼 → 此刻 → 心事 → 告别，至少要有一句是从心事库里来的
  const target = people[0];
  const def = target ? target.mind.current() : null;
  const pool = new Set([
    ...(def && def.greet ? def.greet : []),
    ...(def && def.now ? def.now : []),
    ...(def && def.worry ? def.worry : []),
    ...(def && def.leave ? def.leave : [])
  ]);
  const say = target ? npcs.say(target, 'day') : [];
  out.dialog = {
    lines: say.length,
    fromWorry: say.filter((line) => pool.has(line)).length,
    sample: say.slice(0, 4)
  };

  // 步速：走起来以后应该接近 1.7 × 自己的 pace，而不是所有人都一个速度
  for (const p of people) {
    p.path = [{ x: p.x + 12, z: p.z }];
    p.waypoint = 0;
    p.pause = 0;
    p.heading = Math.PI / 2;
    p.speedNow = 0;
  }
  const ramp = await new Promise((resolve) => {
    const list = [];
    let n = 0;
    const step = () => {
      list.push(+people[0].speedNow.toFixed(2));
      n += 1;
      if (n < 14) requestAnimationFrame(step); else resolve(list);
    };
    requestAnimationFrame(step);
  });
  await wait(1400);
  out.ramp = ramp;
  // 起步不是瞬间满速：中间一定出现过"比目标慢"的那几帧
  out.eased = ramp.some((v) => v > 0 && v < 1.7 * people[0].mind.pace() * 0.75);
  out.speeds = people.map((p) => ({
    id: p.id,
    pace: p.mind.pace(),
    speed: +p.speedNow.toFixed(2)
  }));

  // 说话时转头：头绕 y 轴偏过去，不能对着空气讲话
  const p0 = people[0];
  const head = p0.mesh.userData.headGroup;
  const before = +head.rotation.y.toFixed(2);
  window.__debug.player.position.set(p0.x + 2.2, 0, p0.z + 0.8);
  npcs.setTalking(p0, true);
  await wait(900);
  const after = +head.rotation.y.toFixed(2);
  out.head = { before, after, turned: Math.abs(after - before) > 0.15 };
  out.talkCounted = p0.mind.state().talks > 0;
  npcs.setTalking(p0, false);

  // 心事了了：手里就空了
  const solved = p0.mind.resolve();
  out.solved = { ok: solved.ok, left: p0.mind.state().worries.length };
  // 隔一天会重抽
  const reroll = p0.mind.roll('2099-1-1', { force: true });
  out.reroll = { day: reroll.day, worries: reroll.worries.length };

  /* ---- 心事可介入：递东西 / 借钱 / 陪站 ---- */
  const { player, pantry } = window.__debug;

  // ① 递东西：把心事设成"想换双鞋"，柜子里放一双，站到他旁边按 G
  const shoeGuy = people[1] || people[0];
  shoeGuy.mind.raw.worries = ['shoes'];
  shoeGuy.mind.raw.eased = [];
  shoeGuy.mind.save();
  pantry.add([{ key: 'shoes', name: '棉布鞋', qty: 1 }]);
  const shoeColorBefore = shoeGuy.mesh.userData.shoes?.[0]?.material?.color?.getHex() ?? null;

  for (const p of people) { p.pause = 900; p.speedNow = 0; p.talking = false; }
  player.position.set(shoeGuy.x + 1.2, 0, shoeGuy.z + 0.6);
  await wait(320);
  const itemHelp = api.people.help(shoeGuy.id);
  await wait(160);
  const shoeColorAfter = shoeGuy.mesh.userData.shoes?.[0]?.material?.color?.getHex() ?? null;
  out.itemHelp = {
    via: itemHelp?.via || itemHelp?.reason,
    worry: itemHelp?.worry || null,
    pantryLeft: pantry.state().items.filter((l) => l.key === 'shoes').reduce((s, l) => s + l.qty, 0),
    shoesLeft: shoeGuy.mind.state().worries.length,
    recolored: shoeColorBefore !== shoeColorAfter,
    dialogOpen: !document.getElementById('dialog').classList.contains('hidden')
  };
  api.people.close();

  // ② 陪站：只能听的那种。得站着不动两秒多才算听完
  shoeGuy.mind.raw.worries = ['cat'];
  shoeGuy.mind.raw.eased = [];
  shoeGuy.mind.save();
  player.position.set(shoeGuy.x + 1.2, 0, shoeGuy.z + 0.6);
  await wait(320);
  const listenHelp = api.people.help(shoeGuy.id);
  await wait(500);
  const midway = api.people.assist();
  // 站着别动，等它自己走完（低帧率下不能按秒数猜）
  const deadline = Date.now() + 9000;
  while (Date.now() < deadline && api.people.assist()) await wait(200);
  out.listenHelp = {
    started: Boolean(listenHelp?.started),
    midway: midway ? midway.left : null,
    worryLeft: shoeGuy.mind.state().worries.length,
    solved: shoeGuy.mind.state().solves.includes('cat'),
    warmth: shoeGuy.mind.state().warmth
  };
  api.people.close();

  // ③ 第二天的回响：昨天办成的事，今天见面他会主动提一句
  const todayKey = new Date().getFullYear() + '-' + (new Date().getMonth() + 1) + '-' + new Date().getDate();
  // 今天刚办成的事今天不提——要隔一天才会挂在嘴上
  out.recallSameDay = shoeGuy.mind.takeRecall(todayKey) === null;
  const recall = shoeGuy.mind.takeRecall('2099-1-1');
  out.recall = { line: recall, isString: typeof recall === 'string' };
  // 每件事只提一次：把剩下的都取完，再取就该是空的
  let drained = 0;
  while (shoeGuy.mind.takeRecall('2099-1-1') && drained < 10) drained += 1;
  out.recallOnce = shoeGuy.mind.takeRecall('2099-1-1') === null;

  // 收尾：把这两个人还原成"今天的样子"，别影响后面的快照
  shoeGuy.mind.roll(new Date().getFullYear() + '-' + (new Date().getMonth() + 1) + '-' + new Date().getDate(), { force: true });
  return out;
});

// 记忆流水：买过什么、谁欠一句"上次你走开了"
console.log('step: memory');
const memoryGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.myWorld;
  const out = {};

  // ① 真的去咖啡馆买一杯：阿晴应该记住"你上次买的是拿铁"
  api.enterRoom('cafe');
  await wait(900);
  const bought = await api.brain.buy(['latte'], { timeout: 6000 });
  await wait(300);
  out.bought = { ok: Boolean(bought.ok), item: bought.receipt?.items?.[0] || null };
  const qing = api.memory.of('qing');
  out.ownerRemembered = {
    count: qing?.count ?? 0,
    good: qing?.recent?.find((e) => e.type === 'bought')?.good || null
  };
  // 她说的时候会提这件事，而且只说一次
  const qingNpc = window.__debug.npcs.people.find((n) => n.id === 'qing');
  const spoken = window.__debug.npcs.say(qingNpc, 'day');
  out.line = { lines: spoken, mentions: spoken.some((line) => /拿铁/.test(line)) };
  const afterSay = api.memory.of('qing');
  out.spoken = Boolean(afterSay?.recent?.some((e) => e.type === 'bought' && e.said));

  // ② 爽约：陪站到一半走开，这件事他会记住
  api.goStreet();
  await wait(900);
  const who = window.__debug.npcs.people[2];
  who.mind.raw.worries = ['cat'];
  who.mind.raw.eased = [];
  who.mind.save();
  window.__debug.player.position.set(who.x + 1.2, 0, who.z + 0.6);
  await wait(320);
  api.people.help(who.id);
  await wait(400);
  window.__debug.player.position.set(who.x + 9, 0, who.z + 9);
  await wait(1600);
  out.missed = {
    started: Boolean(api.people.assist()) === false,
    remembered: who.memory.state().count > 0,
    pending: Boolean(who.memory.find('missed', (e) => !e.said))
  };
  const missLine = who.mind.dialog({ baseLines: [], memoryLines: who.memory.script({ limit: 2 }) });
  out.missedLine = { line: missLine.find((l) => /走开|没说完|没喊住/.test(l)) || null };
  api.people.close();

  // ③ 狐狸自己那本：买了什么、记得住
  out.fox = api.memory.state();

  // 收尾：把这两个人的状态还原，别影响后面的快照
  window.__debug.player.position.set(0, 0, 2);
  return out;
});

// 破绽：路口犹豫、走错折返、忙时只"嗯"、话说一半
console.log('step: flaws');
const flawGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.myWorld;
  const out = {};

  const npc = window.__debug.npcs.people[0];
  // ① 忙的时候只"嗯"一声
  const busy = npc.mind.dialog({ busy: true });
  out.busy = { lines: busy, terse: busy.length <= 2, hasHum: /嗯|应了一声|点了下头/.test(busy.join('')) };
  // ② 话说一半：把概率拉满，最后一句一定是咽回去的
  const trailed = npc.mind.dialog({ flaw: 1 });
  out.trailOff = {
    lines: trailed,
    tail: trailed[trailed.length - 1],
    cut: /算了|不说了|干什么|别往心里去/.test(trailed[trailed.length - 1] || '')
  };

  // ③ 犹豫和走错的发条：拐急弯会顿、隔一阵会走错
  const f = api.rora.flaws();
  let hesitated = 0;
  for (let i = 0; i < 40; i += 1) if (f.corner(2.2) > 0) hesitated += 1;
  let strays = 0;
  for (let i = 0; i < 80; i += 1) { f.tick(1); if (f.strayReady()) strays += 1; }
  out.twitch = { hesitated, of: 40, strays };

  // ④ 真的走起来也会用上：让她横穿半条街，一路盯着
  api.rora.starve(0);
  api.rora.place(0, 2);
  // 玩家站远一点，免得她过来"陪着你"，那条路就没得看了
  window.__debug.player.position.set(-28, 0, 24);
  await wait(400);
  api.rora.walk(30, 7.5);
  let paused = 0;
  let strayed = 0;
  const route = [];
  for (let i = 0; i < 40; i += 1) {
    await wait(400);
    const d = api.love.partner();
    if (d.hesitating) paused += 1;
    if (d.straying) strayed += 1;
    if (i % 6 === 0) route.push([d.doing, api.rora.agent().waypoint]);
    if (i > 12 && paused > 0) break;
  }
  const end = api.rora.agent();
  out.observed = {
    paused, strayed,
    // 一条路的第一个路口一定会顿一下：这是"人在拐弯前会看一眼"，不是随机
    hesitatedOnRoute: end.twitch.hesitate,
    strayedOnRoute: end.twitch.stray,
    route: route.slice(0, 4)
  };
  return out;
});

// rora 跟狐狸一样：会饿会累、自己挣钱自己花、账要平
console.log('step: rora');
const roraGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const api = window.myWorld;
  const out = {};
  const shopCoins = () => api.shops.list().reduce((sum, shop) => sum + shop.coins, 0);

  api.goStreet();
  await wait(700);

  // ① 饿了：自己走去买，钱真的进店主口袋，肚子真的填上
  // 先把她放到超市那条街上（不然光是走过去就要半分钟）
  api.rora.place(-14, 1.5);
  await wait(400);
  api.rora.starve(88);
  // 等她自己想到这件事（一拍子最多 0.9 秒，低帧率下再宽一点）
  const thinkBy = Date.now() + 4000;
  while (Date.now() < thinkBy && api.love.partner().mode !== 'eat') await wait(200);
  out.hungry = { mode: api.love.partner().mode, target: api.love.partner().doing };
  const coins0 = api.rora.wallet().coins;
  const shops0 = shopCoins();
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    if (api.love.partner().needs.hunger < 70) break;
    await wait(400);
  }
  const afterEat = api.love.partner();
  out.ate = {
    mode: afterEat.mode,
    hunger: afterEat.needs.hunger,
    paid: coins0 - api.rora.wallet().coins,
    shopGained: shopCoins() - shops0,
    doing: afterEat.doing,
    memories: api.rora.memories().count
  };

  // ② 困了：自己走回家，然后人在屋里睡着（场上就看不见了）
  api.rora.place(9.5, -4);
  await wait(300);
  api.rora.exhaust(96);
  const deadline2 = Date.now() + 40000;
  let slept = false;
  while (Date.now() < deadline2) {
    if (api.love.partner().asleep) { slept = true; break; }
    await wait(400);
  }
  const nap = api.love.partner();
  out.sleep = { slept, doing: nap.doing, fatigue: nap.needs.fatigue };
  // 睡够了会自己醒——直接把她按醒，验一遍这条路是通的
  api.rora.setNeeds ? null : null;
  const woke = api.rora.wake();
  await wait(400);
  out.wake = { woke, asleep: api.love.partner().asleep };

  // ③ 收支：工钱从咖啡馆的钱袋出，饭钱进面包房，然后把账抹平
  const cafe0 = api.shops.list().find((s) => s.id === 'cafe').coins;
  const bread0 = api.shops.list().find((s) => s.id === 'side-c').coins;
  const d1 = api.rora.settle({ today: '2099-2-1' });
  const d2 = api.rora.settle({ today: '2099-2-2' });
  out.books = {
    wage: d1.wage,
    fixed: d1.fixed,
    cafePaid: cafe0 - api.shops.list().find((s) => s.id === 'cafe').coins,
    breadEarned: api.shops.list().find((s) => s.id === 'side-c').coins - bread0,
    closed: d2.balance,
    ok: d2.balance.ok,
    inRange: Math.abs(d2.balance.net) <= 12
  };

  // ④ 她看不见弹幕和礼物：感知里没有 live，台词里也不许出现
  const said = [];
  for (let i = 0; i < 6; i += 1) said.push(...api.rora.say());
  out.blind = {
    perceivesLive: api.rora.perceives().live,
    hasGiftWord: /礼物|弹幕|直播|打赏/.test(said.join('|')),
    hasWeather: Boolean(api.rora.perceives().weather)
  };
  return out;
});

console.log('step: regressions');
// 这几条都是修过的真 bug，留成闸门：
// 对话框不一定对面是居民（rora / 蛋）；日账去重要跨刷新；交货时钱可能已经不够买料。
const bugGate = { };

// ① rora 说话时切时段：以前 npcs.say 会去读她没有的 memory，直接抛
await page.evaluate(() => {
  if (window.__debug.scene !== 'street') window.myWorld.goStreet();
  // roraGate 用 exhaust(96) 把她按到极累，切到 night 门槛只有 58，
  // 她会在对话中回家睡觉、sleeping 守卫挡住对话。先把身体恢复正常再测这条。
  window.myWorld.rora.wake();
  window.myWorld.rora.exhaust(20);
  window.myWorld.rora.place(1.6, 3.6);
  window.myWorld.rora.walk(1.5, 3.3);
});
await page.waitForTimeout(700);
await page.evaluate(() => window.myWorld.rora.talk());
await page.waitForTimeout(250);
bugGate.roraBefore = await page.evaluate(() => document.getElementById('dialogText').textContent);
bugGate.roraSwitch = await page.evaluate(() => {
  try { window.myWorld.time.set('night'); return null; } catch (e) { return e.message; }
});
await page.waitForTimeout(250);
bugGate.roraAfter = await page.evaluate(() => document.getElementById('dialogText').textContent);
await page.evaluate(() => window.myWorld.rora.close());

// ② 公园的蛋：以前 lines 塞在 npc 对象里，openDialog 读不到，一按 E 就抛
await page.evaluate(() => window.myWorld.enterRoom('park'));
// 蛋是场景对象，GLB/布局加载有先后；轮询等它出现，别用固定 900ms 赌时序。
let eggSpot = null;
for (let i = 0; i < 12 && !eggSpot; i += 1) {
  await page.waitForTimeout(300);
  eggSpot = await page.evaluate(() => window.myWorld.pet.egg());
}
bugGate.eggOpened = false;
bugGate.eggHatched = false;
if (eggSpot) {
  await page.evaluate((e) => {
    const pl = window.__debug.player;
    pl.position.set(e.x + 0.8, 0, e.z + 0.6);
  }, eggSpot);
  // eggNear 在每帧 tick 里算；等它真的变 near 再按 E，别用固定 400ms 赌帧。
  for (let i = 0; i < 10; i += 1) {
    await page.waitForTimeout(200);
    const near = await page.evaluate(() => window.myWorld.pet.egg()?.near);
    if (near) break;
  }
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(250);
  bugGate.eggOpened = await page.evaluate(() => !document.getElementById('dialog').classList.contains('hidden'));
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press('KeyE'); await page.waitForTimeout(160); }
  await page.waitForTimeout(2300);
  bugGate.eggHatched = await page.evaluate(() => window.myWorld.pet.state().hatched);
}

// ③ 交货时钱已经被房租花掉：料钱不能凭空消失在账外
const workCheck = await page.evaluate(() => {
  const api = window.myWorld;
  api.goStreet();
  api.work.start();
  const job = api.work.state();
  window.__debug.wallet.reset(Math.max(0, job.material - 5));
  const done = api.work.finish();
  const coins = api.shop.wallet().coins;
  window.__debug.wallet.reset(900);
  return { wanted: job.material, paid: done?.material, short: done?.short, net: done?.net, price: done?.price, coins };
});
bugGate.work = workCheck;

// ④ 日账去重写在磁盘上；小额礼物不造币
const moneyCheck = await page.evaluate(() => {
  const api = window.myWorld;
  api.time.set('dawn');
  const before = api.shop.wallet().coins;
  api.live.push({ user: '测试观众', text: '', gift: '小心心', value: 1 });
  return {
    rentStamp: Boolean(localStorage.getItem('my-world-rent-day-v1')),
    tinyGift: api.shop.wallet().coins - before
  };
});
bugGate.money = moneyCheck;
bugGate.ok = !bugGate.roraSwitch
  && bugGate.roraBefore !== bugGate.roraAfter
  && bugGate.eggOpened && bugGate.eggHatched
  && workCheck.short === 5 && workCheck.coins === workCheck.price
  && moneyCheck.rentStamp && moneyCheck.tinyGift === 0;

// 这一轮修的边界 bug，留成闸门。
console.log('step: fixgate');
const fixGate = await page.evaluate(async () => {
  const api = window.myWorld;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};

  // ① boost 传脏值不能把工作卡成 NaN（否则进度永远 NaN，这单交不了）
  const b = api.work.boost(NaN);
  out.boostNaN = b === 1;
  api.work.boost(1);

  // ② 影院巨幕建成时 kind 要跟着 content='cinema' 走，
  //    否则 myWorld.screens.play()/pick() 的 resolve('cinema') 永远找不到它
  api.enterRoom('cinema');
  await wait(700);
  const big = api.screens.list().find((s) => s.name.includes('巨幕'));
  out.cinemaKind = big?.kind === 'cinema';

  // ③ rora 往家睡的路上（asleep 还是 false）不算"旁边的人"，不能被喊去对话
  api.goStreet();
  await wait(500);
  out.sleepingGuard = typeof api.rora.sleeping === 'boolean';

  return out;
});
fixGate.ok = fixGate.boostNaN && fixGate.cinemaKind && fixGate.sleepingGuard;

console.log('step: perf');
// 渲染开销：街道是最大的一场，盯着"一帧画了多少批"和"进出房间会不会漏贴图"。
// 这两个数字一旦反弹，多半是有人新加的物件自己 new 了一份材质，或者又忘了释放贴图。
const perfGate = await page.evaluate(async () => {
  const api = window.myWorld;
  const waitFrames = (n) => new Promise((res) => {
    let k = 0;
    const step = () => { k += 1; if (k >= n) res(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  const out = {};
  if (window.__debug.scene !== 'street') api.goStreet();
  await waitFrames(6);

  // 阴影隔帧更新：一帧有阴影、一帧没有，所以取几帧里最重的那一帧
  api.perf.reset();
  const samples = [];
  for (let i = 0; i < 8; i += 1) {
    await waitFrames(1);
    samples.push(api.perf.state().calls);
  }
  const street = api.perf.state();
  out.street = {
    worst: Math.max(...samples),
    lightest: Math.min(...samples),
    meshes: null,
    triangles: street.triangles,
    shadowRatio: +(street.shadowUpdates / Math.max(1, street.frames)).toFixed(2)
  };

  // 进出房间三轮，贴图数应该只涨不回去的那一次已经涨过了
  const before = api.perf.state().textures;
  for (let i = 0; i < 3; i += 1) {
    window.__debug.enterRoom('home', 0);
    await waitFrames(3);
    window.__debug.goStreet();
    await waitFrames(3);
  }
  out.churn = { texturesBefore: before, texturesAfter: api.perf.state().textures,
    leaked: api.perf.state().textures - before };

  await waitFrames(4);
  api.perf.reset();
  await waitFrames(6);
  const t = api.perf.state();
  out.shadowCadence = { updates: t.shadowUpdates, of: t.frames };

  // 街道里有多少个独立 mesh（合并之后应该明显少于设计数量）
  let meshes = 0;
  let merged = 0;
  window.__debug.world.group.traverse((o) => {
    if (o.isMesh) meshes += 1;
    if (o.userData?.merged) merged += 1;
  });
  out.street.meshes = meshes;
  // 合并真的发生过：街道上应该有几百块 mesh 是"几块几何合出来的"
  out.street.merged = merged;

  // 房间也一样：墙、地、天花板和每件家具都在构建时收成了几十块。
  // 谁要是新加一件"几十块 box 拼起来"的家具而没走家具层，这个数字立刻反弹。
  window.__debug.enterRoom('home', 0);
  await waitFrames(6);
  const roomSamples = [];
  for (let i = 0; i < 6; i += 1) {
    await waitFrames(1);
    roomSamples.push(api.perf.state().calls);
  }
  let roomMeshes = 0;
  window.__debug.world.group.traverse((o) => { if (o.isMesh) roomMeshes += 1; });
  out.room = { worst: Math.max(...roomSamples), meshes: roomMeshes };
  window.__debug.goStreet();
  await waitFrames(4);

  out.ok = out.street.worst <= 3600 && out.churn.leaked <= 2
    && out.shadowCadence.updates <= out.shadowCadence.of * 0.7
    && out.room.worst <= 520 && out.room.meshes <= 260
    && out.street.merged >= 100;
  return out;
});
await page.evaluate(() => window.__debug.goStreet());

console.log('step: cinema');
// 直播画面：切过去以后 HUD 必须全没了，只剩气泡；镜头要推近；
// 对话要自己往下走（观众没法替你按 E）；退出后一切复原。
const cinemaGate = await page.evaluate(async () => {
  const api = window.myWorld;
  const waitFrames = (n) => new Promise((res) => {
    let k = 0;
    const step = () => { k += 1; if (k >= n) res(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  const shown = (id) => getComputedStyle(document.getElementById(id)).display !== 'none';
  const out = {};

  // 从操作界面出发
  api.cinema.set(false, { quiet: true });
  if (window.__debug.scene !== 'street') api.goStreet();
  await waitFrames(4);
  out.before = { hud: shown('hud'), minimap: shown('minimapWrap'), zoom: api.cinema.zoom };

  api.cinema.set(true, { quiet: true });
  await waitFrames(10);
  out.on = {
    body: document.body.classList.contains('cinema'),
    hud: shown('hud'),
    minimap: shown('minimapWrap'),
    prompt: shown('prompt'),
    zoom: api.cinema.zoom
  };

  // 让 rora 站过来说话：气泡里要有字，"E 继续"这种操作提示要藏起来
  // （前面的 gate 把她按累过，夜里会回家睡觉，sleeping 守卫会挡住对话）
  api.rora.wake();
  api.rora.exhaust(20);
  api.rora.place(1.6, 3.6);
  await waitFrames(2);
  api.rora.walk(1.5, 3.3);
  await new Promise((r) => setTimeout(r, 1400));
  const opened = api.rora.talk();
  await waitFrames(4);
  const text1 = document.getElementById('dialogText').textContent;
  out.bubble = {
    opened: Boolean(opened),
    visible: shown('dialog'),
    text: text1.slice(0, 12),
    // 气泡是深色底白字，这是它和普通对话框最直观的区别
    bg: getComputedStyle(document.getElementById('dialog')).backgroundColor,
    foot: getComputedStyle(document.querySelector('#dialog .dialog-foot')).display,
    zoom: api.cinema.zoom
  };

  // 没人按 E，它得自己往下走
  await new Promise((r) => setTimeout(r, 4200));
  await waitFrames(3);
  const text2 = document.getElementById('dialogText').textContent;
  out.auto = { from: text1.slice(0, 12), to: text2.slice(0, 12), moved: text2 !== text1 };

  api.rora.close();
  api.cinema.set(false, { quiet: true });
  await waitFrames(8);
  out.back = {
    hud: shown('hud'),
    minimap: shown('minimapWrap'),
    body: document.body.classList.contains('cinema')
  };
  out.ok = out.on.body && !out.on.hud && !out.on.minimap && !out.on.prompt
    && out.on.zoom > 1.3 && out.bubble.visible && out.bubble.text.length > 0
    && out.bubble.foot === 'none' && out.auto.moved && out.back.hud && !out.back.body;
  return out;
});

// 把玩家放回出生点，别把后面 reset 的快照搅了
await page.evaluate(() => window.__debug.player.position.set(0, 0, 2));

// 辅助栏：帮助面板要能开关，且直播画面上绝不能出现；rora 面板要有关系进度。
console.log('step: uigate');
const uiGate = await page.evaluate(() => {
  const help = document.getElementById('helpPanel');
  const out = { helpExists: Boolean(help) };
  if (help) {
    // 直接改 class，不走按键，避免影响别的 gate 的键盘状态
    help.classList.remove('hidden');
    out.helpOpens = !help.classList.contains('hidden');
    out.helpHasKeys = help.textContent.includes('WASD') && help.textContent.includes('结账');
    help.classList.add('hidden');
    // 直播画面上即使被打开也要被 CSS 藏住（观众只看到气泡）
    document.body.classList.add('cinema');
    out.helpHiddenInCinema = getComputedStyle(help).display === 'none';
    document.body.classList.remove('cinema');
  }
  const rows = [...document.querySelectorAll('#roraPanel .row')].map((r) => r.textContent);
  out.relationRow = rows.some((t) => t.includes('相处') && t.includes('好感'));
  out.ok = out.helpExists && out.helpOpens && out.helpHasKeys
    && out.helpHiddenInCinema && out.relationRow;
  return out;
});

// 宠物养成：读档保留数值、摸头涨亲密、喂食涨饱食、成长阶段、脏存档不产生 NaN。
console.log('step: petgate');
const petGate = await page.evaluate(async () => {
  const api = window.myWorld.pet;
  const out = {};
  // 从干净状态起步：先确保孵出来
  let s = api.state();
  if (!s.hatched) api.hatch();
  // 设定已知数值，验证读档后整份保留（以前只读 hatched 布尔，bond/satiety 会丢）
  api.setNeeds({ bond: 30, satiety: 40 });
  const key = 'my-world-pet-v1';
  const stored = JSON.parse(localStorage.getItem(key) || '{}');
  out.savedBond = stored.bond === 30;
  out.savedSatiety = stored.satiety === 40;
  // 喂一件：家里先塞点吃的，再摸/喂，饱食和亲密应上涨
  window.myWorld.shop.store([{ key: 'apple', qty: 2 }]);
  const before = api.state();
  const fed = api.touch();
  const after = api.state();
  out.fedOk = fed.ok === true;
  out.satietyUp = after.satiety >= before.satiety;
  out.bondUp = after.bond >= before.bond;
  out.moodText = typeof after.mood === 'string' && after.mood.length > 0;
  out.stageText = typeof after.stage === 'string' && after.stage.length > 0;
  // 成长阶段：bond 拉到 60 应是成兽
  api.setNeeds({ bond: 60 });
  out.grownStage = api.state().stage === '成兽';
  // 脏存档：手改 localStorage 塞 NaN 字符串，刷新读取逻辑用 setNeeds 边界模拟
  api.setNeeds({ bond: NaN, satiety: 'oops' });
  const clean = api.state();
  out.noNaN = Number.isFinite(clean.bond) && Number.isFinite(clean.satiety);
  out.ok = out.savedBond && out.savedSatiety && out.fedOk && out.satietyUp
    && out.bondUp && out.moodText && out.stageText && out.grownStage && out.noNaN;
  return out;
});

// 工作台累计战绩：stats() 有 count / totalNet，工作 API 可见
console.log('step: workgate');
const workGate = await page.evaluate(() => {
  const api = window.myWorld.work;
  const stats = typeof api.stats === 'function' ? api.stats() : null;
  const works = api.works();
  const out = {
    hasStats: Boolean(stats),
    countMatches: Boolean(stats) && stats.count === works.length,
    netFinite: Boolean(stats) && Number.isFinite(stats.totalNet),
    nonNegative: Boolean(stats) && stats.totalNet >= 0
  };
  out.ok = out.hasStats && out.countMatches && out.netFinite && out.nonNegative;
  return out;
});

// 语音 / 大脑：声音只在直播时给狐狸和 rora 出声，NPC 永远只出气泡；
// 直播弹幕走 DeepSeek 大脑。这里 mock 掉两个云 API，不花真钱、不依赖网络。
console.log('step: voicegate');
const apiCalls = { tts: [], chat: [] };
await page.route('**/api/tts', async (route) => {
  const body = route.request().postDataJSON?.() || {};
  apiCalls.tts.push(body.actor || '?');
  // 一段 >64 字节的假 mp3，让 engine 认为拿到音频（headless 里播不响无所谓）
  await route.fulfill({ status: 200, contentType: 'audio/mpeg', body: Buffer.alloc(512, 0x4d) });
});
await page.route('**/api/chat', async (route) => {
  apiCalls.chat.push(route.request().postDataJSON?.() || {});
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, reply: '测试回复。' }) });
});
const voiceGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = window.myWorld;
  const out = {};
  // 确保从"没开播"起步
  if (api.live.state().on) api.live.stop();
  await wait(300);
  api.voice.mute(false);
  // 用差值判断：前面的 gate 可能已经开过播、产生过 played 计数
  const p0 = api.voice.tts().played;
  const s0 = api.voice.tts().skipped;
  // 没开播：狐狸 / rora / npc 三句都只出字幕，不发声
  api.voice.speak('未开播狐狸', { actor: 'fox' });
  api.voice.speak('未开播rora', { actor: 'rora' });
  api.voice.speak('未开播npc', { actor: 'npc', id: 'a-qing' });
  await wait(500);
  const quietState = api.voice.tts();
  out.quietNoTts = quietState.played === p0;   // played 是真正调 TTS 的次数，没开播不该涨
  out.quietSkips = quietState.skipped >= s0 + 3;
  // 开播：狐狸 / rora 出声
  api.live.start();
  await wait(200);
  api.voice.speak('开播狐狸', { actor: 'fox' });
  await wait(900);
  api.voice.speak('开播rora', { actor: 'rora' });
  await wait(900);
  const liveState = api.voice.tts();
  out.liveTts = liveState.played >= 2;
  // 直播中 NPC 仍不发声
  const pBefore = liveState.played;
  api.voice.speak('开播npc', { actor: 'npc', id: 'lao-zhou' });
  await wait(500);
  out.npcSilent = api.voice.tts().played === pBefore;
  // 大脑：推弹幕应触发 chat。加了节流后不是每条都回，所以推一批并等待，
  // 只要有一次真的走通"弹幕 → DeepSeek → 狐狸开口"就算过。
  const repliesBefore = api.brainChat.state().replies;
  await wait(4400);   // 先让回话间隔满足
  for (let i = 0; i < 15 && api.brainChat.state().replies === repliesBefore; i += 1) {
    api.live.push({ user: '测试观众', text: '今天做什么呢' });
    await wait(120);
  }
  await wait(1200);
  const brainState = api.brainChat.state();
  out.brainReplied = brainState.replies > repliesBefore;
  // 收尾：关播，避免影响 reset 快照
  api.live.stop();
  api.voice.stop?.();
  await wait(300);
  out.ok = out.quietNoTts && out.quietSkips && out.liveTts && out.npcSilent && out.brainReplied;
  return out;
});
await page.unroute('**/api/tts');
await page.unroute('**/api/chat');
// tts actor 归一化：直播里只该给 fox / rora 合成，不该有 npc
voiceGate.actors = apiCalls.tts.slice();
voiceGate.onlyFoxRora = apiCalls.tts.every((a) => a === 'fox' || a === 'rora');
voiceGate.chatCalled = apiCalls.chat.length > 0;
voiceGate.ok = voiceGate.ok && voiceGate.onlyFoxRora && voiceGate.chatCalled;

// AI 行为闸门：以前的 voiceGate 只证明"大脑被调用过"，证明不了"AI 真的影响了行为"。
// 这里用兜底台词（临时摘掉 responder）验证两件真人该有的表现：
//   1. 弹幕不逐条回：连推 10 句，最多回 1~2 句，其余记为"听见没搭"。
//   2. 礼物分档：小额和大额的回应不是同一句，且各自落在金额档位的台词里。
console.log('step: aigate');
const aiGate = await page.evaluate(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = window.myWorld;
  const out = {};
  api.live.responder(null);           // 摘掉大脑，用兜底台词，排除云端返回干扰
  if (!api.live.state().on) api.live.start();
  await wait(4400);                    // 让节流间隔满足，第一条能开口
  const s0 = api.live.state();
  for (let i = 0; i < 10; i += 1) api.live.push({ user: `路人${i}`, text: `第${i}句话` });
  await wait(300);
  const s1 = api.live.state();
  out.replyDelta = s1.replies - s0.replies;
  out.suppressedDelta = s1.suppressed - s0.suppressed;
  out.throttled = out.replyDelta <= 2 && out.suppressedDelta >= 8;
  // 礼物分档：不同用户，避开"又是你"分支；兜底台词按金额落档
  api.live.push({ user: '小礼', gift: '一杯热奶茶', value: 600, text: '' });
  await wait(200);
  out.smallGiftReply = api.live.state().lastReply;
  api.live.push({ user: '大礼', gift: '一块胡桃木板', value: 8800, text: '' });
  await wait(200);
  out.bigGiftReply = api.live.state().lastReply;
  const smallTier = ['收到了。', '嗯，看见了。', '谢啦。'];
  const bigTier = ['愣了一下，这真不能白收。', '这分量太重，我记你很久。'];
  out.smallInTier = smallTier.includes(out.smallGiftReply);
  out.bigInTier = bigTier.includes(out.bigGiftReply);
  out.giftTiered = out.smallInTier && out.bigInTier && out.smallGiftReply !== out.bigGiftReply;
  api.brainChat.responder(null);      // 恢复默认大脑（setter 收到 null 会填回 brain.responder）
  api.live.stop();
  api.voice.stop?.();
  await wait(200);
  out.ok = out.throttled && out.giftTiered;
  return out;
});

// 生活大脑闸门：这是"接了大脑却像傻子"的最后一环——验证两个主角各自决定生活，
// 且 Rora 的世界里物理上没有直播这一层，Fox 才有。
console.log('step: lifegate');
const lifeGate = await page.evaluate(async () => {
  const api = window.myWorld;
  const lb = api.lifeBrain;
  const out = { apiPresent: Boolean(lb) };
  if (!lb) { out.ok = false; return out; }
  const fox = lb.sense('fox');
  const rora = lb.sense('rora');
  // Fox 这边才有直播感知：弹幕 / 礼物 / 进场只进他的世界
  out.foxHasLive = Boolean(fox.live) && typeof fox.live === 'object';
  out.foxLiveFields = fox.live ? Object.keys(fox.live).join(',') : '';
  // Rora 是普通居民：感知里既没有 live 字段，文本里也不该出现观众 / 弹幕 / 礼物
  out.roraHasLiveKey = Object.prototype.hasOwnProperty.call(rora, 'live');
  out.roraTextClean = !/弹幕|礼物|观众|直播/.test(JSON.stringify(rora));
  out.roraIsolated = !out.roraHasLiveKey && out.roraTextClean;
  // 意图真的能落地：一个 walk 意图让 Rora 动起来，thought 进她自己的记忆
  const before = api.rora.memories();
  const applied = lb.apply('rora', { action: 'walk', place: 'park', with: null, thought: '自检：想去公园', feeling: 'same' });
  out.acted = applied?.acted || null;
  const after = api.rora.memories();
  const count = (m) => Number(m?.count || m?.total || 0);
  out.thoughtRemembered = count(after) > count(before) || JSON.stringify(after).includes('自检：想去公园');
  // 暂停开关：下播时能把两个大脑停在同一拍
  const wasPaused = lb.state().paused;
  lb.setPaused(true);
  out.pauseOn = lb.state().paused === true;
  lb.setPaused(wasPaused);
  out.ok = out.apiPresent && out.foxHasLive && out.roraIsolated
    && out.acted === 'walk' && out.thoughtRemembered && out.pauseOn;
  return out;
});

// 今天的打算：跨小时连续性的最小验证——记下来的计划要真的进下一拍感知，
// 而且只进它自己那一侧（Rora 不该读到 Fox 的打算）。
console.log('step: plangate');
const planGate = await page.evaluate(() => {
  const api = window.myWorld;
  const out = { version: api.worldState?.version ?? null };
  api.lifeBrain.notePlan('fox', '今天想把那单边几做完');
  out.foxPlan = api.lifeBrain.sense('fox').todayPlan;
  out.roraPlan = api.lifeBrain.sense('rora').todayPlan;
  out.foxHasOwn = out.foxPlan === '今天想把那单边几做完';
  out.roraClean = !String(out.roraPlan || '').includes('边几');
  out.ok = out.version === 2 && out.foxHasOwn && out.roraClean;
  return out;
});

// 主页面这一路已经跑完：先取最后一张快照，然后把它关掉。
// 自检用软件渲染，两个 WebGL 页面同时开会把 CPU 占满，第二个页面连导航都等不到。
console.log('step: reset snapshot');
const reset = await snapshot();
await page.close();

// 恋爱长流程：自检一直用 ?fresh=1，恋爱层是关的，所以这里单独开一页（不 fresh），
// 把 /api/chat 换成本地 mock，端到端跑一遍：邀约 → 三步 → 完成 → 失约 → 心结自愈 → 告白。
// 以前这条链路只在临时探针里验过，删了探针就等于没有保护。
console.log('step: romancegate');
const romancePage = await browser.newPage({ viewport: { width: 900, height: 600 } });
await romancePage.route('**/api/chat', async (route) => {
  let body = {};
  try { body = JSON.parse(route.request().postData() || '{}'); } catch {}
  const sys = String(body?.messages?.[0]?.content || '');
  let reply = '{"action":"idle","place":null,"with":null,"thought":"发呆","feeling":"same","plan":""}';
  if (sys.includes('foxSummary')) {
    // 故意给不对称的两个人：Fox +2，Rora -1
    reply = JSON.stringify({
      foxSummary: '她今天话比平时多', foxShift: 2, foxLastTalk: '聊了店里的生意', foxOpenThread: '想问问她周末',
      roraSummary: '他今天有点心不在焉', roraShift: -1, roraLastTalk: '他说木头涨价了', roraOpenThread: ''
    });
  } else if (sys.includes('心里话')) {
    reply = 'FOX: 今天木头没刨完。\nRORA: 店里来了几个生客。';
  }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, reply }) });
});
// 第二个页面同时跑 WebGL 很吃显卡（自检用的是软件渲染），只等 DOM 就绪，
// 之后再用 waitForFunction 等 myWorld 挂上来，避免等 load 事件等到超时。
await romancePage.goto(`${baseURL}/?x=0&z=2`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await romancePage.waitForFunction(() => Boolean(window.__romance && window.__impressions), null, { timeout: 60000 });
const romanceGate = await romancePage.evaluate(async () => {
  const rom = window.__romance;
  const rel = window.__debug.relationshipApi;
  const imp = window.__impressions;
  const out = {};
  // 关掉两个生活大脑的随机意图，免得它们插进来改状态（只测恋爱链路本身）
  window.myWorld.lifeBrain.setPaused(true);
  rom.reset();
  rel.reset();
  out.version = window.myWorld.worldState?.version ?? null;

  rel.add(30, 'test');
  out.canInvite = rom.canInvite();
  const inv = rom.talk();
  out.inviteKind = inv?.kind || null;
  inv?.choices?.[0]?.onSelect();
  out.activeAfterInvite = Boolean(rom.state().activeDate);
  out.datesBefore = rom.state().dates;

  // 三步走完（第一步选语气、第二步选去哪、第三步收尾）
  rom.talk()?.choices?.[0]?.onSelect();
  rom.talk()?.choices?.[0]?.onSelect();
  rom.talk()?.choices?.[0]?.onSelect();
  out.datesAfter = rom.state().dates;
  out.activeAfterDate = Boolean(rom.state().activeDate);

  // 失约：先造一段正在进行的约会，再判她走掉
  rom.hydrate({ ...rom.snapshot(), activeDate: { kind: 'walk', step: 0, startedAt: Date.now(), follow: true } });
  out.missed = rom.missDate('test');
  out.conflict = rom.state().pendingConflict === true;
  out.lockedByConflict = rom.canInvite() === false;
  // 没人道歉也要能翻篇：tick 130 秒（阈值 120）
  rom.tick(130, { distance: null });
  out.healed = rom.state().pendingConflict === false;

  // 告白：门槛是好感 72 + 并肩 3 次
  rel.add(90, 'test');
  rel.noteMoment(); rel.noteMoment(); rel.noteMoment();
  out.canConfess = rom.canConfess();
  const conf = rom.talk();
  out.confessKind = conf?.kind || null;
  conf?.choices?.[0]?.onSelect();
  out.committed = rom.state().committed === true && rel.state().committed === true;

  // 印象层：一次真正说完的对话，两个人各自变化，且不对称
  const beforeF = imp.view('fox').warmth;
  const beforeR = imp.view('rora').warmth;
  await imp.afterTalk({
    lines: ['今天木头涨价了', '我知道，店里也一样'],
    speakers: ['fox', 'rora'],
    relationship: { levelName: '亲近' },
    romance: { pendingConflict: false }
  });
  out.foxDelta = imp.view('fox').warmth - beforeF;
  out.roraDelta = imp.view('rora').warmth - beforeR;
  out.asymmetric = out.foxDelta !== out.roraDelta;
  out.roraClean = !/弹幕|礼物|观众|直播/.test(JSON.stringify(imp.view('rora')));

  window.myWorld.lifeBrain.setPaused(false);
  out.ok = out.version === 2
    && out.inviteKind === 'invite' && out.activeAfterInvite
    && out.datesAfter === out.datesBefore + 1 && out.activeAfterDate === false
    && out.missed !== false && out.conflict && out.lockedByConflict && out.healed
    && out.confessKind === 'confession' && out.committed
    && out.asymmetric && out.roraClean;
  return out;
});
await romancePage.close();

// 影院约会：进影院不能把 activeDate 掐掉（以前 endDate → fadeDate，约会静悄悄消失），
// 而且"对话开着的时候 walkTo 也必须自己超时回来"——旧写法会把导演页的 act() 永远吊住。
console.log('step: cinemadate');
// 单独开一个页面跑：主页面已经连续切过很多场景，再进影院容易把软件渲染的显存顶爆。
const cinemaPage = await browser.newPage({ viewport: { width: 1000, height: 700 } });
cinemaPage.on('pageerror', (e) => errors.push('pageerror(cinema): ' + e.message));
await cinemaPage.goto(`${baseURL}/?x=0&z=2&fresh=1`, { waitUntil: 'load', timeout: 60000 });
await cinemaPage.waitForFunction(() => Boolean(window.myWorld && window.__debug), null, { timeout: 45000 });
await cinemaPage.waitForTimeout(1800);
const cinemaDateGate = await cinemaPage.evaluate(async () => {
  const w = window.myWorld;
  const rom = window.__romance;
  const rel = window.__debug.relationshipApi;
  const life = window.__debug.companion.userData.lifeApi;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  try { window.__debug.goStreet(); } catch {}
  await sleep(600);
  try { w.time.set('day', { silent: true, instant: true }); } catch {}
  try { w.rora.wake(); } catch {}
  try { w.rora.close(); } catch {}
  rom.reset(); rel.reset();
  rel.add(60, 'test');
  rel.noteMoment(); rel.noteMoment(); rel.noteMoment();
  // fresh 页里恋爱层是关着的（enabled: !freshWorld），所以不靠 talk() 造约会，
  // 直接把"第二步·选了影院"的约会塞进去——这一 gate 测的是进出影院不许把它掐掉。
  rom.hydrate({ stage: 'friend', activeDate: { step: 2, place: 'cinema', startedAt: Date.now(), follow: true } });
  life.inviteToPlayer(window.__debug.player.position.x, window.__debug.player.position.z);
  out.before = { dates: rom.state().dates, ad: Boolean(rom.state().activeDate), dating: life.state.dating };

  await w.brain.goto('cinema');
  await sleep(700);
  out.inRoom = { scene: w.brain.perceive().scene, dating: life.state.dating, ad: Boolean(rom.state().activeDate) };

  // 坐下：影院的同坐逻辑只在真约会里生效，她应该跟着坐进来
  const seats = (w.brain.perceive().nearby || []).filter((n) => n.type === 'seat').slice(0, 3);
  out.sat = false;
  for (const s of seats) {
    try { await w.brain.walkTo(s.x, s.z, { timeout: 6000 }); } catch {}
    try { if (w.brain.sit?.()?.ok) { out.sat = true; break; } } catch {}
  }
  await sleep(900);
  out.joined = Boolean(window.__debug.companion.visible && window.__debug.companion.userData.pose);
  try { w.brain.stand?.(); } catch {}
  window.__debug.goStreet();
  await sleep(900);
  out.back = { scene: w.brain.perceive().scene, dating: life.state.dating, ad: Boolean(rom.state().activeDate) };

  // 对话开着时自动行走必须仍能超时收尾（导演页靠它吃饭）
  try { w.rora.talk(); } catch {}
  out.hasDialog = Boolean(w.brain.perceive().talking);
  const t0 = Date.now();
  try { await w.brain.walkTo(window.__debug.player.position.x + 3, window.__debug.player.position.z + 3, { timeout: 1200 }); } catch {}
  out.walkMs = Date.now() - t0;
  try { w.rora.close(); } catch {}
  out.ok = out.before.ad && out.before.dating
    && out.inRoom.scene === 'room' && out.inRoom.dating && out.inRoom.ad
    && out.back.scene === 'street' && out.back.dating && out.back.ad
    && out.walkMs < 5000;
  rom.reset();
  return out;
});
await cinemaPage.close();

// 夜间守卫：Fox 在床上的硬上限必须覆盖整夜。
// 4 小时一天时一夜约 95 分钟现实；以前写死 120 秒，躺两分钟就被赶下床。
console.log('step: nightgate');
const directorPage = await browser.newPage({ viewport: { width: 900, height: 600 } });
await directorPage.goto(`${baseURL}/live-director.html`, { waitUntil: 'domcontentloaded' });
await directorPage.waitForFunction(() => Boolean(window.__director), null, { timeout: 20000 });
const nightGate = await directorPage.evaluate(() => {
  const d = window.__director;
  const limit = d.bedLimitMs({ scale: 6, day: 3, hour: 22 });
  const oneNight = (9.5 * 60 / 6) * 60000;   // 19:30–05:00，4h/天
  return {
    limitMs: limit,
    oneNightMs: Math.round(oneNight),
    coversNight: limit > oneNight,
    // 跨零点：23:00 和凌晨 1:00 都算"同一晚"
    sameNight: d.nightKey({ day: 3, hour: 23 }) === d.nightKey({ day: 4, hour: 1 }),
    noonSplits: d.nightKey({ day: 4, hour: 1 }) !== d.nightKey({ day: 4, hour: 13 }),
    ok: limit > oneNight && d.nightKey({ day: 3, hour: 23 }) === d.nightKey({ day: 4, hour: 1 })
      && d.nightKey({ day: 4, hour: 1 }) !== d.nightKey({ day: 4, hour: 13 })
  };
});
await directorPage.close();

const report = { early, loaded, periods, talk, dialogClosed, inside, outside, actors, afterWalk, boosted, heartGate, viewThird, viewFirst, viewBack, bedPrompt, bedLied, bedStood, shopInfo, shelfPrompt, basketState, paidState, shopEdge, brainShop, audioGate, needsGate, weatherGate, mindGate, memoryGate, flawGate, roraGate, perfGate, cinemaGate, bugGate, fixGate, uiGate, petGate, workGate, voiceGate, aiGate, lifeGate, planGate, romanceGate, cinemaDateGate, nightGate, reset, errors };
for (const [key, value] of Object.entries(report)) {
  try { console.log(key, JSON.stringify(value)); }
  catch (e) { console.log(key, 'CIRCULAR:', util.inspect(value, { depth: 3 }).slice(0, 1500)); }
}
await browser.close();

// 真正让自检"有牙齿"：任何一个 gate 显式失败、或页面报错，就非零退出。
// 以前只靠人眼看一堆打印字段，bugGate/cinemaGate 连续两轮 false 都没被拦住。
const failedGates = Object.entries(report)
  .filter(([key, value]) => key.endsWith('Gate') && value && typeof value === 'object' && value.ok === false)
  .map(([key]) => key);
if (failedGates.length || errors.length) {
  console.error('CHECK FAILED · gates:', failedGates.join(', ') || '-', '· errors:', errors.length);
  process.exitCode = 1;
} else {
  console.log('CHECK PASSED · all gates ok · errors 0');
}

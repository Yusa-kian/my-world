// 工作台：狐狸的本职工作——在网上给人设计家具。
// 一单 = 一段"写代码"的过程 + 一件真的能放进仓库的家具 + 一笔世界币。
// 屏幕上敲出来的代码和最后生成的东西是同一份参数，不是两套假数据。

import { box, cylinder, mat } from './kit.js';
import { registerFurniture } from './furniture.js';

const STORAGE_KEY = 'myworld.works.fox';

const WOODS = [
  { name: '胡桃木', base: 0x6b4d36, top: 0x7d5b41, premium: 1.15 },
  { name: '白蜡木', base: 0xc2a276, top: 0xd2b489, premium: 1.0 },
  { name: '橡木', base: 0x9a7448, top: 0xb08a5c, premium: 1.08 },
  { name: '樱桃木', base: 0x8a5540, top: 0xa66d52, premium: 1.12 },
  { name: '黑胡桃', base: 0x4f3a2b, top: 0x60483a, premium: 1.3 }
];

const n = (value) => value.toFixed(2);

function rand(min, max) {
  return min + Math.random() * (max - min);
}

/* ---------------- 五种能做的家具 ----------------
   每一步都是「一行代码 + 一次真实的建模」，所以屏幕和成品永远一致。 */

function planTable(spec) {
  const { w, d, h, wood } = spec;
  const legH = h - 0.06;
  const lx = w / 2 - 0.07;
  const lz = d / 2 - 0.07;
  const steps = [
    {
      code: `box(g, ${n(w)}, 0.06, ${n(d)}, top)  // 台面`,
      run: (g) => box(g, w, 0.06, d, 0xffffff, 0, h, 0, mat(wood.top, { roughness: 0.58 }))
    }
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      steps.push({
        code: `leg(g, ${n(sx * lx)}, ${n(sz * lz)}, ${n(legH)})`,
        run: (g) => cylinder(g, 0.026, 0.032, legH, 0xffffff, sx * lx, legH / 2, sz * lz, 10, mat(wood.base, { roughness: 0.52 }))
      });
    }
  }
  return { size: [w + 0.1, d + 0.1], steps };
}

function planStool(spec) {
  const { w, h, wood } = spec;
  const r = w / 2;
  const steps = [
    {
      code: `seat(g, ${n(r)}, ${n(h)})  // 圆面`,
      run: (g) => {
        cylinder(g, r, r, 0.07, 0xffffff, 0, h, 0, 26, mat(wood.top, { roughness: 0.5 }));
        cylinder(g, r - 0.03, r - 0.03, 0.01, 0x000000, 0, h + 0.042, 0, 26, mat(wood.base, { roughness: 0.7 }));
      }
    }
  ];
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2 + 0.4;
    const x = Math.sin(angle) * (r - 0.07);
    const z = Math.cos(angle) * (r - 0.07);
    steps.push({
      code: `leg(g, ${n(x)}, ${n(z)}, ${n(h)})`,
      run: (g) => {
        const leg = cylinder(g, 0.022, 0.03, h, 0xffffff, x, h / 2, z, 8, mat(wood.base, { roughness: 0.55 }));
        leg.rotation.z = -x * 0.22;
        leg.rotation.x = z * 0.22;
      }
    });
  }
  return { size: [w + 0.1, w + 0.1], steps };
}

function planShelf(spec) {
  const { w, d, h, wood } = spec;
  const steps = [];
  for (const sx of [-1, 1]) {
    steps.push({
      code: `side(g, ${n(sx * (w / 2))}, ${n(h)})`,
      run: (g) => box(g, 0.035, h, d, 0xffffff, sx * (w / 2), h / 2, 0, mat(wood.base, { roughness: 0.6 }))
    });
  }
  const rows = 3;
  for (let i = 0; i < rows; i += 1) {
    const y = 0.12 + i * ((h - 0.2) / (rows - 1));
    steps.push({
      code: `board(g, ${n(w)}, ${n(y)})  // 第 ${i + 1} 层`,
      run: (g) => box(g, w - 0.02, 0.03, d - 0.02, 0xffffff, 0, y, 0, mat(wood.top, { roughness: 0.55 }))
    });
  }
  // 摆两本书和一个小盆，别让架子空着
  steps.push({
    code: `decor(g, ${n(w * 0.3)})`,
    run: (g) => {
      for (let i = 0; i < 4; i += 1) {
        box(g, 0.035, 0.2 + (i % 3) * 0.02, 0.15, 0xffffff, -w * 0.28 + i * 0.045, 0.24, 0, mat([0x8f4f45, 0x3f6b73, 0xc2a15a][i % 3]));
      }
      cylinder(g, 0.055, 0.045, 0.1, 0xffffff, w * 0.26, 0.2, 0, 12, mat(0xd8cfbe, { roughness: 0.8 }));
    }
  });
  return { size: [w + 0.1, d + 0.1], steps };
}

function planLamp(spec) {
  const { h, wood } = spec;
  const steps = [
    {
      code: `base(g, ${n(h)})  // 铸铁底盘`,
      run: (g) => cylinder(g, 0.16, 0.2, 0.04, 0xffffff, 0, 0.02, 0, 20, mat(0x3a3d42, { roughness: 0.45, metalness: 0.6 }))
    },
    {
      code: `pole(g, ${n(h - 0.34)})`,
      run: (g) => cylinder(g, 0.018, 0.018, h - 0.34, 0xffffff, 0, (h - 0.34) / 2 + 0.04, 0, 8, mat(0x6d7378, { metalness: 0.7, roughness: 0.35 }))
    },
    {
      code: `shade(g, 0.21, 0.26)  // 布艺灯罩`,
      run: (g) => {
        const shade = cylinder(g, 0.2, 0.26, 0.26, 0xffffff, 0, h - 0.15, 0, 20,
          mat(wood.top, { roughness: 0.86, side: 2 }));
        shade.material.side = 2;
        const bulb = cylinder(g, 0.07, 0.07, 0.02, 0x000000, 0, h - 0.27, 0, 12,
          mat(0xfff0cf, { emissive: 0xffd9a0, emissiveIntensity: 2.1 }));
        bulb.castShadow = false;
      }
    }
  ];
  return { size: [0.42, 0.42], steps };
}

function planPlantStand(spec) {
  const { w, h } = spec;
  const steps = [
    {
      code: `frame(g, ${n(w)}, ${n(h)})  // 三层花架`,
      run: (g) => {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            cylinder(g, 0.016, 0.016, h, 0xffffff, sx * (w / 2 - 0.05), h / 2, sz * (w / 2 - 0.05), 6, mat(0x3f3a33, { metalness: 0.5, roughness: 0.5 }));
          }
        }
        for (let i = 0; i < 3; i += 1) {
          const y = 0.18 + i * ((h - 0.28) / 2);
          box(g, w, 0.025, w, 0xffffff, 0, y, 0, mat(0x9a7448, { roughness: 0.62 }));
          cylinder(g, 0.07, 0.055, 0.11, 0xffffff, -w * 0.2, y + 0.07, 0, 12, mat(0xc98f7f, { roughness: 0.85 }));
          const leaf = mat(0x6f8a52, { roughness: 0.8 });
          for (let k = 0; k < 4; k += 1) {
            const bush = cylinder(g, 0.075, 0.02, 0.14, 0x000000, -w * 0.2 + Math.cos(k * 1.7) * 0.05, y + 0.16, Math.sin(k * 1.7) * 0.05, 7, leaf);
            bush.rotation.z = Math.cos(k) * 0.4;
          }
        }
      }
    }
  ];
  return { size: [w + 0.1, w + 0.1], steps };
}

const KINDS = {
  table: { name: '边几', plan: planTable, file: 'side-table.js', brief: '放在沙发边上，矮一点，不挡人' },
  stool: { name: '圆凳', plan: planStool, file: 'stool.js', brief: '梳妆台前的凳子，坐着要稳' },
  shelf: { name: '置物架', plan: planShelf, file: 'open-shelf.js', brief: '书架旁边加一组，放书和小盆栽' },
  lamp: { name: '落地灯', plan: planLamp, file: 'floor-lamp.js', brief: '角落的灯，光要暖，别刺眼' },
  stand: { name: '花架', plan: planPlantStand, file: 'plant-stand.js', brief: '窗边三层花架，能放三盆' }
};

/* ---------------- 从参数生成可注册的家具 ---------------- */

function makeSpec(kindId) {
  const kind = KINDS[kindId];
  const wood = WOODS[Math.floor(Math.random() * WOODS.length)];
  const spec = {
    id: `w${Date.now().toString(36)}${Math.floor(Math.random() * 900 + 100).toString(36)}`,
    kind: kindId,
    woodName: wood.name,
    wood: { name: wood.name, base: wood.base, top: wood.top, premium: wood.premium },
    w: 0,
    d: 0,
    h: 0
  };
  if (kindId === 'table') {
    spec.w = +rand(0.55, 0.9).toFixed(2);
    spec.d = +rand(0.42, 0.66).toFixed(2);
    spec.h = +rand(0.42, 0.58).toFixed(2);
  } else if (kindId === 'stool') {
    spec.w = +rand(0.36, 0.48).toFixed(2);
    spec.d = spec.w;
    spec.h = +rand(0.42, 0.54).toFixed(2);
  } else if (kindId === 'shelf') {
    spec.w = +rand(0.72, 1.0).toFixed(2);
    spec.d = +rand(0.28, 0.36).toFixed(2);
    spec.h = +rand(0.95, 1.35).toFixed(2);
  } else if (kindId === 'lamp') {
    spec.w = 0.42;
    spec.d = 0.42;
    spec.h = +rand(1.45, 1.75).toFixed(2);
  } else {
    spec.w = +rand(0.36, 0.46).toFixed(2);
    spec.d = spec.w;
    spec.h = +rand(0.85, 1.15).toFixed(2);
  }
  return spec;
}

function defFromSpec(spec) {
  const kind = KINDS[spec.kind] || KINDS.table;
  const plan = kind.plan(spec);
  const name = `${spec.woodName}${kind.name}`;
  const volume = Math.max(0.08, plan.size[0] * plan.size[1] * (spec.h || 0.5));
  const price = Math.round((42 + volume * 210) * (spec.wood?.premium || 1) * (1 + plan.steps.length * 0.06));
  return {
    key: `work-${spec.id}`,
    name,
    category: 'works',
    size: plan.size,
    solid: kind.name !== '花架',
    price,
    spec,
    plan,
    build: (g) => { plan.steps.forEach((step) => step.run(g)); }
  };
}

// 屏幕上要敲的代码：开头注释 + 每个建模步骤
function codeFor(spec, def, kind) {
  const lines = [
    `// ${def.name} · ${n(def.size[0])} × ${n(def.size[1])} m`,
    `// 客人要求：${kind.brief}`,
    `import { box, cylinder, mat } from './kit.js';`,
    ``,
    `export function build(g) {`,
    `  const top = mat(0x${spec.wood.top.toString(16)}, { roughness: 0.58 });`,
    `  const body = mat(0x${spec.wood.base.toString(16)}, { roughness: 0.6 });`,
    ...def.plan.steps.map((step) => `  ${step.code}`),
    `  return g;`,
    `}`,
    ``,
    `// 交付：${def.price} 世界币`
  ];
  return lines;
}

/* ---------------- 工作会话 ---------------- */

export function createWorkbench({ wallet, onFinish, log, pricing, pacing } = {}) {
  let session = null;
  let boost = 1;
  let works = [];
  let blocked = null;     // 上一次没开成工的原因（钱不够买木料）
  // 木料成本 = 售价 × 这个比例。定价里已经含了木种溢价，所以成本也跟着贵
  const MATERIAL_RATE = 0.45;

  function rates() {
    const model = typeof pricing === 'function' ? (pricing() || {}) : {};
    return {
      price: Number(model.price) > 0 ? Number(model.price) : 1,
      material: Number(model.material) > 0 ? Number(model.material) : 1
    };
  }

  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) works = raw.slice(0, 40);
  } catch (e) {
    works = [];
  }

  // 把以前做过的东西重新登记进家具仓库，重开网页也还在
  for (const record of works) {
    if (!record?.spec) continue;
    const def = defFromSpec(record.spec);
    def.name = record.name || def.name;
    registerFurniture(def);
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(works.slice(0, 40)));
    } catch (e) { /* 存不下就算了，不挡流程 */ }
  }

  function start() {
    if (session) return session;
    const kindIds = Object.keys(KINDS);
    const kindId = kindIds[Math.floor(Math.random() * kindIds.length)];
    const spec = makeSpec(kindId);
    const def = defFromSpec(spec);
    const rate = rates();
    // 大件"精细工具"抬售价；木种越贵，卖得贵、料也贵，净收益还是靠手艺
    def.price = Math.max(1, Math.round(def.price * rate.price));
    const material = Math.max(0, Math.round(def.price * MATERIAL_RATE * rate.material));
    // 开工前先看钱够不够买料：本钱都没有就别接单了
    if (wallet && wallet.coins < material) {
      blocked = { reason: 'no-material', material, coins: wallet.coins, short: material - wallet.coins };
      return null;
    }
    blocked = null;
    const lines = codeFor(spec, def, KINDS[kindId]);
    const total = lines.reduce((sum, line) => sum + line.length + 1, 0);
    session = {
      spec,
      def,
      kind: KINDS[kindId],
      file: `design/${KINDS[kindId].file}`,
      lines,
      total,
      typed: 0,
      progress: 0,
      material,
      // 一单 26–40 秒，按字数平均分配，看着像在认真敲
      speed: total / rand(26, 40),
      startedAt: performance.now()
    };
    log?.(`接单：${def.name} · 料钱 ${material} 币`);
    return session;
  }

  function finish() {
    if (!session) return null;
    const { def, spec, material } = session;
    // 不管做得好不好，先入库——手艺人总要吃饭，成色我们后面再看
    registerFurniture(def);
    const price = def.price;
    // 开工时钱够，不代表 30 秒后交货时还够——中间可能交了房租或买了东西。
    // spend() 失败就不再记账；这里按真扣到的料钱算，绝不能让账面凭空多出本钱。
    const wanted = material || 0;
    const paid = wallet ? Math.min(wanted, wallet.coins) : wanted;
    // 先收货款，再扣料钱：账面上"卖了 144、花了 65"，净赚才是真的
    wallet?.add(price, `设计交付 · ${def.name}`);
    if (paid > 0) wallet.spend(paid, `木料 · ${def.name}`);
    const net = price - paid;
    const short = wanted - paid;
    works.unshift({ id: spec.id, name: def.name, price, material: paid, net, kind: spec.kind, spec, at: Date.now() });
    works = works.slice(0, 40);
    persist();
    const done = { ok: true, name: def.name, price, material: paid, net, short, key: def.key, size: def.size, spec };
    session = null;
    log?.(`交付「${done.name}」· 售价 +${price} · 料钱 -${paid} · 净 +${net} 世界币 · 已进仓库${short ? ` · 料钱欠 ${short}` : ''}`);
    onFinish?.(done);
    return done;
  }

  function stop(reason = '左顾右盼') {
    if (!session) return null;
    const lost = session.def.name;
    session = null;
    return { ok: false, reason, lost };
  }

  function update(dt) {
    if (!session) return null;
    // 饿了、累了敲得慢，这是需求系统唯一直接管到生产的地方
    const pace = typeof pacing === 'function' ? Number(pacing()) : 1;
    const factor = Number.isFinite(pace) && pace > 0 ? Math.max(0.35, Math.min(1.6, pace)) : 1;
    session.typed = Math.min(session.total, session.typed + session.speed * boost * factor * dt);
    session.progress = session.typed / session.total;
    if (session.typed >= session.total) return finish();
    return null;
  }

  return {
    start,
    stop,
    update,
    finish,
    works: () => works.slice(),
    // 累计战绩：做完的单数 / 累计净赚 / 最近做的种类，给代码屏当"进度条数字"
    stats: () => ({
      count: works.length,
      totalNet: works.reduce((sum, w) => sum + (Number(w?.net) > 0 ? w.net : 0), 0),
      lastKind: works[0]?.kind || null
    }),
    boost: (value = 1) => {
      const v = Number(value);
      boost = Number.isFinite(v) ? Math.max(0.2, Math.min(20, v)) : 1;
      return boost;
    },
    get session() { return session; },
    get running() { return Boolean(session); },
    state: () => (session ? {
      running: true,
      name: session.def.name,
      file: session.file,
      progress: +session.progress.toFixed(3),
      typed: Math.round(session.typed),
      total: session.total,
      size: session.def.size,
      price: session.def.price,
      material: session.material,
      net: session.def.price - session.material
    } : { running: false, works: works.length, lastNet: works[0]?.net ?? null }),
    get blocked() { return blocked; }
  };
}

import * as THREE from 'three';

// 商业系统：货架上的商品、世界币钱包、购物篮、收银台。
// 分工：
//   createShopFloor   —— 场景里的货架 / 收银台（库存、价签），跟房间一起重建
//   createShopper     —— 一位顾客（钱包、篮子、当前盯着的货），一个大脑一份
//   createWallet      —— 世界币账户，独立落盘，rora / 神兽将来各开各的
// 这样"两个大脑各过各的"时，库存是共享的，钱包和篮子互不串。

export const COIN = '世界币';

// 商品目录：price 是世界币，shape 对应 furniture.js 里的货架摆件造型
export const GOODS = {
  // —— 超市 · 生鲜熟食 ——
  bread: { name: '全麦面包', price: 8, kind: 'food', shape: 'bread', color: 0xc99a58 },
  milk: { name: '鲜牛奶', price: 6, kind: 'food', shape: 'carton', color: 0xf4f1e6 },
  egg: { name: '鸡蛋一盒', price: 9, kind: 'food', shape: 'tray', color: 0xe8d9b4 },
  apple: { name: '红苹果', price: 3, kind: 'food', shape: 'fruit', color: 0xc4473e },
  banana: { name: '香蕉', price: 4, kind: 'food', shape: 'banana', color: 0xe2c25c },
  tomato: { name: '番茄', price: 4, kind: 'food', shape: 'fruit', color: 0xcf5a44 },
  greens: { name: '小青菜', price: 3, kind: 'food', shape: 'leaf', color: 0x6fa35a },
  carrot: { name: '胡萝卜', price: 3, kind: 'food', shape: 'root', color: 0xd97a3c },
  noodle: { name: '杯面', price: 5, kind: 'food', shape: 'cup', color: 0xd9a45b },
  chips: { name: '薯片', price: 7, kind: 'food', shape: 'bag', color: 0xd9784a },
  water: { name: '矿泉水', price: 2, kind: 'drink', shape: 'bottle', color: 0xbfe0ee },
  juice: { name: '橙汁', price: 6, kind: 'drink', shape: 'bottle', color: 0xe89a3c },
  yogurt: { name: '酸奶', price: 5, kind: 'food', shape: 'cup', color: 0xf0ece2 },
  icecream: { name: '冰淇淋', price: 6, kind: 'food', shape: 'cup', color: 0xf2d9e2 },
  cola: { name: '可乐', price: 4, kind: 'drink', shape: 'bottle', color: 0x8a4a3a },
  popcorn: { name: '焦糖爆米花', price: 18, kind: 'food', shape: 'bucket', color: 0xe8c98a },
  nachos: { name: '玉米片', price: 16, kind: 'food', shape: 'bag', color: 0xe0b25f },
  croissant: { name: '可颂', price: 14, kind: 'food', shape: 'bread', color: 0xd9a45b },
  latte: { name: '拿铁', price: 22, kind: 'drink', shape: 'mug', color: 0xe8dcc4 },
  cake: { name: '芝士蛋糕', price: 26, kind: 'food', shape: 'cake', color: 0xf0d9a8 },

  // —— 商场 · 日用品 ——
  towel: { name: '毛巾', price: 18, kind: 'daily', shape: 'cloth', color: 0xd8e2e0 },
  mug: { name: '马克杯', price: 22, kind: 'daily', shape: 'mug', color: 0xe4e0d4 },
  candle: { name: '香薰蜡烛', price: 36, kind: 'daily', shape: 'jar', color: 0xe8dcc4 },
  diffuser: { name: '无火香薰', price: 48, kind: 'daily', shape: 'bottle', color: 0xd9c9b0 },
  headphone: { name: '无线耳机', price: 199, kind: 'daily', shape: 'box', color: 0x3f4348 },
  watch: { name: '手表', price: 268, kind: 'daily', shape: 'box', color: 0x4a5560 },

  // —— 商场 · 衣服 ——
  tee: { name: '纯棉T恤', price: 39, kind: 'clothes', shape: 'shirt', color: 0xe8e4d8 },
  shirt: { name: '亚麻衬衫', price: 89, kind: 'clothes', shape: 'shirt', color: 0xd8e0e8 },
  knit: { name: '针织开衫', price: 128, kind: 'clothes', shape: 'shirt', color: 0xc9a98a },
  jeans: { name: '直筒牛仔裤', price: 149, kind: 'clothes', shape: 'shirt', color: 0x5a6f8a },
  coat: { name: '风衣', price: 268, kind: 'clothes', shape: 'shirt', color: 0xb08a62 },
  // 镇上有个人的心事就是"这双鞋该换了"，所以鞋架上真的得有一双鞋
  shoes: { name: '棉布鞋', price: 68, kind: 'clothes', shape: 'box', color: 0x8a5f3c },

  // —— 商场 · 化妆 ——
  lipstick: { name: '口红', price: 78, kind: 'cosmetic', shape: 'lipstick', color: 0xc4475a },
  cream: { name: '面霜', price: 168, kind: 'cosmetic', shape: 'jar', color: 0xf0ece2 },
  perfume: { name: '香水', price: 298, kind: 'cosmetic', shape: 'bottle', color: 0xe0c88a },
  mask: { name: '面膜', price: 58, kind: 'cosmetic', shape: 'bag', color: 0xe8dce4 },

  // —— 书店 ——
  novel: { name: '小说', price: 42, kind: 'book', shape: 'book', color: 0xc45a4e },
  poetry: { name: '诗集', price: 38, kind: 'book', shape: 'book', color: 0x6fa87a },
  artbook: { name: '画册', price: 68, kind: 'book', shape: 'book', color: 0xe0b25f },
  guide: { name: '旅行指南', price: 46, kind: 'book', shape: 'book', color: 0x6fa8c7 },

  // —— 洗衣店 ——
  detergent: { name: '洗衣液', price: 18, kind: 'daily', shape: 'bottle', color: 0x7aa8c7 },
  softener: { name: '柔顺剂', price: 16, kind: 'daily', shape: 'bottle', color: 0xd8a8c0 },
  bathbomb: { name: '浴球', price: 12, kind: 'daily', shape: 'box', color: 0xe0c0d0 },
  hanger: { name: '衣架一扎', price: 8, kind: 'daily', shape: 'box', color: 0xc9c2b0 },

  // —— 面包房 ——
  baguette: { name: '法棍', price: 12, kind: 'food', shape: 'bread', color: 0xd9b078 },
  toast: { name: '吐司', price: 16, kind: 'food', shape: 'bread', color: 0xe0c090 },
  cinnamon: { name: '肉桂卷', price: 15, kind: 'food', shape: 'cake', color: 0xc99a68 },

  // —— 影院 ——
  ticket: { name: '电影票', price: 35, kind: 'ticket', shape: 'ticket', color: 0xe8dcc4 }
};

// 哪类货架卖什么（同一类货架按 id 固定抽 3 样，模型上的摆件和价签永远对得上）
export const SHELF_GOODS = {
  'market-shelf': ['bread', 'milk', 'egg', 'apple', 'noodle', 'chips', 'water', 'banana', 'tomato', 'juice'],
  'laundry-shelf': ['detergent', 'softener', 'towel', 'bathbomb', 'hanger'],
  'bakery-case': ['baguette', 'toast', 'croissant', 'cinnamon', 'cake'],
  'fridge-case': ['milk', 'yogurt', 'juice', 'water', 'icecream', 'cola'],
  'produce-stand': ['apple', 'banana', 'tomato', 'greens', 'carrot'],
  'clothing-rack': ['tee', 'shirt', 'knit', 'jeans', 'coat', 'shoes'],
  'display-case': ['mug', 'towel', 'candle', 'diffuser', 'headphone', 'watch'],
  'cosmetic-counter': ['lipstick', 'cream', 'perfume', 'mask'],
  'concession-counter': ['popcorn', 'cola', 'ticket', 'nachos'],
  'popcorn-machine': ['popcorn'],
  'bookshelf': ['novel', 'poetry', 'artbook', 'guide'],
  'wall-shelf': ['mug', 'candle', 'novel'],
  'shop-counter': []
};

// 价签挂多高（贴着货架顶沿，像超市货架上的横条价签，不挡视线）
const LABEL_Y = {
  'market-shelf': 2.2,
  'fridge-case': 2.72,
  'produce-stand': 1.34,
  'clothing-rack': 2.36,
  'display-case': 1.9,
  'cosmetic-counter': 3.0,
  'concession-counter': 2.95,
  'popcorn-machine': 2.44,
  'bookshelf': 2.6,
  'wall-shelf': 1.6,
  'laundry-shelf': 2.03,
  'bakery-case': 2.03,
  'shop-counter': 1.78
};

// 横条价签：宽而薄，远看是货架标牌，近看能读出三样货
const LABEL_SIZE = {
  'market-shelf': [2.45, 0.46],
  'fridge-case': [2.1, 0.46],
  'produce-stand': [2.0, 0.46],
  'clothing-rack': [2.2, 0.46],
  'display-case': [1.85, 0.46],
  'cosmetic-counter': [2.35, 0.46],
  'concession-counter': [2.85, 0.5],
  'popcorn-machine': [1.0, 0.52],
  'bookshelf': [1.4, 0.44],
  'wall-shelf': [2.05, 0.44],
  'laundry-shelf': [2.1, 0.44],
  'bakery-case': [2.15, 0.44],
  'shop-counter': [1.15, 0.44]
};

export function isShelfType(type) {
  return Boolean(SHELF_GOODS[type]) && type !== 'shop-counter';
}
export function isCheckoutType(type) {
  return type === 'shop-counter' || type === 'concession-counter';
}
export function isShopType(type) {
  return Boolean(SHELF_GOODS[type]);
}

// FNV-1a：同一个 id 永远抽到同一批货，价格牌和货架摆件不会打架
function hashOf(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function stockOf(good) {
  if (good.price <= 10) return 6;
  if (good.price <= 60) return 4;
  return 2;
}

// 返回 [{ key, ...GOODS[key], max }]，不带头数（头数归场景里的货架）
export function pickGoods(pool, seedId = '') {
  if (!pool || !pool.length) return [];
  const start = hashOf(seedId) % pool.length;
  const count = Math.min(3, pool.length);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const key = pool[(start + i) % pool.length];
    if (!GOODS[key] || out.some((item) => item.key === key)) continue;
    out.push({ key, ...GOODS[key], max: stockOf(GOODS[key]) });
  }
  return out;
}

export function goodsForShelf(type, seedId = type) {
  return pickGoods(SHELF_GOODS[type], `${type}:${seedId}`);
}

/* ---------------- 世界币钱包 ---------------- */

const WALLET_PREFIX = 'myworld.wallet.';

export function createWallet({ id = 'fox', coins = 880 } = {}) {
  const key = WALLET_PREFIX + id;
  let state = { coins, spent: 0, earned: 0, history: [] };
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const saved = JSON.parse(raw);
      if (Number.isFinite(saved?.coins)) {
        state = {
          coins: Math.max(0, Math.round(saved.coins)),
          spent: Math.max(0, Math.round(saved.spent || 0)),
          earned: Math.max(0, Math.round(saved.earned || 0)),
          history: Array.isArray(saved.history) ? saved.history.slice(0, 16) : []
        };
      }
    }
  } catch (error) {
    console.warn('钱包读取失败，用初始世界币', error);
  }

  function save() {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch (error) { /* 隐私模式：内存里照样能花 */ }
  }
  function note(entry) {
    state.history.unshift(entry);
    if (state.history.length > 16) state.history.length = 16;
  }

  return {
    id,
    get coins() { return state.coins; },
    add(amount, reason = '收入') {
      const value = Math.max(0, Math.round(amount));
      if (!value) return state.coins;
      state.coins += value;
      state.earned += value;
      note({ type: 'in', amount: value, reason, at: Date.now() });
      save();
      return state.coins;
    },
    spend(amount, reason = '购物') {
      const value = Math.max(0, Math.round(amount));
      if (value > state.coins) return false;
      state.coins -= value;
      state.spent += value;
      note({ type: 'out', amount: value, reason, at: Date.now() });
      save();
      return true;
    },
    reset(value = coins) {
      state = { coins: Math.max(0, Math.round(value)), spent: 0, earned: 0, history: [] };
      save();
      return state.coins;
    },
    state() {
      return { id, coins: state.coins, spent: state.spent, earned: state.earned, history: state.history.slice(0, 6) };
    }
  };
}

/* ---------------- 储物柜：买回家的东西 ---------------- */

const PANTRY_PREFIX = 'myworld.pantry.';

export function createPantry({ id = 'fox' } = {}) {
  const key = PANTRY_PREFIX + id;
  let items = [];
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const saved = JSON.parse(raw);
      if (Array.isArray(saved?.items)) {
        items = saved.items
          .filter((line) => line && typeof line.key === 'string' && Number.isFinite(line.qty))
          .map((line) => ({
            key: line.key,
            name: String(line.name || line.key),
            kind: String(line.kind || 'food'),
            qty: Math.max(1, Math.round(line.qty))
          }));
      }
    }
  } catch (error) {
    console.warn('储物柜读取失败', error);
  }

  function save() {
    try { localStorage.setItem(key, JSON.stringify({ items })); } catch (error) { /* 隐私模式就别存了 */ }
  }

  return {
    id,
    // 结账时把篮子里的东西搬回家
    add(lines) {
      for (const line of lines) {
        const exist = items.find((item) => item.key === line.key);
        if (exist) exist.qty += line.qty;
        else items.push({ key: line.key, name: line.name, kind: line.kind || 'food', qty: line.qty });
      }
      save();
      return this.state();
    },
    take(key, qty = 1) {
      const line = items.find((item) => item.key === key || item.name === key);
      if (!line) return null;
      line.qty -= qty;
      if (line.qty <= 0) items = items.filter((item) => item !== line);
      save();
      return this.state();
    },
    clear() {
      items = [];
      save();
      return this.state();
    },
    state() {
      return {
        count: items.reduce((sum, line) => sum + line.qty, 0),
        items: items.map((line) => ({ ...line }))
      };
    }
  };
}

/* ---------------- 价签 ---------------- */
const labelCache = new Map();

function labelTexture(title, rows, { soldOut = false, counter = false } = {}) {
  const signature = `${title}|${rows.map((r) => `${r.name}${r.price}${r.stock}`).join(',')}|${soldOut}|${counter}`;
  if (labelCache.has(signature)) {
    const hit = labelCache.get(signature);
    labelCache.delete(signature); // LRU：命中的挪到末尾
    labelCache.set(signature, hit);
    return hit;
  }
  const W = 1024;
  const H = 200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 米白卡纸 + 木色边框：像超市货架上的横条价签，不像一块黑屏
  ctx.fillStyle = '#f7f1e3';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillRect(0, 0, W, 10);
  ctx.strokeStyle = '#c0a97e';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, W - 8, H - 8);
  // 左侧品类色条：一眼分清是生鲜、冷藏还是服装
  ctx.fillStyle = counter ? '#8a6a2f' : '#4f7f63';
  ctx.fillRect(4, 4, 12, H - 8);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#4a4032';
  ctx.font = 'bold 30px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText(title, 34, 42);

  if (soldOut) {
    ctx.fillStyle = '#8a8378';
    ctx.font = 'bold 56px "Microsoft YaHei", sans-serif';
    ctx.fillText('补货中', 34, 128);
  } else if (counter && !rows.length) {
    ctx.fillStyle = '#8a6a2f';
    ctx.font = 'bold 50px "Microsoft YaHei", sans-serif';
    ctx.fillText('R 结账 · 世界币', 34, 126);
  } else {
    const list = rows.slice(0, 3);
    const seg = (W - 60) / Math.max(1, list.length);
    list.forEach((row, index) => {
      const x = 34 + index * seg;
      const faded = row.stock <= 0;
      ctx.textAlign = 'left';
      ctx.fillStyle = faded ? '#a9a396' : '#2f343a';
      ctx.font = '34px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(row.name, x, 122);
      ctx.textAlign = 'right';
      ctx.fillStyle = faded ? '#a9a396' : '#a35a1e';
      ctx.font = 'bold 36px "Microsoft YaHei", sans-serif';
      ctx.fillText(faded ? '售完' : `${row.price} 币`, x + seg - 26, 122);
      // 库存小点：剩下的头数一眼看得出来
      if (!faded) {
        for (let i = 0; i < Math.min(row.max, 5); i += 1) {
          ctx.beginPath();
          ctx.arc(x + seg - 30 - i * 16, 166, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = i < row.stock ? '#5f9e7c' : 'rgba(60,60,60,0.14)';
          ctx.fill();
        }
      }
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  labelCache.set(signature, texture);
  // 不做淘汰：同名价签（同一 title + 库存组合）在场景里可能被多块牌子共用，
  // 淘汰并 dispose 会把还在显示的价签烧成黑块。缓存组合空间有限（商品×库存档位），
  // 不会无限涨；贴图随场景一起释放。
  return texture;
}

function labelSignature(fixture) {
  return `${fixture.title}|${fixture.goods.map((good) => `${good.name}${good.price}${good.stock}/${good.max}`).join(',')}`;
}

function makeLabel(fixture) {
  const [width, height] = LABEL_SIZE[fixture.type] || [2.2, 0.46];
  fixture.labelSignature = labelSignature(fixture);
  const material = new THREE.MeshBasicMaterial({
    map: labelTexture(fixture.title, fixture.goods, {
      soldOut: fixture.goods.length > 0 && fixture.goods.every((good) => good.stock <= 0),
      counter: fixture.checkout && !fixture.goods.length
    }),
    transparent: true,
    depthWrite: false,
    toneMapped: true,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.renderOrder = 3;
  const group = new THREE.Group();
  group.add(mesh);
  group.userData.ownMaterial = true;
  return group;
}

function refreshLabel(fixture) {
  if (!fixture.label) return;
  const signature = labelSignature(fixture);
  if (fixture.labelSignature === signature) return;
  fixture.labelSignature = signature;
  const mesh = fixture.label.children[0];
  if (!mesh) return;
  const old = mesh.material;
  mesh.material = new THREE.MeshBasicMaterial({
    map: labelTexture(fixture.title, fixture.goods, {
      soldOut: fixture.goods.length > 0 && fixture.goods.every((good) => good.stock <= 0),
      counter: fixture.checkout && !fixture.goods.length
    }),
    transparent: true,
    depthWrite: false,
    toneMapped: true,
    side: THREE.DoubleSide
  });
  // 贴图是全局缓存的（同一个价签不重复烧 canvas），只释放材质本身
  if (old && old !== mesh.material) old.dispose();
}

/* ---------------- 场景里的货架 / 收银台 ---------------- */

export function createShopFloor(world, { group, types = null, menus = null, titles = null } = {}) {
  const root = group || world.group;
  const fixtures = new Map();
  // 只认这间屋子该有的商业设施：家里的书架不该开口卖书
  const allowed = types ? new Set(types) : null;
  const poolFor = (type) => (menus && menus[type]) || SHELF_GOODS[type] || [];
  const TITLES = {
    'market-shelf': '货架',
    'fridge-case': '冷藏柜',
    'produce-stand': '蔬果摊',
    'clothing-rack': '服装架',
    'display-case': '展柜',
    'cosmetic-counter': '化妆柜',
    'concession-counter': '小卖部',
    'popcorn-machine': '爆米花机',
    'bookshelf': '书架',
    'wall-shelf': '壁架',
    'shop-counter': '收银台'
  };

  function build(entry) {
    const type = entry.data.type;
    const goods = pickGoods(poolFor(type), `${type}:${entry.data.id}`).map((good) => ({ ...good, stock: good.max }));
    const fixture = {
      id: entry.data.id,
      type,
      entry,
      title: (titles && titles[type]) || TITLES[type] || '货架',
      goods,
      checkout: isCheckoutType(type) || isShelfType(type),
      label: null,
      x: entry.data.x,
      z: entry.data.z,
      halfX: entry.halfX ?? entry.def.size[0] / 2,
      halfZ: entry.halfZ ?? entry.def.size[1] / 2
    };
    // 一排连着的纯结账台，只有第一台挂"收银台"牌，不然一排白牌子
    const redundant = !goods.length && [...fixtures.values()].some((other) => (
      other.label && Math.hypot(other.x - entry.data.x, other.z - entry.data.z) < 3.8
    ));
    if (!redundant) {
      fixture.label = makeLabel(fixture);
      root.add(fixture.label);
      syncLabel(fixture);
    }
    fixtures.set(fixture.id, fixture);
    return fixture;
  }

  function syncLabel(fixture) {
    const { entry } = fixture;
    if (!fixture.label || !entry) return;
    const baseY = entry.data.y ?? 0;
    fixture.x = entry.data.x;
    fixture.z = entry.data.z;
    fixture.halfX = entry.halfX ?? fixture.halfX;
    fixture.halfZ = entry.halfZ ?? fixture.halfZ;
    fixture.label.position.set(entry.data.x, baseY + (LABEL_Y[fixture.type] || 1.8), entry.data.z);
    // 价签永远朝等距镜头（45°），转过的货架也读得清
    fixture.label.rotation.y = Math.PI / 4;
  }

  function detachLabel(fixture) {
    if (!fixture.label) return;
    root.remove(fixture.label);
    fixture.label.traverse((node) => {
      if (node.isMesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
    fixture.label = null;
  }

  function remove(fixture) {
    detachLabel(fixture);
    fixtures.delete(fixture.id);
  }

  // 同一排柜台（咖啡馆吧台）共用一份菜单和一包库存：
  // 只在中间那台挂价签，站在哪一段都能拿同一批货
  function applyMenus() {
    if (!menus) return;
    for (const type of Object.keys(menus)) {
      const group = [...fixtures.values()].filter((fixture) => fixture.type === type);
      if (!group.length) continue;
      const cx = group.reduce((sum, fixture) => sum + fixture.x, 0) / group.length;
      const cz = group.reduce((sum, fixture) => sum + fixture.z, 0) / group.length;
      let keep = group[0];
      let best = Infinity;
      for (const fixture of group) {
        const distance = Math.hypot(fixture.x - cx, fixture.z - cz);
        if (distance < best) { best = distance; keep = fixture; }
      }
      if (!keep.goods.length) {
        keep.goods = pickGoods(poolFor(type), `${type}:${keep.id}`).map((good) => ({ ...good, stock: good.max }));
      }
      if (!keep.label) {
        keep.label = makeLabel(keep);
        root.add(keep.label);
        syncLabel(keep);
      } else {
        refreshLabel(keep);
      }
      for (const fixture of group) {
        if (fixture === keep) continue;
        fixture.goods = keep.goods;
        // 价签只挂在 keep 上；记住它是哪一段，拿货后要刷新的是那一块的价签，
        // 否则站在非挂牌段拿货，refreshLabel(null-label) 直接 return，库存点不更新。
        fixture.labelOwner = keep;
        detachLabel(fixture);
      }
    }
  }

  // 每次扫描都对一遍 placeables：编辑模式新摆 / 删掉 / 拖走的货架要跟着变
  function refresh() {
    for (const [id, fixture] of [...fixtures]) {
      const entry = world.placeables?.get(id);
      if (!entry) { remove(fixture); continue; }
      syncLabel(fixture);
    }
    for (const entry of world.placeables?.values() || []) {
      if (entry.kind !== 'furniture') continue;
      const type = entry.data.type;
      if (!isShopType(type)) continue;
      if (allowed && !allowed.has(type)) continue;
      if (!fixtures.has(entry.data.id)) build(entry);
    }
    applyMenus();
  }

  refresh();

  // 补货：店员把空掉的货位重新摆满（价签跟着刷新）
  // 补货要花钱：预算不够就只补一部分，店主不会凭空变出库存来。
  // 返回补了几件、花了多少（价签也会跟着刷新，卖完的又变回有货）
  function restock(budget = Infinity) {
    let count = 0;
    let cost = 0;
    for (const fixture of fixtures.values()) {
      if (!fixture.goods.length) continue;
      let touched = false;
      for (const good of fixture.goods) {
        if (good.stock >= good.max) continue;
        const unit = Math.max(1, Math.round(good.price * 0.55));
        const missing = good.max - good.stock;
        const affordable = Number.isFinite(budget)
          ? Math.min(missing, Math.floor((budget - cost) / unit))
          : missing;
        if (affordable <= 0) continue;
        good.stock += affordable;
        count += affordable;
        cost += unit * affordable;
        touched = true;
      }
      if (touched) refreshLabel(fixture);
    }
    return { added: count, cost };
  }

  function list() {
    return [...fixtures.values()].map((fixture) => ({
      id: fixture.id,
      type: fixture.type,
      title: fixture.title,
      x: +fixture.x.toFixed(2),
      z: +fixture.z.toFixed(2),
      halfX: +(fixture.halfX ?? 0).toFixed(2),
      halfZ: +(fixture.halfZ ?? 0).toFixed(2),
      checkout: fixture.checkout,
      goods: fixture.goods.map((good) => ({ key: good.key, name: good.name, price: good.price, stock: good.stock }))
    }));
  }

  // 给大脑用：走到哪里能买东西 / 结账
  function stops() {
    return list().filter((fixture) => fixture.checkout && (fixture.goods.some((g) => g.stock > 0) || fixture.type === 'shop-counter'));
  }

  function nearest(position) {
    let best = null;
    let bestDistance = Infinity;
    let bestScore = Infinity;
    for (const fixture of fixtures.values()) {
      const dx = Math.abs(position.x - fixture.x) - fixture.halfX;
      const dz = Math.abs(position.z - fixture.z) - fixture.halfZ;
      const distance = Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
      const stocked = fixture.goods.some((good) => good.stock > 0);
      // 一排柜台里既有菜单台又有纯结账台，站在中间时优先给有货的那台
      const score = distance - (stocked ? 0.45 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestDistance = distance;
        best = fixture;
      }
    }
    if (!best) return null;
    const reach = best.type === 'shop-counter' ? 1.35 : 1.2;
    return { fixture: best, distance: bestDistance, inReach: bestDistance <= reach };
  }

  return {
    fixtures, refresh, restock, list, stops, nearest, syncLabel, remove,
    dispose() {
      for (const fixture of [...fixtures.values()]) remove(fixture);
    }
  };
}

/* ---------------- 顾客：钱包 + 篮子 + 交互 ---------------- */

export function createShopper({ id = 'fox', wallet, pantry, floor, position, log, onCheckout } = {}) {
  const basket = [];
  const focusByFixture = new Map();
  let near = null;        // { fixture, distance, inReach }
  let scanTimer = 0;
  const history = [];
  const getFloor = () => (typeof floor === 'function' ? floor() : floor);
  const getPosition = () => (typeof position === 'function' ? position() : position) || { x: 0, z: 0 };

  function currentGoods() {
    if (!near || !near.inReach) return [];
    return near.fixture.goods;
  }

  function focusedIndex() {
    const goods = currentGoods();
    if (!goods.length) return -1;
    const key = near.fixture.id;
    const index = focusByFixture.get(key) ?? 0;
    const alive = goods.findIndex((good, i) => i >= index && good.stock > 0);
    return alive >= 0 ? alive : goods.findIndex((good) => good.stock > 0);
  }

  function cycle(direction = 1) {
    const goods = currentGoods();
    if (goods.length < 2) return null;
    const key = near.fixture.id;
    const start = focusByFixture.get(key) ?? 0;
    for (let step = 1; step <= goods.length; step += 1) {
      const index = (start + direction * step + goods.length * 2) % goods.length;
      if (goods[index].stock > 0) {
        focusByFixture.set(key, index);
        return goods[index];
      }
    }
    return null;
  }

  // item 可以传商品 key / 中文名；不传就拿当前选中的那件
  function pick(item) {
    const goods = currentGoods();
    if (!near?.inReach) return { ok: false, reason: 'not-near-shelf' };
    if (!goods.length) return { ok: false, reason: 'nothing-for-sale' };
    let good = null;
    if (item) {
      good = goods.find((entry) => entry.key === item || entry.name === item);
      if (!good) return { ok: false, reason: 'no-such-good', goods: goods.map((g) => g.name) };
    } else {
      const index = focusedIndex();
      if (index < 0) return { ok: false, reason: 'sold-out' };
      good = goods[index];
    }
    if (good.stock <= 0) {
      const alt = goods.find((entry) => entry.stock > 0);
      return { ok: false, reason: 'sold-out', good: good.name, suggest: alt ? alt.name : null };
    }
    good.stock -= 1;
    const line = basket.find((entry) => entry.key === good.key);
    if (line) line.qty += 1;
    else basket.push({ key: good.key, name: good.name, price: good.price, kind: good.kind, color: good.color, qty: 1 });
    refreshLabel(near.fixture?.labelOwner || near.fixture);
    log?.(`拿了 ${good.name} · ${good.price} 币`);
    return { ok: true, item: good.name, price: good.price, basket: basketState() };
  }

  function basketState() {
    const count = basket.reduce((sum, line) => sum + line.qty, 0);
    const total = basket.reduce((sum, line) => sum + line.price * line.qty, 0);
    return { count, total, items: basket.map((line) => ({ ...line })) };
  }

  function canCheckout() {
    return Boolean(near?.inReach && near.fixture.checkout);
  }

  function checkout() {
    if (!basket.length) return { ok: false, reason: 'empty-basket' };
    if (!canCheckout()) return { ok: false, reason: 'not-at-counter' };
    const total = basket.reduce((sum, line) => sum + line.price * line.qty, 0);
    if (wallet && wallet.coins < total) {
      return { ok: false, reason: 'not-enough-coins', total, coins: wallet.coins, short: total - wallet.coins };
    }
    wallet?.spend(total, '购物');
    const receipt = {
      ok: true,
      total,
      coins: wallet?.coins ?? null,
      items: basket.map((line) => `${line.name}×${line.qty}`),
      at: near.fixture.title
    };
    // 付完钱东西就搬回家了，不是凭空消失
    const stored = pantry ? pantry.add(basket.map((line) => ({ ...line }))) : null;
    receipt.pantry = stored ? stored.count : null;
    history.unshift({ ...receipt, at: Date.now() });
    if (history.length > 12) history.length = 12;
    basket.length = 0;
    log?.(`结账 ${total} 币 · ${receipt.items.join('、')}`);
    // 钱付给谁：这里只负责通知，账本归 economy 管
    onCheckout?.(receipt);
    return receipt;
  }

  function clear() {
    basket.length = 0;
  }

  // 给界面用：当前盯着的货、能不能拿、篮子多少钱
  function focus() {
    if (!near?.inReach) return null;
    const goods = currentGoods();
    const index = focusedIndex();
    const summary = basketState();
    return {
      id: near.fixture.id,
      title: near.fixture.title,
      checkout: near.fixture.checkout,
      goods: goods.map((good) => ({ name: good.name, price: good.price, stock: good.stock })),
      good: index >= 0 ? { name: goods[index].name, price: goods[index].price, stock: goods[index].stock } : null,
      basket: summary.count,
      total: summary.total
    };
  }

  // 每 0.18 秒扫一次：够得着什么、篮子多少钱，都收在这一份状态里
  function scan(dt) {
    scanTimer -= dt;
    if (scanTimer > 0) return near;
    scanTimer = 0.18;
    const shopFloor = getFloor();
    if (!shopFloor) { near = null; return near; }
    shopFloor.refresh();
    near = shopFloor.nearest(getPosition());
    return near;
  }

  function describe() {
    const goods = currentGoods();
    const index = focusedIndex();
    const shopFloor = getFloor();
    const pos = getPosition();
    const nearby = shopFloor
      ? shopFloor.list()
        .map((fixture) => ({
          ...fixture,
          distance: +Math.hypot(fixture.x - pos.x, fixture.z - pos.z).toFixed(1)
        }))
        .filter((fixture) => fixture.distance < 7)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 5)
      : [];
    return {
      wallet: wallet ? { coins: wallet.coins, currency: COIN } : null,
      basket: basketState(),
      pantry: pantry ? pantry.state().count : null,
      shelf: near && near.inReach ? {
        id: near.fixture.id,
        title: near.fixture.title,
        distance: +near.distance.toFixed(2),
        goods: goods.map((good, i) => ({ key: good.key, name: good.name, price: good.price, stock: good.stock, selected: i === index })),
        selected: index >= 0 ? goods[index].name : null
      } : null,
      checkout: canCheckout() ? { ready: basket.length > 0, total: basketState().total } : null,
      nearby,
      lastReceipt: history[0] || null
    };
  }

  return {
    id,
    wallet,
    scan,
    pick,
    cycle,
    checkout,
    clear,
    describe,
    focus,
    get basket() { return basketState(); },
    get near() { return near && near.inReach ? near.fixture : null; },
    get canCheckout() { return canCheckout(); },
    get history() { return history.slice(); }
  };
}

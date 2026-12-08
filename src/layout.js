const STORAGE_KEY = 'my-world-layout-v16';

// 房间内的家具按「建筑 id:楼层」分别存档：home 是我家一层客厅，home:1 是二层卧室。
// 这样两个主角的房子各有各的布置，换房子不会串味。
export function roomScope(buildingId, floor = 0) {
  if (!buildingId) return 'room';
  return floor > 0 ? `${buildingId}:${floor}` : buildingId;
}

const seed = (items) => ({
  items: items.map(([type, x, z, rot = 0, scale = 1], i) => ({
    id: `d${i + 1}`, type, x, z, rot, scale
  }))
});

export const DEFAULT_LAYOUT = {
  rooms: {
    // 我家一层：沙发对着电视，靠窗是书架，右边是餐桌
    home: seed([
      ['rug-large', 0, -3.0],
      ['sofa-3', 0, -1.6, Math.PI],
      ['coffee-table', 0, -4.4],
      ['tv-unit', 0, -7.8, 0],
      // 工作台：狐狸靠这个吃饭。放左侧角落，离楼梯远一点，镜头不会被踏步挡
      ['desk-monitor', -9.2, -7.2],
      ['bookshelf', -11.0, -2.0, Math.PI / 2],
      ['floor-lamp', -4.8, -5.6],
      ['plant-large', -10.6, 6.2],
      ['dining-table', 8.0, 3.4],
      ['dining-chair', 8.0, 2.2],
      ['dining-chair', 8.0, 4.6],
      ['dining-bench', 9.5, 3.4, Math.PI / 2],
      // 靠右墙这一排是厨房：灶台 + 冰箱。人要吃饭，柜子里的东西得有地方拿出来
      ['stove-counter', 11.2, -0.6, -Math.PI / 2],
      ['fridge', 11.2, 6.4, -Math.PI / 2],
      ['shoe-cabinet', 3.6, 7.6],
      ['armchair', -3.4, -1.4, 0.5],
      ['side-table', -2.0, 0.7],
      ['plant-small', 4.8, 5.4],
      ['mirror-floor', -8.6, 5.2, 0.3]
    ]),
    // 我家二层：双人床 + 衣柜 + 梳妆台（房间 19×15，楼梯洞在右上角）
    'home:1': seed([
      ['rug-large', 0, -0.9],
      ['bed-double', 0, -2.4],
      ['nightstand', -2.15, -3.7],
      ['nightstand', 2.15, -3.7],
      ['wardrobe', -8.8, -1.6, Math.PI / 2],
      ['dresser', 8.4, 2.4, -Math.PI / 2],
      ['bed-bench', 0, 0.9],
      ['armchair', -5.4, 1.8, 0.9],
      ['floor-lamp', -6.6, -1.0],
      ['open-rack', 3.0, -6.9],
      ['mirror-floor', 4.6, 5.2],
      ['plant-large', -8.0, 5.8],
      ['plant-small', -3.2, 4.4]
    ]),
    // rora 家一层：小一号的客厅，多一把扶手椅
    rora: seed([
      ['rug-small', 0, -2.4],
      ['sofa-2', -1.2, -1.2, Math.PI],
      ['armchair', 2.4, -1.0, Math.PI],
      ['coffee-table', 0.2, -3.8],
      ['tv-unit', 0, -7.4],
      ['bookshelf', -10.6, -3.0, Math.PI / 2],
      ['floor-lamp', 3.2, -4.6],
      ['plant-large', -10.2, 5.8],
      ['dining-table', 7.6, 3.6],
      ['dining-chair', 7.6, 2.4],
      ['dining-chair', 7.6, 4.8]
    ]),
    // rora 家二层：四柱床
    'rora:1': seed([
      ['rug-large', 0, -0.9],
      ['bed-canopy', 0, -2.4],
      ['nightstand', -2.35, -3.8],
      ['nightstand', 2.35, -3.8],
      ['wardrobe', -8.6, -1.6, Math.PI / 2],
      ['dresser', 8.2, 2.2, -Math.PI / 2],
      ['bed-bench', 0, 1.0],
      ['armchair', 6.4, -1.6, -0.8],
      ['chest', 8.4, 4.4, Math.PI / 2],
      ['floor-lamp', -6.6, 2.2],
      ['plant-small', -4.6, 3.4]
    ]),
    // 支路三栋：街角小屋是住家，洗衣店和面包房是铺面
    'side-a': seed([
      ['rug-large', 0, -2.2],
      ['sofa-3', 0, -0.6, Math.PI],
      ['coffee-table', 0, -3.6],
      ['tv-unit', 0, -7.0],
      ['plant-large', -9.6, 4.8],
      ['floor-lamp', 3.4, -4.6],
      ['dining-table', 7.6, 3.2],
      ['dining-chair', 7.6, 2.0],
      ['dining-chair', 7.6, 4.4],
      ['shoe-cabinet', 4.2, 7.2]
    ]),
    // 洗衣店：靠墙一排滚筒机，中间洗衣液货架，靠门取衣架和收银台
    'side-b': seed([
      ['washer', -12.2, -8.9],
      ['washer', -11.3, -8.9],
      ['washer', -10.4, -8.9],
      ['washer', -9.5, -8.9],
      ['washer', -8.6, -8.9],
      ['washer', -7.7, -8.9],
      ['laundry-shelf', -2.0, -9.9, 0],
      ['laundry-rack', 4.8, -7.6, 0],
      ['shop-counter', 9.4, -8.9, 0],
      ['basket-stack', 12.0, -6.4],
      ['mall-bench', 0.4, 1.6, Math.PI],
      ['mall-bench', 4.0, 1.6, Math.PI],
      ['dining-table', -8.6, 3.2],
      ['dining-chair', -8.6, 1.9],
      ['dining-chair', -8.6, 4.5],
      ['plant-large', -12.8, 7.2],
      ['plant-small', 12.0, 6.2],
      ['park-bin', 12.2, -3.0]
    ]),
    // 面包房：靠墙烤炉和展示柜，中间操作台，窗边两张桌子
    'side-c': seed([
      ['shop-counter', 1.6, -6.0, 0],
      ['bakery-oven', 8.6, -9.1],
      ['stove-counter', -13.4, -6.2, Math.PI / 2],
      ['fridge', -13.4, -3.2, Math.PI / 2],
      ['bakery-case', -13.0, 0.6, Math.PI / 2],
      ['bakery-case', -3.8, -8.8, 0],
      ['bakery-case', 1.0, -8.8, 0],
      ['bakery-case', 13.0, -6.0, -Math.PI / 2],
      ['kitchen-island', -6.4, -1.2],
      ['dining-table', 6.6, 0.8],
      ['dining-chair', 6.6, -0.4],
      ['dining-chair', 6.6, 2.0],
      ['dining-bench', 8.4, 0.8, Math.PI / 2],
      ['dining-table', -4.6, 3.6],
      ['dining-chair', -4.6, 2.3],
      ['dining-chair', -4.6, 4.9],
      ['mall-bench', 0, 5.8, Math.PI],
      ['plant-large', 13.2, 8.4],
      ['plant-small', -9.2, 5.0]
    ]),
    // 邻居家：和「我家」刻意用两套风格——壁炉 + 书墙 + 单人扶手椅，地毯偏小
    home2: seed([
      ['rug-large', 0, -2.6],
      ['fireplace', 0, -8.4],
      ['sofa-2', -3.6, -1.2, Math.PI],
      ['armchair', 3.2, -1.0, Math.PI * 0.85],
      ['coffee-table', 0, -4.2],
      ['bookshelf', -11.5, -3.2, Math.PI / 2],
      ['bookshelf', -11.5, -0.6, Math.PI / 2],
      ['bookshelf', -11.5, 2.0, Math.PI / 2],
      ['floor-lamp', 3.8, -5.0],
      ['dining-table', 8.2, 3.4],
      ['dining-chair', 8.2, 2.2],
      ['dining-chair', 8.2, 4.6],
      ['plant-large', -10.6, 6.4],
      ['box-stack', -8.6, 7.0],
      ['painting', 0, -8.5, 0],
      ['shoe-cabinet', 3.6, 7.6]
    ]),
    // 邮局：一条服务柜台 + 西墙的投递格 + 堆在角落的包裹
    post: seed([
      ['shop-counter', -3.4, -4.6, 0],
      ['shop-counter', -0.7, -4.6, 0],
      ['wall-shelf', -11.5, -5.6, Math.PI / 2],
      ['wall-shelf', -11.5, -3.0, Math.PI / 2],
      ['wall-shelf', -11.5, -0.4, Math.PI / 2],
      ['display-case', 8.4, -6.6, 0],
      ['desk-small', 9.8, 3.6, -Math.PI / 2],
      ['office-chair', 7.8, 3.6, -Math.PI / 2],
      ['box-stack', 5.2, 0.8],
      ['box-stack', 6.8, 1.9],
      ['box-stack', 8.2, 0.2],
      ['mall-bench', 0.6, 4.2, Math.PI],
      ['mall-bench', 4.2, 4.2, Math.PI],
      ['floor-lamp', -6.4, -7.4],
      ['painting', 0, -8.5, 0],
      ['wall-shelf', -11.5, 2.2, Math.PI / 2],
      ['display-case', 1.0, 1.4, Math.PI],
      ['plant-small', -4.2, 6.6],
      ['plant-large', -10.8, 6.6]
    ]),
    // 超市：四排长的中岛货架 + 收银线 + 两侧冷藏柜 + 门口的蔬果摊和购物车
    market: seed([
      ['shop-counter', -9.8, 7.8, Math.PI],
      ['shop-counter', -6.6, 7.8, Math.PI],
      ['shop-counter', -3.4, 7.8, Math.PI],
      ['fridge-case', -14.3, -3.4, Math.PI / 2],
      ['fridge-case', -14.3, 0.2, Math.PI / 2],
      ['fridge-case', 14.3, -5.6, -Math.PI / 2],
      ['fridge-case', 14.3, -2.0, -Math.PI / 2],
      ['market-shelf', -6.8, -6.6],
      ['market-shelf', -6.8, -3.1],
      ['market-shelf', -6.8, 0.4],
      ['market-shelf', 1.2, -6.6],
      ['market-shelf', 1.2, -3.1],
      ['market-shelf', 1.2, 0.4],
      ['market-shelf', 8.4, -6.6],
      ['market-shelf', 8.4, -3.1],
      ['market-shelf', 8.4, 0.4],
      ['produce-stand', 9.4, -9.6],
      ['produce-stand', 12.0, -9.6],
      ['basket-stack', 2.2, 9.2],
      ['promo-pallet', -10.6, 3.2],
      ['shopping-cart', 4.8, 9.4, 0.3],
      ['shopping-cart', 6.6, 9.6, -0.2]
    ]),
    // 书店：整面书墙 + 中岛书架 + 靠窗阅读角
    book: seed([
      ['bookshelf', -9.0, -10.6, 0],
      ['bookshelf', -7.5, -10.6, 0],
      ['bookshelf', -6.0, -10.6, 0],
      ['bookshelf', -4.5, -10.6, 0],
      ['bookshelf', -3.0, -10.6, 0],
      ['bookshelf', -1.5, -10.6, 0],
      ['bookshelf', 0.0, -10.6, 0],
      ['bookshelf', 1.5, -10.6, 0],
      ['bookshelf', 3.0, -10.6, 0],
      ['bookshelf', -14.6, -6.4, Math.PI / 2],
      ['bookshelf', -14.6, -4.9, Math.PI / 2],
      ['bookshelf', -14.6, -3.4, Math.PI / 2],
      ['bookshelf', -8.4, 2.2, 0],
      ['bookshelf', -6.9, 2.2, 0],
      ['bookshelf', -5.4, 2.2, 0],
      ['bookshelf', -3.9, 2.2, 0],
      ['bookshelf', -2.4, 2.2, 0],
      ['bookshelf', -14.6, 0.6, Math.PI / 2],
      ['mall-bench', 0.6, -2.0, Math.PI],
      ['shop-counter', 9.8, 8.4, Math.PI],
      ['armchair', 7.0, -1.2, -0.5],
      ['armchair', 9.4, 0.8, -1.3],
      ['side-table', 8.2, -0.2],
      ['rug-small', 8.2, -0.4],
      ['floor-lamp', 11.4, -2.8],
      ['plant-large', -13.4, 7.4]
    ]),
    // 咖啡馆：一整排吧台 + 后场中岛 + 三组桌椅
    cafe: seed([
      ['shop-counter', -6.0, -8.4, 0],
      ['shop-counter', -3.3, -8.4, 0],
      ['shop-counter', -0.6, -8.4, 0],
      ['fridge', -14.4, -6.2, Math.PI / 2],
      ['kitchen-island', -9.0, -3.8],
      ['wall-shelf', -14.6, -0.8, Math.PI / 2],
      ['dining-table', -5.4, 2.6],
      ['dining-chair', -5.4, 1.4],
      ['dining-chair', -5.4, 3.8],
      ['dining-table', 1.6, 2.6],
      ['dining-chair', 1.6, 1.4],
      ['dining-chair', 1.6, 3.8],
      ['dining-table', 8.6, 2.6],
      ['dining-chair', 8.6, 1.4],
      ['dining-chair', 8.6, 3.8],
      ['plant-large', -13.2, 7.2],
      ['floor-lamp', 12.6, 6.4]
    ]),
    // 商场：北侧一排专柜（服装 / 化妆 / 家居），中部中庭，南侧休息区
    mall: seed([
      ['mall-directory', 0, 6.4, Math.PI],
      ['clothing-rack', -12.6, -9.0, 0],
      ['clothing-rack', -10.2, -9.0, 0],
      ['clothing-rack', -7.8, -9.0, 0],
      ['clothing-rack', -5.4, -9.0, 0],
      ['mannequin', -12.2, -11.0],
      ['mannequin', -10.4, -11.0],
      ['cosmetic-counter', -0.6, -9.6, 0],
      ['cosmetic-counter', 2.4, -9.6, 0],
      ['display-case', 5.8, -9.6, 0],
      ['display-case', 8.4, -9.6, 0],
      ['display-case', 11.0, -9.6, 0],
      ['clothing-rack', 14.4, -5.0, -Math.PI / 2],
      ['clothing-rack', 14.4, -2.4, -Math.PI / 2],
      ['fitting-room', 15.8, 0.6, -Math.PI / 2],
      ['mall-planter', -13.4, -1.0],
      ['mall-planter', 13.4, 3.0],
      ['mall-bench', -8.4, 2.2, Math.PI / 2],
      ['mall-bench', 8.4, 2.2, -Math.PI / 2],
      ['mall-bench', 0, 9.4, Math.PI],
      ['clothing-rack', 10.6, 8.0, Math.PI],
      ['plant-large', -15.6, 7.0],
      ['plant-large', 15.6, 7.0],
      ['clothing-rack', -12.6, -4.2, 0],
      ['clothing-rack', -10.2, -4.2, 0],
      ['mannequin', -7.9, -4.2],
      ['display-case', -5.2, -4.2, 0],
      ['display-case', -2.6, -4.2, 0],
      ['mall-planter', -12.0, 1.4],
      ['mall-planter', 12.0, -6.0],
      ['mall-bench', -14.0, 6.0, Math.PI / 2],
      ['cosmetic-counter', 3.0, 4.4, 0]
    ]),
    // 公园牌坊后面：一个围起来的园子（喷泉 + 花坛 + 凉亭 + 秋千）
    park: seed([
      ['fountain-small', 0, -1.2],
      ['gazebo', 0, -7.8],
      ['flower-bed', -8.8, -6.0],
      ['flower-bed', 8.8, -6.0],
      ['flower-bed', -9.4, 0.4],
      ['flower-bed', 9.4, 0.4],
      ['park-bench', -7.6, 2.6, Math.PI / 2],
      ['park-bench', 7.6, 2.6, -Math.PI / 2],
      ['park-lamp', -11.8, -8.6],
      ['park-lamp', 11.8, -8.6],
      ['picnic-table', -7.4, 6.8],
      ['swing-double', 7.6, 7.0],
      ['park-bin', -11.9, 4.4],
      // 草丛里那枚蛋：靠近按 E 会有反应
      ['mystery-egg', 2.9, 3.4],
      ['plant-large', -11.6, 8.6],
      ['plant-large', 11.6, 8.6]
    ]),
    // 影厅：巨幕 + 两排四座 + 情侣座 + 小卖部 + 两幅海报
    cinema: seed([
      ['cinema-screen', 0, -8.6],
      // 座椅一律转 180°：靠背朝后，人坐下是面朝北边那块巨幕的
      ['cinema-row', 0, -3.4, Math.PI],
      ['cinema-row', 0, -1.2, Math.PI],
      ['cinema-loveseat', 0, 1.4, Math.PI],
      ['cinema-row-2', -3.4, 1.4, Math.PI],
      ['cinema-row-2', 3.4, 1.4, Math.PI],
      ['concession-counter', 10.0, 6.4, -Math.PI / 2],
      ['popcorn-machine', 5.6, 6.2, -Math.PI / 2],
      ['poster-frame', -12.2, 1.6, Math.PI / 2],
      ['poster-frame', -12.2, 5.4, Math.PI / 2],
      ['standee', 3.6, 7.6, Math.PI],
      ['aisle-light', -4.6, -2.3],
      ['aisle-light', 4.6, -2.3],
      ['aisle-light', -4.6, 1.4],
      ['aisle-light', 4.6, 1.4],
      ['aisle-light', -4.6, 5.0],
      ['aisle-light', 4.6, 5.0]
    ])
  },
  street: {
    // 小镇小品被拖动过的位置（凉架、候车亭、邮筒……），默认空 = 用 town.js 里的初始位置
    decor: [],
    // 布局原则：等距镜头只看得到 +X（东）和 +Z（南）两个面，
    // 所以所有建筑正面一律朝南（doorSide: 'south'）排在街道北侧，
    // 街道南侧做成开阔的滨街广场 + 公园，这样从街上望过去永远看到的是门脸，
    // 不会出现"街对面一排后脑勺"。
    buildings: [
      { id: 'home2', name: '邻居家', type: 'house', x: -46, z: -9.8, w: 7, d: 6.5, h: 4.0, wall: 0xdde3e8, trim: 0x6b7f96, roof: 0x4b5a6b, accent: 0x8fa8bf, doorSide: 'south', target: 'room', solid: true, floors: 1, chimney: true },
      { id: 'post', name: '邮局', type: 'house', x: -37, z: -10.2, w: 7, d: 6.5, h: 4.3, wall: 0xe8dcc6, trim: 0x9c5a4a, roof: 0x8a5343, accent: 0x7d9c6a, doorSide: 'south', target: 'room', solid: true, floors: 1, chimney: true },
      { id: 'home', name: '我家', type: 'house', x: -26.5, z: -12.6, w: 8.4, d: 7.2, h: 7.2, wall: 0xf2d8c4, trim: 0xb85c4a, roof: 0x9e4f42, accent: 0x6fa8c7, doorSide: 'south', target: 'room', solid: true, floors: 2, chimney: true },
      { id: 'market', name: '超市', type: 'shop', x: -14, z: -10.4, w: 11, d: 7.5, h: 4.6, wall: 0xe4f0e8, trim: 0x3f8f78, roof: 0x2f705f, accent: 0xf2c14e, doorSide: 'south', target: 'room', solid: true, floors: 1, chimney: false },
      { id: 'book', name: '书店', type: 'shop', x: -1.5, z: -10.4, w: 7.5, d: 6.5, h: 4.0, wall: 0xe9e1d0, trim: 0x4d6047, roof: 0x3d4c39, accent: 0x9fae86, doorSide: 'south', target: 'room', solid: true, floors: 1, chimney: false },
      { id: 'rora', name: 'rora家', type: 'house', x: 9.5, z: -12.8, w: 8.4, d: 7.2, h: 7.4, wall: 0xf7e6b8, trim: 0xc08b3e, roof: 0xa86f32, accent: 0x8fb96c, doorSide: 'south', target: 'room', solid: true, floors: 2, chimney: true },
      { id: 'cafe', name: '咖啡馆', type: 'shop', x: 20.5, z: -10.6, w: 8, d: 7, h: 4.2, wall: 0xf3e2cf, trim: 0x8a5a3c, roof: 0x5f3d2c, accent: 0xc46a52, doorSide: 'south', target: 'room', solid: true, floors: 1, chimney: false },
      { id: 'cinema', name: '星光影院', type: 'cinema', x: 35, z: -14.6, w: 13, d: 10, h: 7.4, wall: 0x565061, trim: 0x8f2f3c, roof: 0x2c2733, accent: 0xe0b25f, doorSide: 'south', target: 'room', solid: true, floors: 1, chimney: false },
      { id: 'mall', name: '商场', type: 'mall', x: 51, z: -11.6, w: 13, d: 8, h: 6.4, wall: 0xd7dade, trim: 0x4a6fa5, roof: 0x365680, accent: 0xffd166, doorSide: 'south', target: 'room', solid: true, floors: 2, chimney: false },
      // 支路（南北向）西侧的三栋：整栋绕 Y 轴转 90°，门脸就朝正东，
      // 正好对着支路，也正好是等距镜头看得见的那一面
      { id: 'side-a', name: '街角小屋', type: 'house', x: -27, z: 16, w: 7, d: 6.5, h: 4.2, wall: 0xe7e2d4, trim: 0x6f7f6a, roof: 0x59645a, accent: 0xc98f5a, doorSide: 'south', rot: Math.PI / 2, target: 'room', solid: true, floors: 1, chimney: true },
      { id: 'side-b', name: '洗衣店', type: 'shop', x: -27, z: 26, w: 7.4, d: 6.8, h: 4.4, wall: 0xdce8f0, trim: 0x4a7fa0, roof: 0x35617d, accent: 0xf0d08a, doorSide: 'south', rot: Math.PI / 2, target: 'room', solid: true, floors: 1, chimney: false },
      { id: 'side-c', name: '面包房', type: 'shop', x: -27, z: 36, w: 7, d: 6.5, h: 4.0, wall: 0xf6e6cf, trim: 0xa8663f, roof: 0x8c4f31, accent: 0xe8b464, doorSide: 'south', rot: Math.PI / 2, target: 'room', solid: true, floors: 1, chimney: true },
      // 公园牌坊：立在广场进公园的口子上，正面朝向镜头
      { id: 'park', name: '公园入口', type: 'gate', x: -4, z: 12, w: 6, d: 3, h: 3.8, wall: 0x9fd18a, trim: 0x4f8c3f, roof: 0x3f7434, accent: 0xf2c14e, doorSide: 'south', target: 'room', solid: false, floors: 1, chimney: false }
    ],
    props: [
      /* ---- 建筑背后的树线：给屋顶后面垫一层绿 ---- */
      { id: 'tree-b1', name: '大树', type: 'tree', x: -52, z: -24, scale: 1.35, variant: 0 },
      { id: 'tree-b2', name: '樱花树', type: 'tree', x: -43, z: -26, scale: 1.2, variant: 1 },
      { id: 'tree-b3', name: '大树', type: 'tree', x: -34, z: -23, scale: 1.3, variant: 0 },
      { id: 'tree-b4', name: '大树', type: 'tree', x: -25, z: -27, scale: 1.25, variant: 0 },
      { id: 'tree-b5', name: '樱花树', type: 'tree', x: -16, z: -24, scale: 1.3, variant: 1 },
      { id: 'tree-b6', name: '大树', type: 'tree', x: -7, z: -26, scale: 1.2, variant: 0 },
      { id: 'tree-b7', name: '大树', type: 'tree', x: 2, z: -23, scale: 1.3, variant: 0 },
      { id: 'tree-b8', name: '大树', type: 'tree', x: 11, z: -27, scale: 1.25, variant: 0 },
      { id: 'tree-b9', name: '樱花树', type: 'tree', x: 20, z: -24, scale: 1.2, variant: 1 },
      { id: 'tree-b10', name: '大树', type: 'tree', x: 29, z: -28, scale: 1.3, variant: 0 },
      { id: 'tree-b11', name: '大树', type: 'tree', x: 38, z: -25, scale: 1.35, variant: 0 },
      { id: 'tree-b12', name: '樱花树', type: 'tree', x: 47, z: -27, scale: 1.2, variant: 1 },
      { id: 'tree-b13', name: '大树', type: 'tree', x: 56, z: -23, scale: 1.3, variant: 0 },

      /* ---- 两户人家的前院 ---- */
      { id: 'tree-y1', name: '大树', type: 'tree', x: -29.8, z: -7.8, scale: 1.0, variant: 0 },
      { id: 'tree-y2', name: '樱花树', type: 'tree', x: -23.2, z: -8.0, scale: 1.05, variant: 1 },
      { id: 'tree-y3', name: '樱花树', type: 'tree', x: 6.2, z: -8.0, scale: 1.0, variant: 1 },
      { id: 'tree-y4', name: '大树', type: 'tree', x: 12.6, z: -7.8, scale: 1.05, variant: 0 },
      { id: 'fence-1', name: '我家栅栏', type: 'fence', x: -29.6, z: -6.75, rot: 0, length: 2.4 },
      { id: 'fence-2', name: '我家栅栏', type: 'fence', x: -23.4, z: -6.75, rot: 0, length: 2.4 },
      { id: 'fence-3', name: 'rora家栅栏', type: 'fence', x: 6.3, z: -6.95, rot: 0, length: 2.4 },
      { id: 'fence-4', name: 'rora家栅栏', type: 'fence', x: 12.7, z: -6.95, rot: 0, length: 2.4 },

      /* ---- 北侧人行道：路灯、花箱、杂物 ---- */
      { id: 'lamp-n1', name: '路灯', type: 'lamp', x: -46, z: -4.95, rot: 0 },
      { id: 'lamp-n2', name: '路灯', type: 'lamp', x: -32, z: -4.95, rot: 0 },
      { id: 'lamp-n3', name: '路灯', type: 'lamp', x: -18, z: -4.95, rot: 0 },
      { id: 'lamp-n4', name: '路灯', type: 'lamp', x: -4, z: -4.95, rot: 0 },
      { id: 'lamp-n5', name: '路灯', type: 'lamp', x: 10, z: -4.95, rot: 0 },
      { id: 'lamp-n6', name: '路灯', type: 'lamp', x: 24, z: -4.95, rot: 0 },
      { id: 'lamp-n7', name: '路灯', type: 'lamp', x: 38, z: -4.95, rot: 0 },
      { id: 'lamp-n8', name: '路灯', type: 'lamp', x: 52, z: -4.95, rot: 0 },
      { id: 'planter-1', name: '花箱', type: 'planter', x: -41.5, z: -4.9, rot: 0 },
      { id: 'planter-2', name: '花箱', type: 'planter', x: -31.7, z: -4.9, rot: 0 },
      { id: 'planter-3', name: '花箱', type: 'planter', x: -20.2, z: -4.9, rot: 0 },
      { id: 'planter-4', name: '花箱', type: 'planter', x: -7.8, z: -4.9, rot: 0 },
      { id: 'planter-5', name: '花箱', type: 'planter', x: 3.8, z: -4.9, rot: 0 },
      { id: 'planter-6', name: '花箱', type: 'planter', x: 14.5, z: -4.9, rot: 0 },
      { id: 'planter-7', name: '花箱', type: 'planter', x: 26.5, z: -4.9, rot: 0 },
      { id: 'planter-8', name: '花箱', type: 'planter', x: 43, z: -4.9, rot: 0 },
      { id: 'bin-1', name: '垃圾桶', type: 'bin', x: -9.2, z: -4.9, rot: 0 },
      { id: 'hydrant-1', name: '消防栓', type: 'hydrant', x: -44, z: -4.6, rot: 0 },
      { id: 'hydrant-2', name: '消防栓', type: 'hydrant', x: 28, z: -4.6, rot: 0 },
      { id: 'sign-1', name: '路牌', type: 'sign', x: 40, z: -4.8, rot: Math.PI },
      { id: 'bike-1', name: '自行车', type: 'bike', x: -12, z: -4.6, rot: 0 },
      { id: 'pole-1', name: '电线杆', type: 'pole', x: -40, z: 4.55, rot: 0 },
      { id: 'pole-2', name: '电线杆', type: 'pole', x: -4, z: 4.55, rot: 0 },
      { id: 'pole-3', name: '电线杆', type: 'pole', x: 32, z: 4.55, rot: 0 },
      { id: 'pole-4', name: '电线杆', type: 'pole', x: 56, z: 4.55, rot: 0 },

      /* ---- 南侧滨街广场：长椅一律面朝店铺 ---- */
      { id: 'bench-p1', name: '长椅', type: 'bench', x: -30, z: 7.6, rot: Math.PI },
      // 支路从 x=-14 岔出去，这条长椅原来正好压在斑马线上，往西挪到路口外侧
      { id: 'bench-p2', name: '长椅', type: 'bench', x: -22, z: 7.6, rot: Math.PI },
      { id: 'bench-p3', name: '长椅', type: 'bench', x: 2, z: 7.6, rot: Math.PI },
      { id: 'bench-p4', name: '长椅', type: 'bench', x: 16, z: 7.6, rot: Math.PI },
      { id: 'bench-p5', name: '长椅', type: 'bench', x: 30, z: 7.6, rot: Math.PI },
      { id: 'bench-p6', name: '长椅', type: 'bench', x: 46, z: 7.6, rot: Math.PI },
      { id: 'lamp-p1', name: '园灯', type: 'lamp', x: -40, z: 7.9, rot: Math.PI },
      { id: 'lamp-p2', name: '园灯', type: 'lamp', x: -24, z: 7.9, rot: Math.PI },
      { id: 'lamp-p3', name: '园灯', type: 'lamp', x: -8, z: 7.9, rot: Math.PI },
      { id: 'lamp-p4', name: '园灯', type: 'lamp', x: 8, z: 7.9, rot: Math.PI },
      { id: 'lamp-p5', name: '园灯', type: 'lamp', x: 24, z: 7.9, rot: Math.PI },
      { id: 'lamp-p6', name: '园灯', type: 'lamp', x: 40, z: 7.9, rot: Math.PI },
      { id: 'planter-9', name: '花箱', type: 'planter', x: -34, z: 10.2, rot: 0 },
      { id: 'planter-10', name: '花箱', type: 'planter', x: 0, z: 10.2, rot: 0 },
      { id: 'planter-11', name: '花箱', type: 'planter', x: 34, z: 10.2, rot: 0 },
      { id: 'bin-2', name: '垃圾桶', type: 'bin', x: 16.5, z: 7.5, rot: 0 },
      { id: 'bin-3', name: '垃圾桶', type: 'bin', x: 44, z: 7.5, rot: 0 },
      { id: 'sign-2', name: '路牌', type: 'sign', x: -5.6, z: 4.8, rot: 0 },
      { id: 'bike-2', name: '自行车', type: 'bike', x: 24, z: 7.4, rot: 0.2 },
      { id: 'tree-p1', name: '大树', type: 'tree', x: -36, z: 9.0, scale: 1.1, variant: 0 },
      { id: 'tree-p2', name: '樱花树', type: 'tree', x: -22, z: 8.9, scale: 1.05, variant: 1 },
      { id: 'tree-p3', name: '大树', type: 'tree', x: -6, z: 9.1, scale: 1.15, variant: 0 },
      { id: 'tree-p4', name: '大树', type: 'tree', x: 10, z: 9.0, scale: 1.1, variant: 0 },
      { id: 'tree-p5', name: '樱花树', type: 'tree', x: 26, z: 8.9, scale: 1.05, variant: 1 },
      { id: 'tree-p6', name: '大树', type: 'tree', x: 42, z: 9.1, scale: 1.1, variant: 0 },
      { id: 'car-1', name: '蓝色小车', type: 'car', x: -30, z: 2.3, rot: 0, color: 0x5b8fd6 },
      { id: 'car-2', name: '奶油小车', type: 'car', x: 4, z: -1.9, rot: Math.PI, color: 0xe8c48c },
      { id: 'car-3', name: '红色小车', type: 'car', x: 38, z: 2.3, rot: 0, color: 0xc96b63 },

      /* ---- 公园 ---- */
      { id: 'bench-4', name: '长椅', type: 'bench', x: 8.2, z: 18.5, rot: Math.PI / 2 },
      { id: 'bench-5', name: '长椅', type: 'bench', x: 16.8, z: 18.5, rot: -Math.PI / 2 },
      { id: 'bench-6', name: '长椅', type: 'bench', x: 12.5, z: 22.7, rot: Math.PI },
      { id: 'lamp-5', name: '园灯', type: 'lamp', x: 7.6, z: 14.2, rot: 0 },
      { id: 'lamp-6', name: '园灯', type: 'lamp', x: 17.6, z: 14.2, rot: 0 },
      { id: 'tree-k1', name: '大树', type: 'tree', x: 6.6, z: 15.2, scale: 1.1, variant: 0 },
      { id: 'tree-k2', name: '樱花树', type: 'tree', x: 19.4, z: 15.4, scale: 1.0, variant: 1 },
      { id: 'tree-k3', name: '大树', type: 'tree', x: 7.1, z: 23.4, scale: 1.2, variant: 0 },
      { id: 'tree-k4', name: '大树', type: 'tree', x: 18.9, z: 22.4, scale: 1.15, variant: 0 },
      { id: 'tree-k5', name: '大树', type: 'tree', x: -6.0, z: 19.5, scale: 1.25, variant: 0 },
      { id: 'tree-k6', name: '樱花树', type: 'tree', x: 26, z: 17.5, scale: 1.15, variant: 1 },
      { id: 'tree-k7', name: '大树', type: 'tree', x: -2, z: 28, scale: 1.3, variant: 0 },
      { id: 'tree-k8', name: '大树', type: 'tree', x: 2, z: 29, scale: 1.25, variant: 0 },
      { id: 'tree-k9', name: '大树', type: 'tree', x: 30, z: 27, scale: 1.3, variant: 0 },
      { id: 'tree-k10', name: '大树', type: 'tree', x: -32, z: 15, scale: 1.2, variant: 0 },
      { id: 'tree-k11', name: '樱花树', type: 'tree', x: 34, z: 21, scale: 1.1, variant: 1 },
      { id: 'tree-k12', name: '大树', type: 'tree', x: -5.2, z: 35, scale: 1.35, variant: 0 },
      { id: 'tree-k13', name: '大树', type: 'tree', x: 16, z: 35, scale: 1.3, variant: 0 },
      { id: 'bush-1', name: '灌木', type: 'bush', x: -20.6, z: -6.2, scale: 1 },
      { id: 'bush-2', name: '灌木', type: 'bush', x: 44, z: -6.4, scale: 1.05 },
      { id: 'bush-3', name: '灌木', type: 'bush', x: -34, z: 10.4, scale: 1 },
      { id: 'bush-4', name: '灌木', type: 'bush', x: 20, z: 10.6, scale: 1.05 },
      { id: 'bush-5', name: '灌木', type: 'bush', x: 48, z: 10.2, scale: 1 },
      { id: 'bush-6', name: '灌木', type: 'bush', x: 0.5, z: 13.0, scale: 1.1 },
      { id: 'bush-7', name: '灌木', type: 'bush', x: 22, z: 12.4, scale: 0.95 },
      { id: 'bush-8', name: '灌木', type: 'bush', x: -28, z: 21, scale: 1.15 },
      { id: 'bush-9', name: '灌木', type: 'bush', x: 8, z: 26, scale: 1 },
      { id: 'flower-1', name: '花圃', type: 'flowerbed', x: -4.5, z: 12.2, rot: 0 },
      { id: 'flower-2', name: '花圃', type: 'flowerbed', x: 27, z: 13.5, rot: 0 },
      { id: 'flower-3', name: '花圃', type: 'flowerbed', x: -30, z: 12.5, rot: 0 },
      { id: 'rock-1', name: '景观石', type: 'rock', x: -33, z: 17.5, scale: 1.2 },
      { id: 'rock-2', name: '景观石', type: 'rock', x: 23, z: 12.8, scale: 1 },
      { id: 'rock-3', name: '景观石', type: 'rock', x: 5.6, z: 16.4, scale: 0.95 },
      { id: 'rock-4', name: '景观石', type: 'rock', x: 20.2, z: 15.4, scale: 0.85 },
      { id: 'rock-5', name: '景观石', type: 'rock', x: -33.5, z: 20, scale: 1.1 },
      { id: 'sunflower-1', name: '向日葵', type: 'sunflower', x: -19, z: 14.6, scale: 1 },
      { id: 'sunflower-2', name: '向日葵', type: 'sunflower', x: 9.2, z: 12, scale: 1.2 },
      { id: 'sunflower-3', name: '向日葵', type: 'sunflower', x: 17, z: 12, scale: 1.05 },
      { id: 'sunflower-4', name: '向日葵', type: 'sunflower', x: -27, z: 10.8, scale: 1.1 },
      { id: 'grass-1', name: '草丛', type: 'grass', x: -38, z: 11, scale: 1.05 },
      { id: 'grass-2', name: '草丛', type: 'grass', x: -7.4, z: 11.6, scale: 0.95 },
      { id: 'grass-3', name: '草丛', type: 'grass', x: 5, z: 10.6, scale: 1.1 },
      { id: 'grass-4', name: '草丛', type: 'grass', x: 21, z: 10.8, scale: 1 },
      { id: 'grass-5', name: '草丛', type: 'grass', x: 38, z: 11, scale: 0.95 },
      { id: 'grass-6', name: '草丛', type: 'grass', x: -18, z: 11.2, scale: 1.05 },
      { id: 'grass-7', name: '草丛', type: 'grass', x: 30, z: 13.4, scale: 1 },
      { id: 'grass-8', name: '草丛', type: 'grass', x: -21.8, z: 11.4, scale: 1.1 },
      { id: 'grass-9', name: '草丛', type: 'grass', x: 6.4, z: 20.8, scale: 1.1 },
      { id: 'grass-10', name: '草丛', type: 'grass', x: 19, z: 19.6, scale: 1.05 },
      { id: 'grass-11', name: '草丛', type: 'grass', x: -5.5, z: 24.5, scale: 1 },
      { id: 'grass-12', name: '草丛', type: 'grass', x: 24, z: 25, scale: 1.15 },
      { id: 'grass-13', name: '草丛', type: 'grass', x: -33.8, z: 30, scale: 1.05 },
      { id: 'grass-14', name: '草丛', type: 'grass', x: 12, z: 31, scale: 1 },
      { id: 'grass-15', name: '草丛', type: 'grass', x: -4, z: 26, scale: 1.1 },
      { id: 'grass-16', name: '草丛', type: 'grass', x: 36, z: 15, scale: 0.95 },
      // 沿街路缘的杂草（贴着人行道外侧，去掉"干净模型感"）
      { id: 'grass-17', name: '草丛', type: 'grass', x: -42.6, z: -6.5, scale: 0.9 },
      { id: 'grass-18', name: '草丛', type: 'grass', x: -35, z: -6.6, scale: 0.85 },
      { id: 'grass-19', name: '草丛', type: 'grass', x: 6.4, z: -6.6, scale: 0.9 },
      { id: 'grass-20', name: '草丛', type: 'grass', x: 25.6, z: -6.7, scale: 0.85 },
      { id: 'grass-21', name: '草丛', type: 'grass', x: 47.6, z: -6.6, scale: 0.9 },

      /* ---- 广场与草地的交界绿篱：挡住空旷，又不挡池塘的景 ---- */
      { id: 'bush-10', name: '灌木', type: 'bush', x: -48, z: 10.4, scale: 1.15 },
      { id: 'bush-11', name: '灌木', type: 'bush', x: -43, z: 10.4, scale: 1.1 },
      { id: 'bush-12', name: '灌木', type: 'bush', x: -38, z: 10.4, scale: 1.15 },
      { id: 'bush-13', name: '灌木', type: 'bush', x: -24, z: 10.4, scale: 1.1 },
      { id: 'bush-14', name: '灌木', type: 'bush', x: -22.5, z: 10.4, scale: 1.15 },
      { id: 'bush-15', name: '灌木', type: 'bush', x: -6.6, z: 10.4, scale: 1.1 },
      { id: 'bush-16', name: '灌木', type: 'bush', x: 30, z: 10.4, scale: 1.15 },
      { id: 'bush-17', name: '灌木', type: 'bush', x: 35, z: 10.4, scale: 1.1 },
      { id: 'bush-18', name: '灌木', type: 'bush', x: 40, z: 10.4, scale: 1.15 },
      { id: 'bush-19', name: '灌木', type: 'bush', x: 45, z: 10.4, scale: 1.1 },
      { id: 'bush-20', name: '灌木', type: 'bush', x: 50, z: 10.4, scale: 1.15 },
      { id: 'bush-21', name: '灌木', type: 'bush', x: 55, z: 10.4, scale: 1.1 },
      { id: 'bench-p7', name: '长椅', type: 'bench', x: -22, z: 7.6, rot: Math.PI },
      { id: 'bench-p8', name: '长椅', type: 'bench', x: 38, z: 7.6, rot: Math.PI },
      { id: 'planter-12', name: '花箱', type: 'planter', x: 12, z: 6.9, rot: 0 },
      { id: 'planter-13', name: '花箱', type: 'planter', x: -2, z: 6.9, rot: 0 },

      /* ---- 支路（南北向）：路灯、长椅、树、停着的车 ---- */
      { id: 'lamp-l1', name: '路灯', type: 'lamp', x: -19.2, z: 14.5, rot: -Math.PI / 2 },
      { id: 'lamp-l2', name: '路灯', type: 'lamp', x: -19.2, z: 30.5, rot: -Math.PI / 2 },
      { id: 'lamp-l3', name: '路灯', type: 'lamp', x: -8.8, z: 22.5, rot: Math.PI / 2 },
      { id: 'bench-l1', name: '长椅', type: 'bench', x: -19.5, z: 24, rot: Math.PI / 2 },
      { id: 'bench-l2', name: '长椅', type: 'bench', x: -8.6, z: 34, rot: -Math.PI / 2 },
      { id: 'tree-l1', name: '樱花树', type: 'tree', x: -20.6, z: 20.5, scale: 1.05, variant: 1 },
      { id: 'tree-l2', name: '大树', type: 'tree', x: -20.8, z: 42, scale: 1.15, variant: 0 },
      { id: 'tree-l3', name: '大树', type: 'tree', x: -7.2, z: 41, scale: 1.1, variant: 0 },
      { id: 'grass-l1', name: '草丛', type: 'grass', x: -20.4, z: 12.6, scale: 0.9 },
      { id: 'bin-l1', name: '垃圾桶', type: 'bin', x: -19.3, z: 19.2, rot: 0 },
      // 车长轴在 X，跑南北向的支路要转 90° 才顺着车道；车身贴着西侧路缘停
      { id: 'car-l1', name: '蓝色小车', type: 'car', x: -16.3, z: 19, rot: Math.PI / 2, color: 0x6f8f8a },

      /* ---- 支路南端收口：路不要直接断在草地上 ---- */
      { id: 'tree-end1', name: '大树', type: 'tree', x: -19.5, z: 47.5, scale: 1.2, variant: 0 },
      { id: 'tree-end2', name: '樱花树', type: 'tree', x: -14, z: 49, scale: 1.1, variant: 1 },
      { id: 'tree-end3', name: '大树', type: 'tree', x: -8.5, z: 47.5, scale: 1.15, variant: 0 },
      { id: 'bush-end1', name: '灌木', type: 'bush', x: -17.2, z: 46.4, scale: 1.05 },
      { id: 'bush-end2', name: '灌木', type: 'bush', x: -10.8, z: 46.4, scale: 1.05 },
      { id: 'grass-end1', name: '草丛', type: 'grass', x: -19.4, z: 44.6, scale: 1 },
      { id: 'grass-end2', name: '草丛', type: 'grass', x: -8.6, z: 44.2, scale: 0.95 },

      /* ---- 街道两头收口：别让路一直空到天边 ---- */
      { id: 'tree-e1', name: '大树', type: 'tree', x: 66, z: 8, scale: 1.4, variant: 0 },
      { id: 'tree-e2', name: '大树', type: 'tree', x: 62, z: -8, scale: 1.3, variant: 0 },
      { id: 'tree-e3', name: '樱花树', type: 'tree', x: 70, z: -2, scale: 1.25, variant: 1 },
      { id: 'tree-e4', name: '大树', type: 'tree', x: -58, z: 9, scale: 1.35, variant: 0 },
      { id: 'tree-e5', name: '大树', type: 'tree', x: -62, z: -3, scale: 1.3, variant: 0 },
      { id: 'tree-e6', name: '樱花树', type: 'tree', x: -55, z: -9, scale: 1.25, variant: 1 }
    ]
  }
};

const DIRECTIONS = {
  north: { x: 0, z: -1 },
  south: { x: 0, z: 1 },
  east: { x: 1, z: 0 },
  west: { x: -1, z: 0 }
};

// 门的位置在「建筑本地坐标」里算，再按 building.rot 转到世界坐标。
// 支路上的房子整栋转了 90°，门脸朝向跟着一起转，传送点才不会留在山墙上。
export function getDoorPosition(building) {
  const side = building.doorSide || 'south';
  const dir = DIRECTIONS[side] || DIRECTIONS.south;
  const lx = dir.x * (dir.x ? building.w / 2 + 0.9 : 0);
  const lz = dir.z * (dir.z ? building.d / 2 + 0.9 : 0);
  const rot = building.rot || 0;
  if (!rot) return { x: building.x + lx, z: building.z + lz };
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return { x: building.x + lx * cos + lz * sin, z: building.z - lx * sin + lz * cos };
}

export function getApproachSpawn(building) {
  const side = building.doorSide || 'south';
  const dir = DIRECTIONS[side] || DIRECTIONS.south;
  const door = getDoorPosition(building);
  const rot = building.rot || 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const dx = dir.x * 2.6;
  const dz = dir.z * 2.6;
  return { x: door.x + dx * cos + dz * sin, z: door.z - dx * sin + dz * cos };
}

export function loadLayout() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_LAYOUT);
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved?.street?.buildings)) return structuredClone(DEFAULT_LAYOUT);
    const layout = structuredClone(DEFAULT_LAYOUT);
    layout.street.buildings = saved.street.buildings;
    const savedProps = new Map((saved.street.props || []).map((prop) => [prop.id, prop]));
    layout.street.props = layout.street.props.map((prop) => (
      savedProps.has(prop.id) ? { ...prop, ...savedProps.get(prop.id) } : prop
    ));
    for (const [id, prop] of savedProps) {
      if (!layout.street.props.some((item) => item.id === id)) layout.street.props.push(prop);
    }
    if (Array.isArray(saved.street.decor)) {
      layout.street.decor = saved.street.decor.filter((item) => typeof item?.id === 'string');
    }
    if (Array.isArray(saved.street.items)) layout.street.items = saved.street.items;
    // 各房间的家具
    if (saved.rooms && typeof saved.rooms === 'object') {
      for (const [scope, value] of Object.entries(saved.rooms)) {
        if (Array.isArray(value?.items)) layout.rooms[scope] = { items: value.items };
      }
    }
    // 老版本只有一个 room 存档：把它当成我家一层，别让人白摆一遍
    if (Array.isArray(saved.room?.items) && saved.room.items.length && !layout.rooms.home?.items?.length) {
      layout.rooms.home = { items: saved.room.items };
    }
    return layout;
  } catch (error) {
    console.warn('布局读取失败，使用默认布局', error);
  }
  return structuredClone(DEFAULT_LAYOUT);
}

export function saveLayout(layout) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
}

export function resetLayout() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem('my-world-layout-v2');
  return structuredClone(DEFAULT_LAYOUT);
}

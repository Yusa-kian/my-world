import * as THREE from 'three';
import { box, cylinder, sphere, mat, surface, roundedBoxGeometry } from './kit.js';
import { woodSurface, fabricSurface, carpetSurface, mirrorTexture } from './textures.js';
import { createScreenMesh } from './screens.js';
import { goodsForShelf } from './shop.js';

// 家具库：每件家具都在本地坐标里建模（原点在地面中心、正面朝 +z），
// 这样仓库生成实例后只需要摆位置和转 y 轴，不用为每件家具单独处理偏移。
// size 是 [宽, 深]，用于生成轴对齐碰撞体和面板上的尺寸提示。
//
// 尺寸基准：房间已经是 24×18 ~ 34×25 的大平层，家具必须按“大一号”的真实尺寸做，
// 否则摆进去像玩具。沙发 3.3~4.2 米、双人床 2.7×3.3、餐桌 2.8 米。

const materialCache = new Map();
function fm(key, factory) {
  if (!materialCache.has(key)) {
    const value = factory();
    // 家具材质是全房间共用的，切场景时不能被 disposeObject 回收
    if (value?.isMaterial) value.userData.shared = true;
    materialCache.set(key, value);
  }
  return materialCache.get(key);
}

const wood = (color = 0xffffff, extra = {}) => fm(`wood-${color}-${JSON.stringify(extra)}`,
  () => surface(woodSurface(), { color, ...extra }));
const fabric = (color) => fm(`fabric-${color}`, () => surface(fabricSurface(color)));
const carpet = (color) => fm(`carpet-${color}`, () => surface(carpetSurface(color)));
const metal = (color = 0xb6bcc1, extra = {}) => fm(`metal-${color}-${JSON.stringify(extra)}`,
  () => mat(color, { roughness: 0.34, metalness: 0.72, envMapIntensity: 1.5, ...extra }));
const plastic = (color) => fm(`plastic-${color}`, () => mat(color, { roughness: 0.62, metalness: 0.05 }));
const dark = (color = 0x24262a) => fm(`dark-${color}`, () => mat(color, { roughness: 0.55, metalness: 0.35 }));
const leather = (color = 0x6b4a38) => fm(`leather-${color}`, () => mat(color, { roughness: 0.52, metalness: 0.02, envMapIntensity: 1.1 }));
const stoneTop = (color = 0xe9e7e1) => fm(`stone-top-${color}`,
  () => mat(color, { roughness: 0.26, metalness: 0.06, envMapIntensity: 1.5 }));
const brass = () => fm('brass', () => mat(0xbb9a5c, { roughness: 0.28, metalness: 0.88, envMapIntensity: 1.8 }));
// 镜面：室内真实反射会全黑，用一张画好的“映着房间”的贴图 + 一点金属感
const mirror = () => fm('mirror-mat', () => new THREE.MeshStandardMaterial({
  map: mirrorTexture(), color: 0xffffff, metalness: 0.55, roughness: 0.12,
  envMapIntensity: 1.6, emissive: 0x2b3a42, emissiveIntensity: 0.22
}));
const glowMat = (color = 0xffd8a0, emissive = 0xffb45e, intensity = 1.7) => fm(`glow-${color}-${intensity}`,
  () => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: intensity, roughness: 0.45 }));

// 四条细腿：椅子、桌子、沙发通用
function legs(parent, w, d, h, inset, material, radius = 0.04) {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      cylinder(parent, radius, radius * 0.86, h, 0xffffff,
        sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset), 8, material);
    }
  }
}

// 屏幕：统一走 screens.js 注册，方便后期接图片 / 视频
function screenPanel(g, { w, h, y, z, x = 0, name, variant = 0, glow = 2.4, content = null }) {
  const screen = createScreenMesh({ w, h, variant, name, glow, content });
  screen.position.set(x, y, z);
  g.add(screen);
  return screen;
}

/* ---------------- 显示器 / 电脑 ---------------- */

// 一台会发光的显示器：金属框 + 亮屏 + 支柱 + 底座。
function monitor(g, { w = 1.6, h = 0.68, y = 1.24, z = -0.22, variant = 0, stand = true, tilt = 0, surfaceY = 0, name = '显示器' } = {}) {
  const group = new THREE.Group();
  group.position.set(0, y, z);
  group.rotation.x = tilt;
  g.add(group);

  const thickness = 0.055;
  // 外壳（比屏幕略大，形成窄边框）
  box(group, w + 0.035, h + 0.035, thickness, 0x000000, 0, 0, 0, dark(0x1d1f22));
  screenPanel(group, { w: w - 0.03, h: h - 0.03, y: 0, z: thickness / 2 + 0.003, name, variant, glow: 2.5 });
  // 屏幕背面的极窄反光条 + 电源灯
  box(group, w * 0.98, 0.014, 0.006, 0x000000, 0, -h / 2 + 0.014, thickness / 2 + 0.004, mat(0x0d0e10));
  sphere(group, 0.01, 0x7fe3a8, w / 2 - 0.035, -h / 2 + 0.032, thickness / 2 + 0.004, 6,
    { emissive: 0x4ce08a, emissiveIntensity: 2 });

  if (stand) {
    // 支柱只连到「显示器底面 → 所在的台面」，桌面上用不会穿桌
    const bottom = y - h / 2;
    const neckHeight = Math.max(0.08, bottom - surfaceY - 0.02);
    box(group, 0.11, neckHeight, 0.09, 0x000000, 0,
      -h / 2 - neckHeight / 2 - 0.01, -0.02, metal(0x3a3d42));
    cylinder(group, 0.26, 0.3, 0.032, 0x000000, 0, surfaceY - y + 0.016, -0.02, 22, metal(0x33363b));
  }
  return group;
}

// 电脑桌 · 三屏套装：主屏 2.0m 宽（约 90 寸），左右各一块竖屏
function deskMonitorSet(g) {
  const deskTop = 0.78;   // 桌面标高：桌面上的东西都按这个基准摆
  const deskW = 3.6;      // 工作台加宽，主屏才放得下更大的
  const deskMat = wood(0x8f7050);
  box(g, deskW, 0.07, 1.4, 0xffffff, 0, deskTop - 0.035, 0, deskMat);
  // 两侧板式桌腿 + 后备走线挡板
  for (const sx of [-1, 1]) {
    box(g, 0.09, 0.74, 1.24, 0xffffff, sx * (deskW / 2 - 0.16), 0.37, 0, wood(0x74573d));
  }
  box(g, deskW - 0.3, 0.06, 0.08, 0xffffff, 0, 0.24, -0.5, wood(0x74573d));
  // 桌面加一层薄石纹板，看起来更像大工作台
  box(g, deskW + 0.02, 0.012, 1.42, 0xffffff, 0, deskTop + 0.001, 0, stoneTop(0xd9d3c6));

  // 主屏：2.5 米宽（约 112 寸），写代码的时候字看得清
  const main = monitor(g, { w: 2.5, h: 1.12, y: deskTop + 0.72, z: -0.44, variant: 0, surfaceY: deskTop, name: '电脑主屏' });
  main.position.x = -0.08;
  // 两块竖向副屏
  for (const sx of [-1, 1]) {
    const side = monitor(g, { w: 0.72, h: 0.96, y: deskTop + 0.6, z: -0.18, variant: sx > 0 ? 1 : 2, stand: false, name: sx > 0 ? '右侧副屏' : '左侧副屏' });
    side.position.x = sx * 1.62;
    side.rotation.y = -sx * 0.36;
    box(g, 0.06, 0.36, 0.06, 0x000000, sx * 1.62, deskTop + 0.22, -0.26, metal(0x3a3d42));
    box(g, 0.34, 0.05, 0.06, 0x000000, sx * 1.5, deskTop + 0.03, -0.26, metal(0x3a3d42));
  }

  // 超大鼠标垫 + 键盘 + 鼠标
  box(g, 1.25, 0.01, 0.48, 0xffffff, -0.08, deskTop + 0.006, 0.4, fabric(0x2f3438));
  box(g, 0.62, 0.03, 0.2, 0x000000, -0.14, deskTop + 0.02, 0.32, dark(0x2b2e33));
  for (let i = 0; i < 5; i++) {
    box(g, 0.56, 0.007, 0.014, 0x000000, -0.14, deskTop + 0.038, 0.26 + i * 0.034, dark(0x44494f));
  }
  box(g, 0.09, 0.026, 0.15, 0x000000, 0.52, deskTop + 0.022, 0.34, dark(0x33373c));

  // 主机（放桌下，玻璃侧板 + 灯带）
  box(g, 0.34, 0.72, 0.66, 0x000000, 1.15, 0.36, 0.12, dark(0x212429));
  const glassSide = box(g, 0.008, 0.6, 0.56, 0x000000, 1.325, 0.37, 0.12,
    fm('pc-glass', () => new THREE.MeshPhysicalMaterial({
      color: 0x2a3540, metalness: 0.2, roughness: 0.08, transparent: true, opacity: 0.55, envMapIntensity: 2
    })));
  glassSide.castShadow = false;
  for (let i = 0; i < 3; i++) {
    box(g, 0.025, 0.48, 0.025, 0x000000, 1.24, 0.36, 0.3 - i * 0.1,
      fm(`pc-rgb-${i}`, () => new THREE.MeshStandardMaterial({ color: 0x6fd6ff, emissive: 0x3fb4ff, emissiveIntensity: 1.6 })));
  }

  // 桌面小物：音箱、杯子、台灯
  for (const sx of [-1, 1]) {
    box(g, 0.16, 0.3, 0.18, 0x000000, sx * 1.5, deskTop + 0.15, 0.1, dark(0x2a2d31));
    sphere(g, 0.055, 0x1c1e21, sx * 1.5, deskTop + 0.12, 0.2, 8, dark(0x141618));
  }
  cylinder(g, 0.06, 0.05, 0.13, 0xffffff, 0.92, deskTop + 0.065, 0.44, 14, plastic(0xe4ded2));
  // 台灯：灯头朝下，暖光只照桌面一小片
  cylinder(g, 0.12, 0.15, 0.028, 0x000000, -1.28, deskTop + 0.014, -0.3, 16, metal(0x6d7378));
  cylinder(g, 0.026, 0.026, 0.6, 0x000000, -1.28, deskTop + 0.31, -0.3, 8, metal(0x6d7378));
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.22, 16, 1, true),
    mat(0x2f3438, { roughness: 0.6, side: THREE.DoubleSide }));
  shade.position.set(-1.28, deskTop + 0.66, -0.22);
  shade.rotation.x = 0.3;
  g.add(shade);
  const lampLight = new THREE.PointLight(0xfff0d8, 0.9, 2.4, 2);
  lampLight.position.set(-1.24, deskTop + 0.5, -0.04);
  g.add(lampLight);

  // 工作椅跟着工作台一起走：坐上去就开工，不用另外摆一把
  const chair = new THREE.Group();
  officeChair(chair);
  chair.position.set(-0.08, 0, 1.28);
  chair.rotation.y = Math.PI;
  g.add(chair);
}

// 独立巨幕显示器：2.4m 宽（约 110 寸），落地支架
function bigMonitor(g) {
  monitor(g, { w: 2.4, h: 1.18, y: 1.5, z: -0.06, variant: 0, stand: false, name: '巨幕显示器' });
  // 立柱 + 落地脚
  box(g, 0.16, 1.0, 0.12, 0x000000, 0, 0.52, -0.1, metal(0x33363b));
  box(g, 0.9, 0.06, 0.62, 0x000000, 0, 0.03, -0.06, metal(0x33363b));
  for (const sx of [-1, 1]) box(g, 0.1, 0.1, 0.5, 0x000000, sx * 0.36, 0.06, 0.1, metal(0x2b2e33));
  // 顶部补光条，屏幕亮起来时有一点环境溢出
  box(g, 2.3, 0.05, 0.1, 0x000000, 0, 2.12, -0.06, dark(0x1c1e21));
}

function officeChair(g) {
  const body = fabric(0x4d565f);
  // 五星脚
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const arm = box(g, 0.09, 0.06, 0.46, 0x000000,
      Math.cos(angle) * 0.2, 0.07, Math.sin(angle) * 0.2, dark(0x2b2e33));
    arm.rotation.y = -angle;
  }
  cylinder(g, 0.06, 0.06, 0.44, 0x000000, 0, 0.27, 0, 10, metal(0x9aa1a8));
  // 坐垫 + 靠背
  box(g, 0.72, 0.12, 0.68, 0xffffff, 0, 0.56, 0.02, body);
  box(g, 0.66, 0.8, 0.12, 0xffffff, 0, 1.0, -0.3, body);
  box(g, 0.56, 0.16, 0.1, 0xffffff, 0, 1.44, -0.34, body);
  // 扶手
  for (const sx of [-1, 1]) {
    box(g, 0.07, 0.06, 0.38, 0x000000, sx * 0.4, 0.8, 0.02, dark(0x2b2e33));
    box(g, 0.06, 0.22, 0.06, 0x000000, sx * 0.4, 0.68, 0.16, dark(0x2b2e33));
  }
}

/* ---------------- 客厅 ---------------- */

// 沙发：座深、扶手、靠背都按 1:1 放大，坐三个人不挤
function sofa(g, seats = 3) {
  const width = seats === 4 ? 4.2 : seats === 3 ? 3.3 : seats === 2 ? 2.5 : 1.4;
  const depth = seats === 1 ? 1.35 : seats === 2 ? 1.4 : 1.45;
  const body = fabric(0x8e9aa5);
  box(g, width, 0.46, depth, 0xffffff, 0, 0.42, 0, body);
  box(g, width, 0.78, 0.3, 0xffffff, 0, 0.9, -depth / 2 + 0.15, body);
  for (const sx of [-1, 1]) {
    box(g, 0.28, 0.62, depth - 0.04, 0xffffff, sx * (width / 2 - 0.14), 0.7, 0, body);
  }
  const cushion = (width - 0.62) / seats;
  for (let i = 0; i < seats; i++) {
    const x = -width / 2 + 0.31 + cushion * (i + 0.5);
    box(g, cushion - 0.06, 0.18, 1.02, 0xffffff, x, 0.75, 0.12, body);
    box(g, cushion - 0.14, 0.56, 0.17, 0xffffff, x, 1.0, -depth / 2 + 0.32, body);
  }
  // 抱枕
  if (seats >= 2) {
    for (const [x, color] of [[-width / 2 + 0.52, 0xc2806a], [width / 2 - 0.52, 0x8fa08a]]) {
      const pillow = box(g, 0.46, 0.46, 0.16, 0xffffff, x, 0.94, -depth / 2 + 0.5, fabric(color));
      pillow.rotation.z = 0.16 * (x > 0 ? 1 : -1);
    }
  }
  legs(g, width - 0.34, depth - 0.3, 0.18, 0.16, mat(0x3c332c), 0.035);
}

function armchair(g) {
  const body = leather(0x7a5a45);
  box(g, 1.3, 0.46, 1.2, 0xffffff, 0, 0.42, 0, body);
  box(g, 1.3, 0.82, 0.26, 0xffffff, 0, 0.9, -0.47, body);
  for (const sx of [-1, 1]) box(g, 0.24, 0.6, 1.16, 0xffffff, sx * 0.53, 0.7, 0, body);
  box(g, 0.94, 0.2, 0.94, 0xffffff, 0, 0.76, 0.06, leather(0x8b6a52));
  box(g, 0.9, 0.5, 0.18, 0xffffff, 0, 0.98, -0.36, leather(0x8b6a52));
  legs(g, 1.1, 1.0, 0.16, 0.12, mat(0x3c332c), 0.04);
  // 搭在扶手上的毯子
  const throwBlanket = box(g, 0.5, 0.05, 0.9, 0xffffff, 0.42, 0.84, 0.02, fabric(0xbfa98c));
  throwBlanket.rotation.z = 0.04;
}

function coffeeTable(g) {
  const top = wood(0x8b6a4b);
  box(g, 2.1, 0.08, 1.05, 0xffffff, 0, 0.46, 0, top);
  box(g, 1.82, 0.05, 0.86, 0xffffff, 0, 0.17, 0, wood(0x7d5f43));
  legs(g, 1.9, 0.9, 0.44, 0.12, mat(0x4a3a2c), 0.035);
  // 桌上：书、杯子、托盘、花瓶
  box(g, 0.42, 0.05, 0.32, 0xffffff, -0.58, 0.53, 0.06, mat(0xb8574f));
  box(g, 0.39, 0.04, 0.29, 0xffffff, -0.58, 0.57, 0.08, mat(0xe6dcc2));
  cylinder(g, 0.07, 0.06, 0.13, 0xffffff, 0.52, 0.56, 0.1, 14, plastic(0xeae3d6));
  box(g, 0.52, 0.02, 0.36, 0xffffff, 0.08, 0.51, -0.16, wood(0x5f4634));
  cylinder(g, 0.09, 0.07, 0.3, 0xffffff, -0.02, 0.65, 0.24, 14, plastic(0xdcd3c2));
  for (let i = 0; i < 3; i++) {
    const angle = i * 2.1;
    sphere(g, 0.07, 0xc48fa2, -0.02 + Math.cos(angle) * 0.1, 0.86 + (i % 2) * 0.05, 0.24 + Math.sin(angle) * 0.1, 8);
  }
}

function sideTable(g) {
  cylinder(g, 0.34, 0.34, 0.06, 0xffffff, 0, 0.58, 0, 24, wood(0x8b6a4b));
  cylinder(g, 0.05, 0.05, 0.56, 0x000000, 0, 0.28, 0, 8, metal(0x4a4f54));
  cylinder(g, 0.26, 0.3, 0.03, 0x000000, 0, 0.02, 0, 18, metal(0x4a4f54));
  // 台面小物
  cylinder(g, 0.07, 0.06, 0.15, 0xffffff, 0.06, 0.69, 0.04, 12, plastic(0xd8cfbe));
  box(g, 0.2, 0.04, 0.26, 0xffffff, -0.1, 0.63, -0.06, mat(0x8f5a4f));
}

function tvUnit(g) {
  box(g, 3.0, 0.56, 0.6, 0xffffff, 0, 0.32, 0, wood(0x6e563f));
  for (const sx of [-1, 1]) box(g, 0.024, 0.44, 0.54, 0x000000, sx * 0.74, 0.32, 0.02, dark(0x2c2e32));
  legs(g, 2.8, 0.5, 0.05, 0.12, mat(0x3a302a), 0.03);
  // 电视：2.1 米宽（约 95 寸），屏幕可接画面
  const tvScreen = screenPanel(g, { w: 2.06, h: 1.16, y: 1.5, z: 0.02, name: '客厅电视', variant: 2, glow: 2.2 });
  tvScreen.position.z = 0.06;
  box(g, 2.14, 1.24, 0.06, 0x000000, 0, 1.5, -0.02, dark(0x1a1c1f));
  box(g, 0.36, 0.05, 0.24, 0x000000, 0, 0.63, -0.02, metal(0x33363b));
  box(g, 0.08, 0.22, 0.06, 0x000000, 0, 0.72, -0.06, metal(0x33363b));
  // 柜上小物：音箱、相框、绿植
  box(g, 0.16, 0.26, 0.16, 0x000000, -0.9, 0.73, 0.1, dark(0x2c2e32));
  box(g, 0.3, 0.36, 0.05, 0xffffff, 0.98, 0.78, 0.12, wood(0x5f4634));
  cylinder(g, 0.1, 0.09, 0.16, 0xffffff, 0.56, 0.68, 0.1, 12, plastic(0xd8cfbe));
}

function bookshelf(g) {
  const caseWood = wood(0x7b5f45);
  const w = 1.4;
  const h = 2.3;
  // 侧板 / 顶 / 底
  box(g, 0.04, h, 0.42, 0xffffff, -w / 2, h / 2, 0, caseWood);
  box(g, 0.04, h, 0.42, 0xffffff, w / 2, h / 2, 0, caseWood);
  box(g, w + 0.04, 0.06, 0.42, 0xffffff, 0, h - 0.03, 0, caseWood);
  box(g, w + 0.04, 0.09, 0.42, 0xffffff, 0, 0.045, 0, caseWood);
  // 层板 + 书
  for (let i = 0; i < 6; i++) {
    const shelfY = 0.22 + i * 0.35;
    box(g, w - 0.1, 0.035, 0.38, 0xffffff, 0, shelfY, 0.01, wood(0x8d6d4f));
    let x = -w / 2 + 0.09;
    let seed = 11 + i * 7;
    while (x < w / 2 - 0.12) {
      const bw = 0.05 + ((seed * 13) % 7) * 0.008;
      const bh = 0.2 + ((seed * 29) % 9) * 0.012;
      const colors = [0x8f4f45, 0x3f6b73, 0xc2a15a, 0x6b8a5b, 0x8a6f9c, 0xd8cdb4];
      box(g, bw, bh, 0.28, 0xffffff, x + bw / 2, shelfY + 0.02 + bh / 2, 0.02, mat(colors[seed % colors.length]));
      x += bw + 0.01;
      seed += 3;
    }
    // 隔几层摆个小摆件
    if (i === 1 || i === 4) {
      const v = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.22, 12), plastic(0xcfc2ab));
      v.position.set(w / 2 - 0.24, shelfY + 0.13, 0.02);
      v.castShadow = true;
      g.add(v);
    }
  }
  box(g, w - 0.04, h - 0.1, 0.02, 0xffffff, 0, h / 2, -0.2, wood(0x6b5238));
}

function floorLamp(g) {
  cylinder(g, 0.22, 0.25, 0.04, 0x000000, 0, 0.02, 0, 20, metal(0x4a4f54));
  cylinder(g, 0.026, 0.026, 1.78, 0x000000, 0, 0.92, 0, 8, metal(0x4a4f54));
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.38, 20, 1, true),
    mat(0xf0e4cc, { roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffcf8f, emissiveIntensity: 0.35 }));
  shade.position.y = 1.9;
  shade.castShadow = true;
  g.add(shade);
  const light = new THREE.PointLight(0xffcf95, 3.2, 6, 2);
  light.position.set(0, 1.78, 0);
  g.add(light);
}

function rugLarge(g) {
  const edge = new THREE.Mesh(new THREE.PlaneGeometry(4.7, 3.5), mat(0x6f6155, { roughness: 0.96 }));
  edge.rotation.x = -Math.PI / 2;
  edge.position.y = 0.004;
  edge.receiveShadow = true;
  g.add(edge);
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 3.3), mat(0xffffff, carpet(0x9a8b7a)));
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.008;
  rug.receiveShadow = true;
  g.add(rug);
}

function shoeCabinet(g) {
  box(g, 1.5, 0.92, 0.5, 0xffffff, 0, 0.48, 0, wood(0x8f7154));
  box(g, 1.54, 0.06, 0.54, 0xffffff, 0, 0.97, 0, wood(0xa0805e));
  for (let i = 0; i < 2; i++) {
    box(g, 0.68, 0.72, 0.02, 0x000000, -0.36 + i * 0.72, 0.5, 0.26, wood(0x7f6449));
    box(g, 0.14, 0.025, 0.025, 0x000000, -0.02 + i * 0.72, 0.5, 0.28, metal(0xb8a888));
  }
  // 柜顶：钥匙盘 + 小盆栽
  cylinder(g, 0.13, 0.16, 0.05, 0xffffff, -0.4, 1.02, 0.02, 14, metal(0xb8a888));
  cylinder(g, 0.09, 0.075, 0.16, 0xffffff, 0.42, 1.08, 0, 12, mat(0xc07a56, { roughness: 0.8 }));
  for (let i = 0; i < 4; i++) {
    const leaf = sphere(g, 0.065, 0x4f7a3e, 0.42 + Math.cos(i * 1.6) * 0.07, 1.2 + (i % 2) * 0.06, Math.sin(i * 1.6) * 0.07, 7);
    leaf.scale.set(1.3, 0.5, 1);
  }
  // 门口的两双鞋
  for (const [x, z, color] of [[-0.42, 0.4, 0x3c4148], [0.38, 0.42, 0x8f5f4a]]) {
    box(g, 0.24, 0.1, 0.36, 0xffffff, x, 0.06, z, leather(color));
    box(g, 0.2, 0.12, 0.2, 0xffffff, x, 0.16, z - 0.06, leather(color));
  }
}

function fireplace(g) {
  box(g, 2.2, 1.5, 0.6, 0xffffff, 0, 0.76, 0, stoneTop(0xd9d2c4));
  // 火膛开口
  box(g, 1.4, 0.98, 0.2, 0x000000, 0, 0.56, 0.26, dark(0x1a1512));
  for (let i = 0; i < 4; i++) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.19 - i * 0.02, 0.42 + (i % 2) * 0.2, 8),
      new THREE.MeshStandardMaterial({ color: 0xffb15c, emissive: 0xff7a2a, emissiveIntensity: 2.4, toneMapped: false }));
    flame.position.set(-0.4 + i * 0.27, 0.28, 0.3);
    flame.rotation.z = (i % 2 ? 1 : -1) * 0.12;
    g.add(flame);
  }
  const fireLight = new THREE.PointLight(0xff9a4a, 3.4, 7, 2);
  fireLight.position.set(0, 0.6, 0.6);
  g.add(fireLight);
  // 壁炉台 + 摆件
  box(g, 2.4, 0.12, 0.72, 0xffffff, 0, 1.56, 0, stoneTop(0xe4ded1));
  for (const sx of [-1, 1]) {
    cylinder(g, 0.08, 0.06, 0.26, 0xffffff, sx * 0.8, 1.75, 0, 12, plastic(0xd8cfbe));
    box(g, 0.2, 0.3, 0.06, 0xffffff, sx * 0.4, 1.78, -0.06, wood(0x5f4634));
  }
  // 炉前的柴筐
  cylinder(g, 0.26, 0.22, 0.36, 0xffffff, 1.4, 0.18, 0.2, 12, mat(0xa8845c, { roughness: 0.95 }));
  for (let i = 0; i < 4; i++) {
    const log = cylinder(g, 0.05, 0.05, 0.4, 0x000000, 1.4 + (i % 2) * 0.12 - 0.06, 0.34, 0.2 + (i % 2) * 0.1, 6, mat(0x6b5238));
    log.rotation.z = 1.3;
  }
}

/* ---------------- 卧室 ---------------- */

function bed(g, { w = 2.7, d = 3.3, canopy = false, single = false } = {}) {
  const frame = wood(0x8a6a4c);
  box(g, w + 0.16, 0.34, d + 0.12, 0xffffff, 0, 0.24, 0, frame);
  legs(g, w - 0.12, d - 0.2, 0.1, 0.12, mat(0x453729), 0.05);
  // 床垫
  box(g, w - 0.04, 0.3, d - 0.08, 0xffffff, 0, 0.58, 0, fabric(0xe8e2d6));
  // 被子：盖到 2/3 位置
  box(g, w + 0.1, 0.22, d * 0.62, 0xffffff, 0, 0.77, d * 0.16, fabric(single ? 0x9aa88f : 0x7f95a8));
  // 被角翻折
  box(g, w + 0.12, 0.1, 0.34, 0xffffff, 0, 0.86, -d * 0.16, fabric(0xf2eee4));
  // 床头板
  box(g, w + 0.3, 1.16, 0.14, 0xffffff, 0, 0.82, -d / 2 - 0.02, frame);
  box(g, w + 0.34, 0.1, 0.18, 0xffffff, 0, 1.4, -d / 2 - 0.02, wood(0x7d6046));
  // 枕头（双人床两只，都做大）
  const px = single ? [0] : [-w * 0.24, w * 0.24];
  for (const x of px) {
    const pillow = box(g, w * (single ? 0.6 : 0.42), 0.2, 0.56, 0xffffff, x, 0.79, -d / 2 + 0.42, fabric(0xf6f2e8));
    pillow.rotation.x = -0.14;
    const back = box(g, w * (single ? 0.56 : 0.38), 0.24, 0.16, 0xffffff, x, 0.92, -d / 2 + 0.2, fabric(0xf0e9db));
    back.rotation.x = -0.34;
  }
  // 床尾搭毯
  box(g, w + 0.12, 0.08, 0.6, 0xffffff, 0, 0.86, d * 0.42, fabric(0xc9a583));

  if (canopy) {
    // 四柱 + 顶幔
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        box(g, 0.12, 2.7, 0.12, 0xffffff, sx * (w / 2 + 0.06), 1.35, sz * (d / 2 + 0.06), frame);
      }
    }
    box(g, w + 0.34, 0.12, d + 0.34, 0xffffff, 0, 2.72, 0, wood(0x7d6046));
    // 顶部纱幔
    const drape = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.2, 0.06, d + 0.2),
      mat(0xffffff, { roughness: 0.9, transparent: true, opacity: 0.55 })
    );
    drape.position.y = 2.62;
    g.add(drape);
    for (const sz of [-1, 1]) {
      const curtain = box(g, w + 0.3, 2.5, 0.05, 0xffffff, 0, 1.4, sz * (d / 2 + 0.1),
        mat(0xf3ece2, { roughness: 0.94, transparent: true, opacity: 0.72 }));
      curtain.castShadow = false;
    }
  }
}

function nightstand(g) {
  box(g, 0.8, 0.6, 0.6, 0xffffff, 0, 0.34, 0, wood(0x86684a));
  box(g, 0.86, 0.04, 0.64, 0xffffff, 0, 0.66, 0, wood(0x9a7a58));
  for (let i = 0; i < 2; i++) {
    box(g, 0.7, 0.22, 0.02, 0x000000, 0, 0.28 + i * 0.24, 0.3, wood(0x9a7a58));
    box(g, 0.16, 0.03, 0.03, 0x000000, 0, 0.28 + i * 0.24, 0.32, metal(0xb0a184));
  }
  legs(g, 0.68, 0.48, 0.1, 0.07, mat(0x453729), 0.03);
  // 台灯
  cylinder(g, 0.1, 0.12, 0.03, 0x000000, 0.1, 0.69, 0, 14, metal(0x8a8f94));
  cylinder(g, 0.018, 0.018, 0.34, 0x000000, 0.1, 0.86, 0, 8, metal(0x8a8f94));
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.24, 16, 1, true),
    mat(0xf4e6cc, { roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffcb8a, emissiveIntensity: 0.4 }));
  shade.position.set(0.1, 1.06, 0);
  g.add(shade);
  const lamp = new THREE.PointLight(0xffcf95, 1.6, 3.6, 2);
  lamp.position.set(0.1, 1.0, 0);
  g.add(lamp);
  // 一本书 + 手机 + 水杯
  box(g, 0.22, 0.04, 0.3, 0xffffff, -0.2, 0.7, 0.06, mat(0x6b7f96));
  box(g, 0.1, 0.014, 0.18, 0x000000, -0.2, 0.73, 0.06, dark(0x1f2226));
  cylinder(g, 0.055, 0.045, 0.12, 0xffffff, 0.3, 0.74, 0.14, 12, plastic(0xe8e0d0));
}

function wardrobe(g) {
  const w = 2.8;
  const h = 2.6;
  box(g, w, h, 0.75, 0xffffff, 0, h / 2 + 0.06, 0, wood(0x8f7154));
  // 四扇门分格
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + w / 8 + i * (w / 4);
    box(g, w / 4 - 0.03, h - 0.2, 0.02, 0x000000, x, h / 2 + 0.06, 0.385, wood(0x7f6449));
    box(g, 0.035, 0.4, 0.035, 0x000000, x + (i % 2 ? -1 : 1) * 0.12, h / 2 + 0.06, 0.4, metal(0xb8a888));
    box(g, w / 4 - 0.12, 0.9, 0.012, 0x000000, x, h * 0.72, 0.395, wood(0x8a6e51));
  }
  box(g, w + 0.06, 0.1, 0.79, 0xffffff, 0, h + 0.1, 0, wood(0x7a5f45));
  box(g, w + 0.02, 0.08, 0.72, 0xffffff, 0, 0.04, 0, wood(0x6b5238));
  // 柜顶收纳箱
  for (const [x, color] of [[-0.8, 0xc8b49a], [0.7, 0xb2a48c]]) {
    box(g, 0.62, 0.4, 0.5, 0xffffff, x, h + 0.34, 0, mat(color, { roughness: 0.92 }));
  }
}

function openRack(g) {
  const iron = metal(0x3d4145);
  for (const sx of [-1, 1]) box(g, 0.07, 1.9, 0.07, 0x000000, sx * 1.0, 0.95, 0, iron);
  box(g, 2.1, 0.07, 0.07, 0x000000, 0, 1.9, 0, iron);
  box(g, 1.9, 0.05, 0.5, 0xffffff, 0, 0.2, 0, wood(0x8a6b4d));
  // 横杆 + 挂着的衣服
  cylinder(g, 0.025, 0.025, 1.96, 0x000000, 0, 1.82, 0, 8, brass());
  const colors = [0x9c6b5a, 0x4f6f7a, 0xc2a15a, 0x6b7f5c, 0xb98fbf, 0xd8cdb4];
  for (let i = 0; i < 8; i++) {
    const x = -0.9 + i * 0.235;
    const h = 1.0 + (i % 3) * 0.16;
    const cloth = box(g, 0.2, h, 0.32, 0xffffff, x, 1.8 - h / 2, 0, fabric(colors[i % colors.length]));
    cloth.rotation.z = (i % 2 ? 1 : -1) * 0.02;
    // 衣架
    cylinder(g, 0.012, 0.012, 0.1, 0x000000, x, 1.86, 0, 6, metal(0xc6cace));
  }
  // 下层的鞋与收纳筐
  for (let i = 0; i < 4; i++) {
    box(g, 0.3, 0.12, 0.4, 0xffffff, -0.7 + i * 0.45, 0.28, 0, mat(colors[(i + 2) % colors.length], { roughness: 0.8 }));
  }
}

function dresser(g) {
  box(g, 1.8, 0.9, 0.6, 0xffffff, 0, 0.51, 0, wood(0x9a7a5a));
  box(g, 1.86, 0.05, 0.64, 0xffffff, 0, 0.98, 0, wood(0xad8b66));
  for (let i = 0; i < 3; i++) {
    box(g, 1.66, 0.24, 0.02, 0x000000, 0, 0.26 + i * 0.26, 0.3, wood(0x8a6b4d));
    box(g, 0.18, 0.03, 0.03, 0x000000, 0, 0.26 + i * 0.26, 0.32, metal(0xb8a888));
  }
  legs(g, 1.6, 0.46, 0.1, 0.08, mat(0x453729), 0.032);
  // 大镜子（梳妆台的核心）
  box(g, 1.1, 1.4, 0.06, 0xffffff, 0, 1.76, -0.16, wood(0x7a5f45));
  const mirrorGlass = box(g, 0.98, 1.28, 0.012, 0x000000, 0, 1.76, -0.12, mirror());
  mirrorGlass.castShadow = false;
  // 镜前灯
  box(g, 0.9, 0.06, 0.08, 0x000000, 0, 2.42, -0.06, dark(0x2b2e33));
  for (let i = 0; i < 4; i++) {
    sphere(g, 0.045, 0xfff0d0, -0.32 + i * 0.21, 2.4, 0, 8, glowMat(0xfff2d8, 0xffcf95, 1.6));
  }
  // 台面化妆品
  for (let i = 0; i < 3; i++) {
    cylinder(g, 0.055, 0.05, 0.16 + i * 0.04, 0xffffff, -0.5 + i * 0.18, 1.09, 0.06, 12,
      plastic([0xd8b7b0, 0xcfc2ab, 0xb8a0b8][i]));
  }
  box(g, 0.5, 0.06, 0.34, 0xffffff, 0.42, 1.03, 0.02, wood(0x5f4634));
}

function bedBench(g) {
  box(g, 0.65, 0.16, 1.9, 0xffffff, 0, 0.46, 0, fabric(0xa89684));
  box(g, 0.6, 0.1, 1.82, 0xffffff, 0, 0.57, 0, fabric(0xb8a691));
  legs(g, 0.5, 1.72, 0.4, 0.08, mat(0x453729), 0.035);
}

function chest(g) {
  box(g, 1.4, 0.9, 0.6, 0xffffff, 0, 0.5, 0, wood(0x8a6a4c));
  for (let i = 0; i < 4; i++) {
    box(g, 1.26, 0.18, 0.02, 0x000000, 0, 0.18 + i * 0.2, 0.3, wood(0x7d6046));
    box(g, 0.14, 0.025, 0.03, 0x000000, 0, 0.18 + i * 0.2, 0.32, brass());
  }
  box(g, 1.46, 0.05, 0.64, 0xffffff, 0, 0.96, 0, wood(0x9d7d5b));
  legs(g, 1.24, 0.46, 0.1, 0.07, mat(0x453729), 0.03);
  // 柜面：叠好的毯子 + 相框
  box(g, 0.44, 0.14, 0.34, 0xffffff, -0.28, 1.05, 0, fabric(0xc9b8a0));
  box(g, 0.3, 0.36, 0.05, 0xffffff, 0.42, 1.14, -0.06, wood(0x5f4634));
}

/* ---------------- 餐厨 ---------------- */

function diningTable(g) {
  const top = wood(0x9d7d5b);
  box(g, 2.8, 0.08, 1.2, 0xffffff, 0, 0.78, 0, top);
  legs(g, 2.5, 0.96, 0.74, 0.16, wood(0x7d6046), 0.06);
  box(g, 2.3, 0.06, 0.8, 0xffffff, 0, 0.38, 0, wood(0x7d6046));
  // 桌上：桌旗、花瓶、烛台、餐垫
  box(g, 2.5, 0.012, 0.5, 0xffffff, 0, 0.82, 0, fabric(0xd8ccb8));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(g, 0.5, 0.008, 0.36, 0xffffff, sx * 1.0, 0.824, sz * 0.28, fabric(0xe4d8c2));
    }
  }
  cylinder(g, 0.1, 0.07, 0.34, 0xffffff, 0, 0.95, 0, 16, plastic(0xe4dccb));
  for (let i = 0; i < 3; i++) {
    const angle = i * 2.1;
    sphere(g, 0.075, 0xc48fa2, Math.cos(angle) * 0.09, 1.17 + (i % 2) * 0.05, Math.sin(angle) * 0.09, 8);
  }
  for (const sx of [-1, 1]) {
    cylinder(g, 0.035, 0.035, 0.16, 0xffffff, sx * 0.9, 0.9, 0, 10, plastic(0xf0e8d6));
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), glowMat(0xffd08a, 0xffa63c, 2.2));
    flame.position.set(sx * 0.9, 0.99, 0);
    g.add(flame);
  }
}

function diningChair(g) {
  const body = wood(0x9a7a58);
  box(g, 0.56, 0.06, 0.54, 0xffffff, 0, 0.52, 0, body);
  box(g, 0.54, 0.54, 0.06, 0xffffff, 0, 0.8, -0.24, body);
  legs(g, 0.46, 0.44, 0.5, 0.06, wood(0x8a6b4d), 0.03);
  box(g, 0.5, 0.07, 0.48, 0xffffff, 0, 0.57, 0.01, fabric(0xd2c4ae));
}

function diningBench(g) {
  box(g, 2.0, 0.12, 0.55, 0xffffff, 0, 0.5, 0, wood(0xa07d57));
  box(g, 1.9, 0.08, 0.5, 0xffffff, 0, 0.58, 0, fabric(0xc9b8a0));
  for (const sx of [-0.82, 0.82]) box(g, 0.12, 0.46, 0.46, 0x000000, sx, 0.23, 0, wood(0x8a6b4d));
  box(g, 1.7, 0.06, 0.1, 0xffffff, 0, 0.22, 0, wood(0x8a6b4d));
}

function kitchenIsland(g) {
  box(g, 2.8, 0.92, 1.5, 0xffffff, 0, 0.47, 0, wood(0x6f5f4e));
  box(g, 2.9, 0.07, 1.6, 0xffffff, 0, 0.96, 0, stoneTop(0xc9c8c2));
  // 水槽 + 龙头
  box(g, 0.8, 0.14, 0.56, 0x000000, -0.8, 0.92, 0, dark(0x8f969b));
  cylinder(g, 0.025, 0.025, 0.4, 0x000000, -0.8, 1.14, -0.28, 8, metal(0x9aa1a8));
  const faucet = box(g, 0.08, 0.03, 0.28, 0x000000, -0.8, 1.32, -0.16, metal(0x9aa1a8));
  faucet.castShadow = false;
  // 台面：砧板 + 水果盆 + 刀架
  box(g, 0.7, 0.05, 0.44, 0xffffff, 0.1, 1.02, 0.1, wood(0xb89467));
  cylinder(g, 0.2, 0.16, 0.12, 0xffffff, 0.86, 1.06, 0, 18, mat(0xcfd6d4, { roughness: 0.3 }));
  for (let i = 0; i < 5; i++) sphere(g, 0.07, [0xc2605a, 0xd9a45b, 0x8aa855][i % 3], 0.86 + Math.cos(i * 1.3) * 0.1, 1.14, Math.sin(i * 1.3) * 0.1, 8);
  // 高脚凳（两个，都能坐）
  for (const x of [0.6, 1.16]) {
    cylinder(g, 0.24, 0.26, 0.08, 0xffffff, x, 0.74, 1.05, 20, fabric(0xa8a094));
    cylinder(g, 0.04, 0.04, 0.72, 0x000000, x, 0.37, 1.05, 8, metal(0x4a4f54));
    cylinder(g, 0.24, 0.27, 0.03, 0x000000, x, 0.02, 1.05, 18, metal(0x4a4f54));
  }
}

function stoveCounter(g) {
  box(g, 2.4, 0.9, 0.78, 0xffffff, 0, 0.46, 0, wood(0x7f6d59));
  box(g, 2.46, 0.06, 0.82, 0xffffff, 0, 0.94, 0, stoneTop(0xc2c4c0));
  // 灶眼
  box(g, 1.1, 0.012, 0.66, 0x000000, -0.5, 0.97, 0, dark(0x2a2d30));
  for (const [x, z] of [[-0.82, -0.16], [-0.2, -0.16], [-0.82, 0.18], [-0.2, 0.18]]) {
    cylinder(g, 0.15, 0.15, 0.016, 0x000000, x, 0.985, z, 16, dark(0x14171a));
  }
  // 抽油烟机
  box(g, 0.96, 0.14, 0.66, 0x000000, -0.5, 2.0, 0, metal(0xb0b6bb));
  box(g, 0.6, 0.52, 0.4, 0x000000, -0.5, 2.34, -0.02, metal(0xa8aeb3));
  // 柜门 + 把手
  for (let i = 0; i < 4; i++) {
    box(g, 0.52, 0.7, 0.02, 0x000000, -0.9 + i * 0.6, 0.5, 0.4, wood(0x6f604f));
    box(g, 0.18, 0.025, 0.025, 0x000000, -0.9 + i * 0.6, 0.78, 0.41, metal(0xb8a888));
  }
  // 台面上的锅与调料
  cylinder(g, 0.17, 0.15, 0.22, 0xffffff, -0.2, 1.07, 0.16, 16, metal(0x9aa1a8));
  for (let i = 0; i < 3; i++) cylinder(g, 0.05, 0.05, 0.16, 0xffffff, 0.7 + i * 0.14, 1.05, -0.12, 10, plastic([0xd8cfbe, 0xb8a888, 0xc9b8a0][i]));
}

function fridge(g) {
  box(g, 1.0, 2.1, 0.85, 0xffffff, 0, 1.06, 0, fm('fridge-body', () => mat(0xd8dde0, { roughness: 0.32, metalness: 0.55, envMapIntensity: 1.3 })));
  box(g, 0.99, 0.02, 0.83, 0x000000, 0, 1.42, 0, dark(0x9aa0a4));
  box(g, 1.0, 0.018, 0.02, 0x000000, 0, 1.42, 0.43, dark(0x7f858a));
  for (const [y, h] of [[0.84, 0.96], [1.82, 0.7]]) {
    box(g, 0.04, h, 0.06, 0x000000, 0.4, y, 0.44, metal(0x6f767c));
  }
  // 冰箱贴 + 便签
  const colors = [0xd4685e, 0x6fa8c7, 0xe0b25f];
  for (let i = 0; i < 4; i++) box(g, 0.09, 0.09, 0.008, 0x000000, -0.22 + i * 0.14, 1.72 - (i % 2) * 0.12, 0.43, mat(colors[i % 3]));
  box(g, 0.18, 0.24, 0.005, 0x000000, 0.16, 1.62, 0.43, mat(0xf4eee0));
}

function sideboard(g) {
  box(g, 2.0, 0.82, 0.55, 0xffffff, 0, 0.44, 0, wood(0x8a6a4c));
  box(g, 2.04, 0.05, 0.6, 0xffffff, 0, 0.87, 0, wood(0x9d7d5b));
  for (let i = 0; i < 3; i++) {
    box(g, 0.6, 0.6, 0.02, 0x000000, -0.65 + i * 0.65, 0.46, 0.28, wood(0x7d6046));
    box(g, 0.2, 0.025, 0.03, 0x000000, -0.65 + i * 0.65, 0.46, 0.3, brass());
  }
  legs(g, 1.84, 0.42, 0.08, 0.08, mat(0x453729), 0.03);
  // 柜面：酒瓶 + 杯子 + 果盘
  for (let i = 0; i < 3; i++) {
    cylinder(g, 0.045, 0.05, 0.3, 0xffffff, -0.6 + i * 0.14, 1.05, 0.02, 12, mat(0x3f5a45, { roughness: 0.2, metalness: 0.3 }));
  }
  for (let i = 0; i < 4; i++) cylinder(g, 0.035, 0.03, 0.11, 0xffffff, 0.16 + i * 0.11, 0.96, 0.1, 10, mat(0xd8e4e6, { roughness: 0.15 }));
  cylinder(g, 0.16, 0.12, 0.08, 0xffffff, 0.72, 0.95, 0, 16, mat(0xcfd6d4, { roughness: 0.3 }));
}

/* ---------------- 书房 ---------------- */

function deskSmall(g) {
  const top = wood(0x9a7a58);
  box(g, 2.2, 0.07, 1.0, 0xffffff, 0, 0.77, 0, top);
  for (const sx of [-1, 1]) box(g, 0.08, 0.74, 0.92, 0xffffff, sx * 1.02, 0.37, 0, wood(0x7d6046));
  box(g, 0.66, 0.3, 0.8, 0xffffff, 0.6, 0.6, 0, wood(0x8a6b4d));
  box(g, 0.16, 0.025, 0.025, 0x000000, 0.6, 0.6, 0.41, metal(0xb8a888));
  // 桌上：笔记本 + 书 + 杯子
  box(g, 0.5, 0.025, 0.36, 0x000000, -0.5, 0.81, 0.06, dark(0x2f3438));
  box(g, 0.48, 0.008, 0.34, 0x000000, -0.5, 0.825, 0.06, mat(0x1d2126));
  box(g, 0.3, 0.05, 0.42, 0xffffff, 0.1, 0.82, -0.1, mat(0x8f5a4f));
  cylinder(g, 0.06, 0.055, 0.13, 0xffffff, 0.9, 0.87, 0.2, 12, plastic(0xe8e0d0));
}

function wallShelf(g) {
  box(g, 2.2, 0.07, 0.34, 0xffffff, 0, 1.2, 0, wood(0x8a6b4d));
  for (const sx of [-1, 1]) box(g, 0.05, 0.34, 0.26, 0x000000, sx * 0.96, 1.04, -0.03, metal(0x4a4f54));
  for (let i = 0; i < 12; i++) {
    const colors = [0x8f4f45, 0x3f6b73, 0xc2a15a, 0x6b8a5b, 0x8a6f9c, 0xd8cdb4];
    const h = 0.2 + ((i * 13) % 5) * 0.014;
    box(g, 0.05, h, 0.2, 0xffffff, -0.86 + i * 0.075, 1.24 + h / 2, 0, mat(colors[i % colors.length]));
  }
  cylinder(g, 0.09, 0.08, 0.18, 0xffffff, 0.7, 1.32, 0, 12, plastic(0xd0c4b0));
  box(g, 0.24, 0.3, 0.05, 0xffffff, 0.92, 1.38, 0, wood(0x5f4634));
}

/* ---------------- 商场 ---------------- */

function clothingRack(g, item) {
  const iron = metal(0x3d4145);
  const goods = goodsForShelf('clothing-rack', item?.id || 'rack');
  // 货架上挂的颜色跟价签里的商品一一对应（同一个 id 永远同一批货）
  const base = [0xb9856f, 0x6f8ca0, 0xc7b07a, 0x8a9f7a, 0xb598b8, 0xe0d6c4, 0x9c6b5a, 0x4f6f7a];
  const palette = goods.length ? goods.map((good) => good.color) : base;
  for (const sx of [-1, 1]) {
    box(g, 0.08, 1.9, 0.08, 0x000000, sx * 1.1, 0.95, 0, iron);
    box(g, 0.44, 0.06, 0.44, 0x000000, sx * 1.1, 0.03, 0, iron);
  }
  box(g, 2.3, 0.07, 0.07, 0x000000, 0, 1.9, 0, iron);
  cylinder(g, 0.028, 0.028, 2.2, 0x000000, 0, 1.8, 0, 8, metal(0xc6cace));
  // 挂一排衣服（长短不一，带衣架）
  const colors = palette;
  for (let i = 0; i < 9; i++) {
    const x = -1.0 + i * 0.25;
    const h = 1.0 + (i % 4) * 0.14;
    box(g, 0.22, h, 0.36, 0xffffff, x, 1.78 - h / 2, 0, fabric(colors[i % colors.length]));
    cylinder(g, 0.014, 0.014, 0.12, 0x000000, x, 1.84, 0, 6, metal(0xc6cace));
  }
  // 上层隔板 + 叠放的衣服
  box(g, 2.1, 0.05, 0.4, 0xffffff, 0, 2.0, 0, wood(0xb59a78));
  for (let i = 0; i < 5; i++) {
    box(g, 0.34, 0.14, 0.34, 0xffffff, -0.84 + i * 0.42, 2.11, 0, fabric(colors[(i + 3) % colors.length]));
  }
  // 价格牌
  box(g, 0.28, 0.18, 0.02, 0x000000, 0.9, 1.62, 0.2, mat(0xf6f1e4));
}

function mannequin(g) {
  // 人台：金属三脚架 + 布身 + 头
  cylinder(g, 0.22, 0.26, 0.04, 0x000000, 0, 0.02, 0, 18, metal(0x8a9096));
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const leg = box(g, 0.05, 0.06, 0.36, 0x000000, Math.cos(angle) * 0.16, 0.04, Math.sin(angle) * 0.16, metal(0x8a9096));
    leg.rotation.y = -angle;
  }
  cylinder(g, 0.05, 0.05, 0.9, 0x000000, 0, 0.49, 0, 10, metal(0xa8aeb3));
  // 身体（用几段不同粗细的圆柱/球拼，避免看起来像方块）
  // fabric() 返回的是「材质参数集」，要经 mat() 才能变成真材质；
  // 直接塞给 Mesh 会得到一堆没有 shader 的对象，切场景时 dispose 还会崩
  const dress = mat(0xffffff, fabric(0xb9856f));
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.86, 18), dress);
  torso.position.y = 1.34;
  torso.castShadow = true;
  g.add(torso);
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.3, 18), dress);
  waist.position.y = 0.9;
  waist.castShadow = true;
  g.add(waist);
  sphere(g, 0.17, 0xd8c4ae, 0, 1.98, 0, 16);
  // 无头（人台本来就没头）＋ 脖子
  cylinder(g, 0.09, 0.1, 0.16, 0xd8c4ae, 0, 1.86, 0, 12);
  // 裙子下摆
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.52, 0.5, 18, 1, true), dress);
  skirt.position.y = 0.72;
  skirt.castShadow = true;
  g.add(skirt);
  // 价格牌挂在手上
  box(g, 0.16, 0.22, 0.01, 0x000000, 0.3, 1.5, 0.2, mat(0xf6f1e4));
}

function cosmeticCounter(g, item) {
  const goods = goodsForShelf('cosmetic-counter', item?.id || 'cosmetic');
  const lipColors = goods.length ? goods.map((good) => good.color) : [0xc2605a, 0xd99a8f, 0xb85c74];
  box(g, 2.6, 1.0, 0.9, 0xffffff, 0, 0.5, 0, wood(0xe8e0d4));
  box(g, 2.7, 0.06, 0.96, 0xffffff, 0, 1.03, 0, stoneTop(0xf2eee6));
  // 背柜 + 灯箱镜子
  box(g, 2.6, 1.9, 0.3, 0xffffff, 0, 1.85, -0.6, wood(0xd8cbb8));
  const mirrorGlass = box(g, 2.2, 1.5, 0.02, 0x000000, 0, 1.9, -0.44, mirror());
  mirrorGlass.castShadow = false;
  // 镜前一圈灯珠
  for (let i = 0; i < 10; i++) {
    sphere(g, 0.045, 0xfff2d8, -1.02 + i * 0.226, 2.62, -0.4, 8, glowMat(0xfff6e6, 0xffd9a0, 1.8));
  }
  // 台面：口红架 + 香水瓶 + 试色卡
  for (let i = 0; i < 6; i++) {
    cylinder(g, 0.035, 0.035, 0.16, 0xffffff, -0.8 + i * 0.1, 1.14, 0.18, 8, mat(lipColors[i % lipColors.length]));
  }
  for (let i = 0; i < 3; i++) {
    cylinder(g, 0.06, 0.07, 0.2, 0xffffff, 0.4 + i * 0.2, 1.16, 0.1, 12, mat(0xd8e4e6, { roughness: 0.15, metalness: 0.1 }));
  }
  box(g, 0.34, 0.02, 0.24, 0x000000, 0.9, 1.06, 0.2, mat(0xf6ead8));
}

function fittingRoom(g) {
  const w = 1.8;
  // 三面隔板 + 顶
  box(g, w, 2.5, 0.1, 0xffffff, 0, 1.25, -0.85, wood(0xd8cbb8));
  box(g, 0.1, 2.5, 1.7, 0xffffff, -w / 2, 1.25, 0, wood(0xd8cbb8));
  box(g, 0.1, 2.5, 1.7, 0xffffff, w / 2, 1.25, 0, wood(0xd8cbb8));
  box(g, w + 0.2, 0.1, 1.9, 0xffffff, 0, 2.55, 0, wood(0xc9b8a0));
  // 帘子（竖条，产生褶皱感）
  for (let i = 0; i < 12; i++) {
    const x = -w / 2 + 0.08 + i * ((w - 0.16) / 11);
    const strip = box(g, (w - 0.1) / 12, 2.3, 0.06, 0xffffff, x, 1.2, 0.82,
      fabric(i % 2 ? 0xe3d6c6 : 0xdbcdba));
    strip.rotation.y = 0.04 * (i % 3 - 1);
  }
  // 帘杆 + 挂钩
  cylinder(g, 0.03, 0.03, w + 0.1, 0x000000, 0, 2.4, 0.82, 8, brass());
  // 里面：挂钩、凳子、拖鞋
  box(g, 0.5, 0.06, 0.06, 0x000000, 0.5, 1.8, -0.6, brass());
  box(g, 0.44, 0.06, 0.44, 0xffffff, -0.4, 0.46, -0.3, fabric(0xb8a691));
  for (const sx of [-1, 1]) box(g, 0.05, 0.44, 0.05, 0x000000, -0.4 + sx * 0.16, 0.22, -0.3, metal(0x4a4f54));
  // 门口的号码牌
  box(g, 0.24, 0.3, 0.03, 0x000000, -0.6, 2.16, 0.86, mat(0x3f4a52));
}

function mallPlanter(g) {
  // 方形种植池 + 小树
  box(g, 1.8, 0.6, 1.8, 0xffffff, 0, 0.3, 0, stoneTop(0xd9d2c4));
  box(g, 1.66, 0.1, 1.66, 0x000000, 0, 0.6, 0, mat(0x3e2f22, { roughness: 0.98 }));
  cylinder(g, 0.1, 0.13, 1.1, 0x000000, 0, 1.15, 0, 10, mat(0x6b5238, { roughness: 0.95 }));
  const leaf = mat(0x4f7a3e, { roughness: 0.85 });
  const leaf2 = mat(0x3f6533, { roughness: 0.85 });
  const spots = [[0, 1.9, 0, 0.55, 0.45, 0.55], [-0.34, 1.62, 0.2, 0.4, 0.32, 0.4],
    [0.36, 1.66, -0.18, 0.42, 0.34, 0.42], [0.1, 2.2, 0.16, 0.34, 0.28, 0.34]];
  spots.forEach(([x, y, z, sx, sy, sz], i) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), i % 2 ? leaf2 : leaf);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
  });
  // 池边碎石
  for (let i = 0; i < 10; i++) {
    sphere(g, 0.05, 0xb8b0a2, Math.cos(i * 1.7) * 0.6, 0.64, Math.sin(i * 1.7) * 0.6, 6);
  }
}

function mallDirectory(g) {
  // 立式楼层指示牌：黑色立柱 + 发光地图面
  box(g, 0.5, 0.08, 0.5, 0x000000, 0, 0.04, 0, dark(0x2b2e33));
  cylinder(g, 0.07, 0.07, 2.1, 0x000000, 0, 1.05, 0, 10, dark(0x33373c));
  box(g, 1.5, 1.2, 0.1, 0x000000, 0, 1.85, 0, dark(0x23262a));
  const face = box(g, 1.36, 1.06, 0.02, 0x000000, 0, 1.85, 0.07,
    fm('directory-face', () => new THREE.MeshStandardMaterial({
      color: 0x2f4a5c, emissive: 0x2b6a86, emissiveIntensity: 0.9, roughness: 0.5
    })));
  face.castShadow = false;
  // 楼层色块
  const colors = [0xe0b25f, 0x6fa8c7, 0x6fa87a, 0xc98f9f];
  for (let i = 0; i < 4; i++) {
    box(g, 0.16, 0.7, 0.01, 0x000000, -0.5 + i * 0.33, 1.85, 0.09, mat(colors[i], { emissive: colors[i], emissiveIntensity: 0.3 }));
  }
  // 顶部箭头灯
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.2, 4), glowMat(0x8ff5dc, 0x1d9e75, 1.4));
  arrow.position.set(0, 2.56, 0);
  g.add(arrow);
}

function displayCase(g, item) {
  const goods = goodsForShelf('display-case', item?.id || 'case');
  const tones = goods.length ? goods.map((good) => good.color) : [0xd8cbb2, 0xc9a583, 0x9a7a58, 0xb8a0b8];
  box(g, 2.0, 0.6, 0.8, 0xffffff, 0, 0.3, 0, wood(0xe8e0d4));
  // 玻璃罩
  const glassBox = box(g, 1.9, 1.0, 0.7, 0xffffff, 0, 1.1, 0,
    fm('display-glass', () => new THREE.MeshPhysicalMaterial({
      color: 0xcfe4ec, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.28,
      depthWrite: false, envMapIntensity: 2.2, clearcoat: 1
    })));
  glassBox.castShadow = false;
  // 内部层板与展品
  for (let i = 0; i < 3; i++) {
    box(g, 1.8, 0.03, 0.6, 0x000000, 0, 0.78 + i * 0.32, 0, dark(0x2b2e33));
    for (let j = 0; j < 4; j++) {
      box(g, 0.22, 0.18, 0.22, 0xffffff, -0.66 + j * 0.44, 0.88 + i * 0.32, 0,
        mat(tones[(i + j) % tones.length], { roughness: 0.6 }));
    }
  }
  // 柜内射灯
  for (const x of [-0.6, 0.6]) {
    sphere(g, 0.04, 0xfff2d8, x, 1.62, 0, 8, glowMat(0xfff6e6, 0xffd9a0, 1.8));
  }
  const glow = new THREE.PointLight(0xffe4bc, 1.2, 2.6, 2);
  glow.position.set(0, 1.4, 0.2);
  g.add(glow);
}

function mallBench(g) {
  // 商场中庭休息椅：三个连在一起的软包座
  const body = fabric(0x6f8a9c);
  box(g, 2.6, 0.4, 0.8, 0xffffff, 0, 0.4, 0, body);
  box(g, 2.6, 0.5, 0.2, 0xffffff, 0, 0.78, -0.3, body);
  for (let i = 0; i < 3; i++) {
    box(g, 0.78, 0.14, 0.62, 0xffffff, -0.82 + i * 0.82, 0.68, 0.06, fabric(0x7d97a8));
    box(g, 0.78, 0.3, 0.14, 0xffffff, -0.82 + i * 0.82, 0.88, -0.24, fabric(0x7d97a8));
  }
  for (const sx of [-1, 1]) {
    box(g, 0.18, 0.62, 0.76, 0xffffff, sx * 1.24, 0.52, 0, body);
    box(g, 0.2, 0.06, 0.44, 0x000000, sx * 1.24, 0.03, 0, metal(0x4a4f54));
  }
  // 中间的小茶几
  cylinder(g, 0.24, 0.26, 0.04, 0xffffff, 0, 0.44, 0.5, 18, stoneTop(0xe4ded1));
  cylinder(g, 0.05, 0.05, 0.42, 0x000000, 0, 0.22, 0.5, 8, metal(0x4a4f54));
}

/* ---------------- 洗衣店 / 面包房 ---------------- */

function washer(g) {
  const body = fm('washer-body', () => mat(0xeef1ef, { roughness: 0.34, metalness: 0.22 }));
  box(g, 0.8, 0.92, 0.78, 0xffffff, 0, 0.46, 0, body);
  box(g, 0.74, 0.17, 0.03, 0x000000, 0, 0.85, 0.4, mat(0x3f454a, { roughness: 0.5 }));
  cylinder(g, 0.055, 0.055, 0.03, 0x000000, 0.24, 0.85, 0.42, 12, metal(0xc2c7cb));
  box(g, 0.2, 0.05, 0.02, 0x000000, -0.14, 0.85, 0.42, mat(0x8fa8b5));

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.26, 0.035, 10, 28),
    metal(0xc7ccd0, { roughness: 0.35, metalness: 0.6 })
  );
  ring.position.set(0, 0.46, 0.4);
  g.add(ring);
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(0.245, 28),
    fm('washer-glass', () => new THREE.MeshPhysicalMaterial({
      color: 0x2f3a42, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.82,
      clearcoat: 1, envMapIntensity: 2
    }))
  );
  glass.position.set(0, 0.46, 0.401);
  g.add(glass);
  box(g, 0.26, 0.1, 0.03, 0x000000, -0.2, 0.86, 0.4, mat(0xa8b0b4, { roughness: 0.4 }));
}

function laundryShelf(g) {
  // 洗衣店货架：铁架 + 三层瓶瓶罐罐
  const frame = metal(0xc2c7cb, { roughness: 0.45, metalness: 0.55 });
  box(g, 2.2, 0.1, 0.5, 0x000000, 0, 0.05, 0, mat(0x5a6066));
  for (const sx of [-1, 1]) {
    box(g, 0.06, 1.9, 0.46, 0x000000, sx * 1.05, 0.95, 0, frame);
  }
  box(g, 2.2, 0.05, 0.5, 0x000000, 0, 1.9, 0, frame);
  const colors = [0x7aa8c7, 0xd8a8c0, 0xe8dcc4, 0x9fc7a8, 0xe0b25f];
  for (let i = 0; i < 3; i += 1) {
    const y = 0.32 + i * 0.5;
    box(g, 2.1, 0.035, 0.44, 0x000000, 0, y, 0, mat(0xd8dcde, { roughness: 0.5 }));
    for (let j = 0; j < 5; j += 1) {
      const h = 0.24 + (j % 3) * 0.05;
      box(g, 0.17, h, 0.2, 0x000000, -0.78 + j * 0.39, y + h / 2 + 0.02, 0,
        mat(colors[(i + j) % colors.length], { roughness: 0.42 }));
      box(g, 0.08, 0.05, 0.08, 0x000000, -0.78 + j * 0.39, y + h + 0.05, 0, mat(0xf0f2f2));
    }
  }
  box(g, 2.1, 0.09, 0.02, 0x000000, 0, 1.98, 0.26, mat(0xf2c14e, { roughness: 0.7 }));
}

function laundryRack(g) {
  // 挂衣杆：洗好的衣服挂在这里等人取
  const frame = metal(0xb9bec2, { roughness: 0.4, metalness: 0.6 });
  for (const sx of [-1, 1]) {
    box(g, 0.06, 1.8, 0.06, 0x000000, sx * 0.78, 0.9, 0, frame);
    box(g, 0.34, 0.05, 0.34, 0x000000, sx * 0.78, 0.03, 0, frame);
  }
  cylinder(g, 0.028, 0.028, 1.62, 0x000000, 0, 1.78, 0, 10, frame).rotation.z = Math.PI / 2;
  const colors = [0xd8e0e8, 0xe8dcc4, 0xc9d8c9, 0xe0c8c8];
  for (let i = 0; i < 4; i += 1) {
    const x = -0.55 + i * 0.37;
    box(g, 0.3, 0.55, 0.05, 0x000000, x, 1.42, 0, mat(colors[i], { roughness: 0.8 }));
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 10, Math.PI), metal(0x9aa0a4));
    hook.position.set(x, 1.76, 0);
    g.add(hook);
  }
  box(g, 1.2, 0.03, 0.36, 0x000000, 0, 1.1, 0, mat(0x8a9096, { roughness: 0.6 }));
}

function bakeryCase(g) {
  // 面包房玻璃展示柜：木底座 + 玻璃罩 + 两层现烤
  box(g, 2.2, 0.72, 0.92, 0xffffff, 0, 0.36, 0, wood(0x9a7350));
  box(g, 2.26, 0.06, 0.98, 0xffffff, 0, 0.74, 0, wood(0xb08a62));
  const glassMat = fm('bakery-glass', () => new THREE.MeshPhysicalMaterial({
    color: 0xdff0f4, metalness: 0.05, roughness: 0.04, transparent: true, opacity: 0.22,
    depthWrite: false, clearcoat: 1, envMapIntensity: 2.2
  }));
  box(g, 2.1, 1.0, 0.03, 0xffffff, 0, 1.28, 0.46, glassMat);
  for (const sx of [-1, 1]) box(g, 0.03, 1.0, 0.9, 0xffffff, sx * 1.06, 1.28, 0, glassMat);
  box(g, 2.16, 0.03, 0.96, 0xffffff, 0, 1.78, 0, glassMat);
  for (const sx of [-1, 1]) box(g, 0.06, 1.02, 0.06, 0x000000, sx * 1.06, 1.28, 0.46, wood(0x7d5a3e));
  box(g, 2.16, 0.06, 0.06, 0x000000, 0, 1.79, 0.46, wood(0x7d5a3e));
  const breadColors = [0xd9b078, 0xe0c090, 0xc9955f, 0xe8cfa0];
  for (let i = 0; i < 2; i += 1) {
    const y = 0.98 + i * 0.4;
    box(g, 2.0, 0.03, 0.78, 0x000000, 0, y, 0, mat(0xf0ece2, { roughness: 0.7 }));
    for (let j = 0; j < 6; j += 1) {
      const w = 0.22 + (j % 2) * 0.06;
      box(g, w, 0.14, 0.26, 0x000000, -0.8 + j * 0.32, y + 0.1, 0.04,
        mat(breadColors[(i * 3 + j) % breadColors.length], { roughness: 0.75 }));
    }
  }
  box(g, 0.34, 0.18, 0.02, 0x000000, -0.72, 0.86, 0.5, mat(0xf6efdc));
  box(g, 2.0, 0.03, 0.05, 0x000000, 0, 1.72, 0.2, glowMat(0xfff0cc, 0xffc06a, 1.2));
}

function bakeryOven(g) {
  // 面包房烤炉：不锈钢箱体 + 玻璃炉门
  const steel = fm('oven-steel', () => mat(0xb9bec2, { roughness: 0.3, metalness: 0.7 }));
  box(g, 1.5, 1.55, 0.86, 0xffffff, 0, 0.78, 0, steel);
  box(g, 1.56, 0.1, 0.92, 0x000000, 0, 1.58, 0, mat(0x8a9096, { roughness: 0.35, metalness: 0.6 }));
  box(g, 1.16, 0.78, 0.03, 0xffffff, 0, 0.78, 0.45, fm('oven-glass', () => new THREE.MeshPhysicalMaterial({
    color: 0x3a2f28, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.78,
    emissive: 0xff9a4a, emissiveIntensity: 0.35
  })));
  cylinder(g, 0.03, 0.03, 1.1, 0x000000, 0, 1.0, 0.49, 8, metal(0x6f767c)).rotation.z = Math.PI / 2;
  for (const sx of [-1, 1]) cylinder(g, 0.06, 0.06, 0.03, 0x000000, sx * 0.5, 1.55, 0.44, 12, metal(0x5f666c));
  box(g, 0.6, 0.06, 0.3, 0x000000, 0, 1.65, 0, mat(0x5f666c, { roughness: 0.5 }));
}

/* ---------------- 超市 ---------------- */

// 货架上的实物摆件：形状跟着 shop.js 的商品目录走，
// 这样"价签写牛奶"和"架上真有牛奶盒"永远是同一批货。
function goodsProp(g, shape, color, x, y, z, options = {}) {
  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = options.rot || 0;
  g.add(holder);
  const body = mat(color);
  const label = mat(0xf4efe2, { roughness: 0.7 });
  const cap = dark(0x40474c);
  switch (shape) {
    case 'bread': {
      box(holder, 0.24, 0.11, 0.14, 0xffffff, 0, 0.055, 0, wood(color));
      for (let i = 0; i < 3; i++) {
        box(holder, 0.018, 0.014, 0.095, 0x000000, -0.06 + i * 0.06, 0.112, 0, mat(0x9a7040, { roughness: 0.9 }));
      }
      break;
    }
    case 'carton': {
      box(holder, 0.1, 0.19, 0.1, 0xffffff, 0, 0.095, 0, body);
      box(holder, 0.104, 0.062, 0.104, 0x000000, 0, 0.1, 0, mat(0x6fa8c7, { roughness: 0.65 }));
      cylinder(holder, 0.02, 0.02, 0.02, 0xffffff, 0.028, 0.2, 0.028, 8, cap);
      break;
    }
    case 'tray': {
      box(holder, 0.24, 0.04, 0.15, 0xffffff, 0, 0.02, 0, mat(0xd8cbb2, { roughness: 0.85 }));
      for (let i = 0; i < 6; i++) {
        const egg = sphere(holder, 0.032, color, -0.075 + (i % 3) * 0.075, 0.055, -0.035 + Math.floor(i / 3) * 0.07, 8);
        egg.scale.set(0.86, 1.1, 0.86);
      }
      break;
    }
    case 'fruit': {
      sphere(holder, 0.072, color, 0, 0.074, 0, 10);
      cylinder(holder, 0.008, 0.008, 0.03, 0x000000, 0, 0.15, 0, 6, mat(0x6b5236));
      break;
    }
    case 'banana': {
      for (let i = 0; i < 4; i++) {
        const angle = -0.7 + i * 0.45;
        const bit = sphere(holder, 0.045, color, Math.sin(angle) * 0.075, 0.05 + Math.cos(angle) * 0.03, 0, 8);
        bit.scale.set(1.5, 0.72, 1);
      }
      box(holder, 0.02, 0.03, 0.02, 0x000000, -0.08, 0.02, 0, mat(0x8a7440));
      break;
    }
    case 'leaf': {
      for (let i = 0; i < 4; i++) {
        const leaf = sphere(holder, 0.055, color, -0.02 + (i % 2) * 0.05, 0.07 + Math.floor(i / 2) * 0.03, 0, 8);
        leaf.scale.set(1.25, 0.6, 1);
        leaf.rotation.z = 0.3 - i * 0.2;
      }
      break;
    }
    case 'root': {
      const root = cylinder(holder, 0.016, 0.034, 0.17, 0xffffff, 0, 0.05, 0, 8, body);
      root.rotation.z = Math.PI / 2;
      for (let i = 0; i < 3; i++) {
        box(holder, 0.035, 0.06, 0.012, 0x000000, 0.07, 0.07 + i * 0.008, -0.02 + i * 0.02, mat(0x6f9c5a, { roughness: 0.9 }));
      }
      break;
    }
    case 'cup': {
      cylinder(holder, 0.065, 0.052, 0.13, 0xffffff, 0, 0.065, 0, 12, body);
      cylinder(holder, 0.068, 0.068, 0.016, 0xffffff, 0, 0.134, 0, 12, mat(0xf2e6cf, { roughness: 0.6 }));
      break;
    }
    case 'bag': {
      box(holder, 0.16, 0.22, 0.055, 0xffffff, 0, 0.11, 0, body);
      box(holder, 0.175, 0.018, 0.03, 0x000000, 0, 0.225, 0, mat(0xd8cbb2, { roughness: 0.8 }));
      break;
    }
    case 'bottle': {
      cylinder(holder, 0.04, 0.042, 0.14, 0xffffff, 0, 0.07, 0, 10, body);
      cylinder(holder, 0.017, 0.028, 0.05, 0xffffff, 0, 0.165, 0, 8, mat(color));
      cylinder(holder, 0.02, 0.02, 0.022, 0x000000, 0, 0.198, 0, 8, cap);
      break;
    }
    case 'bucket': {
      cylinder(holder, 0.1, 0.075, 0.17, 0xffffff, 0, 0.085, 0, 14, mat(0xd94f45, { roughness: 0.6 }));
      for (let i = 0; i < 5; i++) {
        sphere(holder, 0.032, color, -0.05 + (i % 3) * 0.05, 0.18 + (i % 2) * 0.02, -0.02 + Math.floor(i / 3) * 0.04, 8);
      }
      break;
    }
    case 'cloth': {
      box(holder, 0.24, 0.055, 0.17, 0xffffff, 0, 0.028, 0, fm(`cloth-${color}`, () => surface(fabricSurface(color))));
      box(holder, 0.24, 0.012, 0.17, 0x000000, 0, 0.058, 0, label);
      break;
    }
    case 'mug': {
      cylinder(holder, 0.062, 0.058, 0.1, 0xffffff, 0, 0.05, 0, 12, body);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.011, 8, 14), body);
      handle.position.set(0.07, 0.055, 0);
      handle.rotation.y = Math.PI / 2;
      holder.add(handle);
      break;
    }
    case 'jar': {
      cylinder(holder, 0.065, 0.062, 0.09, 0xffffff, 0, 0.045, 0, 12, mat(color, { roughness: 0.4 }));
      cylinder(holder, 0.066, 0.066, 0.018, 0x000000, 0, 0.099, 0, 12, brass());
      break;
    }
    case 'box': {
      box(holder, 0.17, 0.11, 0.14, 0xffffff, 0, 0.055, 0, body);
      box(holder, 0.172, 0.03, 0.142, 0x000000, 0, 0.055, 0, label);
      break;
    }
    case 'lipstick': {
      cylinder(holder, 0.022, 0.022, 0.08, 0xffffff, 0, 0.04, 0, 8, body);
      cylinder(holder, 0.025, 0.025, 0.045, 0x000000, 0, 0.1, 0, 8, brass());
      break;
    }
    case 'book': {
      box(holder, 0.15, 0.2, 0.035, 0xffffff, 0, 0.1, 0, mat(color));
      box(holder, 0.152, 0.03, 0.037, 0x000000, 0, 0.18, 0, label);
      break;
    }
    case 'ticket': {
      box(holder, 0.13, 0.008, 0.07, 0xffffff, 0, 0.006, 0, label);
      box(holder, 0.13, 0.009, 0.012, 0x000000, 0, 0.007, 0.02, mat(0xd94f45));
      break;
    }
    case 'cake': {
      cylinder(holder, 0.07, 0.075, 0.06, 0xffffff, 0, 0.04, 0, 12, mat(0xd8b06a, { roughness: 0.85 }));
      cylinder(holder, 0.066, 0.066, 0.022, 0x000000, 0, 0.081, 0, 12, mat(color, { roughness: 0.55 }));
      sphere(holder, 0.016, 0xc4473e, 0, 0.1, 0, 8);
      break;
    }
    default: {
      box(holder, 0.18, 0.14, 0.16, 0xffffff, 0, 0.07, 0, body);
    }
  }
  return holder;
}

function marketShelf(g, item) {
  // 双面货架（超市中岛）：铁架 + 背板 + 两侧四层商品
  const goods = goodsForShelf('market-shelf', item?.id || 'market-shelf');
  const frame = metal(0xc2c7cb, { roughness: 0.45, metalness: 0.55 });
  box(g, 2.8, 0.14, 1.0, 0x000000, 0, 0.07, 0, dark(0x5a6066));
  box(g, 2.8, 0.06, 1.0, 0x000000, 0, 1.9, 0, frame);
  box(g, 2.8, 1.8, 0.06, 0xffffff, 0, 0.98, 0, fm('gondola-back', () => mat(0xe4e6e4, { roughness: 0.7 })));
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const y = 0.34 + i * 0.42;
      box(g, 2.7, 0.04, 0.42, 0x000000, 0, y, side * 0.26, frame);
      const good = goods[(i + (side > 0 ? 1 : 0)) % Math.max(1, goods.length)];
      for (let j = 0; j < 6; j++) {
        if (!good) break;
        goodsProp(g, good.shape, good.color, -1.05 + j * 0.42, y + 0.02, side * 0.26, {
          rot: Math.PI / 2
        });
      }
    }
    // 货架前端的价签条
    box(g, 2.7, 0.1, 0.02, 0x000000, 0, 0.26, side * 0.47, mat(0xf2c14e, { roughness: 0.7 }));
  }
  // 端头促销牌
  box(g, 0.5, 0.7, 0.03, 0x000000, 1.24, 1.5, 0.5, mat(0xd94f45));
}

function fridgeCase(g, item) {
  // 冷藏柜：下部机组 + 上部玻璃门，里面一排饮料
  const goods = goodsForShelf('fridge-case', item?.id || 'fridge-case');
  box(g, 2.4, 0.9, 1.0, 0xffffff, 0, 0.45, 0, fm('fridge-case-body', () => mat(0xe8ebee, { roughness: 0.35, metalness: 0.35 })));
  box(g, 2.4, 0.1, 1.0, 0x000000, 0, 0.95, 0, dark(0x9aa0a4));
  // 玻璃门（三扇）
  for (let i = 0; i < 3; i++) {
    const x = -0.8 + i * 0.8;
    box(g, 0.74, 1.4, 0.04, 0xffffff, x, 1.75, 0.48, fm('fridge-case-glass', () => new THREE.MeshPhysicalMaterial({
      color: 0xcfe4ec, metalness: 0.15, roughness: 0.03, transparent: true, opacity: 0.24,
      depthWrite: false, envMapIntensity: 2.4, clearcoat: 1
    })));
    box(g, 0.05, 1.4, 0.08, 0x000000, x + 0.37, 1.75, 0.46, metal(0xa8aeb3));
    box(g, 0.05, 1.4, 0.08, 0x000000, x - 0.37, 1.75, 0.46, metal(0xa8aeb3));
  }
  // 内部层板 + 饮料：一层一种货，价签上写什么架上就是什么
  for (let i = 0; i < 4; i++) {
    const y = 1.14 + i * 0.34;
    box(g, 2.3, 0.03, 0.7, 0x000000, 0, y, 0.1, dark(0xdfe4e6));
    const good = goods[i % Math.max(1, goods.length)];
    for (let j = 0; j < 8; j++) {
      if (!good) break;
      goodsProp(g, good.shape, good.color, -0.98 + j * 0.28, y + 0.015, 0.1, { rot: Math.PI / 2 });
    }
  }
  // 冷光
  const cold = new THREE.PointLight(0xbfe6ff, 2.2, 5, 2);
  cold.position.set(0, 1.8, 0.8);
  g.add(cold);
  // 顶部价签
  box(g, 2.3, 0.16, 0.02, 0x000000, 0, 2.5, 0.5, mat(0x2f5a7a));
}

function produceStand(g, item) {
  // 蔬果摊：木质斜台 + 五个货筐，筐里装的就是价签上的蔬果
  const goods = goodsForShelf('produce-stand', item?.id || 'produce-stand');
  box(g, 2.2, 0.5, 1.3, 0xffffff, 0, 0.25, 0, wood(0xa8845c));
  box(g, 2.24, 0.06, 1.34, 0xffffff, 0, 0.53, 0, wood(0xb89467));
  const spots = [[-0.68, -0.3], [0, -0.3], [0.68, -0.3], [-0.34, 0.32], [0.34, 0.32]];
  spots.forEach(([x, z], index) => {
    const good = goods[index % Math.max(1, goods.length)];
    box(g, 0.62, 0.24, 0.5, 0x000000, x, 0.64, z, wood(0xc2a478));
    box(g, 0.54, 0.2, 0.42, 0x000000, x, 0.66, z, mat(0x5a4632));
    if (!good) return;
    for (let i = 0; i < 6; i++) {
      const px = x - 0.16 + (i % 3) * 0.16;
      const pz = z - 0.09 + Math.floor(i / 3) * 0.18;
      goodsProp(g, good.shape, good.color, px, 0.74, pz, { rot: i * 1.1 });
    }
  });
  // 立式价签
  box(g, 0.36, 0.5, 0.02, 0x000000, -1.0, 1.1, 0.6, mat(0xf6efdc));
  cylinder(g, 0.02, 0.02, 0.5, 0x000000, -1.0, 0.78, 0.6, 6, metal(0x8a9096));
}

function shopCounter(g) {
  box(g, 2.6, 1.0, 0.9, 0xffffff, 0, 0.5, 0, wood(0x7d6046));
  box(g, 2.7, 0.07, 0.96, 0xffffff, 0, 1.03, 0, stoneTop(0xc2c4c0));
  // 收银机 + 客显
  box(g, 0.44, 0.24, 0.34, 0x000000, -0.5, 1.19, 0, dark(0x2f3438));
  const posScreen = box(g, 0.36, 0.26, 0.03, 0x000000, -0.5, 1.38, 0.1,
    fm('pos-screen', () => new THREE.MeshStandardMaterial({
      map: null, color: 0x8fd6c4, emissive: 0x4fbfa0, emissiveIntensity: 1.4, roughness: 0.3
    })));
  posScreen.rotation.x = -0.24;
  // 扫码枪 + 小票机
  box(g, 0.08, 0.06, 0.3, 0x000000, 0.4, 1.11, 0.2, dark(0x23262a));
  box(g, 0.24, 0.18, 0.2, 0x000000, 0.9, 1.16, -0.16, dark(0x33373c));
  // 台面商品
  for (let i = 0; i < 4; i++) {
    box(g, 0.16, 0.22, 0.16, 0x000000, 0.1 + i * 0.2, 1.18, 0.24, mat(0xd8cbb2, { roughness: 0.82 }));
  }
  // 柜台前的购物篮堆
  for (let i = 0; i < 3; i++) {
    box(g, 0.5, 0.2, 0.38, 0x000000, 0, 0.12 + i * 0.14, 0.62, mat(0xc45a4e, { roughness: 0.7 }));
  }
}

function shoppingCart(g) {
  const wire = metal(0xc6cace, { roughness: 0.35, metalness: 0.7 });
  // 篮身：底板 + 四周细栏
  box(g, 1.0, 0.04, 0.62, 0x000000, 0, 0.55, 0, wire);
  for (const side of [-1, 1]) {
    box(g, 1.0, 0.5, 0.03, 0x000000, 0, 0.8, side * 0.3, wire);
    box(g, 0.03, 0.5, 0.62, 0x000000, side * 0.49, 0.8, 0, wire);
    for (let i = 0; i < 3; i++) box(g, 1.0, 0.015, 0.015, 0x000000, 0, 0.66 + i * 0.16, side * 0.3, wire);
  }
  // 车架 + 把手 + 四个轮子
  for (const sx of [-1, 1]) {
    const leg = box(g, 0.04, 0.5, 0.04, 0x000000, sx * 0.42, 0.28, -0.22, metal(0x8a9096));
    leg.rotation.x = 0.14;
    for (const sz of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 10), dark(0x1c1e21));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx * 0.44, 0.07, sz * 0.26);
      g.add(wheel);
    }
  }
  box(g, 1.0, 0.05, 0.05, 0x000000, 0, 1.06, -0.32, metal(0x8a9096));
  box(g, 1.06, 0.07, 0.07, 0x000000, 0, 1.06, -0.34, mat(0xc45a4e, { roughness: 0.6 }));
  // 车里放着两件商品
  box(g, 0.28, 0.3, 0.24, 0x000000, -0.2, 0.72, 0, mat(0x6fa8c7, { roughness: 0.8 }));
  box(g, 0.2, 0.36, 0.2, 0x000000, 0.24, 0.75, 0.06, mat(0xe0b25f, { roughness: 0.8 }));
}

function promoPallet(g) {
  // 木托盘 + 堆成金字塔的促销箱
  box(g, 1.6, 0.16, 1.6, 0xffffff, 0, 0.08, 0, wood(0xa8845c));
  const colors = [0xd4685e, 0xe0b25f, 0x6fa8c7];
  for (let layer = 0; layer < 3; layer++) {
    const n = 3 - layer;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        box(g, 0.44, 0.42, 0.44, 0x000000,
          -0.4 + i * 0.44 - layer * 0.22, 0.16 + layer * 0.43 + 0.21, -0.4 + j * 0.44 - layer * 0.22,
          mat(colors[(layer + i + j) % 3], { roughness: 0.8 }));
      }
    }
  }
  // 顶上的促销牌
  cylinder(g, 0.02, 0.02, 0.8, 0x000000, 0, 1.7, 0, 6, metal(0x8a9096));
  box(g, 0.7, 0.44, 0.02, 0x000000, 0, 2.0, 0, mat(0xd94f45));
}

function basketStack(g) {
  for (let i = 0; i < 6; i++) {
    box(g, 0.56, 0.18, 0.42, 0x000000, 0, 0.1 + i * 0.13, 0, mat(0xc45a4e, { roughness: 0.72 }));
  }
  for (const sx of [-1, 1]) {
    box(g, 0.03, 0.26, 0.42, 0x000000, sx * 0.28, 0.5, 0, metal(0x8a9096));
  }
}

/* ---------------- 公园 ---------------- */

function parkBench(g) {
  const woodMat = mat(0xa9754c, { roughness: 0.8 });
  const iron = metal(0x3b3f42, { roughness: 0.5, metalness: 0.4 });
  for (const sx of [-1, 1]) {
    box(g, 0.12, 0.5, 0.66, 0x000000, sx * 1.28, 0.25, 0.04, iron);
    box(g, 0.12, 1.05, 0.1, 0x000000, sx * 1.28, 0.86, -0.3, iron);
    box(g, 0.4, 0.08, 0.7, 0x000000, sx * 1.28, 0.04, 0.04, iron);
  }
  for (let i = 0; i < 4; i++) box(g, 2.6, 0.08, 0.17, 0xffffff, 0, 0.52, -0.12 + i * 0.18, woodMat);
  for (let i = 0; i < 3; i++) box(g, 2.6, 0.2, 0.07, 0xffffff, 0, 0.72 + i * 0.24, -0.32, woodMat);
  // 扶手
  for (const sx of [-1, 1]) box(g, 2.2, 0.06, 0.08, 0xffffff, 0, 0.62, 0.06, woodMat);
}

function loveBench(g) {
  const woodMat = mat(0xa9754c, { roughness: 0.78 });
  const iron = mat(0x3b3f42, { roughness: 0.5, metalness: 0.4 });
  for (const sx of [-1, 1]) {
    box(g, 0.12, 0.5, 0.66, 0x000000, sx * 1.34, 0.25, 0.06, iron);
    box(g, 0.12, 1.7, 0.1, 0x000000, sx * 1.34, 0.93, -0.28, iron);
  }
  for (let i = 0; i < 3; i++) box(g, 2.76, 0.08, 0.17, 0xffffff, 0, 0.52, -0.14 + i * 0.19, woodMat);
  for (let i = 0; i < 5; i++) box(g, 2.76, 0.18, 0.07, 0xffffff, 0, 0.74 + i * 0.26, -0.32, woodMat);
  // 心形靠背
  const heart = new THREE.Group();
  const hm = mat(0xf2668c, { roughness: 0.5, emissive: 0xf2668c, emissiveIntensity: 0.22 });
  for (const side of [-1, 1]) {
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), hm);
    lobe.position.set(side * 0.11, 0.08, 0);
    heart.add(lobe);
  }
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.36, 12), hm);
  tip.rotation.z = Math.PI;
  tip.position.y = -0.16;
  heart.add(tip);
  heart.position.set(0, 2.16, -0.36);
  g.add(heart);
  // 两侧小灯
  for (const sx of [-1, 1]) {
    sphere(g, 0.08, 0xffe6b8, sx * 1.42, 1.5, -0.28, 10, glowMat(0xffe6b8, 0xffb45e, 1.7));
  }
  const glow = new THREE.PointLight(0xffc078, 2.6, 6, 2);
  glow.position.set(0, 1.2, 0);
  g.add(glow);
}

// 公园草丛里的蛋：草窝 + 奶油色蛋壳 + 一圈青绿斑点，夜里有一点微光
function mysteryEgg(g) {
  const straw = fm('egg-straw', () => mat(0x9c7c4c, { roughness: 0.98 }));
  const dark = fm('egg-straw-dark', () => mat(0x7c6038, { roughness: 0.98 }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.12, 7, 20), straw);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.13;
  ring.scale.z = 1.15;
  g.add(ring);
  for (let i = 0; i < 16; i += 1) {
    const a = i * 2.4;
    const stick = box(g, 0.055, 0.05, 0.5 + (i % 3) * 0.08, 0x000000,
      Math.cos(a) * 0.42, 0.12 + (i % 2) * 0.03, Math.sin(a) * 0.5,
      i % 2 ? dark : straw);
    stick.rotation.y = a + 0.6;
    stick.rotation.z = 0.12;
  }

  const shell = fm('egg-shell', () => new THREE.MeshStandardMaterial({
    color: 0xf4eddc, roughness: 0.52, metalness: 0.02,
    emissive: 0x2f5a4a, emissiveIntensity: 0.3
  }));
  const egg = new THREE.Mesh(new THREE.SphereGeometry(0.33, 22, 18), shell);
  egg.scale.set(1, 1.34, 1);
  egg.position.y = 0.62;
  egg.castShadow = true;
  g.add(egg);

  const spot = fm('egg-spot', () => mat(0x4f8f7a, { roughness: 0.6 }));
  for (const [sx, sy, sz, r] of [
    [0.18, 0.18, 0.26, 0.038],
    [-0.2, 0.1, 0.24, 0.032],
    [0.05, -0.1, 0.31, 0.03],
    [-0.12, 0.34, 0.18, 0.028],
    [0.24, 0.36, 0.12, 0.026]
  ]) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), spot);
    dot.position.set(sx, 0.62 + sy * 1.2, sz);
    dot.scale.set(1, 0.7, 1);
    g.add(dot);
  }

  const light = new THREE.PointLight(0xc9efd9, 0.95, 2.8, 2);
  light.position.set(0, 0.82, 0);
  g.add(light);
}

function parkLamp(g) {
  cylinder(g, 0.3, 0.34, 0.16, 0x000000, 0, 0.08, 0, 14, metal(0x3f4a52));
  cylinder(g, 0.08, 0.12, 3.0, 0x000000, 0, 1.5, 0, 10, metal(0x3f4a52));
  // 灯头：四角灯笼
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.22, 0.5, 4, 1, true), glassPanelLike());
  head.position.y = 3.1;
  head.rotation.y = Math.PI / 4;
  g.add(head);
  box(g, 0.42, 0.08, 0.42, 0x000000, 0, 3.38, 0, metal(0x3f4a52));
  box(g, 0.36, 0.06, 0.36, 0x000000, 0, 2.84, 0, metal(0x3f4a52));
  sphere(g, 0.1, 0xffe6b8, 0, 3.08, 0, 10, glowMat(0xfff0cc, 0xffc06a, 2));
  const light = new THREE.PointLight(0xffcf95, 3.4, 8, 2);
  light.position.set(0, 3.05, 0);
  g.add(light);
}

function glassPanelLike() {
  return fm('park-lamp-glass', () => new THREE.MeshPhysicalMaterial({
    color: 0xfff0d0, metalness: 0.05, roughness: 0.25, transparent: true, opacity: 0.42,
    emissive: 0xffc06a, emissiveIntensity: 0.6, side: THREE.DoubleSide, depthWrite: false
  }));
}

function flowerBed(g) {
  // 石砌花池 + 分层花色
  box(g, 2.4, 0.42, 2.4, 0xffffff, 0, 0.21, 0, stoneTop(0xc9c2b2));
  box(g, 2.24, 0.12, 2.24, 0x000000, 0, 0.44, 0, mat(0x4a3a2b, { roughness: 0.98 }));
  const colors = [0xb8574f, 0xcf9f4f, 0xc48fa2, 0xa892b5, 0xdcd5c4, 0x8aa8b5];
  for (let i = 0; i < 34; i++) {
    const angle = i * 1.9;
    const radius = 0.2 + (i % 6) * 0.16;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    sphere(g, 0.09 + (i % 3) * 0.015, colors[i % colors.length], x, 0.58 + (i % 2) * 0.06, z, 7);
    if (i % 3 === 0) {
      const leaf = sphere(g, 0.1, 0x4e7a3e, x + 0.1, 0.54, z - 0.08, 6);
      leaf.scale.set(1.4, 0.4, 1);
    }
  }
  // 中间一小丛观赏草
  for (let i = 0; i < 5; i++) {
    const blade = box(g, 0.03, 0.5, 0.03, 0x000000, Math.cos(i * 1.3) * 0.12, 0.75, Math.sin(i * 1.3) * 0.12, mat(0x6f8a4a, { roughness: 0.95 }));
    blade.rotation.z = (i % 2 ? 1 : -1) * 0.16;
  }
}

function fountainSmall(g) {
  // 圆形石池 + 三层小喷泉
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.62, 0.5, 40, 1, true), stoneTop(0xbdb6a6));
  wall.position.y = 0.25;
  wall.castShadow = true;
  wall.receiveShadow = true;
  g.add(wall);
  const rim = new THREE.Mesh(new THREE.RingGeometry(1.42, 1.66, 40), stoneTop(0xc9c2b2));
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.5;
  g.add(rim);
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.42, 40), fm('fountain-water', () => new THREE.MeshPhysicalMaterial({
    color: 0x4f8791, roughness: 0.04, metalness: 0.3, transparent: true, opacity: 0.9,
    envMapIntensity: 2.4, clearcoat: 1
  })));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.44;
  g.add(water);
  // 中心柱与上层水盘
  cylinder(g, 0.26, 0.34, 0.9, 0x000000, 0, 0.7, 0, 16, stoneTop(0xc2bbab));
  cylinder(g, 0.72, 0.5, 0.16, 0x000000, 0, 1.2, 0, 22, stoneTop(0xc9c2b2));
  cylinder(g, 0.16, 0.2, 0.5, 0x000000, 0, 1.5, 0, 12, stoneTop(0xc2bbab));
  cylinder(g, 0.42, 0.34, 0.12, 0x000000, 0, 1.76, 0, 18, stoneTop(0xc9c2b2));
  sphere(g, 0.14, 0xc9c2b2, 0, 1.92, 0, 14);
  // 水柱
  const jet = fm('fountain-jet', () => new THREE.MeshPhysicalMaterial({
    color: 0xdff2f5, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.36, envMapIntensity: 2
  }));
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.72, 6, 1, true), jet);
    stream.position.set(Math.cos(angle) * 0.42, 1.42, Math.sin(angle) * 0.42);
    g.add(stream);
  }
  // 水声代替不了，给一点冷色光让水面亮起来
  const light = new THREE.PointLight(0xbfe6ff, 1.4, 4, 2);
  light.position.set(0, 1.1, 0);
  g.add(light);
}

function picnicTable(g) {
  box(g, 2.4, 0.09, 1.0, 0xffffff, 0, 0.76, 0, wood(0xb08a62));
  for (const sx of [-1, 1]) {
    box(g, 0.14, 0.72, 0.9, 0x000000, sx * 0.9, 0.36, 0, wood(0x9a7a58));
  }
  // 两侧连体长凳
  for (const sz of [-1, 1]) {
    box(g, 2.4, 0.08, 0.34, 0xffffff, 0, 0.48, sz * 0.78, wood(0xb08a62));
    for (const sx of [-1, 1]) {
      const leg = box(g, 0.1, 0.48, 0.1, 0x000000, sx * 0.82, 0.24, sz * 0.78, wood(0x9a7a58));
      leg.rotation.x = sz * 0.2;
    }
  }
  // 桌面的野餐篮与杯子
  box(g, 0.56, 0.24, 0.4, 0xffffff, -0.6, 0.92, 0, wood(0xa8845c));
  box(g, 0.5, 0.06, 0.06, 0x000000, -0.6, 1.06, 0, wood(0x8a6a4c));
  for (let i = 0; i < 3; i++) {
    cylinder(g, 0.055, 0.05, 0.13, 0xffffff, 0.3 + i * 0.18, 0.87, 0.1, 10, plastic(0xe8e0d0));
  }
}

function gazebo(g) {
  // 四柱凉亭 + 锥顶 + 内部两把长椅
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(g, 0.2, 3.0, 0.2, 0xffffff, sx * 1.9, 1.5, sz * 1.9, wood(0x8a6547));
      box(g, 0.34, 0.12, 0.34, 0xffffff, sx * 1.9, 0.06, sz * 1.9, wood(0x7d5a3f));
    }
  }
  for (const sz of [-1, 1]) box(g, 4.2, 0.16, 0.18, 0xffffff, 0, 3.05, sz * 1.9, wood(0x7d5a3f));
  for (const sx of [-1, 1]) box(g, 0.18, 0.16, 4.2, 0xffffff, sx * 1.9, 3.05, 0, wood(0x7d5a3f));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.5, 4), mat(0x7a5240, { roughness: 0.9 }));
  roof.position.y = 3.85;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  g.add(roof);
  sphere(g, 0.14, 0xc9a96a, 0, 4.66, 0, 10, brass());
  // 内部：两把相对的长椅
  for (const sz of [-1, 1]) {
    box(g, 3.0, 0.1, 0.5, 0xffffff, 0, 0.52, sz * 1.3, wood(0xa9754c));
    box(g, 3.0, 0.5, 0.08, 0xffffff, 0, 0.78, sz * 1.55, wood(0xa9754c));
    for (const sx of [-1, 1]) box(g, 0.1, 0.5, 0.5, 0x000000, sx * 1.2, 0.26, sz * 1.3, wood(0x7d5a3f));
  }
  // 柱子上的挂灯
  for (const sx of [-1, 1]) {
    sphere(g, 0.09, 0xffe6b8, sx * 1.9, 2.6, 1.9, 8, glowMat(0xfff0cc, 0xffc06a, 1.8));
  }
  const light = new THREE.PointLight(0xffcf95, 2.0, 6, 2);
  light.position.set(0, 2.6, 0);
  g.add(light);
}

function parkBin(g) {
  cylinder(g, 0.24, 0.2, 0.86, 0xffffff, 0, 0.45, 0, 14, wood(0x7a5f45));
  for (let i = 0; i < 6; i++) {
    const bar = box(g, 0.03, 0.8, 0.03, 0x000000, Math.cos(i) * 0.23, 0.45, Math.sin(i) * 0.23, metal(0x4a4f54));
    bar.castShadow = false;
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 16), metal(0x3f4a52, { roughness: 0.5 }));
  cap.position.y = 0.9;
  g.add(cap);
  // 露出来的垃圾袋
  sphere(g, 0.16, 0x2f3438, 0.02, 0.82, 0.02, 8);
}

function swingDouble(g) {
  const woodMat = mat(0xb08a62, { roughness: 0.8 });
  const rope = mat(0x6b5a45, { roughness: 0.9 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = box(g, 0.12, 3.0, 0.12, 0x000000, sx * 1.15, 1.4, sz * 0.5, woodMat);
      leg.rotation.x = sz * 0.17;
    }
    box(g, 0.12, 0.14, 1.2, 0x000000, sx * 1.15, 2.76, 0, woodMat);
  }
  box(g, 2.5, 0.14, 0.14, 0x000000, 0, 2.86, 0, woodMat);
  for (const sx of [-0.64, 0.64]) cylinder(g, 0.026, 0.026, 2.0, 0x000000, sx, 1.86, 0, 6, rope);
  box(g, 1.6, 0.1, 0.6, 0xffffff, 0, 0.82, 0, woodMat);
  box(g, 1.5, 0.6, 0.09, 0xffffff, 0, 1.12, -0.28, woodMat);
  box(g, 1.44, 0.09, 0.52, 0xffffff, 0, 0.89, 0, mat(0xe8a0b4, { roughness: 0.92 }));
  for (const sx of [-1, 1]) {
    const cushion = box(g, 0.42, 0.34, 0.12, 0xffffff, sx * 0.42, 1.12, -0.2, mat(0xf6dbe3, { roughness: 0.94 }));
    cushion.rotation.z = sx * 0.1;
  }
  for (let i = 0; i < 6; i++) {
    sphere(g, 0.055, 0xfff0cc, -1.0 + i * 0.4, 2.78 - Math.sin((i / 5) * Math.PI) * 0.2, 0.06, 8,
      glowMat(0xfff0cc, 0xffc06a, 1.8));
  }
  const glow = new THREE.PointLight(0xffc078, 2.8, 6, 2);
  glow.position.set(0, 2.0, 0);
  g.add(glow);
}

function parasolSet(g) {
  // 遮阳伞 + 圆桌 + 两把椅子
  cylinder(g, 0.05, 0.05, 2.5, 0x000000, 0, 1.25, -0.3, 8, metal(0x6d7377));
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.5, 12, 1, true), mat(0xd8cbb2, { roughness: 0.92, side: THREE.DoubleSide }));
  canopy.position.set(0, 2.5, -0.3);
  canopy.castShadow = true;
  g.add(canopy);
  sphere(g, 0.08, 0xffe6b8, 0, 2.24, -0.3, 8, glowMat(0xffe6b8, 0xffc98a, 1.5));
  // 圆桌
  cylinder(g, 0.55, 0.55, 0.07, 0xffffff, 0, 0.74, 0, 26, wood(0xc9b8a0));
  cylinder(g, 0.06, 0.06, 0.72, 0x000000, 0, 0.37, 0, 8, metal(0x555f63));
  cylinder(g, 0.32, 0.36, 0.04, 0x000000, 0, 0.02, 0, 16, metal(0x545e62));
  // 桌上：咖啡杯 + 花瓶
  cylinder(g, 0.055, 0.05, 0.11, 0xffffff, 0.16, 0.83, 0.1, 10, plastic(0xf0e8d6));
  cylinder(g, 0.06, 0.05, 0.2, 0xffffff, -0.16, 0.87, -0.06, 10, plastic(0xd8e2e6));
  sphere(g, 0.065, 0xf07f9a, -0.16, 0.99, -0.06, 8);
  // 两把椅子（面对面）
  for (const [cz, rot] of [[0.95, Math.PI], [-0.95, 0]]) {
    const chair = new THREE.Group();
    box(chair, 0.56, 0.07, 0.54, 0xffffff, 0, 0.48, 0, wood(0xb98d63));
    box(chair, 0.54, 0.5, 0.07, 0xffffff, 0, 0.74, -0.24, wood(0xb98d63));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) box(chair, 0.05, 0.48, 0.05, 0x000000, sx * 0.22, 0.24, sz * 0.21, metal(0x4d5356));
    }
    chair.position.set(0, 0, cz);
    chair.rotation.y = rot;
    g.add(chair);
  }
}

/* ---------------- 影院 ---------------- */

// 影院巨幕：10.5 × 5.9 米（16:9），整块屏走 screens.js，可直接接视频
function cinemaScreen(g) {
  const w = 10.5;
  const h = 5.9;
  // 黑框 + 屏幕
  box(g, w + 0.3, h + 0.3, 0.16, 0x000000, 0, 3.2, 0, dark(0x111214));
  screenPanel(g, { w, h, y: 3.2, z: 0.09, name: '影院巨幕', content: 'cinema', glow: 1.9 });
  // 两侧幕布
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const curtain = box(g, 0.34 + i * 0.05, h + 0.6, 0.12, 0xffffff, sx * (w / 2 + 0.3 + i * 0.36), 3.3, 0.12,
        fabric(i % 2 ? 0x6e1f28 : 0x59161f));
      curtain.rotation.y = sx * 0.04;
    }
    // 幕布顶的帷幔
    box(g, 1.9, 0.4, 0.2, 0xffffff, sx * (w / 2 + 0.9), h + 0.55, 0.14, fabric(0x6e1f28));
  }
  box(g, w + 0.5, 0.24, 0.22, 0x000000, 0, h + 0.2, 0.1, dark(0x2a1418));
  // 顶部氛围灯条
  for (let i = 0; i < 9; i++) {
    sphere(g, 0.07, 0xffd8a0, -w / 2 + 0.5 + i * (w - 1) / 8, h + 0.42, 0.24, 8, glowMat(0xffe0b0, 0xffb45e, 1.6));
  }
  // 屏幕的冷光溢出
  const light = new THREE.PointLight(0xbfd8ff, 3.2, 14, 2);
  light.position.set(0, 2.6, 2.2);
  g.add(light);
  // 舞台台阶
  box(g, w + 1.4, 0.3, 0.7, 0x000000, 0, 0.15, 0.55, dark(0x1a1a1e));
}

// 一排影院座椅：软包翻板椅 + 扶手杯架
function seatRow(g, count = 4) {
  const body = fabric(0xa53848);
  const w = count * 1.05;
  for (let i = 0; i < count; i++) {
    const x = -w / 2 + 0.525 + i * 1.05;
    box(g, 0.98, 0.36, 0.9, 0xffffff, x, 0.44, 0, body);
    box(g, 0.98, 0.14, 0.82, 0xffffff, x, 0.64, 0.06, fabric(0xb44a5a));
    box(g, 0.98, 0.9, 0.2, 0xffffff, x, 1.0, -0.42, body);
    box(g, 0.86, 0.3, 0.14, 0xffffff, x, 1.36, -0.46, fabric(0xab4050));
  }
  // 共享扶手 + 杯架
  for (let i = 0; i <= count; i++) {
    const x = -w / 2 + i * 1.05;
    box(g, 0.08, 0.16, 0.86, 0x000000, x, 0.72, 0, dark(0x2b2e33));
    cylinder(g, 0.09, 0.09, 0.04, 0x000000, x, 0.82, 0.28, 12, dark(0x1c1e21));
  }
  // 底座
  box(g, w + 0.1, 0.26, 0.9, 0x000000, 0, 0.13, 0, dark(0x232529));
  // 台阶地脚灯
  for (const sx of [-1, 1]) {
    sphere(g, 0.05, 0x9ad6ff, sx * (w / 2 + 0.12), 0.18, 0.4, 6, glowMat(0xd4ecff, 0x5ab6ff, 1.8));
  }
}

// 情侣双人座：一个宽沙发座，中间只留一个扶手
function cinemaLoveseat(g) {
  const body = fabric(0x93313f);
  box(g, 2.0, 0.4, 1.05, 0xffffff, 0, 0.46, 0, body);
  box(g, 1.9, 0.16, 0.95, 0xffffff, 0, 0.68, 0.06, fabric(0xab4050));
  box(g, 2.0, 1.0, 0.22, 0xffffff, 0, 1.06, -0.48, body);
  box(g, 1.86, 0.34, 0.16, 0xffffff, 0, 1.46, -0.52, fabric(0xb44a5a));
  for (const sx of [-1, 1]) {
    box(g, 0.16, 0.28, 0.95, 0x000000, sx * 1.0, 0.8, 0, dark(0x2b2e33));
    cylinder(g, 0.1, 0.1, 0.04, 0x000000, sx * 0.84, 0.9, 0.3, 12, dark(0x1c1e21));
  }
  box(g, 2.1, 0.3, 1.0, 0x000000, 0, 0.15, 0, dark(0x232529));
  // 两杯饮料放在杯架上
  for (const sx of [-1, 1]) {
    cylinder(g, 0.07, 0.06, 0.2, 0xffffff, sx * 0.84, 1.02, 0.3, 12, mat(0xe0b25f, { roughness: 0.3 }));
    cylinder(g, 0.012, 0.012, 0.22, 0x000000, sx * 0.84, 1.12, 0.3, 6, mat(0xd94f45, { roughness: 0.5 }));
  }
}

function popcornMachine(g) {
  // 复古玻璃爆米花机：底座 + 玻璃箱 + 顶部招牌
  box(g, 1.1, 0.9, 0.9, 0xffffff, 0, 0.45, 0, mat(0xb03a32, { roughness: 0.5, metalness: 0.25 }));
  box(g, 1.16, 0.06, 0.96, 0x000000, 0, 0.92, 0, brass());
  // 玻璃箱
  const glass = box(g, 0.86, 0.9, 0.7, 0xffffff, 0, 1.44, 0, fm('popcorn-glass', () => new THREE.MeshPhysicalMaterial({
    color: 0xfff4d8, metalness: 0.05, roughness: 0.06, transparent: true, opacity: 0.3,
    depthWrite: false, envMapIntensity: 2
  })));
  glass.castShadow = false;
  // 箱子里的爆米花堆
  for (let i = 0; i < 26; i++) {
    sphere(g, 0.055, 0xf3e2b4, -0.32 + (i % 6) * 0.13, 1.12 + Math.floor(i / 12) * 0.08, -0.2 + (Math.floor(i / 6) % 2) * 0.24, 6);
  }
  // 顶部灯箱
  box(g, 0.9, 0.36, 0.5, 0x000000, 0, 2.06, 0, mat(0xd94f45, { roughness: 0.5, emissive: 0xd94f45, emissiveIntensity: 0.4 }));
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), glowMat(0xfff0cc, 0xffc06a, 1.8));
    m.position.set(-0.28 + i * 0.14, 2.06, 0.26);
    g.add(m);
  }
  // 出料口与纸袋
  box(g, 0.24, 0.16, 0.1, 0x000000, 0, 0.86, 0.46, dark(0x2b2e33));
  for (let i = 0; i < 3; i++) {
    box(g, 0.2, 0.26, 0.1, 0x000000, -0.3 + i * 0.3, 0.99, 0.56, mat(0xf6f1e4));
  }
}

function concessionCounter(g) {
  box(g, 3.2, 1.0, 1.0, 0xffffff, 0, 0.5, 0, wood(0x5a2f33));
  box(g, 3.3, 0.08, 1.06, 0xffffff, 0, 1.04, 0, stoneTop(0xe8ded0));
  // 灯箱菜单
  box(g, 3.0, 1.0, 0.12, 0x000000, 0, 2.3, -0.6, dark(0x231a1c));
  const menu = box(g, 2.84, 0.86, 0.02, 0x000000, 0, 2.3, -0.52,
    fm('menu-board', () => new THREE.MeshStandardMaterial({
      color: 0x2b1c1e, emissive: 0xd8a45c, emissiveIntensity: 0.42, roughness: 0.6
    })));
  menu.castShadow = false;
  for (let i = 0; i < 3; i++) {
    box(g, 0.78, 0.5, 0.01, 0x000000, -0.92 + i * 0.92, 2.3, -0.5, mat(0xf2e6d0, { emissive: 0xf2e6d0, emissiveIntensity: 0.2 }));
  }
  // 台面：可乐机 + 爆米花桶 + 售票机
  box(g, 0.4, 0.7, 0.4, 0x000000, -1.1, 1.4, 0, dark(0x2b2e33));
  for (let i = 0; i < 3; i++) cylinder(g, 0.05, 0.05, 0.16, 0x000000, -1.22 + i * 0.12, 1.44, 0.22, 8, mat([0xd94f45, 0x6fa8c7, 0xe0b25f][i]));
  for (let i = 0; i < 4; i++) {
    cylinder(g, 0.09, 0.07, 0.24, 0x000000, -0.2 + i * 0.22, 1.2, 0.28, 12, mat(0xf6f1e4, { roughness: 0.8 }));
    cylinder(g, 0.075, 0.075, 0.04, 0x000000, -0.2 + i * 0.22, 1.3, 0.28, 10, mat(0xe8dcc4));
  }
  box(g, 0.56, 0.66, 0.42, 0x000000, 1.1, 1.38, 0, dark(0x33373c));
  const tick = box(g, 0.44, 0.34, 0.02, 0x000000, 1.1, 1.48, 0.22,
    fm('ticket-screen', () => new THREE.MeshStandardMaterial({
      color: 0x2f5a7a, emissive: 0x4f9dd6, emissiveIntensity: 1.2, roughness: 0.35
    })));
  tick.rotation.x = -0.2;
  // 柜台前的排队围栏
  for (const sx of [-1, 1]) {
    cylinder(g, 0.03, 0.03, 0.9, 0x000000, sx * 1.2, 0.45, 0.9, 8, brass());
    cylinder(g, 0.14, 0.14, 0.04, 0x000000, sx * 1.2, 0.02, 0.9, 12, brass());
  }
  box(g, 2.4, 0.05, 0.03, 0x000000, 0, 0.82, 0.9, mat(0x8f2f3c, { roughness: 0.7 }));
}

function posterFrame(g) {
  // 立式电影海报灯箱
  box(g, 1.6, 0.08, 0.5, 0x000000, 0, 0.04, 0, dark(0x2b2e33));
  box(g, 1.5, 2.3, 0.16, 0x000000, 0, 1.2, 0, dark(0x1f2225));
  const art = new THREE.Mesh(new THREE.PlaneGeometry(1.34, 2.1),
    new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.55,
      map: posterCanvasTexture(), emissiveMap: posterCanvasTexture()
    }));
  art.position.set(0, 1.2, 0.09);
  g.add(art);
  // 顶部小射灯
  box(g, 1.5, 0.1, 0.3, 0x000000, 0, 2.4, 0.04, dark(0x2b2e33));
  for (const sx of [-0.4, 0.4]) {
    sphere(g, 0.045, 0xffe6b8, sx, 2.32, 0.2, 6, glowMat(0xfff0cc, 0xffc06a, 1.8));
  }
}

function posterCanvasTexture() {
  return fm('poster-art', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 480);
    g.addColorStop(0, '#1d2a44');
    g.addColorStop(0.55, '#6a3a52');
    g.addColorStop(1, '#c9724f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 320, 480);
    ctx.fillStyle = 'rgba(255,240,214,0.9)';
    ctx.beginPath();
    ctx.arc(160, 210, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1620';
    ctx.beginPath();
    ctx.moveTo(0, 480);
    ctx.lineTo(0, 360);
    ctx.lineTo(90, 300);
    ctx.lineTo(160, 350);
    ctx.lineTo(250, 290);
    ctx.lineTo(320, 350);
    ctx.lineTo(320, 480);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f6ecda';
    ctx.font = '700 34px "Songti SC", serif';
    ctx.fillText('星 光 之 约', 160, 70);
    ctx.font = '400 16px Arial';
    ctx.fillStyle = 'rgba(246,236,218,0.7)';
    ctx.fillText('A  S T A R L I G H T  S T O R Y', 160, 100);
    ctx.font = '400 15px Arial';
    ctx.fillText('COMING SOON · 正在热映', 160, 452);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}

function standee(g) {
  // 电影立牌：人形轮廓的硬纸板 + 底座
  box(g, 0.9, 0.08, 0.5, 0x000000, 0, 0.04, 0, dark(0x2b2e33));
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.7),
    new THREE.MeshStandardMaterial({ map: posterCanvasTexture(), roughness: 0.7, side: THREE.DoubleSide }));
  board.position.set(0, 0.95, 0.02);
  board.castShadow = true;
  g.add(board);
  // 背撑
  const prop = box(g, 0.06, 1.4, 0.06, 0x000000, 0, 0.72, -0.3, dark(0x2b2e33));
  prop.rotation.x = -0.24;
  // 顶灯
  box(g, 0.5, 0.08, 0.3, 0x000000, 0, 1.86, 0, dark(0x2b2e33));
  sphere(g, 0.05, 0xffe6b8, 0, 1.8, 0.1, 6, glowMat(0xfff0cc, 0xffc06a, 1.8));
}

function aisleLight(g) {
  cylinder(g, 0.12, 0.14, 0.06, 0x000000, 0, 0.03, 0, 12, dark(0x232529));
  cylinder(g, 0.05, 0.05, 0.08, 0x000000, 0, 0.1, 0, 8, dark(0x33373c));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), glowMat(0xd4ecff, 0x5ab6ff, 2.2));
  bulb.position.y = 0.18;
  g.add(bulb);
  const light = new THREE.PointLight(0x5ab6ff, 0.9, 2.6, 2);
  light.position.set(0, 0.24, 0);
  g.add(light);
}

/* ---------------- 装饰 / 灯光 ---------------- */

function chandelier(g) {
  // 吊灯：吊杆 + 环形灯架 + 一圈玻璃罩灯泡（家具不能悬空，所以整体做高，
  // 挂在 2.6~3.2 米之间，下面还能走人）
  cylinder(g, 0.05, 0.05, 0.5, 0x000000, 0, 3.3, 0, 8, brass());
  cylinder(g, 0.36, 0.36, 0.06, 0x000000, 0, 3.05, 0, 20, brass());
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 36), brass());
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 2.86;
  ring.castShadow = true;
  g.add(ring);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const x = Math.cos(angle) * 0.62;
    const z = Math.sin(angle) * 0.62;
    cylinder(g, 0.012, 0.012, 0.22, 0x000000, x, 2.98, z, 6, brass());
    const shade = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), glowMat(0xfff2d8, 0xffc98a, 1.9));
    shade.position.set(x, 2.8, z);
    g.add(shade);
  }
  // 中央垂饰
  cylinder(g, 0.02, 0.02, 0.36, 0x000000, 0, 2.62, 0, 6, brass());
  sphere(g, 0.11, 0xfff2d8, 0, 2.44, 0, 14, glowMat(0xfff2d8, 0xffc98a, 2));
  const light = new THREE.PointLight(0xffd9a8, 4.4, 9, 2);
  light.position.set(0, 2.8, 0);
  g.add(light);
}

function wallSconce(g) {
  box(g, 0.16, 0.34, 0.08, 0x000000, 0, 2.1, 0, brass());
  box(g, 0.06, 0.06, 0.24, 0x000000, 0, 2.1, 0.12, brass());
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.26, 14, 1, true),
    mat(0xf4e6cc, { roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffc98a, emissiveIntensity: 0.5 }));
  shade.position.set(0, 2.22, 0.2);
  g.add(shade);
  sphere(g, 0.06, 0xfff2d8, 0, 2.2, 0.2, 8, glowMat(0xfff2d8, 0xffc98a, 1.8));
  const light = new THREE.PointLight(0xffcf95, 1.6, 4, 2);
  light.position.set(0, 2.15, 0.3);
  g.add(light);
}

function plantLarge(g) {
  // 陶盆
  cylinder(g, 0.36, 0.28, 0.6, 0xffffff, 0, 0.3, 0, 20, mat(0xb5714f, { roughness: 0.85 }));
  cylinder(g, 0.39, 0.36, 0.09, 0xffffff, 0, 0.6, 0, 20, mat(0xa96844, { roughness: 0.85 }));
  cylinder(g, 0.32, 0.32, 0.04, 0x000000, 0, 0.6, 0, 18, mat(0x3e2f22, { roughness: 0.95 }));
  // 主干与叶子
  cylinder(g, 0.045, 0.06, 1.05, 0x000000, 0, 1.08, 0, 8, mat(0x4f6b3c, { roughness: 0.9 }));
  const leaf = fm('plant-leaf', () => mat(0x4f7a3e, { roughness: 0.85 }));
  const leafDark = fm('plant-leaf-dark', () => mat(0x3f6533, { roughness: 0.85 }));
  const spots = [
    [0, 1.74, 0, 0.62, 0.18, 0.45], [-0.38, 1.4, 0.14, 0.44, 0.14, 0.34],
    [0.36, 1.46, -0.18, 0.46, 0.14, 0.32], [0.14, 1.96, 0.2, 0.38, 0.13, 0.3],
    [-0.2, 1.88, -0.24, 0.36, 0.12, 0.3], [0.44, 1.66, 0.2, 0.32, 0.12, 0.26]
  ];
  spots.forEach(([x, y, z, sx, sy, sz], i) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), i % 2 ? leafDark : leaf);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x, y, z);
    mesh.rotation.y = i * 0.9;
    mesh.castShadow = true;
    g.add(mesh);
  });
}

function plantSmall(g) {
  cylinder(g, 0.19, 0.15, 0.32, 0xffffff, 0, 0.16, 0, 16, mat(0xcbd3d6, { roughness: 0.4, metalness: 0.1 }));
  cylinder(g, 0.18, 0.18, 0.03, 0x000000, 0, 0.32, 0, 14, mat(0x3e2f22, { roughness: 0.95 }));
  const leaf = fm('plant-leaf', () => mat(0x4f7a3e, { roughness: 0.85 }));
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), leaf);
    mesh.scale.set(0.18, 0.07, 0.12);
    mesh.position.set(Math.cos(angle) * 0.13, 0.46 + (i % 2) * 0.07, Math.sin(angle) * 0.13);
    mesh.rotation.set(0.3, -angle, 0.2);
    mesh.castShadow = true;
    g.add(mesh);
  }
}

function paintingLean(g) {
  box(g, 1.7, 1.2, 0.08, 0xffffff, 0, 0.62, 0, wood(0x6b5238));
  const art = box(g, 1.54, 1.04, 0.012, 0x000000, 0, 0.62, 0.045,
    fm('art-canvas', () => new THREE.MeshStandardMaterial({ map: artTexture(), roughness: 0.9 })));
  art.castShadow = false;
  // 画框内衬
  box(g, 1.6, 1.1, 0.02, 0x000000, 0, 0.62, 0.035, wood(0xd8cbb4));
}

// 装饰画：暖色抽象色块，比纯色更像一幅画
function artTexture() {
  return fm('art-texture', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 256, 200);
    gradient.addColorStop(0, '#d9c7a8');
    gradient.addColorStop(1, '#b08968');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 200);
    const colors = ['#8f5a4f', '#3f6b73', '#c2a15a', '#6b8a5b', '#2f3a45'];
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = 0.55 + (i % 3) * 0.12;
      const x = (i * 61) % 220;
      const y = (i * 47) % 160;
      ctx.beginPath();
      ctx.ellipse(x + 20, y + 20, 18 + (i % 4) * 12, 14 + (i % 3) * 9, i * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}

function mirrorFloor(g) {
  box(g, 1.1, 2.3, 0.08, 0xffffff, 0, 1.16, 0, wood(0x6b5238));
  const glass = box(g, 0.98, 2.16, 0.012, 0x000000, 0, 1.16, 0.045, mirror());
  glass.castShadow = false;
  box(g, 0.7, 0.08, 0.5, 0xffffff, 0, 0.04, 0, wood(0x5a4530));
}

function rugSmall(g) {
  const edge = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.7), mat(0x6f6155, { roughness: 0.96 }));
  edge.rotation.x = -Math.PI / 2;
  edge.position.y = 0.004;
  edge.receiveShadow = true;
  g.add(edge);
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.5), mat(0xffffff, carpet(0xa8927c)));
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.008;
  rug.receiveShadow = true;
  g.add(rug);
}

function boxStack(g) {
  const cardboard = mat(0xb08a5c, { roughness: 0.95 });
  box(g, 0.9, 0.7, 0.8, 0x000000, 0, 0.35, 0, cardboard);
  box(g, 0.92, 0.03, 0.82, 0x000000, 0, 0.54, 0, mat(0xc8a878, { roughness: 0.95 }));
  const top = box(g, 0.7, 0.55, 0.66, 0x000000, 0.1, 0.98, -0.06, cardboard);
  top.rotation.y = 0.22;
  box(g, 0.72, 0.03, 0.68, 0x000000, 0.1, 1.12, -0.06, mat(0xc8a878, { roughness: 0.95 }));
  const small = box(g, 0.44, 0.36, 0.4, 0x000000, 0.18, 1.4, -0.1, cardboard);
  small.rotation.y = -0.3;
}

function vase(g) {
  // 大花瓶 + 干枝
  cylinder(g, 0.26, 0.19, 0.8, 0xffffff, 0, 0.4, 0, 20, mat(0xc9d3d2, { roughness: 0.25, metalness: 0.15 }));
  cylinder(g, 0.19, 0.12, 0.24, 0xffffff, 0, 0.92, 0, 16, mat(0xb9c4c4, { roughness: 0.25, metalness: 0.15 }));
  for (let i = 0; i < 7; i++) {
    const angle = i * 1.7;
    const twig = box(g, 0.02, 0.9 + (i % 3) * 0.2, 0.02, 0x000000,
      Math.cos(angle) * 0.1, 1.4, Math.sin(angle) * 0.1, mat(0x8a7355, { roughness: 0.95 }));
    twig.rotation.z = Math.cos(angle) * 0.24;
    twig.rotation.x = Math.sin(angle) * 0.24;
  }
}

function sculpture(g) {
  // 底座 + 抽象环
  box(g, 0.8, 0.5, 0.8, 0x000000, 0, 0.25, 0, stoneTop(0xd2ccc0));
  box(g, 0.86, 0.06, 0.86, 0x000000, 0, 0.52, 0, stoneTop(0xe0dad0));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 10, 40), brass());
  ring.position.y = 1.1;
  ring.rotation.x = 0.3;
  ring.castShadow = true;
  g.add(ring);
  const rod = cylinder(g, 0.04, 0.05, 0.5, 0x000000, 0, 0.78, 0, 10, brass());
  rod.castShadow = true;
}

/* ---------------- 目录 ---------------- */

export const CATEGORIES = [
  { key: 'living', name: '客厅' },
  { key: 'bedroom', name: '卧室' },
  { key: 'kitchen', name: '餐厨' },
  { key: 'study', name: '书房' },
  { key: 'mall', name: '商场' },
  { key: 'market', name: '超市' },
  { key: 'park', name: '公园' },
  { key: 'cinema', name: '影院' },
  { key: 'works', name: '作品' },
  { key: 'decor', name: '装饰' }
];

export const FURNITURE = [
  // 客厅
  { key: 'sofa-4', name: '四人沙发 4.2m', category: 'living', size: [4.2, 1.5], solid: true, build: (g) => sofa(g, 4) },
  { key: 'sofa-3', name: '三人沙发 3.3m', category: 'living', size: [3.3, 1.45], solid: true, build: (g) => sofa(g, 3) },
  { key: 'sofa-2', name: '双人沙发 2.5m', category: 'living', size: [2.5, 1.4], solid: true, build: (g) => sofa(g, 2) },
  { key: 'sofa-1', name: '单人沙发', category: 'living', size: [1.4, 1.35], solid: true, build: (g) => sofa(g, 1) },
  { key: 'armchair', name: '皮革扶手椅', category: 'living', size: [1.3, 1.2], solid: true, build: armchair },
  { key: 'coffee-table', name: '茶几 2.1m', category: 'living', size: [2.1, 1.05], solid: true, build: coffeeTable , top: 0.42 },
  { key: 'side-table', name: '边几', category: 'living', size: [0.75, 0.75], solid: true, build: sideTable , top: 0.55 },
  { key: 'tv-unit', name: '电视柜 · 95寸屏', category: 'living', size: [3.0, 0.62], solid: true, build: tvUnit , top: 0.58 },
  { key: 'bookshelf', name: '书架 2.3m', category: 'living', size: [1.5, 0.45], solid: true, build: bookshelf },
  { key: 'fireplace', name: '壁炉', category: 'living', size: [2.5, 0.75], solid: true, build: fireplace },
  { key: 'shoe-cabinet', name: '玄关鞋柜', category: 'living', size: [1.55, 0.55], solid: true, build: shoeCabinet , top: 0.95 },
  { key: 'rug-large', name: '大地毯 4.5m', category: 'living', size: [4.7, 3.5], solid: false, build: rugLarge },
  { key: 'floor-lamp', name: '落地灯', category: 'living', size: [0.55, 0.55], solid: true, build: floorLamp },

  // 卧室
  { key: 'bed-double', name: '双人床 2.7×3.3', category: 'bedroom', size: [2.9, 3.4], solid: true, build: (g) => bed(g, {}) },
  { key: 'bed-single', name: '单人床 1.7m', category: 'bedroom', size: [1.9, 3.2], solid: true, build: (g) => bed(g, { w: 1.7, d: 3.1, single: true }) },
  { key: 'bed-canopy', name: '四柱床 3.0×3.6', category: 'bedroom', size: [3.2, 3.7], solid: true, build: (g) => bed(g, { w: 3.0, d: 3.4, canopy: true }) },
  { key: 'nightstand', name: '床头柜', category: 'bedroom', size: [0.86, 0.66], solid: true, build: nightstand , top: 0.55 },
  { key: 'wardrobe', name: '四门衣柜 2.6m', category: 'bedroom', size: [2.86, 0.78], solid: true, build: wardrobe },
  { key: 'open-rack', name: '开放式衣架', category: 'bedroom', size: [2.1, 0.56], solid: true, build: openRack },
  { key: 'dresser', name: '梳妆台 · 大镜', category: 'bedroom', size: [1.9, 0.65], solid: true, build: dresser , top: 0.86 },
  { key: 'bed-bench', name: '床尾凳', category: 'bedroom', size: [0.7, 1.95], solid: true, build: bedBench },
  { key: 'chest', name: '五斗柜', category: 'bedroom', size: [1.46, 0.64], solid: true, build: chest , top: 0.72 },

  // 餐厨
  { key: 'dining-table', name: '餐桌 2.8m', category: 'kitchen', size: [2.8, 1.2], solid: true, build: diningTable , top: 0.76 },
  { key: 'dining-chair', name: '餐椅', category: 'kitchen', size: [0.6, 0.6], solid: true, build: diningChair },
  { key: 'dining-bench', name: '长凳 2m', category: 'kitchen', size: [2.0, 0.56], solid: true, build: diningBench , top: 0.46 },
  { key: 'kitchen-island', name: '中岛 · 双高脚凳', category: 'kitchen', size: [2.9, 1.9], solid: true, build: kitchenIsland , top: 0.92 },
  { key: 'stove-counter', name: '灶台橱柜 2.4m', category: 'kitchen', size: [2.46, 0.86], solid: true, build: stoveCounter },
  { key: 'fridge', name: '双门冰箱', category: 'kitchen', size: [1.05, 0.9], solid: true, build: fridge },
  { key: 'sideboard', name: '餐边柜', category: 'kitchen', size: [2.04, 0.6], solid: true, build: sideboard , top: 0.92 },

  // 书房
  { key: 'desk-monitor', name: '工作台 · 三屏套装', category: 'study', size: [3.7, 1.55], solid: true, build: deskMonitorSet },
  { key: 'monitor-big', name: '巨幕显示器 2.4m', category: 'study', size: [2.4, 0.9], solid: true, build: bigMonitor },
  { key: 'office-chair', name: '办公椅', category: 'study', size: [0.8, 0.8], solid: true, build: officeChair },
  { key: 'desk-small', name: '书桌 2.2m', category: 'study', size: [2.2, 1.05], solid: true, build: deskSmall },
  { key: 'wall-shelf', name: '壁架 2.2m', category: 'study', size: [2.2, 0.4], solid: false, build: wallShelf },

  // 商场
  { key: 'clothing-rack', name: '服装货架', category: 'mall', size: [2.4, 0.6], solid: true, build: clothingRack },
  { key: 'mannequin', name: '人台模特', category: 'mall', size: [0.7, 0.7], solid: true, build: mannequin },
  { key: 'cosmetic-counter', name: '化妆柜台', category: 'mall', size: [2.7, 1.4], solid: true, build: cosmeticCounter },
  { key: 'fitting-room', name: '试衣间', category: 'mall', size: [1.9, 1.9], solid: true, build: fittingRoom },
  { key: 'mall-planter', name: '商场花池', category: 'mall', size: [1.85, 1.85], solid: true, build: mallPlanter },
  { key: 'mall-directory', name: '楼层指示牌', category: 'mall', size: [0.55, 0.55], solid: true, build: mallDirectory },
  { key: 'display-case', name: '玻璃展柜', category: 'mall', size: [2.05, 0.85], solid: true, build: displayCase },
  { key: 'mall-bench', name: '中庭休息椅', category: 'mall', size: [2.7, 0.9], solid: true, build: mallBench },

  // 超市
  { key: 'market-shelf', name: '中岛货架 2.8m', category: 'market', size: [2.8, 1.0], solid: true, build: marketShelf , top: 1.55 },
  { key: 'washer', name: '滚筒洗衣机', category: 'market', size: [0.82, 0.8], solid: true, build: washer },
  { key: 'laundry-shelf', name: '洗衣店货架', category: 'market', size: [2.2, 0.5], solid: true, build: laundryShelf },
  { key: 'laundry-rack', name: '取衣架', category: 'market', size: [1.7, 0.55], solid: true, build: laundryRack },
  { key: 'bakery-case', name: '面包展示柜', category: 'market', size: [2.3, 1.0], solid: true, build: bakeryCase },
  { key: 'bakery-oven', name: '面包烤炉', category: 'market', size: [1.55, 0.9], solid: true, build: bakeryOven },
  { key: 'fridge-case', name: '冷藏柜', category: 'market', size: [2.4, 1.0], solid: true, build: fridgeCase },
  { key: 'produce-stand', name: '蔬果摊', category: 'market', size: [2.25, 1.35], solid: true, build: produceStand },
  { key: 'shop-counter', name: '收银台', category: 'market', size: [2.7, 0.96], solid: true, build: shopCounter },
  { key: 'shopping-cart', name: '购物车', category: 'market', size: [1.1, 0.7], solid: true, build: shoppingCart },
  { key: 'promo-pallet', name: '促销堆头', category: 'market', size: [1.65, 1.65], solid: true, build: promoPallet },
  { key: 'basket-stack', name: '购物篮堆', category: 'market', size: [0.6, 0.45], solid: false, build: basketStack },

  // 公园
  { key: 'park-bench', name: '公园长椅 2.6m', category: 'park', size: [2.7, 1.0], solid: true, build: parkBench },
  { key: 'mystery-egg', name: '草丛里的蛋', category: 'park', size: [1.25, 1.25], solid: false, build: mysteryEgg },
  { key: 'love-bench', name: '双人长椅 · 心形', category: 'park', size: [2.8, 1.0], solid: true, build: loveBench },
  { key: 'park-lamp', name: '园灯 3m', category: 'park', size: [0.6, 0.6], solid: true, build: parkLamp },
  { key: 'flower-bed', name: '花坛 2.4m', category: 'park', size: [2.4, 2.4], solid: true, build: flowerBed },
  { key: 'fountain-small', name: '小喷泉', category: 'park', size: [3.3, 3.3], solid: true, build: fountainSmall },
  { key: 'picnic-table', name: '野餐桌', category: 'park', size: [2.4, 2.2], solid: true, build: picnicTable },
  { key: 'gazebo', name: '凉亭 4m', category: 'park', size: [4.1, 4.1], solid: true, build: gazebo },
  { key: 'swing-double', name: '双人秋千', category: 'park', size: [2.6, 1.5], solid: true, build: swingDouble },
  { key: 'parasol-set', name: '遮阳伞桌椅', category: 'park', size: [3.4, 2.6], solid: true, build: parasolSet },
  { key: 'park-bin', name: '公园垃圾桶', category: 'park', size: [0.6, 0.6], solid: true, build: parkBin },

  // 影院
  { key: 'cinema-screen', name: '影院巨幕 10.5m', category: 'cinema', size: [11.6, 0.9], solid: true, build: cinemaScreen },
  { key: 'cinema-row', name: '影院座椅 · 一排4座', category: 'cinema', size: [4.3, 1.1], solid: true, build: (g) => seatRow(g, 4) },
  { key: 'cinema-row-2', name: '影院座椅 · 一排2座', category: 'cinema', size: [2.2, 1.1], solid: true, build: (g) => seatRow(g, 2) },
  { key: 'cinema-loveseat', name: '情侣双人座', category: 'cinema', size: [2.1, 1.2], solid: true, build: cinemaLoveseat },
  { key: 'concession-counter', name: '影院小卖部', category: 'cinema', size: [3.3, 1.1], solid: true, build: concessionCounter , top: 1.05 },
  { key: 'popcorn-machine', name: '爆米花机', category: 'cinema', size: [1.15, 0.95], solid: true, build: popcornMachine },
  { key: 'poster-frame', name: '电影海报灯箱', category: 'cinema', size: [1.6, 0.55], solid: true, build: posterFrame },
  { key: 'standee', name: '电影立牌', category: 'cinema', size: [1.15, 0.55], solid: false, build: standee },
  { key: 'aisle-light', name: '过道地灯', category: 'cinema', size: [0.3, 0.3], solid: false, build: aisleLight },

  // 装饰 / 灯光
  { key: 'chandelier', name: '环形吊灯', category: 'decor', size: [1.5, 1.5], solid: false, build: chandelier },
  { key: 'wall-sconce', name: '壁灯', category: 'decor', size: [0.3, 0.35], solid: false, build: wallSconce },
  { key: 'plant-large', name: '大绿植 1.7m', category: 'decor', size: [1.0, 1.0], solid: true, build: plantLarge },
  { key: 'plant-small', name: '小盆栽', category: 'decor', size: [0.45, 0.45], solid: false, build: plantSmall },
  { key: 'painting', name: '装饰画 1.7m', category: 'decor', size: [1.7, 0.2], solid: false, build: paintingLean },
  { key: 'mirror-floor', name: '落地镜', category: 'decor', size: [1.15, 0.2], solid: false, build: mirrorFloor },
  { key: 'rug-small', name: '小地毯 2.1m', category: 'decor', size: [2.3, 1.7], solid: false, build: rugSmall },
  { key: 'box-stack', name: '纸箱堆', category: 'decor', size: [1.0, 0.9], solid: true, build: boxStack },
  { key: 'vase', name: '落地花瓶', category: 'decor', size: [0.55, 0.55], solid: true, build: vase },
  { key: 'sculpture', name: '抽象雕塑', category: 'decor', size: [0.9, 0.9], solid: true, build: sculpture }
];

const byKey = new Map(FURNITURE.map((item) => [item.key, item]));

export function furnitureDef(key) {
  return byKey.get(key) || null;
}

// 运行时上新：狐狸设计出来的东西不进"出厂清单"，直接挂到仓库里。
// 只要 key 不重复、尺寸和构建函数合法，就能放、能拖、能存档。
export function registerFurniture(def) {
  if (!def || !def.key || typeof def.build !== 'function') return null;
  if (!Array.isArray(def.size) || def.size.length < 2) return null;
  if (byKey.has(def.key)) return byKey.get(def.key);
  const entry = {
    category: 'works',
    solid: true,
    ...def,
    size: [Math.max(0.1, def.size[0]), Math.max(0.1, def.size[1])]
  };
  FURNITURE.push(entry);
  byKey.set(entry.key, entry);
  return entry;
}

export function buildFurniture(key, item) {
  const def = byKey.get(key);
  if (!def) return null;
  const group = new THREE.Group();
  // 把 item 传进去：货架要知道自己的 id 才能抽到和价签一致的货
  def.build(group, item);
  return { group, def };
}

/* ---------------- 可交互座位 ----------------
   座位用家具的本地坐标描述：x/z 是坐点、y 是坐面高度、rot 是朝向。
   家具被拖动 / 旋转 / 缩放后，scenes.js 的 seats() 会把这些点换算到世界坐标。 */

const SEAT_LAYOUT = {
  'sofa-4': [
    { x: -1.5, z: 0.2, y: 0.82 },
    { x: -0.5, z: 0.2, y: 0.82 },
    { x: 0.5, z: 0.2, y: 0.82 },
    { x: 1.5, z: 0.2, y: 0.82 }
  ],
  'sofa-3': [
    { x: -1.05, z: 0.2, y: 0.82 },
    { x: 0, z: 0.2, y: 0.82 },
    { x: 1.05, z: 0.2, y: 0.82 }
  ],
  'sofa-2': [
    { x: -0.6, z: 0.2, y: 0.82 },
    { x: 0.6, z: 0.2, y: 0.82 }
  ],
  'sofa-1': [{ x: 0, z: 0.2, y: 0.82 }],
  armchair: [{ x: 0, z: 0.12, y: 0.84 }],
  'office-chair': [{ x: 0, z: 0.14, y: 0.62 }],
  'dining-chair': [{ x: 0, z: 0.12, y: 0.61 }],
  'dining-bench': [
    { x: -0.48, z: 0.02, y: 0.63 },
    { x: 0.48, z: 0.02, y: 0.63 }
  ],
  'kitchen-island': [
    { x: 0.6, z: 1.05, y: 0.8 },
    { x: 1.16, z: 1.05, y: 0.8 }
  ],
  'bed-double': [
    { x: -0.62, z: 0.5, y: 0.76, pose: 'lie' },
    { x: 0.62, z: 0.5, y: 0.76, pose: 'lie' }
  ],
  'bed-single': [{ x: 0, z: 0.45, y: 0.76, pose: 'lie' }],
  'bed-canopy': [
    { x: -0.72, z: 0.5, y: 0.76, pose: 'lie' },
    { x: 0.72, z: 0.5, y: 0.76, pose: 'lie' }
  ],
  'bed-bench': [{ x: 0, z: 0, y: 0.6 }],
  'mall-bench': [
    { x: -0.82, z: 0.08, y: 0.76 },
    { x: 0, z: 0.08, y: 0.76 },
    { x: 0.82, z: 0.08, y: 0.76 }
  ],
  'park-bench': [
    { x: -0.62, z: 0.06, y: 0.62 },
    { x: 0.62, z: 0.06, y: 0.62 }
  ],
  'love-bench': [
    { x: -0.7, z: 0.06, y: 0.62 },
    { x: 0.7, z: 0.06, y: 0.62 }
  ],
  'picnic-table': [
    { x: 0, z: 0.78, y: 0.56 },
    { x: 0, z: -0.78, y: 0.56, rot: Math.PI }
  ],
  'parasol-set': [
    { x: 0, z: 0.95, y: 0.56, rot: Math.PI },
    { x: 0, z: -0.95, y: 0.56 }
  ],
  gazebo: [
    { x: 0, z: 1.3, y: 0.62 },
    { x: 0, z: -1.3, y: 0.62, rot: Math.PI }
  ],
  'swing-double': [
    { x: -0.4, z: 0.04, y: 0.96 },
    { x: 0.4, z: 0.04, y: 0.96 }
  ],
  'cinema-row': [
    { x: -1.575, z: 0.06, y: 0.76 },
    { x: -0.525, z: 0.06, y: 0.76 },
    { x: 0.525, z: 0.06, y: 0.76 },
    { x: 1.575, z: 0.06, y: 0.76 }
  ],
  'cinema-row-2': [
    { x: -0.525, z: 0.06, y: 0.76 },
    { x: 0.525, z: 0.06, y: 0.76 }
  ],
  'cinema-loveseat': [
    { x: -0.5, z: 0.06, y: 0.78 },
    { x: 0.5, z: 0.06, y: 0.78 }
  ],
  // 工作台：坐在这把椅子上就自动进入工作视角（view: 'work'）
  'desk-monitor': [
    { x: -0.08, z: 1.28, y: 0.62, rot: Math.PI, view: 'work' }
  ]
};

for (const def of FURNITURE) {
  const layout = SEAT_LAYOUT[def.key];
  if (layout) def.seats = layout;
}

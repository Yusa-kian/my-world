import * as THREE from 'three';
import { mat, box, cylinder, sphere, signBoard, glassPanel } from './kit.js';
import { stoneSurface, pavementSurface } from './textures.js';
import { createFoliageClump } from './foliage.js';

// 小镇的“生活层”：不属于可拖动摆件的固定地标与公共设施。
// 原则是——让每一段路都有东西可看，而不是一排空房子。

const stone = (color = 0xa9a294) => ({ ...stoneSurface(color), roughness: 0.92, metalness: 0 });
const paving = () => ({ ...pavementSurface(), roughness: 0.93, metalness: 0 });

function ring(parent, inner, outer, color, y, material) {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 56),
    material || mat(color, { roughness: 0.95 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/* ---------------- 公园：池塘、喷泉、小径 ---------------- */

function parkPond(group) {
  // 本地坐标：池塘中心就是原点，整体平移由 placeDecor 的 Group 负责
  const pond = new THREE.Group();
  group.add(pond);

  const water = new THREE.MeshPhysicalMaterial({
    color: 0x2f5a63,
    roughness: 0.045,
    metalness: 0.32,
    transparent: true,
    opacity: 0.92,
    envMapIntensity: 2.6,
    clearcoat: 1,
    clearcoatRoughness: 0.03
  });

  // 池壁与石沿
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(3.3, 3.34, 0.56, 48, 1, true),
    new THREE.MeshStandardMaterial({ ...stone(0xa8a294), side: THREE.DoubleSide })
  );
  wall.position.y = 0.28;
  wall.castShadow = true;
  wall.receiveShadow = true;
  pond.add(wall);

  const rim = ring(pond, 2.86, 3.36, 0xb6b0a1, 0.575, new THREE.MeshStandardMaterial(stone(0xb6b0a1)));
  rim.castShadow = true;

  // 池底与水面
  const bottom = ring(pond, 0, 2.9, 0x2a3634, 0.09, mat(0x2a3634, { roughness: 0.95 }));
  bottom.castShadow = false;

  const surface = new THREE.Mesh(new THREE.CircleGeometry(2.88, 48), water);
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = 0.44;
  pond.add(surface);

  // 喷泉：三层石盘 + 顶部石球
  const fountain = new THREE.Group();
  fountain.scale.setScalar(1.15);
  pond.add(fountain);
  cylinder(fountain, 1.02, 1.24, 0.62, 0xa8a294, 0, 0.2, 0, 24);
  cylinder(fountain, 0.3, 0.34, 0.6, 0xb4ada0, 0, 0.7, 0, 16);
  cylinder(fountain, 1.5, 1.16, 0.18, 0xb6b0a1, 0, 1.02, 0, 28);
  cylinder(fountain, 0.2, 0.24, 0.5, 0xb4ada0, 0, 1.32, 0, 14);
  cylinder(fountain, 0.78, 0.6, 0.14, 0xb6b0a1, 0, 1.62, 0, 22);
  sphere(fountain, 0.17, 0xb9b3a4, 0, 1.78, 0, 14);

  // 水柱：从上层盘落下的几股细流
  const jet = new THREE.MeshPhysicalMaterial({
    color: 0xdff2f5, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.34,
    envMapIntensity: 2, clearcoat: 1
  });
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 1.16, 6, 1, true), jet);
    stream.position.set(Math.cos(angle) * 0.72, 1.06, Math.sin(angle) * 0.72);
    stream.rotation.z = Math.cos(angle) * 0.06;
    stream.rotation.x = -Math.sin(angle) * 0.06;
    pond.add(stream);
  }

  // 睡莲
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.1;
    const radius = 1.7 + (i % 3) * 0.42;
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(0.24 + (i % 4) * 0.05, 10),
      mat(i % 3 === 0 ? 0x507a44 : 0x5e8a4c, { roughness: 0.86 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.rotation.z = angle;
    pad.position.set(Math.cos(angle) * radius, 0.455, Math.sin(angle) * radius);
    pond.add(pad);
    if (i % 3 === 1) sphere(pond, 0.075, 0xe8c2cc, Math.cos(angle) * radius, 0.5, Math.sin(angle) * radius, 8);
  }

  // 两只鸭子
  for (const [dx, dz, ry] of [[-1.5, 1.1, 0.6], [0.9, -1.6, 3.4]]) {
    const duck = new THREE.Group();
    duck.position.set(dx, 0.44, dz);
    duck.rotation.y = ry;
    pond.add(duck);
    sphere(duck, 0.19, 0xf1ebdd, 0, 0.1, 0, 10);
    sphere(duck, 0.11, 0xf1ebdd, 0.13, 0.24, 0, 8);
    box(duck, 0.1, 0.035, 0.05, 0xe0913f, 0.24, 0.24, 0);
    sphere(duck, 0.018, 0x2b2b2b, 0.16, 0.27, 0.05, 6);
  }

}

function parkPaths(group) {
  // 环绕池塘的步道
  ring(group, 3.5, 5.4, 0xb9b3a4, 0.022, new THREE.MeshStandardMaterial({ ...paving(), side: THREE.DoubleSide }));
  // 从大门接进来的直路（相对池塘中心偏 +x 一点）
  box(group, 2.8, 0.06, 5.2, 0xffffff, 0.4, 0.03, -5.3, paving());
  box(group, 2.8, 0.05, 1.4, 0xffffff, 0.4, 0.028, -2.6, paving());

  // 步道外侧的花圃环
  ring(group, 5.55, 6.5, 0x4b3a2b, 0.02, mat(0x4b3a2b, { roughness: 0.98 }));
  const colors = [0xb8574f, 0xcf9f4f, 0xc48fa2, 0xa892b5, 0xdcd5c4, 0x8aa8b5];
  for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2 + 0.11;
    const radius = 5.7 + ((i * 37) % 10) / 14;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    sphere(group, 0.075 + ((i * 13) % 5) * 0.012, colors[i % colors.length], x, 0.14, z, 7);
    if (i % 4 === 0) sphere(group, 0.1, 0x4e7a3e, x + 0.12, 0.11, z - 0.08, 6);
  }
  // 低矮的路缘石
  ring(group, 6.6, 6.85, 0xc3bdae, 0.05, new THREE.MeshStandardMaterial(stone(0xc3bdae)));
}

function pergola(group, x, z) {
  const frame = new THREE.Group();
  frame.position.set(x, 0, z);
  group.add(frame);
  box(frame, 4.6, 0.08, 3.4, 0xffffff, 0, 0.04, 0, paving());
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(frame, 0.16, 2.6, 0.16, 0x8a6547, sx * 1.9, 1.3, sz * 1.2, { roughness: 0.88 });
    }
  }
  for (const sz of [-1, 1]) {
    box(frame, 4.2, 0.14, 0.16, 0x7d5a3f, 0, 2.66, sz * 1.2, { roughness: 0.88 });
  }
  for (let i = 0; i < 7; i++) {
    box(frame, 0.09, 0.09, 2.5, 0x7d5a3f, -1.8 + i * 0.6, 2.74, 0, { roughness: 0.9 });
  }
  // 藤蔓：叶子丛堆在柱头与横梁上
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const clump = createFoliageClump(0.62, Math.round(x * 17 + sx * 5 + sz * 3));
      clump.position.set(sx * 1.9, 2.5, sz * 1.2);
      frame.add(clump);
    }
  }
  const top = createFoliageClump(1.05, Math.round(z * 23));
  top.position.set(0.4, 2.78, 0);
  top.scale.set(1.5, 0.62, 1.1);
  frame.add(top);
  // 架下的长凳
  for (const sz of [-1, 1]) {
    box(frame, 2.4, 0.1, 0.5, 0xa87c52, -0.9, 0.46, sz * 0.62, { roughness: 0.9 });
    for (const sx of [-1.05, 1.05]) box(frame, 0.1, 0.44, 0.4, 0x6b4b36, -0.9 + sx, 0.22, sz * 0.62);
  }
}

/* ---------------- 街道设施 ---------------- */

function busStop(group, x, z) {
  const stop = new THREE.Group();
  stop.position.set(x, 0, z);
  group.add(stop);

  // 候车亭
  for (const sx of [-1.35, 1.35]) {
    cylinder(stop, 0.07, 0.07, 2.55, 0x5b656b, sx, 1.27, -0.42, 10);
  }
  box(stop, 3.3, 0.12, 1.5, 0xb6c0c6, 0, 2.55, -0.1, { roughness: 0.4, metalness: 0.35 });
  box(stop, 3.1, 0.06, 1.3, 0xd3d9dd, 0, 2.62, -0.1, { roughness: 0.55, metalness: 0.2 });
  // 背板玻璃 + 广告灯箱
  const back = box(stop, 3.0, 1.65, 0.06, 0xffffff, 0, 1.5, -0.62, glassPanel(0x93b3c4, 0.4, 2.2));
  back.castShadow = false;
  box(stop, 1.0, 1.3, 0.09, 0xf6efdd, 1.0, 1.5, -0.6, {
    emissive: 0xffe0a8, emissiveIntensity: 0.34, roughness: 0.65
  });
  // 坐板
  box(stop, 2.3, 0.09, 0.42, 0xb08a5e, -0.35, 0.52, -0.34, { roughness: 0.85 });
  for (const sx of [-1.45, 0.75]) box(stop, 0.09, 0.5, 0.34, 0x6b6f72, -0.35 + sx, 0.26, -0.34);

  // 站牌
  cylinder(stop, 0.055, 0.055, 2.6, 0x59636a, 1.95, 1.3, 0.5, 8);
  const plate = signBoard('公交站', { width: 1.15, height: 0.44, bg: '#2b3d4a', fg: '#eef4f7', accent: '#6fa8c7' });
  plate.position.set(1.95, 2.28, 0.52);
  stop.add(plate);
  const plate2 = signBoard('7 / 12 路', { width: 0.95, height: 0.32, bg: '#e9eef1', fg: '#3a464e', accent: '#9aa7ae' });
  plate2.position.set(1.95, 1.82, 0.52);
  stop.add(plate2);
}

function postBox(group, x, z) {
  const post = new THREE.Group();
  post.position.set(x, 0, z);
  group.add(post);
  cylinder(post, 0.32, 0.34, 0.16, 0x4a3a30, 0, 0.08, 0, 12);
  cylinder(post, 0.3, 0.3, 1.0, 0xa8382f, 0, 0.66, 0, 14);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x8f2f27, { roughness: 0.6 }));
  cap.position.y = 1.16;
  cap.castShadow = true;
  post.add(cap);
  box(post, 0.34, 0.06, 0.06, 0x2f2521, 0, 0.95, 0.29);
  const label = signBoard('POST', { width: 0.42, height: 0.18, bg: '#a8382f', fg: '#f6e9d2', accent: '#d8a34a' });
  label.position.set(0, 0.72, 0.3);
  post.add(label);
}

function newsstand(group, x, z, rot = 0) {
  const stand = new THREE.Group();
  stand.position.set(x, 0, z);
  stand.rotation.y = rot;
  group.add(stand);
  box(stand, 2.2, 0.12, 1.5, 0x6b5240, 0, 0.06, 0);
  box(stand, 2.1, 2.0, 1.4, 0xdfd3bd, 0, 1.06, 0, { roughness: 0.8 });
  box(stand, 2.3, 0.14, 1.62, 0x7a4d3c, 0, 2.1, 0, { roughness: 0.85 });
  // 斜顶
  const roof = box(stand, 2.46, 0.07, 1.75, 0x8b5a45, 0, 2.3, 0, { roughness: 0.8 });
  roof.rotation.x = -0.12;
  // 杂志封面
  const covers = [0xd56a5a, 0x5c8fb8, 0xd7b25b, 0x6fa87a, 0xb98fbf, 0xe0cbb0];
  for (let i = 0; i < 12; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    box(stand, 0.34, 0.44, 0.03, covers[i % covers.length], -0.6 + col * 0.4, 0.55 + row * 0.5, 0.72, { roughness: 0.7 });
  }
  // 窗口
  box(stand, 0.95, 0.62, 0.05, 0x2c373d, 0.42, 1.62, 0.71, { roughness: 0.3, metalness: 0.3 });
  const sign = signBoard('报刊', { width: 0.9, height: 0.34, bg: '#3f4f42', fg: '#f2ecd8', accent: '#c9a96a' });
  sign.position.set(0, 2.62, 0);
  stand.add(sign);
}

function cafeTerrace(group, x, z) {
  const terrace = new THREE.Group();
  terrace.position.set(x, 0, z);
  group.add(terrace);

  // 两张圆桌 + 椅子
  for (const [tx, tz] of [[-1.45, 0], [1.5, -0.25]]) {
    cylinder(terrace, 0.44, 0.44, 0.06, 0xe7e0d0, tx, 0.72, tz, 18);
    cylinder(terrace, 0.05, 0.05, 0.7, 0x555f63, tx, 0.36, tz, 8);
    cylinder(terrace, 0.26, 0.3, 0.04, 0x545e62, tx, 0.03, tz, 14);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + 0.5;
      const cx = tx + Math.cos(angle) * 0.78;
      const cz = tz + Math.sin(angle) * 0.78;
      box(terrace, 0.38, 0.06, 0.38, 0xb98d63, cx, 0.45, cz, { roughness: 0.85 });
      box(terrace, 0.38, 0.4, 0.06, 0xb98d63, cx, 0.66, cz + 0.16, { roughness: 0.85 });
      for (const sx of [-0.14, 0.14]) box(terrace, 0.04, 0.45, 0.04, 0x4d5356, cx + sx, 0.22, cz);
    }
  }
  // 遮阳伞
  cylinder(terrace, 0.05, 0.05, 2.3, 0x6d7377, -1.45, 1.15, 0, 8);
  const canopy = new THREE.Mesh(
    new THREE.ConeGeometry(1.55, 0.46, 12, 1, true),
    mat(0xd8cbb2, { roughness: 0.92, side: THREE.DoubleSide })
  );
  canopy.position.set(-1.45, 2.3, 0);
  canopy.castShadow = true;
  terrace.add(canopy);
  // 伞下暖灯
  sphere(terrace, 0.07, 0xffe6b8, -1.45, 2.05, 0, 8, { emissive: 0xffc98a, emissiveIntensity: 1.4 });
}

// 咖啡座与门头之间的串灯：竹竿 + 下垂的灯串
function lightPole(group, x, z, height = 2.9) {
  cylinder(group, 0.045, 0.055, height, 0x4a5054, x, height / 2, z, 8);
  sphere(group, 0.05, 0xf6efe0, x, height + 0.02, z, 6);
}

function stringLights(group, from, to) {
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const mid = start.clone().add(end).multiplyScalar(0.5);
  mid.y -= 0.55;
  const curve = new THREE.CatmullRomCurve3([start, mid, end]);
  const wire = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 20, 0.014, 4, false),
    mat(0x2f3033, { roughness: 0.9 })
  );
  group.add(wire);
  for (let i = 1; i < 9; i++) {
    const point = curve.getPoint(i / 9);
    sphere(group, 0.052, 0xfff0cc, point.x, point.y - 0.06, point.z, 7, {
      emissive: 0xffc46a, emissiveIntensity: 1.7, roughness: 0.4
    });
  }
}

function aBoard(group, x, z, rot = 0) {
  const board = new THREE.Group();
  board.position.set(x, 0, z);
  board.rotation.y = rot;
  group.add(board);
  for (const dir of [-1, 1]) {
    const panel = box(board, 0.72, 1.0, 0.05, 0x3b3f3a, 0, 0.62, dir * 0.16, { roughness: 0.8 });
    panel.rotation.x = dir * 0.18;
    const face = box(board, 0.6, 0.82, 0.02, 0xece4d2, 0, 0.62, dir * 0.2, { roughness: 0.9 });
    face.rotation.x = dir * 0.18;
  }
  const sign = signBoard('咖啡 · 甜点', { width: 0.78, height: 0.62, bg: '#ece4d2', fg: '#4a3a2a', accent: '#a8703f' });
  sign.position.set(0, 0.66, 0.24);
  sign.rotation.x = -0.18;
  sign.scale.setScalar(0.62);
  board.add(sign);
}

/* ---------------- 总装 ---------------- */

// 一个小品 = 一个 Group + 一份 AABB 碰撞体。Group 内部一律按本地坐标建模，
// 所以拖动时只改 Group 的 position，里面的零件、碰撞体、接触阴影一起走。
function placeDecor(parent, colliders, decor, {
  id, name, x, z, halfX, halfZ, build, colliderHalf, shadow = true, seats = null
}) {
  const visual = new THREE.Group();
  visual.position.set(x, 0, z);
  parent.add(visual);
  build(visual);

  const entry = { id, name, x, z, kind: 'decor', visual, halfX, halfZ, shadow, collider: null, seats };
  const [chx, chz] = colliderHalf || [halfX, halfZ];
  if (chx > 0 && chz > 0) {
    entry.collider = {
      id, minX: x - chx, maxX: x + chx, minZ: z - chz, maxZ: z + chz,
      halfX: chx, halfZ: chz, solid: true
    };
    colliders.push(entry.collider);
  }
  decor.push(entry);
  return entry;
}


/* ---------------- 约会点 ----------------
   三处小设施都带 seats，两个座位挨得近，玩家坐下后伴侣会自动坐到旁边。 */

// 心形：两个球 + 一个倒锥，凑出能被一眼认出的桃心
function heartShape(parent, size = 0.16, color = 0xf2668c, x = 0, y = 0, z = 0) {
  const group = new THREE.Group();
  const material = mat(color, { roughness: 0.5, emissive: color, emissiveIntensity: 0.18 });
  for (const side of [-1, 1]) {
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(size * 0.58, 12, 10), material);
    lobe.position.set(side * size * 0.34, size * 0.22, 0);
    group.add(lobe);
  }
  const tip = new THREE.Mesh(new THREE.ConeGeometry(size * 0.72, size * 1.15, 12), material);
  tip.rotation.z = Math.PI;
  tip.position.y = -size * 0.34;
  group.add(tip);
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

// 双人公园长椅：木条靠背 + 心形装饰，面向 +z
function loveBench(g) {
  const wood = mat(0xa9754c, { roughness: 0.78 });
  const metal = mat(0x3b3f42, { roughness: 0.5, metalness: 0.4 });
  // 靠背做得比坐着的人高一点，人坐上去之后椅背还露得出来
  for (const sx of [-1, 1]) {
    box(g, 0.1, 0.44, 0.58, 0x000000, sx * 1.12, 0.22, 0.06, metal);
    box(g, 0.1, 1.5, 0.08, 0x000000, sx * 1.12, 0.85, -0.24, metal);
  }
  for (let i = 0; i < 3; i++) {
    box(g, 2.3, 0.07, 0.15, 0xffffff, 0, 0.45, -0.14 + i * 0.18, wood);
  }
  for (let i = 0; i < 4; i++) {
    box(g, 2.3, 0.16, 0.06, 0xffffff, 0, 0.66 + i * 0.24, -0.26, wood);
  }
  // 靠背中间的心形 + 两侧小灯
  heartShape(g, 0.18, 0xf2668c, 0, 1.42, -0.3);
  for (const sx of [-1, 1]) {
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffe6b8, emissive: 0xffb45e, emissiveIntensity: 1.6, toneMapped: false })
    );
    lamp.position.set(sx * 1.2, 1.2, -0.24);
    g.add(lamp);
  }
  const glow = new THREE.PointLight(0xffc078, 2.2, 4.5, 2);
  glow.position.set(0, 0.9, 0);
  g.add(glow);
}

// 双人秋千：A 字木架 + 吊椅，座面吊到 0.62 高
function swingBench(g) {
  const wood = mat(0xb08a62, { roughness: 0.8 });
  const rope = mat(0x6b5a45, { roughness: 0.9 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = box(g, 0.1, 2.5, 0.1, 0x000000, sx * 0.95, 1.15, sz * 0.42, wood);
      leg.rotation.x = sz * 0.16;
    }
    box(g, 0.1, 0.12, 1.1, 0x000000, sx * 0.95, 2.28, 0, wood);
  }
  box(g, 2.1, 0.12, 0.12, 0x000000, 0, 2.34, 0, wood);
  // 吊绳 + 座板
  for (const sx of [-0.52, 0.52]) {
    cylinder(g, 0.022, 0.022, 1.6, 0x000000, sx, 1.5, 0, 6, rope);
  }
  box(g, 1.28, 0.09, 0.5, 0xffffff, 0, 0.66, 0, wood);
  box(g, 1.2, 0.42, 0.07, 0xffffff, 0, 0.9, -0.22, wood);
  // 座面软垫 + 靠枕
  box(g, 1.16, 0.07, 0.42, 0xffffff, 0, 0.72, 0, mat(0xe8a0b4, { roughness: 0.92 }));
  for (const sx of [-1, 1]) {
    const cushion = box(g, 0.34, 0.3, 0.1, 0xffffff, sx * 0.34, 0.94, -0.16, mat(0xf6dbe3, { roughness: 0.94 }));
    cushion.rotation.z = sx * 0.1;
  }
  // 架子上挂的小灯串
  for (let i = 0; i < 5; i++) {
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffc06a, emissiveIntensity: 1.8, toneMapped: false })
    );
    bulb.position.set(-0.8 + i * 0.4, 2.28 - Math.sin((i / 4) * Math.PI) * 0.18, 0.05);
    g.add(bulb);
  }
  const glow = new THREE.PointLight(0xffc078, 2.4, 5, 2);
  glow.position.set(0, 1.6, 0);
  g.add(glow);
}

// 对坐咖啡桌：一张小圆桌 + 两把椅子面对面
function dateTable(g) {
  const wood = mat(0x9a7a58, { roughness: 0.72 });
  const iron = mat(0x3d4145, { roughness: 0.45, metalness: 0.45 });
  cylinder(g, 0.42, 0.42, 0.05, 0xffffff, 0, 0.72, 0, 28, wood);
  cylinder(g, 0.05, 0.05, 0.72, 0x000000, 0, 0.36, 0, 8, iron);
  cylinder(g, 0.3, 0.3, 0.03, 0x000000, 0, 0.02, 0, 20, iron);
  // 桌上：花瓶 + 蜡烛
  cylinder(g, 0.06, 0.09, 0.22, 0xffffff, 0, 0.86, 0, 12, mat(0xd8e2e6, { roughness: 0.3 }));
  const bloom = sphere(g, 0.09, 0xf07f9a, 0, 1.02, 0, 10, mat(0xf07f9a, { roughness: 0.85 }));
  bloom.scale.set(1, 0.8, 1);
  const candle = cylinder(g, 0.04, 0.04, 0.12, 0xffffff, 0.22, 0.8, 0.1, 10, mat(0xf6efdc));
  const flame = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xffd08a, emissive: 0xffa63c, emissiveIntensity: 2.2, toneMapped: false })
  );
  flame.position.set(0.22, 0.9, 0.1);
  g.add(flame);
  const glow = new THREE.PointLight(0xffb45e, 1.8, 3.4, 2);
  glow.position.set(0.22, 0.95, 0.1);
  g.add(glow);
  // 两把椅子
  for (const [cz, rot] of [[0.95, 0], [-0.95, 0]]) {
    const chair = new THREE.Group();
    box(chair, 0.44, 0.05, 0.42, 0xffffff, 0, 0.46, 0, wood);
    box(chair, 0.42, 0.42, 0.05, 0xffffff, 0, 0.68, -0.18, wood);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        box(chair, 0.04, 0.46, 0.04, 0x000000, sx * 0.18, 0.23, sz * 0.17, iron);
      }
    }
    chair.position.set(0, 0, cz);
    chair.rotation.y = cz > 0 ? Math.PI : 0;
    g.add(chair);
  }
}

export function buildTownDetails(group, colliders) {
  const decor = [];

  // 池塘 + 环形步道 + 花圃整体作为一件可摆放的景观：
  // 占地按 6.9 算（含花圃），但只有 3.4 的水面是实体碰撞，人可以绕圈走
  placeDecor(group, colliders, decor, {
    id: 'park-water', name: '池塘喷泉', x: 12.5, z: 18.5, halfX: 6.9, halfZ: 6.9,
    colliderHalf: [3.4, 3.4], shadow: false,
    build: (g) => {
      parkPond(g);
      parkPaths(g);
    }
  });

  placeDecor(group, colliders, decor, {
    id: 'pergola', name: '木凉架', x: 18.6, z: 23.4, halfX: 2.3, halfZ: 1.7,
    build: (g) => pergola(g, 0, 0)
  });
  placeDecor(group, colliders, decor, {
    id: 'busstop', name: '公交候车亭', x: -31, z: -4.95, halfX: 1.95, halfZ: 0.9,
    build: (g) => busStop(g, 0, 0)
  });
  placeDecor(group, colliders, decor, {
    id: 'postbox', name: '邮筒', x: 8.6, z: 4.9, halfX: 0.36, halfZ: 0.36,
    build: (g) => postBox(g, 0, 0)
  });
  placeDecor(group, colliders, decor, {
    id: 'newsstand', name: '报刊亭', x: -6.4, z: 6.9, halfX: 1.2, halfZ: 0.85,
    build: (g) => newsstand(g, 0, 0, Math.PI)
  });
  // 咖啡座摆到街对面的广场上：正对店门，又不堵人行道
  placeDecor(group, colliders, decor, {
    id: 'cafe-terrace', name: '露天咖啡座', x: 21, z: 7.5, halfX: 2.6, halfZ: 1.35,
    build: (g) => cafeTerrace(g, 0, 0)
  });
  placeDecor(group, colliders, decor, {
    id: 'a-board', name: 'A 字招牌', x: 17.6, z: 6.4, halfX: 0.45, halfZ: 0.3,
    build: (g) => aBoard(g, 0, 0, -0.28)
  });
  // 约会点：都做成可拖动的小品，座位跟着走
  placeDecor(group, colliders, decor, {
    id: 'love-bench', name: '双人长椅 · 心形靠背', x: 8.6, z: 11.4, halfX: 1.35, halfZ: 0.6,
    colliderHalf: [1.2, 0.45],
    seats: [
      { x: -0.82, z: 0.02, y: 0.49, rot: 0 },
      { x: 0.82, z: 0.02, y: 0.49, rot: 0 }
    ],
    build: (g) => loveBench(g)
  });
  placeDecor(group, colliders, decor, {
    id: 'swing-bench', name: '双人秋千', x: 21.8, z: 24.2, halfX: 1.25, halfZ: 0.75,
    colliderHalf: [1.05, 0.55],
    seats: [
      { x: -0.34, z: 0.02, y: 0.76, rot: 0 },
      { x: 0.34, z: 0.02, y: 0.76, rot: 0 }
    ],
    build: (g) => swingBench(g)
  });
  placeDecor(group, colliders, decor, {
    id: 'date-table', name: '对坐咖啡桌', x: -3, z: 22.6, halfX: 1.1, halfZ: 1.5,
    colliderHalf: [0.9, 1.2],
    seats: [
      { x: 0, z: 0.95, y: 0.52, rot: Math.PI },
      { x: 0, z: -0.95, y: 0.52, rot: 0 }
    ],
    build: (g) => dateTable(g)
  });

  // 两根立杆 + 一串灯：整串作为一个整体移动，否则灯线会留在原地
  placeDecor(group, colliders, decor, {
    id: 'string-lights', name: '串灯', x: 17.8, z: -4.6, halfX: 0, halfZ: 0,
    build: (g) => {
      lightPole(g, 0, 0, 2.95);
      lightPole(g, 6.4, 0, 2.95);
      stringLights(g, [0, 2.9, 0], [6.4, 2.9, 0]);
    }
  });

  return decor;
}

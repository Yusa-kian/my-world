import * as THREE from 'three';
import { dedupeMaterials, mergeRoomStatics, mergeStreetStatics, mergeVisualMesh } from './merge-static.js';
import { disposeTree } from './dispose.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getDoorPosition } from './layout.js';
import { loadModel } from './assets.js';
import {
  grassSurface, asphaltSurface, pavementSurface, wallSurface, brickSurface, roofSurface,
  woodSurface, wallpaperSurface, paintingTexture, contactShadowTexture, flatRoofSurface,
  stoneSurface, signTexture, groundMacroTexture, shopInteriorTexture, stripedFabricTexture,
  streetMacroTexture, windowLightTexture, tileSurface, carpetSurface, cinemaScreenTexture,
  moviePosterTexture
} from './textures.js';
import { createCloudShadows } from './cloud-shadows.js';
import { createFoliageTree, createFoliageBush, createFoliageClump } from './foliage.js';
import { buildTownDetails } from './town.js';
import { buildFurniture, furnitureDef } from './furniture.js';
import {
  mat, surface, box, cylinder, sphere, glassPanel, glassMaterial, roundedBoxGeometry,
  signBoard, signWidthFor
} from './kit.js';

// 云影：噪声调制直射光，随云飘移（原项目同名效果）
const cloudShadows = createCloudShadows();

const DIRECTIONS = {
  north: { x: 0, z: -1 },
  south: { x: 0, z: 1 },
  east: { x: 1, z: 0 },
  west: { x: -1, z: 0 }
};

// 统一 PBR 材质：粗糙、无金属感，靠环境贴图给出柔和天光反射

// 实体招牌：底板 + 面板 + 顶部射灯，替代原来悬浮在空中的白底标签

function portalMesh() {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.82, 0.1, 10, 32),
    mat(0x4ec0a6, { emissive: 0x1b8a68, emissiveIntensity: 0.5, roughness: 0.42 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.1;
  group.add(ring);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.74, 32),
    new THREE.MeshBasicMaterial({ color: 0x63c9b0, transparent: true, opacity: 0.13, depthWrite: false })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.06;
  group.add(disc);
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.18),
    mat(0x8ff5dc, { emissive: 0x1d9e75, emissiveIntensity: 1 })
  );
  gem.position.y = 1.5;
  group.add(gem);
  group.userData.gem = gem;
  return group;
}

function pulsePortals(portals, dt, time) {
  for (const portal of portals) {
    portal.mesh.rotation.y += dt * 0.8;
    const disc = portal.mesh.children[1];
    if (disc) disc.scale.setScalar(1 + Math.sin(time * 3 + portal.x) * 0.09);
    const gem = portal.mesh.userData.gem;
    if (gem) {
      gem.rotation.y += dt * 2;
      gem.position.y = 1.5 + Math.sin(time * 2 + portal.z) * 0.12;
    }
  }
}

function gableRoof(parent, w, d, height, roofHeight, color) {
  const run = d / 2 + 0.45;
  const slope = Math.hypot(run, roofHeight);
  const angle = Math.atan2(roofHeight, run);
  const roofMap = surface(roofSurface(color), { roughness: 0.96, envMapIntensity: 0.8 });
  const front = box(parent, w + 1, 0.22, slope, 0xffffff, 0, height + roofHeight / 2, run / 2, roofMap);
  front.rotation.x = angle;
  const back = box(parent, w + 1, 0.22, slope, 0xffffff, 0, height + roofHeight / 2, -run / 2, roofMap);
  back.rotation.x = -angle;

  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, roofHeight);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false });
  for (const side of [1, -1]) {
    const gable = new THREE.Mesh(geometry, mat(0xffffff, roofMap));
    gable.rotation.y = Math.PI / 2;
    gable.position.set(side * (w / 2 - 0.09), height, 0);
    gable.castShadow = true;
    gable.receiveShadow = true;
    parent.add(gable);
  }
  // 屋脊压顶
  box(parent, w + 1.1, 0.16, 0.3, 0x4d4944, 0, height + roofHeight + 0.02, 0, { roughness: 0.85 });
  // 檐口封板与雨水槽
  for (const side of [1, -1]) {
    box(parent, w + 1.1, 0.26, 0.14, 0xefe7d6, 0, height - 0.02, side * (run + 0.03));
    box(parent, w + 1.02, 0.13, 0.2, 0x716d64, 0, height - 0.18, side * (run + 0.12), { roughness: 0.6, metalness: 0.25 });
  }
}

// 窗：凹入的洞口 + 反射玻璃 + 分格窗框 + 石质窗台
function windowAt(parent, x, y, faceZ, facing, width = 1.25, height = 1.1, options = {}) {
  const { trim = 0xf1ebdd, sill = true, flowers = false } = options;

  box(parent, width + 0.04, height + 0.04, 0.12, 0x39403f, x, y, faceZ - facing * 0.08, { roughness: 1 });
  // 窗帘/室内面：避免窗户在白天变成纯黑洞
  box(parent, width - 0.12, height - 0.14, 0.012, 0xcac2b2, x, y, faceZ + facing * 0.006, { roughness: 0.95 });

  const glass = box(parent, width - 0.1, height - 0.1, 0.02, 0xffffff, x, y, faceZ + facing * 0.015, glassMaterial(0x6d8b9b, 2.1, 0.3));
  glass.castShadow = false;

  const bar = 0.09;
  const frame = 0.16;
  box(parent, width, bar, frame, trim, x, y + height / 2 - bar / 2, faceZ + facing * 0.055);
  box(parent, width, bar, frame, trim, x, y - height / 2 + bar / 2, faceZ + facing * 0.055);
  for (const side of [-1, 1]) {
    box(parent, bar, height, frame, trim, x + side * (width / 2 - bar / 2), y, faceZ + facing * 0.055);
  }
  box(parent, 0.055, height - 0.12, 0.1, trim, x, y, faceZ + facing * 0.085);
  box(parent, width - 0.12, 0.055, 0.1, trim, x, y + height * 0.12, faceZ + facing * 0.085);

  if (sill) {
    box(parent, width + 0.36, 0.085, 0.3, 0xd6cdb9, x, y - height / 2 - 0.07, faceZ + facing * 0.1, surface(stoneSurface(0xbdb6a6)));
  }
  box(parent, width + 0.32, 0.1, 0.16, trim, x, y + height / 2 + 0.055, faceZ + facing * 0.06);

  if (flowers) {
    box(parent, width + 0.1, 0.24, 0.34, 0x8b6b4c, x, y - height / 2 - 0.24, faceZ + facing * 0.24);
    for (let i = 0; i < 5; i++) {
      const fx = x - width / 2 + 0.16 + i * (width - 0.3) / 4;
      sphere(parent, 0.11, [0xc2605a, 0xd9a45b, 0xc78fb0, 0xdfd5bd][i % 4], fx, y - height / 2 - 0.06, faceZ + facing * 0.26, 8);
    }
  }
}

// 门：凹入门洞 + 门套 + 分格门板 + 金属把手 + 石台阶 + 门头壁灯
function doorAt(parent, x, y, faceZ, facing, color = 0x6b4b36) {
  box(parent, 1.66, 2.46, 0.2, 0x1b2124, x, y + 0.04, faceZ - facing * 0.04, { roughness: 1 });
  box(parent, 1.78, 0.14, 0.26, 0xeae2d0, x, y + 1.27, faceZ + facing * 0.07);
  for (const side of [-1, 1]) {
    box(parent, 0.13, 2.56, 0.26, 0xeae2d0, x + side * 0.8, y + 0.02, faceZ + facing * 0.07);
  }
  box(parent, 1.36, 2.28, 0.1, color, x, y + 0.02, faceZ + facing * 0.09, { roughness: 0.6 });

  const dark = new THREE.Color(color).multiplyScalar(0.72).getHex();
  box(parent, 1, 0.68, 0.03, dark, x, y + 0.52, faceZ + facing * 0.15, { roughness: 0.7 });
  box(parent, 1, 0.8, 0.03, dark, x, y - 0.48, faceZ + facing * 0.15, { roughness: 0.7 });

  const handle = cylinder(parent, 0.035, 0.035, 0.26, 0xb9a06a, x + 0.46, y + 0.05, faceZ + facing * 0.18, 10);
  handle.rotation.x = Math.PI / 2;
  handle.material = mat(0xb9a06a, { metalness: 0.75, roughness: 0.32 });

  box(parent, 1.95, 0.15, 0.78, 0xcfc7b4, x, 0.075, faceZ + facing * 0.46, surface(stoneSurface(0xc2baa8)));

  // 门头灯
  box(parent, 0.16, 0.3, 0.16, 0x2c2f2f, x + 0.86, y + 0.72, faceZ + facing * 0.12, { roughness: 0.5, metalness: 0.4 });
  sphere(parent, 0.09, 0xffe3b0, x + 0.86, y + 0.56, faceZ + facing * 0.17, 8, {
    emissive: 0xffc27a, emissiveIntensity: 2.2, roughness: 0.4
  });
}

// 雨棚：整块条纹布面 + 前帘 + 侧撑杆（条纹用贴图，避免一条条拼接的锯齿）
function awning(parent, w, faceZ, facing, colors = [0xb85c4a, 0xf1e6d2], y = 2.58) {
  const depth = 1.08;
  const segments = Math.max(4, Math.round(w / 0.62));
  const fabric = { map: stripedFabricTexture(colors[0], colors[1], segments), roughness: 0.92, metalness: 0 };

  const top = box(parent, w, 0.05, depth, 0xffffff, 0, y, faceZ + facing * depth / 2, fabric);
  top.rotation.x = facing * -0.15;
  top.castShadow = true;
  const valance = box(parent, w, 0.26, 0.04, 0xffffff, 0, y - 0.19, faceZ + facing * (depth * 0.985), fabric);
  valance.rotation.x = facing * -0.15;
  box(parent, w + 0.08, 0.08, 0.08, 0x3b3a36, 0, y + 0.07, faceZ + facing * 0.06, { roughness: 0.6, metalness: 0.3 });
  for (const side of [-1, 1]) {
    const arm = box(parent, 0.05, 0.05, depth, 0x3b3a36, side * (w / 2 - 0.05), y + 0.06, faceZ + facing * depth / 2, { roughness: 0.6, metalness: 0.3 });
    arm.rotation.x = facing * -0.15;
  }
}

function contactShadow(parent, w, d, opacity = 0.5, y = 0.02) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({
      map: contactShadowTexture(),
      transparent: true,
      opacity,
      depthWrite: false,
      toneMapped: false
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  mesh.renderOrder = 1;
  // 接触阴影只是贴地的一张图，不该参与点选，否则点到影子会选中几米外的建筑
  mesh.raycast = () => {};
  parent.add(mesh);
  return mesh;
}

function addFlower(parent, x, z, color, y = 0.38) {
  cylinder(parent, 0.016, 0.022, 0.3, 0x4d6a39, x, y - 0.15, z, 6);
  const leaf = sphere(parent, 0.06, 0x5a7841, x + 0.045, y - 0.19, z, 6);
  leaf.scale.set(1.5, 0.32, 1);
  // 一小簇花头，而不是一颗大球
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    sphere(parent, 0.042, color, x + Math.cos(angle) * 0.042, y + Math.sin(angle) * 0.028, z, 6);
  }
}

// 在任意立面（±x / ±z）上开窗：先在局部朝 +z 建好，再整体旋转到对应墙面
function windowOnFace(parent, { axis, sign, pos, y, face, width, height, trim, flowers }) {
  const group = new THREE.Group();
  windowAt(group, 0, y, 0, 1, width, height, { trim, flowers });
  if (axis === 'z') {
    group.position.set(pos, 0, sign * face);
    group.rotation.y = sign > 0 ? 0 : Math.PI;
  } else {
    group.position.set(sign * face, 0, pos);
    group.rotation.y = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
  }
  parent.add(group);
  return group;
}

function buildHouse(group, b) {
  const facing = b.doorSide === 'south' ? 1 : -1;
  const faceZ = facing * b.d / 2;
  const roofHeight = 1.7;

  box(group, b.w, b.h, b.d, 0xffffff, 0, b.h / 2, 0, surface(wallSurface(b.wall)));
  // 石砌墙裙
  box(group, b.w + 0.16, 0.54, b.d + 0.16, 0xffffff, 0, 0.27, 0, surface(brickSurface(0x8d7f6d)));
  // 墙角护板与檐下腰线
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(group, 0.15, b.h, 0.15, 0xefe7d6, sx * (b.w / 2 - 0.05), b.h / 2, sz * (b.d / 2 - 0.05));
    }
  }
  box(group, b.w + 0.1, 0.14, b.d + 0.1, 0xefe7d6, 0, b.h - 0.08, 0);

  gableRoof(group, b.w, b.d, b.h, roofHeight, b.roof);

  // 两层住宅：一层窗压低，二层加一排窗 + 腰线 + 小阳台，远看能读出“两层”
  const floors = b.floors ?? 1;
  if (floors > 1) {
    const splitY = b.h * 0.5;
    // 楼层腰线（檐口样式）
    box(group, b.w + 0.22, 0.26, b.d + 0.22, 0xefe7d6, 0, splitY, 0);
    box(group, b.w + 0.3, 0.1, b.d + 0.3, 0xcfc7b4, 0, splitY - 0.17, 0);
    // 一层窗
    for (const x of [-b.w * 0.3, b.w * 0.32]) {
      windowOnFace(group, {
        axis: 'z', sign: facing, pos: x, y: b.h * 0.26, face: b.d / 2,
        width: 1.15, height: 1.2, trim: 0xefe7d6, flowers: true
      });
    }
    // 二层窗
    for (const x of [-b.w * 0.3, b.w * 0.32]) {
      windowOnFace(group, {
        axis: 'z', sign: facing, pos: x, y: b.h * 0.76, face: b.d / 2,
        width: 1.15, height: 1.15, trim: 0xefe7d6
      });
    }
    // 侧墙两层各一扇
    for (const y of [b.h * 0.26, b.h * 0.74]) {
      for (const z of [-b.d * 0.22, b.d * 0.24]) {
        windowOnFace(group, {
          axis: 'x', sign: 1, pos: z, y, face: b.w / 2,
          width: 1.0, height: 1.05, trim: 0xefe7d6
        });
      }
    }
    // 二层小阳台 + 落地窗 + 栏杆
    const balconyW = 3.3;
    const balconyD = 1.05;
    box(group, balconyW, 0.14, balconyD, 0xe4dccb, 0, splitY + 0.24, facing * (b.d / 2 + balconyD / 2 - 0.06));
    box(group, balconyW - 0.3, 1.4, 0.09, 0x2b333a, 0, splitY + 1.0, faceZ + facing * 0.02);
    for (let i = 0; i <= 8; i++) {
      const bx = -balconyW / 2 + (balconyW / 8) * i;
      box(group, 0.06, 0.86, 0.06, 0x3a3f42, bx, splitY + 0.72, facing * (b.d / 2 + balconyD - 0.12));
    }
    box(group, balconyW, 0.08, 0.09, 0x3a3f42, 0, splitY + 1.16, facing * (b.d / 2 + balconyD - 0.12));
    for (const sx of [-1, 1]) {
      box(group, 0.09, 0.86, balconyD, 0x3a3f42, sx * (balconyW / 2 - 0.05), splitY + 0.72, facing * (b.d / 2 + balconyD / 2));
    }
    // 阳台上的花箱与椅子
    box(group, 1.1, 0.34, 0.4, 0x9a6b4a, 0, splitY + 0.47, facing * (b.d / 2 + balconyD - 0.32));
    for (let i = 0; i < 5; i++) {
      sphere(group, 0.11, [0xc2605a, 0xd9a45b, 0xc78fb0, 0xdfd5bd][i % 4],
        -0.44 + i * 0.22, splitY + 0.66, facing * (b.d / 2 + balconyD - 0.32), 8);
    }
  } else {
    for (const x of [-b.w * 0.3, b.w * 0.3]) {
      windowOnFace(group, {
        axis: 'z', sign: facing, pos: x, y: b.h * 0.6, face: b.d / 2,
        width: 1.15, height: 1.15, trim: 0xefe7d6, flowers: true
      });
    }
    // 相机可见的侧墙与背面也要有窗，避免出现整片空墙
    for (const z of [-b.d * 0.24, b.d * 0.24]) {
      windowOnFace(group, {
        axis: 'x', sign: 1, pos: z, y: b.h * 0.6, face: b.w / 2,
        width: 1.05, height: 1.1, trim: 0xefe7d6
      });
    }
    windowOnFace(group, {
      axis: 'z', sign: -facing, pos: -b.w * 0.24, y: b.h * 0.6, face: b.d / 2,
      width: 1.0, height: 1.05, trim: 0xefe7d6
    });
  }

  doorAt(group, 0, 1.16, faceZ, facing, b.trim);
  awning(group, 2.5, faceZ, facing, [b.trim, 0xf1e6d2], 2.5);
  if (floors > 1) {
    // 一层门头门牌号 + 二层壁灯
    sphere(group, 0.09, 0xffe3b0, -1.5, 2.9, faceZ + facing * 0.14, 8,
      { emissive: 0xffc27a, emissiveIntensity: 2.2, roughness: 0.4 });
    sphere(group, 0.09, 0xffe3b0, 1.5, 2.9, faceZ + facing * 0.14, 8,
      { emissive: 0xffc27a, emissiveIntensity: 2.2, roughness: 0.4 });
  }

  // 檐沟落水管
  for (const sx of [-1, 1]) {
    cylinder(group, 0.065, 0.065, b.h - 0.15, 0x8b8880, sx * (b.w / 2 - 0.12), (b.h - 0.15) / 2, facing * (b.d / 2 - 0.1), 8);
  }

  if (b.chimney) {
    box(group, 0.78, 1.7, 0.78, 0xffffff, b.w * 0.27, b.h + roofHeight * 0.8, -b.d * 0.12, surface(brickSurface(0x9a6b52)));
    box(group, 1.02, 0.14, 1.02, 0x8f8a80, b.w * 0.27, b.h + roofHeight * 0.8 + 0.9, -b.d * 0.12);
    for (const dx of [-0.18, 0.18]) {
      cylinder(group, 0.1, 0.1, 0.26, 0x6b6459, b.w * 0.27 + dx, b.h + roofHeight * 0.8 + 1.08, -b.d * 0.12, 10);
    }
  }

  box(group, b.w + 0.3, 0.16, b.d + 0.3, 0xd0c7b4, 0, 0.08, 0, surface(stoneSurface(0xc2baa8)));

  const sign = signBoard(b.name, { width: Math.min(2.7, signWidthFor(b.name, 2.7)), height: 0.56, bg: '#3a322a', fg: '#f4ead2', accent: '#bfa06a' });
  sign.position.set(0, b.h - 0.72, faceZ + facing * 0.1);
  if (facing < 0) sign.rotation.y = Math.PI;
  group.add(sign);
}

function addRoofDetails(group, b, kind) {
  const topY = kind === 'shop' ? b.h + 0.71 : b.h + 0.5;
  // 防水屋面板（用白色底乘贴图，避免材质色把碎石压成黑块）
  box(group, b.w - 0.3, 0.08, b.d - 0.3, 0xb2aea3, 0, topY + 0.04, 0, surface(flatRoofSurface()));
  // 女儿墙：一圈压边，让屋顶有厚度
  const parapet = b.roof ? new THREE.Color(b.roof).multiplyScalar(0.82).getHex() : 0x6e6f6b;
  for (const [w, d, x, z] of [
    [b.w - 0.1, 0.22, 0, -(b.d / 2 - 0.16)],
    [b.w - 0.1, 0.22, 0, b.d / 2 - 0.16],
    [0.22, b.d - 0.1, -(b.w / 2 - 0.16), 0],
    [0.22, b.d - 0.1, b.w / 2 - 0.16, 0]
  ]) {
    box(group, w, 0.34, d, parapet, x, topY + 0.19, z);
  }
  // 检修爬梯（靠后墙）
  for (let i = 0; i < 6; i++) {
    box(group, 0.06, 0.05, 0.5, 0x4c5158, -b.w * 0.42, topY + 0.4 + i * 0.28, -(b.d / 2 - 0.4));
  }
  for (const side of [-1, 1]) {
    box(group, 0.05, 1.6, 0.05, 0x4c5158, -b.w * 0.42 + side * 0.22, topY + 1.2, -(b.d / 2 - 0.4));
  }

  if (kind === 'shop') {
    // 空调机组 + 冷凝风扇 + 天窗 + 排气管
    box(group, 1.7, 0.8, 1.25, 0xc4c9cd, -b.w * 0.22, topY + 0.44, -b.d * 0.12);
    box(group, 1.3, 0.16, 0.9, 0x9aa1a6, -b.w * 0.22, topY + 0.9, -b.d * 0.12);
    for (let i = 0; i < 6; i++) {
      box(group, 1.16, 0.03, 0.03, 0x6d747a, -b.w * 0.22, topY + 0.5 + i * 0.06, -b.d * 0.12 + 0.63);
    }
    box(group, 1.1, 0.5, 0.9, 0xb6bcc0, b.w * 0.26, topY + 0.29, b.d * 0.18);
    const fan = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 0.05, 16),
      mat(0x6d747a, { roughness: 0.5, metalness: 0.3 })
    );
    fan.position.set(b.w * 0.26, topY + 0.56, b.d * 0.18);
    group.add(fan);
    const skylight = box(group, 2.4, 0.09, 1.7, 0xffffff, b.w * 0.16, topY + 0.12, -b.d * 0.24, glassMaterial(0x2b3b45, 2.2, 0.3));
    skylight.castShadow = false;
    for (const x of [-1.2, 1.2]) {
      box(group, 0.1, 0.13, 1.8, 0xeef4fb, b.w * 0.16 + x, topY + 0.13, -b.d * 0.24);
    }
    for (const [x, z] of [[-b.w * 0.05, -b.d * 0.32], [b.w * 0.4, -b.d * 0.05]]) {
      cylinder(group, 0.1, 0.12, 0.55, 0x8b9299, x, topY + 0.3, z, 10);
      cylinder(group, 0.16, 0.16, 0.07, 0x6d747a, x, topY + 0.6, z, 10);
    }
  } else {
    // 商场：多组机组 + 通风管 + 屋顶招牌基座
    for (const [x, z, w, d] of [[-b.w * 0.3, -b.d * 0.22, 2.3, 1.5], [b.w * 0.24, -b.d * 0.1, 1.9, 1.3], [-b.w * 0.02, b.d * 0.26, 2.5, 1.4]]) {
      box(group, w, 0.72, d, 0xc4c9cd, x, topY + 0.4, z);
      box(group, w * 0.82, 0.14, d * 0.8, 0x9aa1a6, x, topY + 0.82, z);
      cylinder(group, 0.13, 0.13, 0.12, 0x6d747a, x + w * 0.28, topY + 0.86, z - d * 0.24, 12);
    }
    box(group, 3.6, 0.42, 0.5, 0x8b9299, -b.w * 0.18, topY + 0.24, b.d * 0.02);
    box(group, 0.5, 0.3, 3, 0x8b9299, b.w * 0.05, topY + 0.2, 0);
    const skylight = box(group, 2.4, 0.1, 2.4, 0xffffff, -b.w * 0.36, topY + 0.13, b.d * 0.3, glassMaterial(0x2b3b45, 2.2, 0.3));
    skylight.castShadow = false;
    // 屋顶招牌
    box(group, 3.4, 0.16, 0.3, 0x4a6fa5, 0, topY + 0.66, -b.d * 0.3);
    for (const x of [-1.5, 1.5]) {
      box(group, 0.1, 0.5, 0.1, 0x4a6fa5, x, topY + 0.4, -b.d * 0.3);
    }
  }
}

function buildShop(group, b) {
  const facing = b.doorSide === 'south' ? 1 : -1;
  const faceZ = facing * b.d / 2;

  box(group, b.w, b.h, b.d, 0xffffff, 0, b.h / 2, 0, surface(wallSurface(b.wall)));
  box(group, b.w + 0.2, 0.72, b.d + 0.2, 0x5a7469, 0, 0.36, 0, { roughness: 0.86 });
  box(group, b.w + 0.5, 0.46, b.d + 0.5, b.trim, 0, b.h + 0.23, 0, { roughness: 0.8 });
  box(group, b.w + 0.16, 0.14, b.d + 0.16, 0xe8eee9, 0, b.h + 0.02, 0);

  const shopW = b.w * 0.84;
  const metal = { roughness: 0.45, metalness: 0.45 };

  // 橱窗里的“室内”：贴在墙面上的暖光货架画面，透过玻璃看到店内
  const interior = new THREE.Mesh(
    new THREE.PlaneGeometry(shopW, 2.5),
    new THREE.MeshBasicMaterial({ map: shopInteriorTexture(), toneMapped: true })
  );
  interior.position.set(0, 2.12, faceZ + facing * 0.008);
  if (facing < 0) interior.rotation.y = Math.PI;
  group.add(interior);

  const glass = box(group, shopW, 2.52, 0.05, 0xffffff, 0, 2.12, faceZ + facing * 0.02, glassPanel(0xa6c0cc, 0.32, 2.6));
  glass.castShadow = false;

  const panes = 5;
  for (let i = 0; i <= panes; i++) {
    const px = -shopW / 2 + (shopW / panes) * i;
    box(group, 0.1, 2.72, 0.16, b.trim, px, 2.12, faceZ + facing * 0.06, metal);
  }
  box(group, shopW + 0.2, 0.16, 0.18, b.trim, 0, 3.42, faceZ + facing * 0.06, metal);
  box(group, shopW + 0.2, 0.18, 0.18, b.trim, 0, 0.86, faceZ + facing * 0.06, metal);

  // 双开玻璃门
  for (const dx of [-0.56, 0.56]) {
    box(group, 1.06, 2.3, 0.06, 0xffffff, dx, 2.0, faceZ + facing * 0.1, glassPanel(0xa6c0cc, 0.3, 2.2));
    box(group, 1.14, 0.08, 0.14, b.trim, dx, 3.18, faceZ + facing * 0.12, metal);
    box(group, 1.14, 0.1, 0.14, b.trim, dx, 0.84, faceZ + facing * 0.12, metal);
    box(group, 0.09, 2.3, 0.14, b.trim, dx - 0.56, 2.0, faceZ + facing * 0.12, metal);
    box(group, 0.09, 2.3, 0.14, b.trim, dx + 0.56, 2.0, faceZ + facing * 0.12, metal);
    const pull = cylinder(group, 0.03, 0.03, 0.7, 0xb9b3a4, dx + (dx > 0 ? -0.36 : 0.36), 1.75, faceZ + facing * 0.17, 8);
    pull.material = mat(0xb9b3a4, { metalness: 0.8, roughness: 0.28 });
  }
  box(group, 2.6, 0.14, 0.9, 0xcfc7b4, 0, 0.07, faceZ + facing * 0.5, surface(stoneSurface(0xc2baa8)));

  awning(group, shopW + 0.4, faceZ, facing, [b.accent, 0xf1e6d2], 3.3);

  const sign = signBoard(b.name, {
    width: signWidthFor(b.name, Math.min(b.w * 0.52, 4.6)), height: 0.78, bg: '#2b3b36', fg: '#f5edda', accent: '#c9a96a'
  });
  sign.position.set(0, b.h - 0.55, faceZ + facing * 0.1);
  if (facing < 0) sign.rotation.y = Math.PI;
  group.add(sign);

  // 侧墙窗与空调外机
  for (const z of [-b.d * 0.24, b.d * 0.24]) {
    windowOnFace(group, {
      axis: 'x', sign: 1, pos: z, y: b.h * 0.62, face: b.w / 2,
      width: 1.0, height: 1.0, trim: 0xe8eee9
    });
  }
  box(group, 1.1, 0.72, 0.5, 0xbfc4c2, b.w / 2 + 0.26, 3.0, b.d * 0.36, { roughness: 0.7, metalness: 0.2 });
  box(group, 0.9, 0.08, 0.4, 0x8f9492, b.w / 2 + 0.26, 3.36, b.d * 0.36, { roughness: 0.6, metalness: 0.3 });

  const cart = new THREE.Group();
  box(cart, 1.05, 0.5, 0.7, 0xc3ced6, 0, 0.55, 0);
  box(cart, 0.9, 0.4, 0.6, 0x9fb3c0, 0, 0.28, 0);
  for (const x of [-0.4, 0.4]) {
    for (const z of [-0.26, 0.26]) {
      const wheel = cylinder(cart, 0.11, 0.11, 0.08, 0x3d464c, x, 0.11, z, 10);
      wheel.rotation.z = Math.PI / 2;
    }
  }
  cart.position.set(b.w * 0.36, 0, faceZ + facing * 1.35);
  group.add(cart);

  // 侧挑招牌：等距镜头固定看 +x 面，店名不该只出现在背对镜头的一侧
  const sideSign = signBoard(b.name, {
    width: Math.min(1.9, signWidthFor(b.name, 1.9)), height: 0.52,
    bg: '#33302a', fg: '#f4ecd9', accent: '#c2a26d'
  });
  sideSign.position.set(b.w / 2 + 0.34, 3.05, b.d * 0.18);
  sideSign.rotation.y = Math.PI / 2;
  group.add(sideSign);
  box(group, 0.5, 0.08, 0.08, 0x3d3b36, b.w / 2 + 0.2, 3.42, b.d * 0.18);

  // 背街面：后门、台阶、垃圾箱和杂物。等距镜头永远看着 +x/+z 侧，
  // 南侧商铺的实际可见面就是背面，空着会显得像一块白模。
  if (facing < 0) {
    const backZ = -faceZ;
    const backX = b.w * 0.26;
    box(group, 1.05, 2.1, 0.1, 0x6d5743, backX, 1.05, backZ + 0.03, { roughness: 0.82 });
    box(group, 0.14, 0.14, 0.12, 0xb9a05e, backX + 0.36, 1.02, backZ + 0.1, { roughness: 0.4, metalness: 0.5 });
    box(group, 1.5, 0.14, 0.7, 0xc9c2b2, backX, 0.07, backZ + 0.42, surface(stoneSurface(0xc9c2b2)));
    // 雨棚 + 壁灯
    box(group, 1.6, 0.09, 0.75, 0x5d6b63, backX, 2.35, backZ + 0.34, { roughness: 0.7 });
    box(group, 0.16, 0.2, 0.16, 0x2f3634, backX - 0.72, 2.1, backZ + 0.12);
    sphere(group, 0.09, 0xffedc4, backX - 0.72, 2.0, backZ + 0.16, 8, {
      emissive: 0xffc46a, emissiveIntensity: 1.1
    });
    // 垃圾箱与木箱
    box(group, 1.2, 1.0, 0.9, 0x4a5b52, -b.w * 0.3, 0.5, backZ + 0.5);
    box(group, 1.26, 0.1, 0.96, 0x3c4a43, -b.w * 0.3, 1.03, backZ + 0.5);
    for (const [cx, cz, s2] of [[-b.w * 0.14, backZ + 0.46, 0.5], [-b.w * 0.14, backZ + 0.94, 0.42]]) {
      box(group, s2, s2 * 0.8, s2, 0xa98757, cx, s2 * 0.4, cz, { roughness: 0.9 });
    }
  }

  addRoofDetails(group, b, 'shop');
}

function buildMall(group, b) {
  const facing = b.doorSide === 'south' ? 1 : -1;
  const faceZ = facing * b.d / 2;

  box(group, b.w, b.h, b.d, 0xffffff, 0, b.h / 2, 0, surface(wallSurface(b.wall)));
  box(group, b.w + 0.18, 0.9, b.d + 0.18, 0x9a9488, 0, 0.45, 0, surface(stoneSurface(0x9a9488)));
  box(group, b.w + 0.6, 0.5, b.d + 0.6, b.trim, 0, b.h + 0.25, 0, { roughness: 0.75 });
  box(group, b.w + 0.36, 0.16, b.d + 0.36, 0xd9d6cc, 0, b.h + 0.56, 0);

  const metal = { roughness: 0.4, metalness: 0.5 };
  const gw = b.w * 0.9;
  for (const y of [2.0, 4.55]) {
    const height = 1.9;
    box(group, gw, height, 0.02, 0x3a332a, 0, y, faceZ + facing * 0.006, {
      emissive: 0xa8845c, emissiveIntensity: 0.35, roughness: 1
    });
    const glass = box(group, gw, height, 0.08, 0xffffff, 0, y, faceZ + facing * 0.03, glassPanel(0x9fbccd, 0.34, 2.5));
    glass.castShadow = false;
    for (let i = 0; i <= 6; i++) {
      box(group, 0.13, height + 0.08, 0.22, 0xdfe7f0, -gw / 2 + (gw / 6) * i, y, faceZ + facing * 0.07, metal);
    }
    box(group, gw + 0.16, 0.13, 0.22, 0xdfe7f0, 0, y + height / 2, faceZ + facing * 0.07, metal);
    box(group, gw + 0.16, 0.13, 0.22, 0xdfe7f0, 0, y - height / 2, faceZ + facing * 0.07, metal);
  }
  // 楼层腰线
  box(group, b.w + 0.34, 0.34, b.d + 0.34, b.trim, 0, 3.3, 0, { roughness: 0.72 });

  // 入口雨棚 + 双开玻璃门
  box(group, 5.8, 0.24, 2.5, b.trim, 0, 3.05, faceZ + facing * 1.25, { roughness: 0.6, metalness: 0.15 });
  box(group, 5.8, 0.1, 2.5, 0xd7dee6, 0, 3.19, faceZ + facing * 1.25, { roughness: 0.5 });
  for (const side of [-1, 1]) {
    cylinder(group, 0.09, 0.09, 3.0, 0x8f9296, side * 2.5, 1.5, faceZ + facing * 2.35, 12);
  }
  for (const dx of [-0.85, 0.85]) {
    box(group, 1.6, 2.5, 0.08, 0xffffff, dx, 1.35, faceZ + facing * 0.12, glassPanel(0x9fbccd, 0.3, 2.3));
    box(group, 1.7, 0.1, 0.2, 0xdfe7f0, dx, 2.6, faceZ + facing * 0.16, metal);
  }
  box(group, 0.12, 2.5, 0.2, 0xdfe7f0, 0, 1.35, faceZ + facing * 0.16, metal);
  box(group, 3.9, 0.16, 1.1, 0xcfc7b4, 0, 0.08, faceZ + facing * 0.62, surface(stoneSurface(0xc2baa8)));

  const sign = signBoard(b.name, {
    width: signWidthFor(b.name, Math.min(b.w * 0.45, 5.2)), height: 0.8, bg: '#26303c', fg: '#f2ece0', accent: '#b9a06a'
  });
  sign.position.set(0, b.h - 0.42, faceZ + facing * 0.1);
  if (facing < 0) sign.rotation.y = Math.PI;
  group.add(sign);

  for (const z of [-b.d * 0.26, b.d * 0.24]) {
    windowOnFace(group, {
      axis: 'x', sign: 1, pos: z, y: 2.2, face: b.w / 2,
      width: 1.2, height: 1.5, trim: 0xdfe7f0
    });
  }
  addRoofDetails(group, b, 'mall');
}

// 电影院的立面：深色石材 + 大挑檐灯箱 + 一排灯泡 + 两侧海报灯箱 + 售票亭
function buildCinema(group, b) {
  const facing = b.doorSide === 'south' ? 1 : -1;
  const faceZ = facing * b.d / 2;
  const darkStone = surface(stoneSurface(0x4a4550));
  const deep = 0x2c2733;

  box(group, b.w, b.h, b.d, 0xffffff, 0, b.h / 2, 0, surface(wallSurface(b.wall)));
  // 基座与竖向壁柱
  box(group, b.w + 0.24, 0.9, b.d + 0.24, 0x000000, 0, 0.45, 0, darkStone);
  for (let i = -2; i <= 2; i++) {
    box(group, 0.6, b.h - 0.9, 0.32, 0x000000, i * (b.w / 5.2), (b.h - 0.9) / 2 + 0.9, faceZ + facing * 0.14, darkStone);
  }
  // 顶部檐口 + 竖向霓虹招牌
  box(group, b.w + 0.7, 0.42, b.d + 0.7, 0x000000, 0, b.h + 0.21, 0, darkStone);
  box(group, b.w + 0.4, 0.16, b.d + 0.4, 0x6b6472, 0, b.h + 0.5, 0, { roughness: 0.6 });

  // 大挑檐（雨棚）：深红底板 + 边缘灯泡
  const marqueeW = b.w * 0.8;
  const marqueeY = 4.7;
  box(group, marqueeW, 0.26, 2.4, 0x000000, 0, marqueeY, faceZ + facing * 1.2, { roughness: 0.55, metalness: 0.25 });
  box(group, marqueeW - 0.3, 0.12, 2.2, 0x000000, 0, marqueeY + 0.19, faceZ + facing * 1.2,
    new THREE.MeshStandardMaterial({ color: 0x8f2f3c, roughness: 0.6, emissive: 0xd97a5c, emissiveIntensity: 0.35 }));
  // 挑檐边灯
  const bulbCount = Math.max(8, Math.round(marqueeW / 0.52));
  for (let i = 0; i < bulbCount; i++) {
    const x = -marqueeW / 2 + 0.3 + i * ((marqueeW - 0.6) / (bulbCount - 1));
    for (const [y, z] of [[marqueeY + 0.2, faceZ + facing * 2.36], [marqueeY - 0.15, faceZ + facing * 2.36]]) {
      sphere(group, 0.075, 0xffe8bc, x, y, z, 8,
        { emissive: 0xffc06a, emissiveIntensity: 2.4, roughness: 0.4 });
    }
  }
  // 挑檐下的红色软膜灯箱
  box(group, marqueeW - 0.8, 0.9, 0.14, 0x000000, 0, marqueeY - 0.72, faceZ + facing * 0.5,
    new THREE.MeshStandardMaterial({ color: 0xf2dcc4, emissive: 0xffb877, emissiveIntensity: 0.85, roughness: 0.7 }));

  // 门：四扇玻璃门 + 金色门框
  for (const dx of [-1.75, -0.58, 0.58, 1.75]) {
    const glass = box(group, 1.1, 2.6, 0.08, 0xffffff, dx, 1.35, faceZ + facing * 0.1, glassPanel(0x9fb2c0, 0.34, 2.4));
    glass.castShadow = false;
    box(group, 1.18, 0.09, 0.18, 0xb99a5c, dx, 2.68, faceZ + facing * 0.14, { metalness: 0.8, roughness: 0.28 });
    const pull = cylinder(group, 0.032, 0.032, 0.8, 0xb99a5c, dx + (dx > 0 ? -0.38 : 0.38), 1.5, faceZ + facing * 0.19, 8);
    pull.material = mat(0xb99a5c, { metalness: 0.85, roughness: 0.26 });
  }
  box(group, 5.4, 0.14, 0.9, 0x000000, 0, 0.07, faceZ + facing * 0.52, darkStone);

  // 两侧海报灯箱
  for (const sx of [-1, 1]) {
    const px = sx * (b.w * 0.34);
    const art = moviePosterTexture(sx > 0 ? 0 : 2);
    box(group, 1.5, 2.3, 0.14, 0x000000, px, 2.6, faceZ + facing * 0.2, { roughness: 0.5 });
    const poster = box(group, 1.34, 2.1, 0.02, 0x000000, px, 2.6, faceZ + facing * 0.28,
      new THREE.MeshStandardMaterial({
        map: art, roughness: 0.52, emissive: 0xffffff, emissiveIntensity: 0.72,
        emissiveMap: art
      }));
    poster.castShadow = false;
    // 灯箱顶灯
    for (const dx of [-0.4, 0.4]) {
      sphere(group, 0.06, 0xffe8bc, px + dx, 3.86, faceZ + facing * 0.3, 8,
        { emissive: 0xffc06a, emissiveIntensity: 2, roughness: 0.4 });
    }
  }

  // 售票亭（门前右侧）
  const boothX = b.w * 0.36;
  box(group, 1.9, 2.5, 1.5, 0x000000, boothX, 1.25, faceZ + facing * 2.1,
    new THREE.MeshStandardMaterial({ color: 0x3a3038, roughness: 0.6 }));
  box(group, 2.1, 0.16, 1.7, 0x8f2f3c, boothX, 2.56, faceZ + facing * 2.1, { roughness: 0.6 });
  const boothGlass = box(group, 1.5, 0.9, 0.06, 0xffffff, boothX, 1.9, faceZ + facing * 2.86, glassPanel(0x9fb2c0, 0.28, 2.4));
  boothGlass.castShadow = false;
  box(group, 1.6, 0.1, 0.1, 0xb99a5c, boothX, 1.4, faceZ + facing * 2.88, { metalness: 0.8, roughness: 0.3 });

  // 立式招牌 + 海报架
  const standX = -b.w * 0.42;
  cylinder(group, 0.09, 0.11, 4.6, 0x000000, standX, 2.3, faceZ + facing * 2.6, 10,
    mat(0x2c2733, { metalness: 0.4, roughness: 0.5 }));
  const vertical = signBoard('影院', { width: 1.0, height: 3.4, bg: '#8f2f3c', fg: '#f6ecd8', accent: '#e0b25f' });
  vertical.position.set(standX, 3.1, faceZ + facing * 2.66);
  if (facing < 0) vertical.rotation.y = Math.PI;
  group.add(vertical);
  for (let i = 0; i < 2; i++) {
    sphere(group, 0.07, 0xffe8bc, standX, 4.72 + i * 0.16, faceZ + facing * 2.72, 8,
      { emissive: 0xffc06a, emissiveIntensity: 2.2, roughness: 0.4 });
  }

  // 门头主招牌
  const sign = signBoard(b.name, {
    width: signWidthFor(b.name, Math.min(b.w * 0.5, 5.4)), height: 0.86,
    bg: '#2a1f26', fg: '#ffe6c4', accent: '#d9a45c'
  });
  sign.position.set(0, b.h - 0.9, faceZ + facing * 0.3);
  if (facing < 0) sign.rotation.y = Math.PI;
  group.add(sign);

  addRoofDetails(group, b, 'mall');
  // 屋顶霓虹字基座
  box(group, 3.2, 0.3, 0.4, 0x8f2f3c, 0, b.h + 1.1, -b.d * 0.3, { emissive: 0xd9564c, emissiveIntensity: 0.6 });

  // ——— 侧墙细节：等距镜头看到的是东面和南面，不能是纯色盒子 ———
  const trimMat = surface(stoneSurface(0x635c6a));
  // 四角竖向包边
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(group, 0.64, b.h, 0.64, 0xffffff, sx * (b.w / 2 - 0.12), b.h / 2, sz * (b.d / 2 - 0.12), trimMat);
    }
  }
  // 一圈腰线
  box(group, b.w + 0.2, 0.26, b.d + 0.2, 0x000000, 0, 5.1, 0, trimMat);

  // 东墙（+x）：竖向暖光灯柱 + 侧门 + 侧墙海报
  const ex = b.w / 2 + 0.03;
  for (const z of [-3.4, 3.4]) {
    box(group, 0.1, 4.4, 0.18, 0xffffff, ex, 2.5, z,
      new THREE.MeshStandardMaterial({ color: 0xf2dcc4, emissive: 0xffb877, emissiveIntensity: 0.95, roughness: 0.7 }));
  }
  const sideDoor = box(group, 0.1, 2.4, 1.5, 0xffffff, ex, 1.2, 0, glassPanel(0x9fb2c0, 0.34, 2.4));
  sideDoor.castShadow = false;
  box(group, 0.18, 0.1, 1.6, 0xb99a5c, ex, 2.46, 0, mat(0xb99a5c, { metalness: 0.8, roughness: 0.3 }));
  const sidePoster = signBoard('NOW SHOWING', {
    width: 3.0, height: 0.86, bg: '#2a1f26', fg: '#ffe6c4', accent: '#d9a45c'
  });
  sidePoster.position.set(ex + 0.08, 3.6, -1.7);
  sidePoster.rotation.y = Math.PI / 2;
  group.add(sidePoster);

  // 南墙（+z）：两张竖版海报灯箱 + 壁灯
  for (const px of [-2.6, 2.6]) {
    const art = moviePosterTexture(px < 0 ? 1 : 0);
    box(group, 1.3, 2.0, 0.16, 0x000000, px, 1.9, b.d / 2 + 0.08, { roughness: 0.55, metalness: 0.2 });
    const poster = box(group, 1.14, 1.82, 0.02, 0x000000, px, 1.9, b.d / 2 + 0.17,
      new THREE.MeshStandardMaterial({
        map: art, roughness: 0.52, emissive: 0xffffff,
        emissiveIntensity: 0.72, emissiveMap: art
      }));
    poster.castShadow = false;
    sphere(group, 0.07, 0xffe8bc, px, 3.02, b.d / 2 + 0.2, 8,
      { emissive: 0xffc06a, emissiveIntensity: 2.1, roughness: 0.4 });
  }
  // 南墙腰线下的暖色灯带
  box(group, b.w - 1.4, 0.09, 0.12, 0xffffff, 0, 3.4, b.d / 2 + 0.14,
    new THREE.MeshStandardMaterial({ color: 0xf7e2c6, emissive: 0xffb877, emissiveIntensity: 1.1, roughness: 0.7 }));

  // 屋顶招牌：朝东一块大牌子（等距视角正好读到），两根立柱落地到屋顶
  const roofEast = signBoard(b.name, {
    width: signWidthFor(b.name, 5.4), height: 1.24, bg: '#2a1f26', fg: '#ffe6c4', accent: '#d9a45c'
  });
  roofEast.position.set(b.w / 2 - 1.1, b.h + 1.42, 1.2);
  roofEast.rotation.y = Math.PI / 2;
  group.add(roofEast);
  for (const pz of [-0.9, 3.3]) {
    box(group, 0.26, 1.5, 0.26, 0x2c2733, b.w / 2 - 1.5, b.h + 0.85, pz, trimMat);
  }
}

function buildGate(group, b) {
  const half = b.w / 2;
  // 石柱 + 柱头
  for (const side of [-1, 1]) {
    box(group, 0.95, b.h, 0.95, 0xffffff, side * half, b.h / 2, 0, surface(stoneSurface(0xb9b2a0)));
    box(group, 1.16, 0.18, 1.16, 0x8d887b, side * half, b.h + 0.09, 0);
    box(group, 1.02, 0.46, 1.02, 0x9d9788, side * half, b.h + 0.4, 0);
    sphere(group, 0.24, 0x8d887b, side * half, b.h + 0.68, 0, 12);
  }
  // 木牌横梁
  box(group, b.w + 1.3, 0.8, 0.42, 0x6a5039, 0, b.h + 0.42, 0, { roughness: 0.92 });
  box(group, b.w + 1.4, 0.1, 0.5, 0x4e3b2a, 0, b.h + 0.86, 0, { roughness: 0.92 });

  const sign = signBoard(b.name, { width: signWidthFor(b.name, 4.2), height: 0.62, bg: '#33502f', fg: '#f2ecd8', accent: '#9fb06a' });
  sign.position.set(0, b.h + 0.42, 0.24);
  group.add(sign);

  // 入口铺装与园路
  box(group, b.w + 2.4, 0.09, 2.4, 0xffffff, 0, 0.045, -1.1, surface(pavementSurface()));
  box(group, 2.6, 0.07, 1.8, 0xe0d6c0, 0, 0.035, 1.3, surface(pavementSurface()));
  box(group, 3.2, 0.07, 9, 0xe0d6c0, 0, 0.035, 6.6, surface(pavementSurface()));
  for (const side of [-1, 1]) {
    // 绿篱
    box(group, 0.55, 0.8, 8.4, 0x4e6f3c, side * 2.05, 0.4, 6.6, { roughness: 1 });
    for (const z of [3.4, 5.2, 7, 8.8, 10.4]) {
      const clump = createFoliageClump(0.52, Math.round(z * 13 + side * 7));
      clump.position.set(side * 2.05, 0.6, z);
      group.add(clump);
    }
    // 园路侧石
    box(group, 0.18, 0.14, 9, 0xcfc3a6, side * 1.72, 0.07, 6.6, surface(stoneSurface(0xcfc3a6)));
  }
}

function createTree(prop) {
  const group = new THREE.Group();
  const trunk = cylinder(group, 0.22, 0.3, 2, 0x8a6a4b, 0, 1, 0, 10);
  trunk.rotation.z = 0.03;
  const blossom = prop.variant === 1;
  const leafColors = blossom ? [0xf4b8c8, 0xf7cdd8, 0xef9fb6] : [0x63a86b, 0x74b878, 0x559763];
  if (blossom) {
    for (const [x, y, z, r] of [[0, 2.8, 0, 1.3], [-0.85, 2.45, 0.2, 0.95], [0.8, 2.5, -0.15, 1], [0.1, 3.5, 0.1, 0.85]]) {
      sphere(group, r, leafColors[Math.floor(Math.random() * leafColors.length)], x, y, z, 12);
    }
  } else {
    sphere(group, 1.45, leafColors[0], 0, 2.9, 0, 12);
    sphere(group, 1.05, leafColors[1], -0.9, 2.45, 0.25, 10);
    sphere(group, 1.15, leafColors[2], 0.85, 2.5, -0.2, 10);
    sphere(group, 0.85, leafColors[1], 0.15, 3.75, 0.1, 10);
  }
  return group;
}

function createLamp() {
  const group = new THREE.Group();
  cylinder(group, 0.09, 0.13, 3.4, 0x566873, 0, 1.7, 0, 10);
  box(group, 0.95, 0.1, 0.1, 0x566873, 0.45, 3.35, 0);
  sphere(group, 0.22, 0xffe6a8, 0.85, 3.2, 0, 10, { emissive: 0xffc85c, emissiveIntensity: 1.6 });
  box(group, 0.5, 0.12, 0.5, 0x566873, 0, 0.06, 0);
  return group;
}

function createBench() {
  const group = new THREE.Group();
  box(group, 2.1, 0.14, 0.65, 0xb07c50, 0, 0.55, 0);
  box(group, 2.1, 0.65, 0.12, 0xb07c50, 0, 0.95, -0.28);
  for (const x of [-0.85, 0.85]) {
    box(group, 0.12, 0.55, 0.5, 0x6b4b36, x, 0.28, 0);
  }
  return group;
}

function createCar(prop) {
  const group = new THREE.Group();
  const color = prop.color || 0x5b8fd6;
  box(group, 3.5, 0.75, 1.7, color, 0, 0.72, 0, { roughness: 0.34, metalness: 0.25, envMapIntensity: 1.5 });
  // 车厢：深色玻璃 + 车身同色车顶，比纯色方块更像车
  box(group, 1.82, 0.5, 1.44, 0x141c22, -0.12, 1.33, 0, { roughness: 0.12, metalness: 0.55, envMapIntensity: 2.0 });
  box(group, 1.5, 0.14, 1.46, color, -0.18, 1.6, 0, { roughness: 0.3, metalness: 0.28, envMapIntensity: 1.6 });
  box(group, 0.06, 0.44, 1.4, 0x1b242a, 0.78, 1.33, 0, { roughness: 0.1, metalness: 0.6, envMapIntensity: 2.0 });
  box(group, 0.12, 0.12, 1.75, 0xfff4c9, 1.78, 0.78, 0, { emissive: 0xffd166, emissiveIntensity: 0.8 });
  box(group, 0.12, 0.12, 1.75, 0xd95b5b, -1.78, 0.78, 0, { emissive: 0xa32d2d, emissiveIntensity: 0.6 });
  for (const x of [-1.1, 1.1]) {
    for (const z of [-0.85, 0.85]) {
      const wheel = cylinder(group, 0.35, 0.35, 0.2, 0x3d464c, x, 0.36, z, 14);
      wheel.rotation.x = Math.PI / 2;
    }
  }
  return group;
}

function createBike() {
  const group = new THREE.Group();
  for (const x of [-0.65, 0.65]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.055, 8, 20), mat(0x3d464c));
    wheel.position.set(x, 0.38, 0);
    wheel.castShadow = true;
    group.add(wheel);
  }
  box(group, 1.1, 0.09, 0.09, 0xd95b5b, 0, 0.62, 0);
  box(group, 0.65, 0.09, 0.09, 0xd95b5b, 0.3, 0.92, 0).rotation.z = -0.6;
  box(group, 0.6, 0.09, 0.09, 0xd95b5b, -0.3, 0.92, 0).rotation.z = 0.6;
  box(group, 0.5, 0.08, 0.4, 0x3d464c, 0, 1.02, 0);
  return group;
}

function createPlanter() {
  const group = new THREE.Group();
  box(group, 1.5, 0.5, 0.65, 0xb07c50, 0, 0.25, 0);
  box(group, 1.36, 0.08, 0.52, 0x6b4f38, 0, 0.52, 0);
  const colors = [0xb8574f, 0xcf9f4f, 0xc48fa2, 0xa892b5, 0xdcd5c4];
  for (let i = 0; i < 7; i++) addFlower(group, -0.58 + i * 0.19, (i % 2) * 0.2 - 0.1, colors[i % colors.length], 0.72);
  return group;
}

function createBush() {
  const group = new THREE.Group();
  sphere(group, 0.75, 0x63a86b, 0, 0.65, 0, 10);
  sphere(group, 0.55, 0x74b878, -0.55, 0.5, 0.15, 9);
  sphere(group, 0.6, 0x559763, 0.5, 0.55, -0.1, 9);
  return group;
}

function createFlowerbed() {
  const group = new THREE.Group();
  box(group, 2.4, 0.18, 1.3, 0xd9c9a8, 0, 0.09, 0);
  box(group, 2.2, 0.1, 1.1, 0x6b4f38, 0, 0.2, 0);
  const colors = [0xb8574f, 0xcf9f4f, 0xc48fa2, 0xa892b5, 0xdcd5c4, 0x8aa8b5];
  for (let i = 0; i < 12; i++) {
    const x = -0.9 + (i % 6) * 0.36;
    const z = i < 6 ? -0.28 : 0.28;
    addFlower(group, x, z, colors[i % colors.length], 0.38);
  }
  return group;
}

function createHydrant() {
  const group = new THREE.Group();
  cylinder(group, 0.2, 0.24, 0.7, 0xc94f4f, 0, 0.35, 0, 10);
  cylinder(group, 0.26, 0.26, 0.14, 0xa93d3d, 0, 0.72, 0, 10);
  box(group, 0.5, 0.14, 0.14, 0xa93d3d, 0, 0.5, 0);
  return group;
}

function createBin() {
  const group = new THREE.Group();
  cylinder(group, 0.32, 0.28, 0.8, 0x5d8f7b, 0, 0.4, 0, 12);
  cylinder(group, 0.36, 0.36, 0.1, 0x3f6e5d, 0, 0.84, 0, 12);
  return group;
}

function createSign() {
  const group = new THREE.Group();
  cylinder(group, 0.065, 0.075, 2.1, 0x6f7b82, 0, 1.05, 0, 8);
  const sign = signBoard('街道', { width: 1.32, height: 0.38, bg: '#2f4f63', fg: '#eef4f8', accent: '#cfe0ea' });
  sign.position.set(0, 2.02, 0.06);
  sign.scale.setScalar(0.95);
  group.add(sign);
  return group;
}

// 电线杆：杆身 + 横担 + 变压器 + 绝缘子（电线在 buildStreet 里按杆位生成）
function createPole() {
  const group = new THREE.Group();
  cylinder(group, 0.13, 0.19, 7.6, 0x8b8478, 0, 3.8, 0, 10);
  box(group, 1.9, 0.1, 0.14, 0x6f6a5e, 0, 7.0, 0, { roughness: 0.9 });
  box(group, 1.5, 0.1, 0.12, 0x6f6a5e, 0, 6.4, 0, { roughness: 0.9 });
  for (const x of [-0.82, 0, 0.82]) {
    cylinder(group, 0.055, 0.075, 0.18, 0xd8d2c4, x, 7.14, 0, 8);
  }
  cylinder(group, 0.24, 0.24, 0.7, 0x7d858a, 0.26, 5.6, 0, 10);
  box(group, 0.54, 0.1, 0.54, 0x5f676b, 0.26, 5.98, 0, { roughness: 0.7, metalness: 0.3 });
  return group;
}

function createFence(prop) {
  const group = new THREE.Group();
  const length = prop.length || 3;
  for (let x = -length / 2; x <= length / 2 + 0.01; x += 1) {
    box(group, 0.14, 1.1, 0.14, 0xd8c4a0, x, 0.55, 0);
    sphere(group, 0.11, 0xf7f1e6, x, 1.15, 0, 8);
  }
  box(group, length + 0.2, 0.12, 0.12, 0xd8c4a0, 0, 0.85, 0);
  box(group, length + 0.2, 0.12, 0.12, 0xd8c4a0, 0, 0.42, 0);
  return group;
}

function createRock() {
  const group = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.7, 0), mat(0x9b9a88, { roughness: 1 }));
  rock.position.y = 0.5;
  rock.scale.set(1.25, 0.8, 1);
  rock.castShadow = true;
  rock.receiveShadow = true;
  group.add(rock);
  const small = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), mat(0x8a8979, { roughness: 1 }));
  small.position.set(0.72, 0.22, 0.3);
  small.castShadow = true;
  group.add(small);
  return group;
}

function createSunflower() {
  const group = new THREE.Group();
  cylinder(group, 0.035, 0.05, 1.35, 0x4f8c4a, 0, 0.68, 0, 6);
  const head = sphere(group, 0.26, 0xf2c14e, 0, 1.38, 0.03, 12);
  head.scale.set(1, 1, 0.38);
  const center = sphere(group, 0.14, 0x6b4b36, 0, 1.38, 0.12, 10);
  center.scale.set(1, 1, 0.4);
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    const petal = box(group, 0.13, 0.3, 0.05, 0xf2c14e, Math.cos(angle) * 0.32, 1.38 + Math.sin(angle) * 0.32, 0.02);
    petal.rotation.z = angle - Math.PI / 2;
  }
  for (const side of [-1, 1]) {
    const leaf = box(group, 0.42, 0.06, 0.2, 0x63a86b, side * 0.22, 0.78, 0);
    leaf.rotation.z = side * 0.5;
  }
  return group;
}

function createGrass() {
  const group = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.5 + (i % 3) * 0.12, 4), mat(0x6fa85f));
    blade.position.set((i % 3) * 0.18 - 0.18, 0.28, Math.floor(i / 3) * 0.16 - 0.08);
    blade.rotation.z = (i % 2 ? 1 : -1) * 0.18;
    blade.castShadow = true;
    group.add(blade);
  }
  return group;
}

const MODEL_TYPE = {
  lamp: 'lamp', bench: 'bench', flowerbed: 'flowerbed',
  sign: 'signpost', rock: 'rock', sunflower: 'sunflower', grass: 'grass'
};

function propVisual(prop) {
  const group = new THREE.Group();
  let fallback;
  switch (prop.type) {
    case 'tree': fallback = createFoliageTree({ variant: prop.variant, seed: prop.id.length * 31 + prop.id.charCodeAt(prop.id.length - 1) + Math.round(prop.x) * 7 }); break;
    case 'lamp': fallback = createLamp(); break;
    case 'bench': fallback = createBench(); break;
    case 'car': fallback = createCar(prop); break;
    case 'bike': fallback = createBike(); break;
    case 'planter': fallback = createPlanter(); break;
    case 'bush': fallback = createFoliageBush({ seed: prop.id.length * 17 + Math.round(prop.z) * 13 }); break;
    case 'flowerbed': fallback = createFlowerbed(); break;
    case 'hydrant': fallback = createHydrant(); break;
    case 'bin': fallback = createBin(); break;
    case 'sign': fallback = createSign(); break;
    case 'fence': fallback = createFence(prop); break;
    case 'rock': fallback = createRock(); break;
    case 'sunflower': fallback = createSunflower(); break;
    case 'grass': fallback = createGrass(); break;
    case 'pole': fallback = createPole(); break;
    default: fallback = createBush(); break;
  }
  const modelType = MODEL_TYPE[prop.type];
  if (modelType) {
    // GLB 是异步到达的，先把它要替换的程序化模型单独装一层。
    // 接触阴影挂在外层 group 上，绝不能被异步替换一起删掉。
    const placeholder = new THREE.Group();
    placeholder.add(fallback);
    group.add(placeholder);
    // 等模型真正换上再合并：否则合出来的几何马上会被丢掉，白费一次优化。
    group.userData.pendingModel = true;
    loadModel(modelType).then((template) => {
      if (!template || !group.parent) return;
      group.remove(placeholder);
      disposeTree(placeholder);
      const instance = template.clone(true);
      group.add(instance);
      group.userData.pendingModel = false;
      tagPlaceable(group, prop.id);
    });
  } else {
    group.add(fallback);
  }
  return group;
}

function propSize(prop) {
  switch (prop.type) {
    case 'tree': return { x: 2.6, z: 2.6 };
    case 'lamp': return { x: 1, z: 0.6 };
    case 'bench': return { x: 2.2, z: 0.8 };
    case 'car': return { x: 3.7, z: 1.9 };
    case 'bike': return { x: 1.5, z: 0.6 };
    case 'planter': return { x: 1.6, z: 0.8 };
    case 'bush': return { x: 1.6, z: 1.2 };
    case 'flowerbed': return { x: 2.5, z: 1.4 };
    case 'hydrant': return { x: 0.6, z: 0.6 };
    case 'bin': return { x: 0.7, z: 0.7 };
    case 'sign': return { x: 1.6, z: 0.5 };
    case 'rock': return { x: 1.5, z: 1.3 };
    case 'sunflower': return { x: 0.6, z: 0.6 };
    case 'grass': return { x: 1.1, z: 1.1 };
    case 'pole': return { x: 0.7, z: 0.7 };
    case 'fence': return { x: prop.length || 3, z: 0.4 };
    default: return { x: 1, z: 1 };
  }
}

function colliderFromProp(prop) {
  const size = propSize(prop);
  const angle = prop.rot || 0;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const scale = prop.scale || 1;
  const halfX = (size.x * scale * cos + size.z * scale * sin) / 2;
  const halfZ = (size.x * scale * sin + size.z * scale * cos) / 2;
  return {
    id: prop.id,
    minX: prop.x - halfX, maxX: prop.x + halfX,
    minZ: prop.z - halfZ, maxZ: prop.z + halfZ,
    halfX, halfZ,
    solid: true
  };
}

// 南北向支路：从主街中段向南岔出去，和东西向的主街组成一个 T 形路口。
// 支路两侧的房子一律朝东（doorSide + rot），因为等距镜头只看得到 +X 和 +Z 两个面，
// 只有朝东的门脸才不会被挡在背面。
const LANE = { x: -14, half: 3.5, walk: 2.4, from: 3.7, to: 46 };
const LANE_L = LANE.x - LANE.half;      // 路面西沿
const LANE_R = LANE.x + LANE.half;      // 路面东沿
const LANE_WL = LANE_L - LANE.walk;     // 西人行道外沿
const LANE_WR = LANE_R + LANE.walk;     // 东人行道外沿

// 一条东西向长条被支路打断后的两段：[中心 x, 长度]
function spansX(gapL, gapR) {
  return [[(-100 + gapL) / 2, gapL + 100], [(gapR + 100) / 2, 100 - gapR]];
}

// 南北向支路：路面、人行道、路口斑马线，一条能走车的完整岔路
function crossLane(group) {
  const len = LANE.to - LANE.from;
  const cz = (LANE.from + LANE.to) / 2;
  box(group, LANE.half * 2, 0.06, len, 0xffffff, LANE.x, 0.03, cz,
    cloudShadows.apply(mat(0xffffff, surface(asphaltSurface()))));

  // 中心虚线
  for (let z = LANE.from + 1.6; z <= LANE.to - 1.2; z += 3.4) {
    box(group, 0.14, 0.012, 1.8, 0xd6d3c4, LANE.x, 0.066, z, { roughness: 0.88, transparent: true, opacity: 0.88 });
  }

  const walkStart = 6.35;          // 主街南侧人行道的南沿，支路从这里开始铺自己的侧石
  const walkLen = LANE.to - walkStart;
  const walkCZ = (walkStart + LANE.to) / 2;

  // 两侧路缘 + 人行道
  for (const x of [LANE_L, LANE_R]) {
    box(group, 0.34, 0.2, walkLen, 0xffffff, x, 0.1, walkCZ, surface(stoneSurface(0xb2ac9d)));
  }
  for (const x of [(LANE_WL + LANE_L) / 2, (LANE_R + LANE_WR) / 2]) {
    box(group, LANE.walk, 0.12, walkLen, 0xffffff, x, 0.06, walkCZ,
      cloudShadows.apply(mat(0xffffff, surface(pavementSurface()))));
  }
  // 铺砖横向分缝
  for (let z = walkStart + 1.2; z <= LANE.to; z += 3.2) {
    for (const x of [(LANE_WL + LANE_L) / 2, (LANE_R + LANE_WR) / 2]) {
      box(group, LANE.walk - 0.12, 0.01, 0.035, 0x9c968a, x, 0.122, z, { roughness: 0.9 });
    }
  }

  // 路口斑马线：把人从西边人行道接到东边广场
  for (let x = LANE_L + 0.62; x <= LANE_R - 0.5; x += 0.8) {
    box(group, 0.56, 0.012, 2.4, 0xdad7c8, x, 0.067, 7.6,
      { roughness: 0.86, transparent: true, opacity: 0.86 });
  }
  // 支路南向车道的停止线
  box(group, LANE.half - 0.4, 0.012, 0.28, 0xdad7c8, LANE.x + LANE.half / 2, 0.067, 5.6,
    { roughness: 0.86, transparent: true, opacity: 0.84 });

  // 南端尽头：一个回转场，让路"走完"而不是被一刀切断
  const turn = new THREE.Mesh(
    new THREE.CircleGeometry(6.2, 32),
    cloudShadows.apply(mat(0xffffff, surface(asphaltSurface())))
  );
  turn.rotation.x = -Math.PI / 2;
  turn.position.set(LANE.x, 0.031, LANE.to - 2.4);
  turn.receiveShadow = true;
  group.add(turn);
  const turnRim = new THREE.Mesh(
    new THREE.RingGeometry(6.1, 6.5, 40),
    surface(stoneSurface(0xb2ac9d))
  );
  turnRim.rotation.x = -Math.PI / 2;
  turnRim.position.set(LANE.x, 0.032, LANE.to - 2.4);
  group.add(turnRim);

  // 井盖
  for (const z of [12.5, 26, 39]) {
    const cover = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.016, 24),
      mat(0x2b333c, { roughness: 0.55, metalness: 0.45 })
    );
    cover.position.set(LANE.x - 1.1, 0.07, z);
    cover.receiveShadow = true;
    group.add(cover);
  }
}

function streetGround(group, layout) {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(230, 230),
    cloudShadows.apply(mat(0xffffff, surface(grassSurface(), { roughness: 0.98 })))
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // 大尺度斑驳，打破草地平铺的重复感
  const macro = new THREE.Mesh(
    new THREE.PlaneGeometry(230, 230),
    new THREE.MeshBasicMaterial({ map: groundMacroTexture(), transparent: true, opacity: 0.42, depthWrite: false })
  );
  macro.rotation.x = -Math.PI / 2;
  macro.position.y = 0.006;
  group.add(macro);

  // 草地上的大尺度明暗，避免整片绿色太均匀
  for (let i = 0; i < 12; i++) {
    const x = -46 + (i * 9.7) % 92;
    const z = -30 + (i * 11.3) % 60;
    const r = 3.5 + (i % 4) * 1.6;
    const shade = new THREE.Mesh(
      new THREE.CircleGeometry(r, 18),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.09, depthWrite: false, toneMapped: false })
    );
    shade.rotation.x = -Math.PI / 2;
    shade.position.set(x, 0.012, z);
    shade.renderOrder = 1;
    group.add(shade);
  }

  // 柏油马路
  box(group, 200, 0.06, 7.4, 0xffffff, 0, 0.03, 0, cloudShadows.apply(mat(0xffffff, surface(asphaltSurface()))));
  // 路缘石（带外露高度，人和车才会“压”在路面上）
  box(group, 200, 0.2, 0.34, 0xffffff, 0, 0.1, -3.85, surface(stoneSurface(0xb2ac9d)));
  for (const [cx, len] of spansX(LANE_L, LANE_R)) {
    box(group, len, 0.2, 0.34, 0xffffff, cx, 0.1, 3.85, surface(stoneSurface(0xb2ac9d)));
  }
  // 人行道
  box(group, 200, 0.12, 2.4, 0xffffff, 0, 0.06, -5.15, cloudShadows.apply(mat(0xffffff, surface(pavementSurface()))));
  for (const [cx, len] of spansX(LANE_WL, LANE_WR)) {
    box(group, len, 0.12, 2.4, 0xffffff, cx, 0.06, 5.15, cloudShadows.apply(mat(0xffffff, surface(pavementSurface()))));
  }

  // 南侧滨街广场：一整条浅色石铺地，把街道和公园接到一起。
  // 街道只有北侧一排房子（等距镜头只看得见朝南的门脸），
  // 对面留成开阔的广场 + 公园，视线才不会被"后脑勺"堵死。
  for (const [cx, len] of spansX(LANE_WL, LANE_WR)) {
    box(group, len, 0.1, 4.4, 0xffffff, cx, 0.05, 8.6, cloudShadows.apply(mat(0xffffff, surface(pavementSurface()))));
  }
  for (const z of [6.4, 10.8]) {
    for (const [cx, len] of spansX(LANE_WL, LANE_WR)) {
      box(group, len, 0.07, 0.36, 0xffffff, cx, 0.115, z, surface(stoneSurface(0xb2ac9d)));
    }
  }
  for (let x = -96; x <= 96; x += 3) {
    if (x > LANE_WL - 1.2 && x < LANE_WR + 1.2) continue;
    box(group, 0.03, 0.01, 4.2, 0x9c968a, x, 0.105, 8.6, { roughness: 0.9 });
  }
  crossLane(group);

  // 广场和公园之间的几处出入口（铺装缺口后的短引路）
  for (const gx of [-4, 24]) {
    box(group, 3.2, 0.06, 3.4, 0xe0d6c0, gx, 0.035, 12.4, surface(pavementSurface()));
  }

  // 大尺度脏污叠加：油渍、补丁、裂纹，避免路面像一整块塑料板
  const macroMap = streetMacroTexture();
  for (const [w, d, y, z, opacity, cx] of [
    [198, 7.2, 0.0625, 0, 0.62, 0],
    [198, 2.3, 0.1215, -5.15, 0.5, 0],
    [LANE_WL + 100, 2.3, 0.1215, 5.15, 0.5, (-100 + LANE_WL) / 2],
    [100 - LANE_WR, 2.3, 0.1215, 5.15, 0.5, (LANE_WR + 100) / 2]
  ]) {
    const layer = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ map: macroMap, transparent: true, opacity, depthWrite: false })
    );
    layer.rotation.x = -Math.PI / 2;
    layer.position.set(cx, y, z);
    layer.renderOrder = 1;
    group.add(layer);
  }

  // 中心虚线（略旧、偏灰白）
  for (let x = -96; x <= 96; x += 3.4) {
    box(group, 1.8, 0.012, 0.14, 0xd6d3c4, x, 0.066, 0, { roughness: 0.88, transparent: true, opacity: 0.88 });
  }
  // 斑马线
  for (const x of [-24, 34]) {
    for (let z = -3.1; z <= 3.1; z += 0.78) {
      box(group, 0.44, 0.012, 0.56, 0xdad7c8, x, 0.067, z, { roughness: 0.86, transparent: true, opacity: 0.86 });
    }
  }
  // 人行道铺砖分缝与路缘排水口
  for (let x = -96; x <= 96; x += 4) {
    box(group, 0.035, 0.01, 2.3, 0x9c968a, x, 0.122, -5.15, { roughness: 0.9 });
    box(group, 0.035, 0.01, 2.3, 0x9c968a, x, 0.122, 5.15, { roughness: 0.9 });
  }
  for (let x = -92; x <= 92; x += 12) {
    box(group, 0.7, 0.03, 0.26, 0x3f464a, x, 0.07, -3.62, { roughness: 0.6, metalness: 0.4 });
    box(group, 0.7, 0.03, 0.26, 0x3f464a, x + 6, 0.07, 3.62, { roughness: 0.6, metalness: 0.4 });
  }

  // 车轮碾压出的深色轮迹，以及靠路边积的灰
  for (const z of [-2.45, -1.15, 1.15, 2.45]) {
    const track = new THREE.Mesh(
      new THREE.PlaneGeometry(196, 0.44),
      new THREE.MeshBasicMaterial({ color: 0x262c30, transparent: true, opacity: 0.15, depthWrite: false })
    );
    track.rotation.x = -Math.PI / 2;
    track.position.set(0, 0.064, z);
    group.add(track);
  }
  for (const [cx, w, z] of [
    [0, 198, -3.55],
    [(-100 + LANE_L) / 2, LANE_L + 100, 3.55],
    [(LANE_R + 100) / 2, 100 - LANE_R, 3.55]
  ]) {
    const grime = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 0.5),
      new THREE.MeshBasicMaterial({ color: 0x232a2c, transparent: true, opacity: 0.22, depthWrite: false })
    );
    grime.rotation.x = -Math.PI / 2;
    grime.position.set(cx, 0.065, z);
    group.add(grime);
  }

  // 每栋房子通向马路的小路
  for (const building of layout.street.buildings) {
    const door = getDoorPosition(building);
    if (Math.abs(Math.sin(building.rot || 0)) > 0.7) {
      // 朝东的门脸：引路沿着 X 方向铺到支路西侧的人行道
      const target = LANE_WL;
      const cx = (door.x + target) / 2;
      const length = Math.abs(door.x - target) + 0.4;
      box(group, length, 0.05, 2.4, 0xd9d2c0, cx, 0.04, door.z, { roughness: 0.92 });
      continue;
    }
    const roadSide = building.z < 0 ? -4.1 : 4.1;
    const centerZ = (door.z + roadSide) / 2;
    const length = Math.abs(door.z - roadSide) + 0.4;
    box(group, 2.4, 0.05, length, 0xd9d2c0, door.x, 0.04, centerZ, { roughness: 0.92 });
  }

  // 影院门前的前场：一整块石铺，海报、售票窗口和排队的人都站在这儿
  const cinema = layout.street.buildings.find((building) => building.type === 'cinema');
  if (cinema) {
    const front = cinema.z + cinema.d / 2;
    const lip = -4.1;
    box(group, cinema.w + 3.2, 0.075, Math.abs(lip - front) + 1.4, 0xffffff,
      cinema.x, 0.048, (front + lip) / 2, surface(stoneSurface(0xb9b2a2)));
    // 前场两侧的花岗岩压边
    for (const side of [-1, 1]) {
      box(group, 0.4, 0.1, Math.abs(lip - front) + 1.4, 0xffffff,
        cinema.x + side * (cinema.w / 2 + 1.55), 0.055, (front + lip) / 2, surface(stoneSurface(0xa39c8c)));
    }
  }

  // 井盖与雨水洼
  for (const [x, z] of [[-2.8, 1.4], [2.7, -1.8], [-14, -0.6], [12, 0.8]]) {
    const cover = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.016, 24),
      mat(0x2b333c, { roughness: 0.55, metalness: 0.45 })
    );
    cover.position.set(x, 0.07, z);
    cover.receiveShadow = true;
    group.add(cover);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.27, 0.022, 8, 24),
      mat(0x3a4248, { roughness: 0.7, metalness: 0.4 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.072, z);
    group.add(ring);
  }
  for (const [x, z, w, d] of [[-4.7, 1.6, 1.8, 0.65], [1.6, -2.3, 2, 0.6], [5.3, 1.1, 0.8, 0.35], [-1.8, -1.2, 1, 0.35]]) {
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(1, 28),
      new THREE.MeshPhysicalMaterial({
        color: 0x4b5a63, roughness: 0.04, metalness: 0.85,
        transparent: true, opacity: 0.5, envMapIntensity: 2.6
      })
    );
    puddle.rotation.x = -Math.PI / 2;
    puddle.scale.set(w / 2, d / 2, 1);
    puddle.position.set(x, 0.069, z);
    puddle.receiveShadow = true;
    group.add(puddle);
  }

  // 路缘外的杂草：小尺度细节最能去掉「干净模型感」
  let seed = 2026116;
  const weedRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const insideBuilding = (x, z) => layout.street.buildings.some((building) => (
    Math.abs(x - building.x) < building.w / 2 + 0.25
    && Math.abs(z - building.z) < building.d / 2 + 0.25
  ));
  for (let x = -94; x <= 94; x += 3.1) {
    for (const side of [-1, 1]) {
      if (weedRand() < 0.42) continue;
      const wx = x + (weedRand() - 0.5) * 2.2;
      // 北侧长在墙根，南侧长在广场与草地的交界处
      const wz = side > 0 ? 11.0 + weedRand() * 0.9 : -(6.45 + weedRand() * 0.8);
      if (insideBuilding(wx, wz)) continue;
      // 支路（含两侧人行道）上不长草
      if (wx > LANE_WL - 0.8 && wx < LANE_WR + 0.8 && wz > LANE.from - 1) continue;
      const clump = createFoliageClump(0.18 + weedRand() * 0.16, Math.round(Math.abs(wx * 31 + wz * 57)) || 7);
      clump.position.set(wx, 0, wz);
      clump.rotation.y = weedRand() * Math.PI * 2;
      group.add(clump);
    }
  }
}


/* ---------------- 家具层：街道与屋内共用 ---------------- */

// 家具实例保存在 layout[scope].items 里（street / room），
// 生成时只做「挂进场景 + 注册碰撞 + 登记为可摆放」，位置改动由 movePlaceable 统一处理。
// 把家具本地的座位点换算到世界坐标：家具拖动 / 旋转 / 缩放后座位跟着走
function seatPoints(entry) {
  const def = entry.def;
  if (!def?.seats) return [];
  const rot = entry.visual.rotation.y;
  const scale = entry.data.scale ?? 1;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return def.seats.map((seat, index) => ({
    id: `${entry.data.id}#${index}`,
    itemId: entry.data.id,
    index,
    name: def.name,
    x: entry.data.x + (seat.x * cos + seat.z * sin) * scale,
    z: entry.data.z + (-seat.x * sin + seat.z * cos) * scale,
    y: (seat.y ?? 0.5) * scale,
    rot: rot + (seat.rot ?? 0),
    pose: seat.pose || 'sit',
    // 坐在什么上面，决定坐下后镜头往哪儿走：工作台 / 影院座椅
    view: seat.view || def.view || null,
    category: def.category || null
  }));
}

function createFurnitureLayer({ layout, scope, group, colliders, placeables }) {
  // 街道存 layout.street.items，室内按房间存 layout.rooms[scope].items
  let bucket;
  if (scope === 'street') {
    if (!layout.street) layout.street = {};
    bucket = layout.street;
  } else {
    if (!layout.rooms) layout.rooms = {};
    if (!layout.rooms[scope]) layout.rooms[scope] = {};
    bucket = layout.rooms[scope];
  }
  if (!Array.isArray(bucket.items)) bucket.items = [];
  const items = bucket.items;

  function syncCollider(entry) {
    if (!entry.collider) return;
    const { x, z } = entry.data;
    const scale = entry.data.scale ?? 1;
    // 旋转后 AABB 会变：长桌横着和竖着占的地方不一样
    const angle = entry.data.rot || 0;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const w = entry.def.size[0] * scale;
    const d = entry.def.size[1] * scale;
    entry.halfX = (w * cos + d * sin) / 2;
    entry.halfZ = (w * sin + d * cos) / 2;
    entry.collider.minX = x - entry.halfX;
    entry.collider.maxX = x + entry.halfX;
    entry.collider.minZ = z - entry.halfZ;
    entry.collider.maxZ = z + entry.halfZ;
    entry.collider.halfX = entry.halfX;
    entry.collider.halfZ = entry.halfZ;
  }

  function mount(item) {
    const built = buildFurniture(item.type, item);
    if (!built) return null;
    const { group: visual, def } = built;
    const scale = item.scale ?? 1;
    visual.position.set(item.x, item.y ?? 0, item.z);
    visual.rotation.y = item.rot ?? 0;
    visual.scale.setScalar(scale);
    group.add(visual);
    tagPlaceable(visual, item.id);
    const entry = {
      kind: 'furniture', data: item, visual, def, scale,
      halfX: def.size[0] / 2 * scale, halfZ: def.size[1] / 2 * scale, collider: null
    };
    if (def.solid) {
      entry.collider = { id: item.id, minX: 0, maxX: 0, minZ: 0, maxZ: 0, halfX: entry.halfX, halfZ: entry.halfZ, solid: (item.y ?? 0) <= 0.35 };
      colliders.push(entry.collider);
      syncCollider(entry);
    }
    placeables.set(item.id, entry);
    // 一件家具常常是几十块 box：把手、抽屉、按键各占一块。
    // 合掉之后它仍然是一个 Group——拖动、旋转、缩放、选中都不用改。
    mergeVisualMesh(visual);
    return entry;
  }

  for (const item of items) mount(item);

  function nextId() {
    let index = items.length + 1;
    while (items.some((item) => item.id === `f-${index}`)) index += 1;
    return `f-${index}`;
  }

  return {
    items,
    mount,
    add(type, x, z) {
      const def = furnitureDef(type);
      if (!def) return null;
      const item = { id: nextId(), type, x, z, rot: 0, scale: 1 };
      items.push(item);
      const entry = mount(item);
      return entry ? { id: item.id, name: def.name, entry } : null;
    },
    remove(id) {
      const entry = placeables.get(id);
      if (!entry || entry.kind !== 'furniture') return false;
      group.remove(entry.visual);
      const colliderIndex = colliders.indexOf(entry.collider);
      if (colliderIndex >= 0) colliders.splice(colliderIndex, 1);
      placeables.delete(id);
      const index = items.indexOf(entry.data);
      if (index >= 0) items.splice(index, 1);
      return true;
    },
    duplicate(id) {
      const entry = placeables.get(id);
      if (!entry || entry.kind !== 'furniture') return null;
      const source = entry.data;
      const item = {
        id: nextId(), type: source.type,
        x: Math.round((source.x + 0.8) * 10) / 10,
        z: Math.round((source.z + 0.8) * 10) / 10,
        rot: source.rot ?? 0, scale: source.scale ?? 1
      };
      items.push(item);
      const created = mount(item);
      return created ? { id: item.id, name: entry.def.name } : null;
    },
    rescale(id, factor) {
      const entry = placeables.get(id);
      if (!entry || entry.kind !== 'furniture') return null;
      const scale = Math.min(2.2, Math.max(0.5, (entry.data.scale ?? 1) * factor));
      entry.data.scale = Math.round(scale * 100) / 100;
      entry.visual.scale.setScalar(entry.data.scale);
      syncCollider(entry);
      return entry.data.scale;
    },
    rotate(id, delta) {
      const entry = placeables.get(id);
      if (!entry || entry.kind !== 'furniture') return null;
      const next = (entry.visual.rotation.y + delta) % (Math.PI * 2);
      entry.visual.rotation.y = next;
      entry.data.rot = next;
      syncCollider(entry);
      return next;
    },
    seats() {
      const out = [];
      for (const entry of placeables.values()) {
        if (entry.kind === 'furniture') out.push(...seatPoints(entry));
      }
      return out;
    }
  };
}

function tagPlaceable(group, id) {
  group.traverse((object) => {
    if (object.isMesh) object.userData.placeableId = id;
  });
}

export function buildStreet(layout) {
  const group = new THREE.Group();
  const colliders = [];
  const portals = [];
  const placeables = new Map();

  // 路面 / 人行道 / 砖缝 / 斑马线 / 杂草都放进独立的组，合并后仍是静态场景，
  // 不会和下面可拖动的道具混在一起
  const groundGroup = new THREE.Group();
  groundGroup.name = 'street-ground';
  group.add(groundGroup);
  streetGround(groundGroup, layout);
  // 小镇小品（凉架、候车亭、邮筒、报刊亭、咖啡座、串灯）同样进可摆放系统，
  // 拖动时位置写回 layout.street.decor，下次进场景还在原地。
  const townDecor = buildTownDetails(group, colliders);
  const savedDecor = new Map((layout.street.decor || []).map((item) => [item.id, item]));
  for (const item of townDecor) {
    const saved = savedDecor.get(item.id);
    if (saved) {
      item.x = saved.x;
      item.z = saved.z;
      item.visual.position.set(item.x, 0, item.z);
      if (item.collider) {
        item.collider.minX = item.x - item.collider.halfX;
        item.collider.maxX = item.x + item.collider.halfX;
        item.collider.minZ = item.z - item.collider.halfZ;
        item.collider.maxZ = item.z + item.collider.halfZ;
      }
    }
    // 只有落地的小品才加接触阴影；串灯这种悬空/无占地的跳过，否则地上会多一块黑斑
    if (item.shadow !== false && item.halfX > 0 && item.halfZ > 0) {
      contactShadow(item.visual, item.halfX * 2.1, item.halfZ * 2.1, 0.32, 0.024);
    }
    tagPlaceable(item.visual, item.id);
    placeables.set(item.id, { kind: 'decor', data: item, visual: item.visual });
  }

  const furnitureLayer = createFurnitureLayer({ layout, scope: 'street', group, colliders, placeables });

  // 街道上的座位：约会长椅、秋千、咖啡座这类 deco 自带的座位点 + 玩家自己摆的家具
  function allSeats() {
    const out = [];
    for (const entry of placeables.values()) {
      if (entry.kind !== 'decor' || !Array.isArray(entry.data.seats)) continue;
      const rot = entry.visual.rotation.y;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      entry.data.seats.forEach((seat, index) => out.push({
        id: `${entry.data.id}#${index}`, itemId: entry.data.id, index,
        name: entry.data.name,
        x: entry.data.x + seat.x * cos + seat.z * sin,
        z: entry.data.z - seat.x * sin + seat.z * cos,
        y: seat.y ?? 0.5,
        rot: rot + (seat.rot ?? 0),
        pose: seat.pose || 'sit'
      }));
    }
    return out.concat(furnitureLayer.seats());
  }

  for (const building of layout.street.buildings) {
    const visual = new THREE.Group();
    visual.position.set(building.x, 0, building.z);
    // 整栋绕 Y 轴旋转：支路上的房子靠这个把门脸转到朝东
    if (building.rot) visual.rotation.y = building.rot;
    if (building.type === 'house') buildHouse(visual, building);
    else if (building.type === 'shop') buildShop(visual, building);
    else if (building.type === 'mall') buildMall(visual, building);
    else if (building.type === 'cinema') buildCinema(visual, building);
    else buildGate(visual, building);
    contactShadow(visual, building.w * 1.3, building.d * 1.3, 0.6);
    group.add(visual);
    tagPlaceable(visual, building.id);
    placeables.set(building.id, { kind: 'building', data: building, visual });

    if (building.solid !== false) {
      // 转了 90° 的房子长宽互换，碰撞体不能还用原来的 w/d
      const quarter = Math.abs(Math.sin(building.rot || 0)) > 0.7;
      const halfX = (quarter ? building.d : building.w) / 2;
      const halfZ = (quarter ? building.w : building.d) / 2;
      colliders.push({
        id: building.id,
        minX: building.x - halfX, maxX: building.x + halfX,
        minZ: building.z - halfZ, maxZ: building.z + halfZ,
        halfX, halfZ, solid: true
      });
    }

    // target 显式为 null 的建筑只作街景，门不生成传送
    if (building.target === null) continue;
    const door = getDoorPosition(building);
    const visualPortal = portalMesh();
    visualPortal.position.set(door.x, 0, door.z);
    group.add(visualPortal);
    portals.push({
      id: `door-${building.id}`, x: door.x, z: door.z,
      target: building.target || 'room', buildingId: building.id,
      label: building.name, mesh: visualPortal
    });
  }

  // 电线：按电线杆实际位置生成下垂的曲线，杆子被拖动时一起重建
  const wireGroup = new THREE.Group();
  group.add(wireGroup);
  function rebuildWires() {
    for (const child of [...wireGroup.children]) {
      wireGroup.remove(child);
      child.geometry?.dispose();
    }
    const poles = (layout.street.props || [])
      .filter((prop) => prop.type === 'pole')
      .sort((a, b) => a.x - b.x);
    for (let i = 0; i < poles.length - 1; i++) {
      const a = poles[i];
      const b = poles[i + 1];
      for (const offset of [-0.82, 0, 0.82]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(a.x + offset, 7.14, a.z),
          new THREE.Vector3((a.x + b.x) / 2 + offset, 6.45, (a.z + b.z) / 2),
          new THREE.Vector3(b.x + offset, 7.14, b.z)
        ]);
        const wire = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 14, 0.022, 4, false),
          mat(0x2a2b2c, { roughness: 0.85 })
        );
        wireGroup.add(wire);
      }
    }
  }
  rebuildWires();

  for (const prop of layout.street.props || []) {
    const visual = propVisual(prop);
    visual.position.set(prop.x, 0, prop.z);
    const autoSpin = prop.type === 'tree'
      ? ((prop.id.charCodeAt(prop.id.length - 1) % 12) / 12) * Math.PI * 2
      : 0;
    visual.rotation.y = prop.rot ?? autoSpin;
    if (prop.scale) visual.scale.setScalar(prop.scale);
    const footprint = propSize(prop);
    contactShadow(visual, footprint.x * 1.6, footprint.z * 1.6, prop.type === 'tree' ? 0.5 : 0.4, 0.021 / (prop.scale || 1));
    group.add(visual);
    tagPlaceable(visual, prop.id);
    placeables.set(prop.id, { kind: 'prop', data: prop, visual });
    colliders.push(colliderFromProp(prop));
  }

  // 每个建筑/道具内部按材质合并碎几何：拖动照常，渲染与阴影批次砍掉一大半。
  // 合并按材质分桶，所以先把参数相同的材质收敛成一份——否则一栋楼几十块几何
  // 各自一份材质，一个桶只有一块，合并等于没做。
  dedupeMaterials(group);
  mergeStreetStatics(placeables);
  mergeVisualMesh(groundGroup);

  function movePlaceable(id, x, z, y) {
    const entry = placeables.get(id);
    if (!entry) return;
    if (typeof y === 'number') entry.data.y = Math.max(0, y);
    const baseY = entry.data.y ?? 0;
    entry.data.x = x;
    entry.data.z = z;
    entry.visual.position.set(x, baseY, z);
    const collider = colliders.find((item) => item.id === id);
    if (collider) {
      // 摆在桌面/柜面上的东西不参与行走碰撞
      collider.solid = baseY <= 0.35;
      if (collider.solid) {
        collider.minX = x - collider.halfX;
        collider.maxX = x + collider.halfX;
        collider.minZ = z - collider.halfZ;
        collider.maxZ = z + collider.halfZ;
      }
    }
    if (entry.kind === 'building') {
      const portal = portals.find((item) => item.buildingId === id);
      if (portal) {
        const door = getDoorPosition(entry.data);
        portal.x = door.x;
        portal.z = door.z;
        portal.mesh.position.set(door.x, 0, door.z);
      }
    }
    if (entry.kind === 'prop' && entry.data.type === 'pole') rebuildWires();
    if (entry.kind === 'decor') {
      if (!Array.isArray(layout.street.decor)) layout.street.decor = [];
      const saved = layout.street.decor.find((item) => item.id === id);
      if (saved) {
        saved.x = x;
        saved.z = z;
      } else {
        layout.street.decor.push({ id, x, z });
      }
    }
  }

  // 旋转：小品和摆件可以转，建筑不转（门、传送点、AABB 碰撞体都依赖朝向）
  function rotatePlaceable(id, delta) {
    const entry = placeables.get(id);
    if (!entry || entry.kind === 'building') return null;
    if (entry.kind === 'furniture') return furnitureLayer.rotate(id, delta);
    const next = (entry.visual.rotation.y + delta) % (Math.PI * 2);
    entry.visual.rotation.y = next;
    if (entry.kind === 'prop') {
      entry.data.rot = next;
      // 车、长椅这类带碰撞的小品转 90° 后占地方向也跟着变
      const collider = colliders.find((item) => item.id === id);
      if (collider) Object.assign(collider, colliderFromProp(entry.data));
    }
    return next;
  }

  function findPlaceable(id) {
    const entry = placeables.get(id);
    if (!entry) return null;
    const name = entry.kind === 'furniture' ? entry.def.name : entry.data.name;
    return {
      name, x: entry.data.x, z: entry.data.z, kind: entry.kind,
      rot: entry.visual.rotation.y, scale: entry.data.scale ?? 1
    };
  }

  return {
    group,
    colliders,
    portals,
    placeables,
    bounds: { minX: -68, maxX: 68, minZ: -42, maxZ: 47 },
    movePlaceable,
    rotatePlaceable,
    addFurniture: (type, x, z) => furnitureLayer.add(type, x, z),
    removePlaceable: (id) => furnitureLayer.remove(id),
    duplicatePlaceable: (id) => furnitureLayer.duplicate(id),
    scalePlaceable: (id, factor) => furnitureLayer.rescale(id, factor),
    findPlaceable,
    seats: allSeats,
    update: (dt, time) => {
      pulsePortals(portals, dt, time);
      cloudShadows.update(time);
    }
  };
}

// 屋子按建筑类型换一套配色：进超市和进自己家不该是同一间房
const ROOM_PALETTES = {
  // 一层客厅：暖米色墙 + 木地板
  house: { paper: 0xf5e9d6, floorTint: 0xffffff, trim: 0xf6efe0, warm: 0xffb877, base: 0xd9c9a8 },
  // 二层卧室：更冷、更干净的浅灰米色
  bedroom: { paper: 0xeae2d6, floorTint: 0xfaf5ea, trim: 0xf4ecdf, warm: 0xffc392, base: 0xd5c5a6 },
  shop: { paper: 0xe9e6db, floorTint: 0xc7a882, trim: 0xf1ede2, warm: 0xffc78f, base: 0xcbb894 },
  mall: { paper: 0xeef1f3, floorTint: 0xdcdcda, trim: 0xf7f8f9, warm: 0xffd9b0, base: 0xc9cccd },
  park: { paper: 0xdfebd8, floorTint: 0xf0e6cf, trim: 0xeff5ea, warm: 0xffdca8, base: 0xd5cdb0 },
  // 影厅：深紫灰墙 + 暗红地毯
  cinema: { paper: 0x3b3040, floorTint: 0xffffff, trim: 0x2b2330, warm: 0xffb877, base: 0x241d28 }
};

// 房间分档：住宅 → 超市 → 商场 → 影院逐级放大。
// 影厅层高单独拉到 7.2 米，不然 10.5 米的巨幕放不进去。
const ROOM_SIZES = {
  house: { w: 24, d: 18, h: 3.8, windows: true },
  bedroom: { w: 19, d: 15, h: 3.6, windows: true },
  shop: { w: 30, d: 22, h: 4.2, windows: true },
  mall: { w: 34, d: 25, h: 4.8, windows: true },
  park: { w: 26, d: 20, h: 3.8, windows: true },
  cinema: { w: 26, d: 20, h: 7.2, windows: false }
};

// 面积放大后贴图不能跟着拉伸：复制一份贴图按比例改 repeat。
// 复制出来的贴图要缓存：房间每次进门都重建，不缓存就会把同一张图反复传上显卡，
// 而且这些副本没人释放（材质 dispose 不等于贴图 dispose），进出几次就积一层。
const scaledTextureCache = new Map();

function scaledTexture(texture, ax, ay) {
  const key = `${texture.uuid}|${ax}|${ay}`;
  const hit = scaledTextureCache.get(key);
  if (hit) return hit;
  const copy = texture.clone();
  copy.wrapS = THREE.RepeatWrapping;
  copy.wrapT = THREE.RepeatWrapping;
  copy.repeat.set(texture.repeat.x * ax, texture.repeat.y * ay);
  copy.needsUpdate = true;
  // 标记成共享：disposeObject 会跳过它，缓存里那份留着下次直接用
  copy.userData.shared = true;
  scaledTextureCache.set(key, copy);
  return copy;
}

// 面积放大后贴图不能跟着拉伸：复制一份贴图按比例改 repeat
function scaledSurface(set, sx, sy) {
  const out = { ...set };
  if (set.map) out.map = scaledTexture(set.map, sx, sy);
  if (set.normalMap) out.normalMap = scaledTexture(set.normalMap, sx, sy);
  return out;
}

/* ---------------- 楼梯（两层住宅用） ----------------
   1 层是往上走的实木楼梯，2 层是楼板上开洞 + 栏杆 + 洞口里看得见的台阶。
   两级楼梯口都放传送圈：走到台阶前就换层，不用真的走上去。 */

function buildStaircase(group, colliders, portals, { hw, hd, roomH, up, palette, label }) {
  const steps = up ? 13 : 5;
  const rise = roomH / 13;
  const tread = 0.3;
  const run = 13 * tread;
  const topX = hw - 1.2;
  const baseX = topX - run;
  const zc = -hd + 1.6;
  const halfW = 1.05;
  const treadMat = surface(woodSurface(), { color: 0xc49c6c });
  const riserMat = mat(0x8a6a4c, { roughness: 0.82 });
  const railMat = mat(0x3f4348, { roughness: 0.45, metalness: 0.4 });

  // 二层：楼板上开了洞，洞口下面是一段看得见的井道
  if (!up) {
    const pit = new THREE.Mesh(
      new THREE.BoxGeometry(run + 0.1, 1.9, halfW * 2 + 0.1),
      new THREE.MeshStandardMaterial({ color: 0x241d28, side: THREE.BackSide, roughness: 0.95 })
    );
    pit.position.set((baseX + topX) / 2, -0.97, zc);
    group.add(pit);
    box(group, run + 0.1, 0.06, halfW * 2 + 0.1, 0x000000, (baseX + topX) / 2, -1.92, zc,
      mat(0x171320, { roughness: 0.98 }));
  }

  // 台阶：一层从 baseX 往 +x 升到二层；二层从 baseX 往 +x 降到下面
  for (let i = 0; i < steps; i++) {
    const x = baseX + i * tread + tread / 2;
    const y = up ? (i + 1) * rise : -(i + 1) * rise;
    box(group, tread + 0.03, 0.08, halfW * 2, 0xffffff, x, y - 0.04, zc, treadMat);
    // 立板：台阶从正面看是实心的
    box(group, 0.05, rise, halfW * 2 - 0.02, 0x000000, x - tread / 2, y - rise / 2, zc, riserMat);
  }

  // 侧梁
  for (const sz of [-1, 1]) {
    const beam = box(group, Math.hypot(run, roomH * 0.94), 0.2, 0.09, 0x000000,
      (baseX + topX) / 2, up ? roomH * 0.47 : -0.5, zc + sz * (halfW + 0.04), riserMat);
    beam.rotation.z = (up ? 1 : -1) * Math.atan2(roomH * 0.94, run);
  }

  const post = (x, z, y0, h = 0.95) => box(group, 0.075, h, 0.075, 0x000000, x, y0 + h / 2, z, railMat);

  if (up) {
    // 楼梯外侧栏杆 + 斜扶手
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      post(baseX + run * t, zc + halfW - 0.05, t * roomH);
    }
    const railLength = Math.hypot(run, roomH);
    const rail = box(group, railLength, 0.09, 0.11, 0xffffff,
      (baseX + topX) / 2, roomH / 2 + 0.94, zc + halfW - 0.05,
      surface(woodSurface(), { color: 0x8a6a4c }));
    rail.rotation.z = Math.atan2(roomH, run);
    // 上层平台：楼梯“到达”的地方，让楼梯看起来有去处
    box(group, 1.7, 0.18, halfW * 2 + 0.1, 0xffffff, topX + 0.78, roomH - 0.09, zc,
      surface(woodSurface(), { color: 0xb08a62 }));
    for (let i = 0; i <= 4; i++) post(topX + 0.04 + i * 0.4, zc + halfW - 0.05, roomH);
    box(group, 1.7, 0.09, 0.11, 0xffffff, topX + 0.82, roomH + 0.9, zc + halfW - 0.05, railMat);
    for (let i = 0; i <= 4; i++) post(topX + 0.04, zc - halfW + 0.05 + i * 0.5, roomH);
    box(group, 0.11, 0.09, halfW * 2, 0xffffff, topX + 0.04, roomH + 0.9, zc, railMat);
  } else {
    // 洞口三面栏杆，靠房间这一头留开给入口
    for (let i = 0; i <= 5; i++) {
      const x = baseX + run * (i / 5);
      post(x, zc + halfW + 0.03, 0);
      post(x, zc - halfW - 0.03, 0);
    }
    box(group, run + 0.16, 0.09, 0.1, 0xffffff, (baseX + topX) / 2, 0.95, zc + halfW + 0.03, railMat);
    box(group, run + 0.16, 0.09, 0.1, 0xffffff, (baseX + topX) / 2, 0.95, zc - halfW - 0.03, railMat);
    // 尽头封口
    for (const sz of [-1, 0, 1]) post(topX + 0.06, zc + sz * (halfW + 0.03), 0);
    box(group, 0.1, 0.09, halfW * 2 + 0.1, 0xffffff, topX + 0.06, 0.95, zc, railMat);
  }

  // 楼梯口的木牌：挂在第一级台阶前面，朝镜头
  const sign = signBoard(label, {
    width: 2.0, height: 0.4, bg: '#f2e6cc', fg: '#4a3b28', accent: '#a8845a',
    frameColor: 0xc7a983, hood: false
  });
  sign.position.set(baseX - 0.55, 2.34, zc + halfW + 0.55);
  sign.rotation.y = -0.22;
  group.add(sign);
  for (const sx of [-0.85, 0.85]) {
    box(group, 0.055, 2.34, 0.055, 0x000000, baseX - 0.55 + sx, 1.17, zc + halfW + 0.55, railMat);
  }
  // 楼梯口的小灯
  sphere(group, 0.09, 0xffe6b8, baseX - 0.55, 2.84, zc + halfW + 0.58, 8,
    { emissive: 0xffc27a, emissiveIntensity: 1.8, roughness: 0.4 });
  const glow = new THREE.PointLight(0xffd2a0, 2.6, 8, 2);
  glow.position.set(baseX + 0.3, 2.1, zc + 0.8);
  group.add(glow);

  // 台阶上半段挡一下，别让人从楼梯中间穿到墙里
  colliders.push({
    id: up ? 'stair-up' : 'stair-down',
    minX: baseX + 0.45, maxX: topX + 1.6,
    minZ: zc - halfW, maxZ: zc + halfW, solid: true
  });

  // 传送口放在第一级台阶前面
  const portalX = baseX - 1.15;
  const visualPortal = portalMesh();
  visualPortal.position.set(portalX, 0.02, zc);
  group.add(visualPortal);
  portals.push({
    id: up ? 'stairs-up' : 'stairs-down',
    x: portalX, z: zc,
    target: up ? 'floor-up' : 'floor-down',
    label, mesh: visualPortal,
    zone: { minX: portalX - 1.1, maxX: portalX + 1.1, minZ: zc - 1.1, maxZ: zc + 1.1 }
  });

  return { hole: up ? null : { minX: baseX, maxX: topX, minZ: zc - halfW, maxZ: zc + halfW }, portalX, zc };
}

/* ---------------- 影厅内部 ---------------- */

function cinemaHall(group, { hw, hd, roomH }) {
  // 舞台：银幕前的抬高地台 + 两侧台阶
  box(group, hw * 1.1, 0.36, 1.9, 0x000000, 0, 0.18, -hd + 1.8, mat(0x1d1822, { roughness: 0.75 }));
  box(group, hw * 1.1, 0.06, 0.3, 0x000000, 0, 0.33, -hd + 2.74, mat(0x2b2330, { roughness: 0.6 }));
  box(group, 2.4, 0.18, 0.5, 0x000000, -hw * 0.34, 0.09, -hd + 2.9, mat(0x241d28, { roughness: 0.8 }));
  box(group, 2.4, 0.18, 0.5, 0x000000, hw * 0.34, 0.09, -hd + 2.9, mat(0x241d28, { roughness: 0.8 }));

  // 侧墙吸音板：竖条交替深浅，影厅的“专业感”主要来自这个
  for (let x = -hw + 1.4; x <= hw - 1.4; x += 1.5) {
    const dark = Math.round((x + hw) / 1.5) % 2 === 0;
    box(group, 1.24, roomH - 0.7, 0.1, 0x000000, x, (roomH - 0.7) / 2 + 0.2, -hd + 0.2,
      mat(dark ? 0x2c2432 : 0x3a3040, { roughness: 0.92 }));
  }
  for (let z = -hd + 2.2; z <= hd - 1.2; z += 1.5) {
    const dark = Math.round((z + hd) / 1.5) % 2 === 0;
    box(group, 0.1, roomH - 0.7, 1.24, 0x000000, -hw + 0.2, (roomH - 0.7) / 2 + 0.2, z,
      mat(dark ? 0x2c2432 : 0x3a3040, { roughness: 0.92 }));
  }
  // 侧墙壁灯：一排暖光，走道有指向性
  for (let z = -hd + 3.5; z <= hd - 2; z += 4.2) {
    box(group, 0.12, 0.34, 0.2, 0x000000, -hw + 0.32, 2.7, z, mat(0x8a6a4c, { roughness: 0.7 }));
    sphere(group, 0.1, 0xffdca8, -hw + 0.42, 2.66, z, 8,
      { emissive: 0xffb45e, emissiveIntensity: 2.0, roughness: 0.4 });
  }
  // 地毯：暗红底 + 金色流苏边
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.8, hd * 1.7), mat(0xffffff, carpetSurface(0x7f2b38)));
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.012;
  rug.receiveShadow = true;
  group.add(rug);
  for (const sz of [-1, 1]) {
    box(group, hw * 1.8, 0.02, 0.12, 0xc2a15a, 0, 0.016, sz * hd * 0.85, mat(0xb59a5c, { roughness: 0.7 }));
  }
  // 顶部横梁：把 7 米层高“压”下来，看起来才像厅
  for (const z of [-hd * 0.4, -hd * 0.05, hd * 0.3]) {
    const beam = box(group, hw * 2, 0.26, 0.46, 0x000000, 0, roomH - 0.4, z, mat(0x241d28, { roughness: 0.9 }));
    beam.castShadow = false;
  }
  // 顶部吸顶灯：影厅得看得见座椅，但整体还是暗的
  for (const [x, z] of [[-6.5, -2.5], [6.5, -2.5], [0, 5.5]]) {
    cylinder(group, 0.34, 0.4, 0.12, 0x000000, x, roomH - 0.62, z, 18, mat(0x2b2330, { roughness: 0.7 }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20),
      new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffcb8a, emissiveIntensity: 1.6, toneMapped: false }));
    disc.rotation.x = Math.PI / 2;
    disc.position.set(x, roomH - 0.69, z);
    group.add(disc);
    const lamp = new THREE.PointLight(0xffd9a8, 2.6, 11, 2);
    lamp.position.set(x, roomH - 1.1, z);
    group.add(lamp);
  }
  // 安全出口牌
  const exitSign = signBoard('安全出口', {
    width: 1.2, height: 0.34, bg: '#1f6b4f', fg: '#e8f6ee', accent: '#7fd6ae',
    frameColor: 0x1a3f31, hood: false
  });
  exitSign.position.set(0, 2.86, hd - 0.24);
  exitSign.traverse((node) => {
    if (node.isMesh && node.material?.map) {
      node.material.emissiveMap = node.material.map;
      node.material.emissive = new THREE.Color(0xffffff);
      node.material.emissiveIntensity = 0.5;
    }
  });
  group.add(exitSign);
}

/* ---------------- 公园：一块露天的地，不是套着住宅外壳的房间 ----------------
   地面是草，中间石板广场 + 喷泉，四边矮石栏收边，南面一座门廊回街道。
   家具还是走同一套家具层，所以长椅、花坛、秋千在编辑模式里照样能拖。 */
function buildParkRoom(layout, { label, scope, buildingId, size }) {
  const roomW = size.w;
  const roomD = size.d;
  const roomH = size.h;
  const hw = roomW / 2;
  const hd = roomD / 2;

  const group = new THREE.Group();
  const colliders = [];
  const portals = [];
  const placeables = new Map();

  // 草地下垫一层土，边缘才不会像一块悬空的草皮
  box(group, roomW + 1.8, 0.7, roomD + 1.8, 0x6d5b45, 0, -0.46, 0);
  const grassSet = scaledSurface(surface(grassSurface(), { roughness: 0.97 }), roomW / 12.6, roomD / 9.6);
  box(group, roomW, 0.16, roomD, 0xffffff, 0, -0.08, 0, grassSet);

  // 石板广场与十字小径
  const stone = surface(pavementSurface(), { color: 0xd9d1c1 });
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(3.5, 48), stone);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0.014, -1.2);
  plaza.receiveShadow = true;
  group.add(plaza);

  // 南门到广场
  box(group, 2.8, 0.04, hd - 4.6, 0xffffff, 0, 0.01, (hd + 2.5) / 2 + 0.15, stone);
  // 东西支路
  const sideLen = hw - 4.0;
  for (const sx of [-1, 1]) {
    box(group, sideLen, 0.04, 2.2, 0xffffff, sx * (3.5 + sideLen / 2), 0.01, -1.2, stone);
  }

  // 矮石栏：沿四边收口，南面留出 4.8 米门口
  const railMat = mat(0xb9b3a4, { roughness: 0.85 });
  const rail = (w, d, x, z) => {
    box(group, w, 0.5, d, 0x000000, x, 0.25, z, railMat);
    box(group, w + 0.06, 0.08, d + 0.06, 0x000000, x, 0.54, z, mat(0xcfc8b8, { roughness: 0.7 }));
  };
  rail(roomW - 0.6, 0.34, 0, -hd + 0.3);
  rail(0.34, roomD - 0.6, -hw + 0.3, 0);
  rail(0.34, roomD - 0.6, hw - 0.3, 0);
  const gateHalf = 2.4;
  rail(hw - gateHalf, 0.34, -(gateHalf + (hw - gateHalf) / 2), hd - 0.3);
  rail(hw - gateHalf, 0.34, gateHalf + (hw - gateHalf) / 2, hd - 0.3);
  colliders.push(
    { id: 'park-rail-n', minX: -hw, maxX: hw, minZ: -hd + 0.05, maxZ: -hd + 0.55, solid: true },
    { id: 'park-rail-w', minX: -hw + 0.05, maxX: -hw + 0.55, minZ: -hd, maxZ: hd, solid: true },
    { id: 'park-rail-e', minX: hw - 0.55, maxX: hw - 0.05, minZ: -hd, maxZ: hd, solid: true },
    { id: 'park-rail-s1', minX: -hw, maxX: -gateHalf, minZ: hd - 0.55, maxZ: hd - 0.05, solid: true },
    { id: 'park-rail-s2', minX: gateHalf, maxX: hw, minZ: hd - 0.55, maxZ: hd - 0.05, solid: true }
  );

  // 树：低模树冠，给草地一点高度和影子
  function parkTree(x, z, s = 1) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16 * s, 0.24 * s, 2.1 * s, 7),
      mat(0x7d5b3e, { roughness: 0.92 })
    );
    trunk.position.set(x, 1.05 * s, z);
    trunk.castShadow = true;
    group.add(trunk);
    const crownMat = mat(0x5c8a4a, { roughness: 0.95, flatShading: true });
    for (const [dx, y, dz, r] of [
      [0, 2.5 * s, 0, 1.25 * s],
      [0.6 * s, 2.15 * s, 0.24 * s, 0.85 * s],
      [-0.55 * s, 2.25 * s, -0.22 * s, 0.8 * s]
    ]) {
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), crownMat);
      blob.position.set(x + dx, y, z + dz);
      blob.castShadow = true;
      group.add(blob);
    }
    colliders.push({
      id: `park-tree-${x}-${z}`,
      minX: x - 0.38, maxX: x + 0.38, minZ: z - 0.38, maxZ: z + 0.38, solid: true
    });
  }
  parkTree(-10.8, -3.0, 1.05);
  parkTree(10.8, -3.2, 0.95);
  parkTree(-4.8, 8.2, 0.9);
  parkTree(4.8, 8.2, 0.9);
  parkTree(-9.0, -8.8, 0.85);

  // 南门门廊：两根石柱 + 横梁 + 门牌
  const postMat = mat(0xc8bfae, { roughness: 0.8 });
  for (const sx of [-1, 1]) {
    box(group, 0.56, 2.9, 0.56, 0x000000, sx * gateHalf, 1.45, hd - 0.55, postMat);
    box(group, 0.8, 0.16, 0.8, 0x000000, sx * gateHalf, 0.08, hd - 0.55, mat(0xb0a795, { roughness: 0.8 }));
  }
  box(group, gateHalf * 2 + 0.9, 0.3, 0.66, 0x000000, 0, 2.95, hd - 0.55, mat(0x8f7a5c, { roughness: 0.7 }));
  const sign = signBoard('公园 · 散步', {
    width: 2.4, height: 0.46,
    bg: '#eef3e6', fg: '#37502f', accent: '#6f9a5a',
    frameColor: '#b7c9a8', hood: false
  });
  sign.position.set(0, 2.58, hd - 0.24);
  sign.traverse((node) => {
    if (node.isMesh && node.material?.map) {
      node.material.emissiveMap = node.material.map;
      node.material.emissive = new THREE.Color(0xffffff);
      node.material.emissiveIntensity = 0.4;
    }
  });
  group.add(sign);

  // 出口传送圈：和室内一样，走到门口回街道
  const visualPortal = portalMesh();
  visualPortal.position.set(0, 0, hd - 1.0);
  group.add(visualPortal);
  portals.push({
    id: 'exit', x: 0, z: hd - 1.0, target: 'street', buildingId: null, label: '返回街道', mesh: visualPortal,
    zone: { minX: -1.7, maxX: 1.7, minZ: hd - 1.6, maxZ: hd + 0.4 }
  });

  const furnitureLayer = createFurnitureLayer({ layout, scope, group, colliders, placeables });

  // 墙、地面、天花板、固定柜体是几十块 box 拼的，一直是房间 draw call 的大头。
  // 家具（可拖）、屏幕（要换画面）、上下楼的门（会转）都在同一棵树里，
  // mergeRoomStatics 会按子树标记把它们留出来，只合真正不动的那些。
  mergeRoomStatics(group, { placeables, portals });

  function movePlaceable(id, x, z, y) {
    const entry = placeables.get(id);
    if (!entry) return;
    if (typeof y === 'number') entry.data.y = Math.max(0, y);
    const baseY = entry.data.y ?? 0;
    entry.data.x = x;
    entry.data.z = z;
    entry.visual.position.set(x, baseY, z);
    const collider = colliders.find((item) => item.id === id);
    if (collider) {
      collider.solid = baseY <= 0.35;
      if (collider.solid) {
        collider.minX = x - collider.halfX;
        collider.maxX = x + collider.halfX;
        collider.minZ = z - collider.halfZ;
        collider.maxZ = z + collider.halfZ;
      }
    }
  }

  return {
    group, colliders, portals, placeables, label,
    variant: 'park', floor: 0, scope, buildingId,
    openAir: true,
    focus: { w: roomW, d: roomD, h: roomH },
    bounds: { minX: -hw + 0.95, maxX: hw - 0.95, minZ: -hd + 0.95, maxZ: hd - 0.35 },
    movePlaceable,
    rotatePlaceable: (id, delta) => {
      const entry = placeables.get(id);
      if (!entry) return null;
      if (entry.kind === 'furniture') return furnitureLayer.rotate(id, delta);
      const next = (entry.visual.rotation.y + delta) % (Math.PI * 2);
      entry.visual.rotation.y = next;
      entry.data.rot = next;
      return next;
    },
    findPlaceable: (id) => {
      const entry = placeables.get(id);
      if (!entry) return null;
      return {
        name: entry.kind === 'furniture' ? entry.def.name : entry.data.name,
        x: entry.data.x, z: entry.data.z, kind: entry.kind,
        rot: entry.visual.rotation.y, scale: entry.data.scale ?? 1
      };
    },
    addFurniture: (type, x, z) => furnitureLayer.add(type, x, z),
    removePlaceable: (id) => furnitureLayer.remove(id),
    duplicatePlaceable: (id) => furnitureLayer.duplicate(id),
    scalePlaceable: (id, factor) => furnitureLayer.rescale(id, factor),
    seats: () => furnitureLayer.seats(),
    update: (dt, time) => { pulsePortals(portals, dt, time); }
  };
}

/* ---------------- 房间总装 ---------------- */

export function buildRoom(layout, label = '屋内', options = {}) {
  const { variant = 'house', floor = 0, scope = 'room', buildingId = null } = options;
  const size = ROOM_SIZES[variant] || ROOM_SIZES.house;
  const palette = ROOM_PALETTES[variant] || ROOM_PALETTES.house;
  // 公园不是屋子：不砌墙、不开窗、不铺地板，单独一套露天场景
  if (variant === 'park') return buildParkRoom(layout, { label, scope, buildingId, size });
  const roomW = size.w;
  const roomD = size.d;
  const roomH = size.h;

  const isCinema = variant === 'cinema';
  const isBedroom = variant === 'bedroom';
  const commercial = variant === 'shop' || variant === 'mall';
  const twoFloor = variant === 'house' || variant === 'bedroom';
  const hasWindows = size.windows !== false;

  const group = new THREE.Group();
  const colliders = [];
  const portals = [];
  const placeables = new Map();

  // 贴图密度按 12.6 × 9.6 的基准尺寸走，放大后花纹不会被拉宽
  const tileX = roomW / 12.6;
  const tileZ = roomD / 9.6;

  const hw = roomW / 2;
  const hd = roomD / 2;
  const wallT = 0.3;

  // 先算楼梯位置：二层要在楼板上留洞，所以楼梯必须在地面之前定好
  const stairInfo = twoFloor
    ? buildStaircasePlan({ hw, hd, roomH, up: floor === 0 })
    : null;
  const hole = stairInfo?.hole || null;

  // 底座：让房间像一块被托起的实体，而不是悬在背景里
  if (!hole) {
    box(group, roomW + 0.8, 0.62, roomD + 0.8, 0x8a5a3c, 0, -0.42, 0);
    box(group, roomW + 0.6, 0.1, roomD + 0.6, 0x6f4630, 0, -0.12, 0);
  } else {
    // 二层：底座和楼板都要绕开楼梯洞口，不然从洞口看下去是一块实心板
    const slabs = holeSlabs(roomW + 0.8, roomD + 0.8, hole);
    for (const slab of slabs) {
      box(group, slab.w, 0.62, slab.d, 0x8a5a3c, slab.x, -0.42, slab.z);
      box(group, slab.w, 0.1, slab.d, 0x6f4630, slab.x, -0.12, slab.z);
    }
  }

  // 地面：影院铺地毯，超市/商场铺方砖，住宅木地板
  const floorBase = isCinema
    ? surface(carpetSurface(0x7f2b38), { color: palette.floorTint })
    : commercial
      ? surface(tileSurface(0xf2efe8), { color: palette.floorTint })
      : surface(woodSurface(), { color: palette.floorTint });
  const floorTileX = commercial ? tileX * 3.2 : tileX;
  const floorTileZ = commercial ? tileZ * 3.2 : tileZ;
  const floorSet = scaledSurface(floorBase, floorTileX, floorTileZ);
  if (!hole) {
    box(group, roomW, 0.2, roomD, 0xffffff, 0, -0.1, 0, floorSet);
  } else {
    for (const slab of holeSlabs(roomW, roomD, hole)) {
      box(group, slab.w, 0.2, slab.d, 0xffffff, slab.x, -0.1, slab.z, floorSet);
    }
    // 洞口包边
    for (const [w, d, x, z] of [
      [hole.maxX - hole.minX + 0.16, 0.1, (hole.minX + hole.maxX) / 2, hole.minZ],
      [hole.maxX - hole.minX + 0.16, 0.1, (hole.minX + hole.maxX) / 2, hole.maxZ],
      [0.1, hole.maxZ - hole.minZ, hole.minX, (hole.minZ + hole.maxZ) / 2],
      [0.1, hole.maxZ - hole.minZ, hole.maxX, (hole.minZ + hole.maxZ) / 2]
    ]) {
      box(group, w, 0.06, d, 0x000000, x, 0.03, z, mat(0x8a6a4c, { roughness: 0.7 }));
    }
  }

  // 两面墙：北（-z）与西（-x），其余两面留给镜头
  box(group, roomW + wallT, roomH, wallT, 0xffffff, 0, roomH / 2, -hd, scaledSurface(surface(wallpaperSurface(palette.paper)), tileX, 1));
  box(group, wallT, roomH, roomD, 0xffffff, -hw, roomH / 2, 0, scaledSurface(surface(wallpaperSurface(palette.paper)), tileZ, 1));

  // 踢脚线：墙与地面的交接有了实体，房间才不像一个方盒
  box(group, roomW - 0.4, 0.17, 0.06, palette.trim, 0, 0.085, -hd + 0.16, { roughness: 0.62 });
  box(group, 0.06, 0.17, roomD - 0.4, palette.trim, -hw + 0.16, 0.085, 0, { roughness: 0.62 });
  box(group, roomW + 0.2, 0.12, 0.42, palette.trim, 0, roomH - 0.06, -hd);
  box(group, 0.42, 0.12, roomD + 0.2, palette.trim, -hw, roomH - 0.06, 0);
  // 墙裙分格线
  for (let y = 0.7; y < roomH - 0.2; y += 0.72) {
    box(group, roomW - 0.6, 0.03, 0.02, palette.trim, 0, y, -hd + 0.17);
    box(group, 0.02, 0.03, roomD - 0.6, palette.trim, -hw + 0.17, y, 0);
  }
  box(group, roomW, 0.26, 0.4, palette.base, 0, 0.13, -hd + 0.2);
  box(group, 0.4, 0.26, roomD, palette.base, -hw + 0.2, 0.13, 0);

  // 壁柱：34 米的长墙如果只有一片白，看起来就像仓库。每 6 米一根，顺带当尺子
  for (let x = -hw + 6; x < hw - 2; x += 6) {
    box(group, 0.36, roomH - 0.1, 0.26, palette.trim, x, (roomH - 0.1) / 2, -hd + 0.22);
    box(group, 0.5, 0.1, 0.34, palette.base, x, 0.05, -hd + 0.24);
  }
  for (let z = -hd + 6; z < hd - 2; z += 6) {
    box(group, 0.26, roomH - 0.1, 0.36, palette.trim, -hw + 0.22, (roomH - 0.1) / 2, z);
    box(group, 0.34, 0.1, 0.5, palette.base, -hw + 0.24, 0.05, z);
  }

  // 窗：沿北墙排一列，尺寸按真实窗（2.6 × 1.7）
  const winW = 2.6;
  const winH = 1.7;
  const winY = 1.95;
  function buildWindow(x) {
    box(group, winW + 0.3, winH + 0.3, 0.14, 0xf8f4ea, x, winY, -hd + 0.16);
    box(group, winW, winH, 0.08, 0xb9d9e8, x, winY, -hd + 0.24, { emissive: 0x4f8ba8, emissiveIntensity: 0.18 });
    box(group, 0.08, winH, 0.12, 0xf8f4ea, x, winY, -hd + 0.3);
    box(group, winW, 0.08, 0.12, 0xf8f4ea, x, winY, -hd + 0.3);
    for (const offset of [-winW / 2, winW / 2]) {
      box(group, 0.4, winH + 0.36, 0.12, 0xf4e8d8, x + offset, winY, -hd + 0.28);
    }
    box(group, winW + 0.6, 0.12, 0.3, 0xe3d7c0, x, winY - winH / 2 - 0.2, -hd + 0.3);
  }
  const windowXs = [];
  if (hasWindows) {
    for (let x = -hw + 4.4; x <= hw - 3.2; x += 7) windowXs.push(x);
    for (const x of windowXs) buildWindow(x);
  }
  const winX = windowXs[windowXs.length - 1] ?? 0;

  // 挂画（属于墙，不可移动）——影厅不挂，墙上留给吸音板和海报
  if (!isCinema) {
    box(group, 1.9, 1.3, 0.1, 0x8a6a4b, -roomW * 0.24, 2.2, -hd + 0.2);
    const painting = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 1.06),
      new THREE.MeshBasicMaterial({ map: paintingTexture() })
    );
    painting.position.set(-roomW * 0.24, 2.2, -hd + 0.27);
    group.add(painting);
  }

  // 门口地垫 + 门框
  box(group, 2.2, 0.03, 1.1, 0x8fb0a0, 0, 0.025, hd - 1.1);
  box(group, 1.9, 0.04, 0.86, 0xa8c7b8, 0, 0.035, hd - 1.1);
  box(group, 0.3, 2.2, 0.36, 0xb08a62, -1.15, 1.1, hd - 0.3);
  box(group, 0.3, 2.2, 0.36, 0xb08a62, 1.15, 1.1, hd - 0.3);
  box(group, 2.6, 0.26, 0.36, 0xb08a62, 0, 2.24, hd - 0.3);
  // 门口木牌：尺寸收小、配色跟着门框走，别抢房间的视觉重心
  const sign = signBoard('← 出口 · 街道', {
    width: 1.85, height: 0.38,
    bg: '#f2e6cc', fg: '#4a3b28', accent: '#a8845a',
    frameColor: 0xc7a983, hood: false
  });
  sign.position.set(0, 2.72, hd - 0.22);
  // 门牌朝外，室内灯照不到，用同张贴图做自发光当“灯箱出口牌”
  sign.traverse((node) => {
    if (node.isMesh && node.material?.map) {
      node.material.emissiveMap = node.material.map;
      node.material.emissive = new THREE.Color(0xffffff);
      node.material.emissiveIntensity = 0.42;
    }
  });
  group.add(sign);

  // 窗外阳光落在地板上：加色光斑 + 窗棂暗缝
  if (hasWindows) {
    const sunPatch = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 3.4),
      new THREE.MeshBasicMaterial({
        map: windowLightTexture(),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.62,
        side: THREE.DoubleSide,
        toneMapped: false
      })
    );
    sunPatch.rotation.x = -Math.PI / 2;
    sunPatch.rotation.z = -0.38;
    sunPatch.position.set(winX - 0.5, 0.012, -hd + 3.4);
    sunPatch.renderOrder = 2;
    group.add(sunPatch);
  }

  // 出口传送圈：靠近门口才算，出生点在它之前，避免一进屋就被弹回街道
  const visualPortal = portalMesh();
  visualPortal.position.set(0, 0, hd - 1.0);
  group.add(visualPortal);
  portals.push({
    id: 'exit', x: 0, z: hd - 1.0, target: 'street', buildingId: null, label: '返回街道', mesh: visualPortal,
    zone: { minX: -1.7, maxX: 1.7, minZ: hd - 1.6, maxZ: hd + 0.4 }
  });

  colliders.push({ id: 'wall-north', minX: -hw - 0.4, maxX: hw + 0.4, minZ: -hd - 0.2, maxZ: -hd + 0.2, solid: true });
  colliders.push({ id: 'wall-west', minX: -hw - 0.2, maxX: -hw + 0.2, minZ: -hd - 0.4, maxZ: hd + 0.4, solid: true });

  // 影厅：舞台、吸音板、壁灯、地毯、顶部横梁
  if (isCinema) cinemaHall(group, { hw, hd, roomH });

  // 楼梯（含传送口与洞口）
  if (twoFloor) {
    buildStaircase(group, colliders, portals, {
      hw, hd, roomH, up: floor === 0, palette,
      label: floor > 0 ? '↓ 一层 · 客厅' : '↑ 二层 · 卧室'
    });
  }

  // 屋内暖光分层：窗外天光 + 顶灯暖光
  if (hasWindows) {
    const windowLight = new THREE.PointLight(0xffd0a0, 5, 12, 2);
    windowLight.position.set(winX, 2.4, -hd + 1.4);
    group.add(windowLight);
  }
  const warmLight = new THREE.PointLight(palette.warm, isCinema ? 2.4 : 4.5, isCinema ? 18 : 14, 2);
  warmLight.position.set(-roomW * 0.18, roomH - 0.5, 0.6);
  group.add(warmLight);
  // 玄关灯：门牌朝外，室内光打不到它，单独补一盏才不会黑成一块板
  const entryLight = new THREE.PointLight(0xffe2bb, 4.2, 8.5, 2);
  entryLight.position.set(0, 3.05, hd - 1.7);
  group.add(entryLight);

  // 家具：和街道共用同一套家具层，只是存到按房间分配的 scope 里
  const furnitureLayer = createFurnitureLayer({ layout, scope, group, colliders, placeables });

  // 墙、地面、天花板、固定柜体是几十块 box 拼的，一直是房间 draw call 的大头。
  // 家具（可拖）、屏幕（要换画面）、上下楼的门（会转）都在同一棵树里，
  // mergeRoomStatics 会按子树标记把它们留出来，只合真正不动的那些。
  mergeRoomStatics(group, { placeables, portals });

  function movePlaceable(id, x, z, y) {
    const entry = placeables.get(id);
    if (!entry) return;
    if (typeof y === 'number') entry.data.y = Math.max(0, y);
    const baseY = entry.data.y ?? 0;
    entry.data.x = x;
    entry.data.z = z;
    entry.visual.position.set(x, baseY, z);
    const collider = colliders.find((item) => item.id === id);
    if (collider) {
      // 摆在桌面/柜面上的东西不参与行走碰撞
      collider.solid = baseY <= 0.35;
      if (collider.solid) {
        collider.minX = x - collider.halfX;
        collider.maxX = x + collider.halfX;
        collider.minZ = z - collider.halfZ;
        collider.maxZ = z + collider.halfZ;
      }
    }
  }

  function rotatePlaceable(id, delta) {
    const entry = placeables.get(id);
    if (!entry) return null;
    if (entry.kind === 'furniture') return furnitureLayer.rotate(id, delta);
    const next = (entry.visual.rotation.y + delta) % (Math.PI * 2);
    entry.visual.rotation.y = next;
    entry.data.rot = next;
    return next;
  }

  function findPlaceable(id) {
    const entry = placeables.get(id);
    if (!entry) return null;
    const name = entry.kind === 'furniture' ? entry.def.name : entry.data.name;
    return {
      name, x: entry.data.x, z: entry.data.z, kind: entry.kind,
      rot: entry.visual.rotation.y, scale: entry.data.scale ?? 1
    };
  }

  return {
    group, colliders, portals, placeables, label,
    variant, floor, scope, buildingId,
    focus: { w: roomW, d: roomD, h: roomH },
    bounds: { minX: -hw + 0.6, maxX: hw - 0.5, minZ: -hd + 0.6, maxZ: hd - 0.5 },
    movePlaceable,
    rotatePlaceable,
    findPlaceable,
    addFurniture: (type, x, z) => furnitureLayer.add(type, x, z),
    removePlaceable: (id) => furnitureLayer.remove(id),
    duplicatePlaceable: (id) => furnitureLayer.duplicate(id),
    scalePlaceable: (id, factor) => furnitureLayer.rescale(id, factor),
    seats: () => furnitureLayer.seats(),
    update: (dt, time) => {
      pulsePortals(portals, dt, time);
      warmLight.intensity = (isCinema ? 2.3 : 4.3) + Math.sin(time * 1.8) * 0.25;
    }
  };
}

// 楼梯的洞口位置：先算好，地面和底座才能绕开它
function buildStaircasePlan({ hw, hd, roomH, up }) {
  if (up) return { hole: null, topX: 0, baseX: 0, zc: 0 };
  const tread = 0.3;
  const run = 13 * tread;
  const topX = hw - 1.2;
  const baseX = topX - run;
  const zc = -hd + 1.6;
  const halfW = 1.05;
  return { hole: { minX: baseX, maxX: topX, minZ: zc - halfW, maxZ: zc + halfW } };
}

// 把一块矩形地面切成洞口周围的四块，返回 { w, d, x, z }
function holeSlabs(roomW, roomD, hole) {
  const hw = roomW / 2;
  const hd = roomD / 2;
  const northD = hole.minZ + hd;
  const southD = hd - hole.maxZ;
  const midD = hole.maxZ - hole.minZ;
  const westW = hole.minX + hw;
  const eastW = hw - hole.maxX;
  const slabs = [];
  if (northD > 0.01) slabs.push({ w: roomW, d: northD, x: 0, z: -hd + northD / 2 });
  if (southD > 0.01) slabs.push({ w: roomW, d: southD, x: 0, z: hd - southD / 2 });
  if (westW > 0.01 && midD > 0.01) slabs.push({ w: westW, d: midD, x: -hw + westW / 2, z: (hole.minZ + hole.maxZ) / 2 });
  if (eastW > 0.01 && midD > 0.01) slabs.push({ w: eastW, d: midD, x: hw - eastW / 2, z: (hole.minZ + hole.maxZ) / 2 });
  return slabs;
}

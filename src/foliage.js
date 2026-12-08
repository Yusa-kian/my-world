import * as THREE from 'three';
import { barkSurface } from './textures.js';

// 半写实植被：树冠不再是一个个球，而是大量「叶片丛」面片（alpha 裁切）。
// 这样轮廓是碎的、能透光、投影是斑驳的——这三点是「像真的树」的关键。

function rng(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const PALETTES = {
  green: ['#547f3f', '#638e49', '#436b35', '#729a56', '#4d7539', '#3b5f2f'],
  olive: ['#5c8044', '#6b8f4d', '#4a6d38', '#7d9c5c', '#556f3b'],
  blossom: ['#e9c0cb', '#f2d3dc', '#dcaab9', '#f7e2e8', '#e3b3c1']
};

const leafCache = new Map();

// 一簇叶片：中心密、边缘散，叶形带中脉，边缘不规整
function leafTexture(kind) {
  if (leafCache.has(kind)) return leafCache.get(kind);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const palette = PALETTES[kind] || PALETTES.green;
  const rand = rng(kind === 'blossom' ? 71 : 137);
  const blades = 30;

  for (let i = 0; i < blades; i++) {
    const ring = i < 10 ? 0.16 : i < 21 ? 0.31 : 0.42;
    const angle = rand() * Math.PI * 2;
    const radius = size * ring * (0.5 + rand() * 0.8);
    const cx = size / 2 + Math.cos(angle) * radius;
    const cy = size / 2 + Math.sin(angle) * radius;
    const len = size * (0.085 + rand() * 0.075);
    const wid = len * (0.4 + rand() * 0.24);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.bezierCurveTo(wid, -len * 0.42, wid * 0.82, len * 0.34, 0, len * 0.82);
    ctx.bezierCurveTo(-wid * 0.82, len * 0.34, -wid, -len * 0.42, 0, -len);
    const gradient = ctx.createLinearGradient(0, -len, 0, len * 0.82);
    gradient.addColorStop(0, palette[Math.floor(rand() * palette.length)]);
    gradient.addColorStop(1, palette[Math.floor(rand() * palette.length)]);
    ctx.fillStyle = gradient;
    ctx.fill();
    // 中脉：给近景一点结构感
    ctx.strokeStyle = 'rgba(24,32,18,0.16)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, -len * 0.85);
    ctx.lineTo(0, len * 0.65);
    ctx.stroke();
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  leafCache.set(kind, texture);
  return texture;
}

// 所有树冠共用一个面片几何，靠实例化把 draw call 压到每棵 1 次
const cardGeometry = new THREE.PlaneGeometry(1, 1);
const cardMaterialCache = new Map();

function cardMaterial(kind) {
  if (!cardMaterialCache.has(kind)) {
    const map = leafTexture(kind);
    cardMaterialCache.set(kind, new THREE.MeshStandardMaterial({
      map,
      // 叶片透光：给一点自发光，避免密集叶片互相遮挡后整片发黑
      emissive: 0xffffff,
      emissiveMap: map,
      emissiveIntensity: 0.16,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      shadowSide: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0,
      envMapIntensity: 0.85
    }));
  }
  return cardMaterialCache.get(kind);
}

const clamp = THREE.MathUtils.clamp;
const tempObject = new THREE.Object3D();
const tempColor = new THREE.Color();
const outward = new THREE.Vector3();
const forwardAxis = new THREE.Vector3(0, 0, 1);
const rollQuat = new THREE.Quaternion();

function foliageMesh(kind, cards) {
  const mesh = new THREE.InstancedMesh(cardGeometry, cardMaterial(kind), cards.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    tempObject.position.copy(card.position);
    tempObject.quaternion.copy(card.quaternion);
    tempObject.scale.set(card.size, card.size, card.size);
    tempObject.updateMatrix();
    mesh.setMatrixAt(i, tempObject.matrix);
    mesh.setColorAt(i, tempColor.copy(card.color));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// 在一个椭球壳上铺叶片丛：法线朝外，所以向阳面亮、背阴面暗
function scatterCards(clouds, total, rand, { satLight, squashY = 0.86 }) {
  const cards = [];
  const weights = clouds.map((cloud) => cloud.r * cloud.r);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < clouds.length; i++) {
    const count = Math.max(8, Math.round(total * weights[i] / weightSum));
    const cloud = clouds[i];
    for (let n = 0; n < count; n++) {
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(1 - rand() * 1.25);
      outward.set(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi) * squashY,
        Math.sin(phi) * Math.sin(theta)
      ).normalize();
      // 内侧也留一部分，避免从下方看是空壳
      const shell = 0.58 + rand() * 0.46;
      const position = new THREE.Vector3(
        cloud.c[0] + outward.x * cloud.r * shell,
        cloud.c[1] + outward.y * cloud.r * shell,
        cloud.c[2] + outward.z * cloud.r * shell
      );
      const quaternion = new THREE.Quaternion().setFromUnitVectors(forwardAxis, outward.clone().normalize());
      rollQuat.setFromAxisAngle(outward, rand() * Math.PI * 2);
      quaternion.multiply(rollQuat);
      // 实例色是线性空间的乘子：以 1.0 为中心上下浮动，才不会把叶片整体压暗
      const factor = satLight.min + rand() * (satLight.max - satLight.min);
      const color = new THREE.Color().setRGB(
        factor,
        factor * (1 + (rand() - 0.5) * 0.16),
        factor * (1 - (rand() - 0.5) * 0.12)
      );
      cards.push({
        position,
        quaternion,
        size: cloud.cardSize * (0.78 + rand() * 0.5),
        color
      });
    }
  }
  return cards;
}

function barkMaterial() {
  const bark = barkSurface();
  return new THREE.MeshStandardMaterial({
    map: bark.map,
    normalMap: bark.normalMap,
    color: 0xa89a89,
    roughness: 0.96,
    metalness: 0,
    envMapIntensity: 0.6
  });
}

let sharedBark = null;

// 锥形树干 + 根部外扩 + 三四根主枝，主干带一点弯曲
function buildTrunk(height, rand, blossom) {
  const group = new THREE.Group();
  if (!sharedBark) sharedBark = barkMaterial();
  const trunkHeight = height * (blossom ? 0.5 : 0.54);
  const baseRadius = height * (blossom ? 0.032 : 0.038);

  const segments = 3;
  let cursorY = 0;
  let offsetX = 0;
  let offsetZ = 0;
  for (let s = 0; s < segments; s++) {
    const rBottom = baseRadius * (1 - s * 0.2);
    const rTop = baseRadius * (1 - (s + 1) * 0.2);
    const h = trunkHeight / segments;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h * 1.04, 10, 1), sharedBark);
    offsetX += (rand() - 0.5) * height * 0.012;
    offsetZ += (rand() - 0.5) * height * 0.012;
    mesh.position.set(offsetX, cursorY + h / 2, offsetZ);
    mesh.rotation.z = -offsetX * 0.22;
    mesh.rotation.x = offsetZ * 0.22;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    cursorY += h;
  }

  // 根部隆起
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + rand() * 0.5;
    const root = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.16, baseRadius * 0.9, height * 0.07, 6, 1),
      sharedBark
    );
    root.position.set(Math.cos(angle) * baseRadius * 1.1, height * 0.026, Math.sin(angle) * baseRadius * 1.1);
    root.rotation.z = Math.cos(angle) * 0.5;
    root.rotation.x = -Math.sin(angle) * 0.5;
    root.castShadow = true;
    group.add(root);
  }

  // 主枝：从树干上部斜插进树冠
  const branches = blossom ? 3 : 4;
  for (let i = 0; i < branches; i++) {
    const angle = (i / branches) * Math.PI * 2 + rand() * 0.6;
    const start = new THREE.Vector3(offsetX * 0.7, trunkHeight * (0.62 + rand() * 0.2), offsetZ * 0.7);
    const length = height * (0.2 + rand() * 0.14);
    const end = new THREE.Vector3(
      start.x + Math.cos(angle) * length,
      start.y + length * (0.85 + rand() * 0.4),
      start.z + Math.sin(angle) * length
    );
    const direction = end.clone().sub(start);
    const branch = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.18, baseRadius * 0.45, direction.length(), 6, 1),
      sharedBark
    );
    branch.position.copy(start).addScaledVector(direction, 0.5);
    branch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
    branch.castShadow = true;
    group.add(branch);
  }

  return group;
}

export function createFoliageTree(options = {}) {
  const { variant = 0, seed = 1, height = 5.2 } = options;
  const blossom = variant === 1;
  const rand = rng(seed + 3);
  const group = new THREE.Group();
  group.add(buildTrunk(height, rand, blossom));

  const clouds = blossom
    ? [
        { c: [0, height * 0.66, 0], r: height * 0.29, cardSize: height * 0.17 },
        { c: [-height * 0.19, height * 0.57, height * 0.07], r: height * 0.2, cardSize: height * 0.16 },
        { c: [height * 0.2, height * 0.59, -height * 0.08], r: height * 0.21, cardSize: height * 0.16 },
        { c: [height * 0.02, height * 0.81, 0], r: height * 0.17, cardSize: height * 0.15 }
      ]
    : [
        { c: [0, height * 0.69, 0], r: height * 0.3, cardSize: height * 0.18 },
        { c: [-height * 0.19, height * 0.56, height * 0.08], r: height * 0.21, cardSize: height * 0.17 },
        { c: [height * 0.21, height * 0.59, -height * 0.08], r: height * 0.22, cardSize: height * 0.17 },
        { c: [height * 0.02, height * 0.86, height * 0.03], r: height * 0.17, cardSize: height * 0.15 }
      ];

  const cards = scatterCards(clouds, blossom ? 104 : 128, rand, {
    satLight: blossom
      ? { min: 0.92, max: 1.26 }
      : { min: 0.88, max: 1.4 }
  });

  group.add(foliageMesh(blossom ? 'blossom' : 'green', cards));
  return group;
}

export function createFoliageBush(options = {}) {
  const { seed = 1, height = 1.35, width = 1.5 } = options;
  const rand = rng(seed + 11);
  const group = new THREE.Group();
  const clouds = [
    { c: [0, height * 0.52, 0], r: width * 0.4, cardSize: width * 0.32 },
    { c: [-width * 0.24, height * 0.4, width * 0.1], r: width * 0.26, cardSize: width * 0.28 },
    { c: [width * 0.25, height * 0.42, -width * 0.09], r: width * 0.27, cardSize: width * 0.28 }
  ];
  const cards = scatterCards(clouds, 46, rand, {
    satLight: { min: 0.78, max: 1.2 }
  });
  group.add(foliageMesh('olive', cards));

  // 两段短枝，免得灌木浮在草上
  if (!sharedBark) sharedBark = barkMaterial();
  for (let i = 0; i < 2; i++) {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.055, height * 0.4, 5, 1), sharedBark);
    stem.position.set((rand() - 0.5) * width * 0.3, height * 0.2, (rand() - 0.5) * width * 0.25);
    stem.rotation.z = (rand() - 0.5) * 0.3;
    stem.castShadow = true;
    group.add(stem);
  }
  return group;
}

// 绿篱/花丛等固定装饰用的简化叶片球
export function createFoliageClump(radius = 0.6, seed = 5, kind = 'olive') {
  const rand = rng(seed + 23);
  const group = new THREE.Group();
  const cards = scatterCards(
    [{ c: [0, radius * 0.62, 0], r: radius, cardSize: radius * 1.15 }],
    Math.max(14, Math.round(radius * 26)),
    rand,
    { satLight: { min: 0.8, max: 1.2 } }
  );
  group.add(foliageMesh(kind, cards));
  return group;
}

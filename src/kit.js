import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { signTexture } from './textures.js';

// 通用几何 / 材质工厂：场景、小镇细节、房间都复用这一套，
// 保证新的摆件和建筑用的是同一套 PBR 参数（粗糙度、环境反射强度）。
export const matCache = new Map();

export function mat(color, extra = {}) {
  const cacheable = !Object.keys(extra).length;
  if (cacheable) {
    if (matCache.has(color)) return matCache.get(color);
  }
  const material = new THREE.MeshStandardMaterial({
    color, roughness: 0.9, metalness: 0, envMapIntensity: 1, ...extra
  });
  if (cacheable) {
    // 标成共享：切场景时 main.js 的 disposeObject 会跳过它，
    // 否则下次进别的房间，缓存的材质已经被 dispose 过一遍
    material.userData.shared = true;
    matCache.set(color, material);
  }
  return material;
}

// 把贴图集（颜色/法线/粗糙度）压进基础材质参数
export function surface(set, extra = {}) {
  return { roughness: 0.9, metalness: 0, envMapIntensity: 1, ...set, ...extra };
}

const glassCache = new Map();
// 半透明玻璃：能透出室内，同时保留反射
const glassPanelCache = new Map();
export function glassPanel(tint = 0x8fb0c0, opacity = 0.42, intensity = 2.4) {
  const key = `${tint}-${opacity}-${intensity}`;
  if (!glassPanelCache.has(key)) {
    glassPanelCache.set(key, new THREE.MeshPhysicalMaterial({
      userData: { shared: true },
      color: tint,
      metalness: 0.1,
      roughness: 0.05,
      transparent: true,
      opacity,
      depthWrite: false,
      envMapIntensity: intensity,
      clearcoat: 1,
      clearcoatRoughness: 0.03
    }));
  }
  return glassPanelCache.get(key);
}

export function glassMaterial(tint = 0x22323a, intensity = 2.2, metalness = 0.42) {
  const key = `${tint}-${intensity}-${metalness}`;
  if (!glassCache.has(key)) {
    glassCache.set(key, new THREE.MeshPhysicalMaterial({
      userData: { shared: true },
      color: tint,
      metalness,
      roughness: 0.055,
      envMapIntensity: intensity,
      clearcoat: 1,
      clearcoatRoughness: 0.04
    }));
  }
  return glassCache.get(key);
}

export function roundedBoxGeometry(w, h, d) {
  const radius = Math.min(0.04, w * 0.2, h * 0.2, d * 0.2);
  if (radius < 0.004 || h <= 0.02 || w <= 0.03 || d <= 0.03) {
    return new THREE.BoxGeometry(w, h, d);
  }
  return new RoundedBoxGeometry(w, h, d, 2, radius);
}

export function box(parent, w, h, d, color, x = 0, y = 0, z = 0, extra) {
  const material = extra instanceof THREE.Material ? extra : mat(color, extra);
  const mesh = new THREE.Mesh(roundedBoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function cylinder(parent, radiusTop, radiusBottom, height, color, x, y, z, segments = 12, extra) {
  // 第 10 个参数可以是材质实例，也可以是材质参数（家具的金属腿、布面坐垫会用到）
  const material = extra instanceof THREE.Material ? extra : mat(color, extra);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments),
    material
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function sphere(parent, radius, color, x, y, z, segments = 12, extra) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, segments, Math.max(8, segments - 2)), mat(color, extra));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

export function signWidthFor(name, limit = 4.6) {
  const characters = [...String(name)].length;
  return Math.max(1.9, Math.min(limit, characters * 0.98 + 1.15));
}

export function signBoard(text, options = {}) {
  const {
    width = 3.2, height = 0.95,
    bg = '#2c3539', fg = '#f2e8d6', accent = '#c2a26d', sub = '',
    frameColor = 0x24282a, hood = true
  } = options;
  const group = new THREE.Group();

  const frame = new THREE.Mesh(
    roundedBoxGeometry(width + 0.18, height + 0.18, 0.14),
    mat(frameColor, { roughness: 0.64, metalness: 0.22 })
  );
  frame.castShadow = true;
  frame.receiveShadow = true;
  group.add(frame);

  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({
      map: signTexture(text, { bg, fg, accent, sub }),
      roughness: 0.48,
      metalness: 0.05,
      envMapIntensity: 0.9
    })
  );
  face.position.z = 0.076;
  group.add(face);

  // 招牌上沿的小灯罩
  if (hood) {
    const lamp = new THREE.Mesh(
      roundedBoxGeometry(width + 0.24, 0.07, 0.2),
      mat(0x1e2224, { roughness: 0.5, metalness: 0.3 })
    );
    lamp.position.set(0, height / 2 + 0.13, 0.11);
    lamp.castShadow = true;
    group.add(lamp);
  }

  return group;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 把一个可拖动对象内部的静态 mesh 按材质合并。
// 对象本身（Group）保留，所以拖动 / 旋转 / 缩放 / 选中逻辑完全不用改；
// 变的只是它内部几十块碎几何合成一两块，draw call 和阴影 pass 一起降下来。
//
// InstancedMesh（树冠叶片）本来就是 1 次绘制，跳过；
// 透明 / 动画 / 多材质的也跳过，免得把 portal 光晕这类东西烘死。

function cleanGeometry(geometry) {
  const src = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const pos = src.getAttribute('position');
  if (!pos) { src.dispose(); return null; }
  const normal = src.getAttribute('normal');
  const uv = src.getAttribute('uv');
  const color = src.getAttribute('color');
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', pos.clone());
  out.setAttribute('normal', normal ? normal.clone()
    : new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  out.setAttribute('uv', uv ? uv.clone()
    : new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  // 关键：街道大部分几何靠顶点色上色（box() 把颜色烘进 color 属性）。
  // 丢了它，merge 之后所有东西都会变成白色。缺的补成白色，属性集必须一致才能合并。
  const white = new Float32Array(pos.count * 3).fill(1);
  out.setAttribute('color', color ? color.clone() : new THREE.BufferAttribute(white, 3));
  if (geometry.groups.length > 0) out.clearGroups();
  src.dispose();
  return out;
}

export function mergeVisualMesh(visual) {
  if (!visual || !visual.isObject3D) return 0;
  visual.updateMatrixWorld(true);
  const inverse = visual.matrixWorld.clone().invert();
  const buckets = new Map();
  const mergedSources = [];   // 只有真正被合并过的原 mesh 才能移除

  visual.traverse((object) => {
    if (!object.isMesh || object.isInstancedMesh || !object.geometry) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    if (mats.length !== 1 || !mats[0] || !mats[0].isMaterial) return;
    const material = mats[0];
    if (material.userData?.noMerge) return;
    // 会动的 / 半透明的先不动，它们靠自己的渲染顺序出效果；
    // 屏幕要留着自己换画面（screens.js 的注册表里握着这块 mesh）
    if (object.userData.animated || object.userData.screenId) return;
    if (material.transparent || material.opacity < 1) return;

    const key = [material.uuid, object.castShadow ? 1 : 0, object.receiveShadow ? 1 : 0,
      object.renderOrder, object.frustumCulled ? 1 : 0].join('|');
    const geometry = cleanGeometry(object.geometry);
    if (!geometry) return;
    const local = new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld);
    geometry.applyMatrix4(local);
    if (!buckets.has(key)) buckets.set(key, { material, objects: [], geometries: [] });
    const bucket = buckets.get(key);
    bucket.geometries.push(geometry);
    bucket.objects.push(object);
  });

  let saved = 0;
  for (const { material, objects, geometries } of buckets.values()) {
    if (geometries.length < 2) {
      // 只有一块：不合并，原来的 mesh 必须留在场景里
      for (const g of geometries) g.dispose();
      continue;
    }
    const merged = mergeGeometries(geometries, false);
    for (const g of geometries) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const first = objects[0];
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.frustumCulled = first.frustumCulled;
    // 选中高亮靠 userData.placeableId，合并后要把标记带过去
    mesh.userData.placeableId = first.userData.placeableId;
    // 记下这块是几块几何合出来的：自检靠它确认"合并真的发生过"，
    // 以前这个字段从来没人写，统计永远是 0，看着像合并没生效
    mesh.userData.merged = objects.length;
    visual.add(mesh);
    mergedSources.push(...objects);
    saved += objects.length - 1;
  }
  for (const object of mergedSources) object.parent?.remove(object);
  return saved;
}

// 街道上所有固定的建筑、道具、小品都合并一遍；用户新摆的家具数量少，保持原样
export function mergeStreetStatics(placeables) {
  let saved = 0;
  for (const entry of placeables.values()) {
    if (entry.kind === 'furniture') continue;
    // 还在等 GLB 的道具先别合并：合出来的碎几何马上会被模型替换掉。
    if (entry.visual.userData?.pendingModel) continue;
    saved += mergeVisualMesh(entry.visual);
  }
  return saved;
}

/* ---------------- 房间：只合并"不会动"的那部分 ----------------
   房间一直没合并，是因为它和街道不一样：灯、屏幕、可拖家具、上下楼的门
   全挂在同一棵树里，一刀切会把它们烘死。
   办法是先分活物和死物：子树里带 placeableId / screenId / animated 的整棵留下，
   其余（墙、地面、天花板、固定柜体、楼梯扶手）收进一个临时组里合掉。
   判断用"整棵子树"而不是节点自己——可拖家具的标记在它自己的根上，
   但屏幕和 portal 的标记位置不一样，只有往下看一遍才稳。 */
export function mergeRoomStatics(group, { placeables, portals } = {}) {
  if (!group || !group.isObject3D) return 0;
  const keep = new Set();
  for (const entry of placeables?.values?.() || []) if (entry.visual) keep.add(entry.visual);
  for (const portal of portals || []) if (portal.mesh) keep.add(portal.mesh);

  const isLive = (node) => {
    let live = false;
    node.traverse((object) => {
      if (live) return;
      // 还在等 GLB 的道具也不能碰：合出来的碎几何马上会被模型替换掉
      if (object.userData?.placeableId || object.userData?.screenId
        || object.userData?.animated || object.userData?.pendingModel) live = true;
    });
    return live;
  };

  const statics = new THREE.Group();
  statics.name = 'room-statics';
  for (const child of group.children.slice()) {
    if (child.isLight) continue;
    if (keep.has(child) || isLive(child)) continue;
    statics.add(child);
  }
  group.add(statics);
  dedupeMaterials(statics);
  return mergeVisualMesh(statics);
}

/* ---------------- 材质去重 ----------------
   一栋楼是几十个 box 拼的，每个 box 各自 new 一份「同色同粗糙度」的材质，
   于是 mergeVisualMesh 按 material.uuid 分桶时一个桶只有一个成员——合了个寂寞。
   这里在合并之前先把参数完全一致的材质收敛成一份：几十分材质变一份，
   同一个桶立刻能装下几十块几何，draw call 与阴影批次一起掉下来。

   只碰不透明、单材质的静态件；贴图按 uuid 比对，所以不同贴图不会被误并。 */

const SIGNATURE_FIELDS = [
  'roughness', 'metalness', 'opacity', 'emissiveIntensity', 'envMapIntensity',
  'alphaTest', 'depthWrite', 'depthTest', 'toneMapped', 'flatShading',
  'transparent', 'side', 'blending', 'vertexColors', 'wireframe', 'premultipliedAlpha'
];
const SIGNATURE_MAPS = [
  'map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap',
  'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'lightMap'
];

function materialSignature(material) {
  const parts = [material.type];
  for (const key of SIGNATURE_FIELDS) {
    const value = material[key];
    if (value === undefined) continue;
    parts.push(`${key}=${typeof value === 'number' ? value.toFixed(4) : value}`);
  }
  // 不是所有材质的 color 都是 THREE.Color：公园里有些自定义材质把颜色存成数组，
  // 直接调 getHexString 会在进公园时整页崩掉
  parts.push(`color=${material.color?.isColor ? material.color.getHexString() : '-'}`);
  parts.push(`emissive=${material.emissive?.isColor ? material.emissive.getHexString() : '-'}`);
  for (const key of SIGNATURE_MAPS) parts.push(`${key}=${material[key]?.uuid || '-'}`);
  return parts.join('|');
}

export function dedupeMaterials(root) {
  if (!root || !root.isObject3D) return { groups: 0, saved: 0 };
  const canonical = new Map();
  const swapped = [];
  root.traverse((object) => {
    if (!object.isMesh || object.isInstancedMesh || !object.material) return;
    // 多材质、会动的、标了别合并的一律不动
    if (Array.isArray(object.material)) return;
    const material = object.material;
    if (material.userData?.noMerge || material.userData?.animated) return;
    if (material.transparent || (material.opacity ?? 1) < 1) return;
    const key = materialSignature(material);
    const keep = canonical.get(key);
    if (!keep) { canonical.set(key, material); return; }
    swapped.push([object, material, keep]);
  });
  for (const [mesh, old, keep] of swapped) {
    mesh.material = keep;
    // 旧材质不主动 dispose：可能还有 InstancedMesh 之类没遍历到的地方引用它。
    // 它没有贴图、没有独立 program，留着也只是几百字节。
  }
  return { groups: canonical.size, saved: swapped.length };
}


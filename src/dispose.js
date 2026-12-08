// 场景切换时的资源回收。
//
// 为什么单独一个文件：街道 / 房间各有一份几乎一样的实现，而两边都漏了同一件事——
// 释放时只 dispose 了 `map`，`emissiveMap`、`normalMap`、`roughnessMap` 全留在显存里。
// 房间每进一次就重建一次，进进出出几回，显存就积了一层再也回不去的贴图。
//
// 规矩：缓存里的材质 / 贴图（userData.shared）一律不碰，那是全场共用的。

const TEXTURE_SLOTS = [
  'map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap',
  'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'lightMap', 'specularMap'
  // envMap 不在此列：环境贴图是全局那一张，谁都不该顺手把它释放了
];

function disposeMaterial(material) {
  if (!material || typeof material.dispose !== 'function') return;
  if (material.userData?.shared) return;
  for (const slot of TEXTURE_SLOTS) {
    const texture = material[slot];
    if (!texture || texture.userData?.shared) continue;
    if (typeof texture.dispose === 'function') texture.dispose();
  }
  material.dispose();
}

export function disposeTree(root) {
  if (!root || !root.isObject3D) return;
  root.traverse((object) => {
    if (object.geometry && typeof object.geometry.dispose === 'function') object.geometry.dispose();
    if (!object.material) return;
    if (Array.isArray(object.material)) object.material.forEach(disposeMaterial);
    else disposeMaterial(object.material);
  });
}

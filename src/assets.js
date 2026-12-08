import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();

// 统一树冠配色：把素材里零散的橙色/杂色面刷成绿→黄绿的渐变，树干保持棕色
function unifyTreeColors(root) {
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    const geometry = object.geometry;
    const colors = geometry.attributes.color;
    const positions = geometry.attributes.position;
    if (!colors || !positions) return;
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    const sizeX = bounds.max.x - bounds.min.x;
    const sizeY = Math.max(bounds.max.y - bounds.min.y, 1e-4);
    const isCrown = sizeX > sizeY * 0.7;
    const color = new THREE.Color();
    for (let i = 0; i < colors.count; i++) {
      if (isCrown) {
        const t = THREE.MathUtils.clamp((positions.getY(i) - bounds.min.y) / sizeY, 0, 1);
        color.setHSL(0.245 - t * 0.015, 0.26 - t * 0.07, 0.17 + t * 0.13, THREE.SRGBColorSpace);
      } else {
        color.setHSL(0.07, 0.3, 0.2, THREE.SRGBColorSpace);
      }
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    colors.needsUpdate = true;
  });
}

const MODELS = {
  tree: { url: '/assets/tree.glb', height: 5.2 },
  shrub: { url: '/assets/shrub.glb', height: 1.35 },
  lamp: { url: '/assets/lamp.glb', height: 3.8 },
  bench: { url: '/assets/bench.glb', height: 1.2 },
  flowerbed: { url: '/assets/flowerbed.glb', height: 0.8 },
  signpost: { url: '/assets/signpost.glb', height: 2.5 },
  rock: { url: '/assets/rock.glb', height: 1 },
  sunflower: { url: '/assets/sunflower.glb', height: 1.9 },
  grass: { url: '/assets/grass-tuft.glb', height: 0.65 }
};

export function loadModel(type) {
  const definition = MODELS[type];
  if (!definition) return Promise.resolve(null);
  if (!cache.has(type)) {
    cache.set(type, loader.loadAsync(definition.url).then((gltf) => {
      const root = gltf.scene;
      if (type === 'tree') unifyTreeColors(root);
      root.traverse((object) => {
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          if (material) {
            material.roughness = Math.max(material.roughness ?? 0.85, 0.78);
            material.metalness = 0;
            material.envMapIntensity = 0.7;
            // 模板会 clone 给场景里所有同类道具，材质是共享的，不能被某棵树 dispose 掉
            material.userData.shared = true;
          }
        }
      });
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const scale = definition.height / Math.max(size.y, 0.001);
      root.scale.setScalar(scale);
      box.setFromObject(root);
      const center = box.getCenter(new THREE.Vector3());
      root.position.x -= center.x;
      root.position.z -= center.z;
      root.position.y -= box.min.y;
      const wrapper = new THREE.Group();
      wrapper.add(root);
      return wrapper;
    }).catch((error) => {
      console.warn(`模型加载失败：${type}`, error);
      return null;
    }));
  }
  return cache.get(type);
}

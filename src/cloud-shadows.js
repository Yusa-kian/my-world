import * as THREE from 'three';

// 地面云影：噪声贴图以 shader 注入方式调制直射光，云影缓缓漂移
// （借鉴 dafeiyu-room 的 cloud-shadows 思路，按本项目场景尺度改写）
const TILE_SIZE = 76;

function makeHash() {
  // 简单可复现的格点哈希
  return (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
}

function makeCloudMap() {
  const size = 128;
  const pixels = new Uint8Array(size * size);
  const hash = makeHash();
  const smooth = (t) => t * t * (3 - 2 * t);
  function noise(u, v, cells, seed) {
    const x = u * cells, y = v * cells;
    const ix = Math.floor(x), iy = Math.floor(y);
    const tx = smooth(x - ix), ty = smooth(y - iy);
    const corner = (dx, dy) => hash(ix + dx + seed, iy + dy + seed);
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(corner(0, 0), corner(1, 0), tx),
      THREE.MathUtils.lerp(corner(0, 1), corner(1, 1), tx), ty
    );
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const density = 0.7 * noise(u, v, 6, 11) + 0.22 * noise(u, v, 13, 23) + 0.08 * noise(u, v, 27, 41);
      pixels[y * size + x] = Math.round(255 * THREE.MathUtils.smoothstep(density, 0.46, 0.67));
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createCloudShadows() {
  let cloudMap = null;
  const offset = { value: new THREE.Vector2() };
  return {
    update(time) {
      offset.value.set(0.31 + time * 0.0065, 0.17 + time * 0.0024);
    },
    apply(material) {
      if (!cloudMap) cloudMap = makeCloudMap();
      const map = { value: cloudMap };
      const previous = material.onBeforeCompile;
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + '|cloud-shadows';
      material.onBeforeCompile = function (shader, renderer) {
        previous?.call(this, shader, renderer);
        shader.uniforms.cloudShadowMap = map;
        shader.uniforms.cloudShadowOffset = offset;
        shader.vertexShader = 'varying vec2 vCloudShadowUv;\n' + shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vec4 cloudWorld = vec4(transformed, 1.0);
           cloudWorld = modelMatrix * cloudWorld;
           vCloudShadowUv = (cloudWorld.xz - cloudWorld.y * vec2(0.46, 0.30)) / ${TILE_SIZE.toFixed(1)};`
        );
        shader.fragmentShader = `varying vec2 vCloudShadowUv;
uniform sampler2D cloudShadowMap;
uniform vec2 cloudShadowOffset;
` + shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           float cloudLight = 1.0 - 0.24 * texture2D(cloudShadowMap, vCloudShadowUv - cloudShadowOffset).r;
           reflectedLight.directDiffuse *= cloudLight;
           reflectedLight.directSpecular *= cloudLight;`
        );
      };
      return material;
    }
  };
}

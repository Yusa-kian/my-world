import * as THREE from 'three';

// 太阳方向（指向太阳）：默认取正午光位，运行时会按时段被 applySky 覆盖
export const SUN_DIRECTION = new THREE.Vector3(0.34, 0.92, 0.22).normalize();

const DEFAULT_SKY = {
  skyZenith: new THREE.Color(0x3170ad),
  skyHorizon: new THREE.Color(0xcfdde6),
  skyGround: new THREE.Color(0x6a6858),
  skySun: new THREE.Color(0xfff8e8),
  sunColor: new THREE.Color(0xfff3e0),
  sunDir: new THREE.Vector3(0.34, 0.92, 0.22).normalize()
};

const SKY_VERTEX = `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// 简化的大气散射：天顶偏蓝、地平线偏白，太阳带圆盘与两级辉光，地平线以下过渡到地雾色
const SKY_FRAGMENT = `
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunColor;
  varying vec3 vDir;

  void main() {
    vec3 dir = normalize(vDir);
    float h = dir.y;

    float t = pow(clamp(h, 0.0, 1.0), 0.55);
    vec3 sky = mix(uHorizon, uZenith, t);

    // 地平线附近的雾霭，压低天空下缘的饱和度
    float haze = exp(-max(h, 0.0) * 7.0);
    sky = mix(sky, uHorizon * 1.03, haze * 0.62);

    float cosA = clamp(dot(dir, uSunDir), 0.0, 1.0);
    sky += uSunColor * pow(cosA, 1600.0) * 7.0;   // 太阳圆盘
    sky += uSunColor * pow(cosA, 70.0) * 0.45;    // 内层辉光
    sky += uSunColor * pow(cosA, 6.0) * 0.12;     // 外层大气散射

    vec3 below = mix(uHorizon, uGround, clamp(-h * 3.2, 0.0, 1.0));
    vec3 color = h > 0.0 ? sky : below;

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function createSky(radius = 160, state = DEFAULT_SKY) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.34, 0.92, 0.22).normalize() },
      uZenith: { value: new THREE.Color(DEFAULT_SKY.skyZenith) },
      uHorizon: { value: new THREE.Color(DEFAULT_SKY.skyHorizon) },
      uGround: { value: new THREE.Color(DEFAULT_SKY.skyGround) },
      uSunColor: { value: new THREE.Color(DEFAULT_SKY.skySun) }
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), material);
  mesh.frustumCulled = false;
  applySky(mesh, state);
  return mesh;
}

// 把当前时段的天光灌进天空球的 uniform
export function applySky(mesh, state) {
  if (!mesh) return;
  const u = mesh.material.uniforms;
  u.uZenith.value.copy(state.skyZenith);
  u.uHorizon.value.copy(state.skyHorizon);
  u.uGround.value.copy(state.skyGround);
  u.uSunColor.value.copy(state.skySun);
  if (state.sunDir) u.uSunDir.value.copy(state.sunDir);
}

/* ---------------- 环境贴图（PMREM） ----------------
   玻璃、水面、车漆的反射靠这张图。时段不同反射色也不同，
   所以每个时段烘一张，按 key 缓存，切回来就不用重算。 */

let pmrem = null;
const envCache = new Map();

function bake(renderer, state) {
  if (!pmrem) {
    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileCubemapShader();
  }

  const envScene = new THREE.Scene();
  const envSky = createSky(120, state);
  envScene.add(envSky);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(140, 40),
    new THREE.MeshBasicMaterial({ color: state.skyGround.clone().multiplyScalar(0.62) })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -3;
  envScene.add(ground);

  // 高亮太阳，作为高光反射的热点
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(9, 16, 12),
    new THREE.MeshBasicMaterial({ color: state.sunColor.clone().multiplyScalar(4.2) })
  );
  sunDisc.position.copy(state.sunDir).multiplyScalar(96);
  envScene.add(sunDisc);

  const target = pmrem.fromScene(envScene, 0.035, 0.5, 300);

  envSky.geometry.dispose();
  envSky.material.dispose();
  ground.geometry.dispose();
  ground.material.dispose();
  sunDisc.geometry.dispose();
  sunDisc.material.dispose();

  return target;
}

export function environmentFor(renderer, key, state) {
  const hit = envCache.get(key);
  if (hit) return hit.texture;
  const target = bake(renderer, state);
  envCache.set(key, target);
  return target.texture;
}

// 兼容旧入口：只用一次默认天空
export function setupEnvironment(renderer, scene) {
  scene.environment = environmentFor(renderer, 'default', DEFAULT_SKY);
  scene.environmentIntensity = 1.0;
  return scene.environment;
}

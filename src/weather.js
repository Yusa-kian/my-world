import * as THREE from 'three';

// 天气：一阵雨，来的时候没人通知你。
//
// 它不改剧本，只改"今天能做什么"：镇上的人不散步了、走得快一点、找屋檐站着，
// 你走进雨里会淋湿——伞是自动撑开的，因为没人愿意淋着。
//
// 雨本身是一批线段，落下的位移全在顶点着色器里算：几何体不动，CPU 不用管 1000 个雨点。

// 晴雨时长按世界小时算（BASE_SCALE=24 时 1 世界小时 = 150 基准秒）。
// 4 小时一天（timeScale=0.25）下：晴 4~9 世界小时（现实 40~90 分钟），
// 雨 1.2~2.8 世界小时（现实 12~28 分钟），一天里 1~2 场雨，不会每两分钟变一次天。
const BASE_WORLD_HOUR = 150;
const CLEAR_MIN = 4.0 * BASE_WORLD_HOUR;
const CLEAR_MAX = 9.0 * BASE_WORLD_HOUR;
const RAIN_MIN = 1.2 * BASE_WORLD_HOUR;
const RAIN_MAX = 2.8 * BASE_WORLD_HOUR;

const AREA = 20;      // 雨域的半径：跟着镜头走，永远围着你
const HEIGHT = 18;
const COUNT = 1800;

const VERT = `
uniform float uTime;
uniform float uOpacity;
attribute float aY0;
attribute float aSpeed;
attribute float aTail;
attribute float aLen;
varying float vAlpha;
void main() {
  vec3 p = position;
  // 下落：在 0..HEIGHT 之间循环，落到地上就回到天上
  float y = mod(aY0 - uTime * aSpeed, ${HEIGHT.toFixed(1)});
  p.y = y - aTail * aLen;
  // 一点风，让雨不是垂直的竖线
  p.x += sin(uTime * 0.55 + aY0 * 0.6) * 0.22 + y * 0.05;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // 贴着地面的头尾淡出，免得雨点"啪"地在地上出现
  vAlpha = uOpacity * smoothstep(0.0, 1.6, y);
}
`;

const FRAG = `
varying float vAlpha;
uniform vec3 uColor;
void main() {
  if (vAlpha <= 0.001) discard;
  gl_FragColor = vec4(uColor, vAlpha);
}
`;

function buildRain() {
  const positions = new Float32Array(COUNT * 2 * 3);
  const y0 = new Float32Array(COUNT * 2);
  const speed = new Float32Array(COUNT * 2);
  const tail = new Float32Array(COUNT * 2);
  const len = new Float32Array(COUNT * 2);

  for (let i = 0; i < COUNT; i += 1) {
    const x = (Math.random() * 2 - 1) * AREA;
    const z = (Math.random() * 2 - 1) * AREA;
    const base = Math.random() * HEIGHT;
    const fall = 11 + Math.random() * 8;
    const length = 0.45 + Math.random() * 0.5;
    for (let k = 0; k < 2; k += 1) {
      const at = (i * 2 + k) * 3;
      positions[at] = x;
      positions[at + 1] = base;
      positions[at + 2] = z;
      y0[i * 2 + k] = base;
      speed[i * 2 + k] = fall;
      tail[i * 2 + k] = k;
      len[i * 2 + k] = length;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aY0', new THREE.BufferAttribute(y0, 1));
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geometry.setAttribute('aTail', new THREE.BufferAttribute(tail, 1));
  geometry.setAttribute('aLen', new THREE.BufferAttribute(len, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(0xc8d8e6) }
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false
  });

  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, material, geometry };
}

// 伞：下雨时自己撑开。不做收伞动作，只是"下起来了就把它举起来"
function buildUmbrella() {
  const group = new THREE.Group();
  const canopy = new THREE.Mesh(
    new THREE.ConeGeometry(0.88, 0.36, 8, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x6f8fa0, roughness: 0.7, side: THREE.DoubleSide, flatShading: true
    })
  );
  canopy.position.y = 0.1;
  canopy.castShadow = true;
  const stick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 1.9, 6),
    new THREE.MeshStandardMaterial({ color: 0x8a7355, roughness: 0.65 })
  );
  stick.position.y = -0.88;
  group.add(canopy, stick);
  group.visible = false;
  group.name = 'umbrella';
  return group;
}

export function createWeather({ scene, camera, timeScale = 1 } = {}) {
  const { mesh, material } = buildRain();
  const group = new THREE.Group();
  group.name = 'rain';
  group.add(mesh);
  group.rotation.z = 0.05;
  scene.add(group);

  let scale = Number.isFinite(Number(timeScale)) && Number(timeScale) > 0 ? Number(timeScale) : 1;
  let mode = 'clear';
  let target = 0;
  let value = 0;         // 0..1，雨有多大（渐入渐出用）
  // 变天的倒计时，单位基准毫秒——随 timeScale 缩放以对齐世界时钟。
  // 第一场雨在 1.5~3 世界小时后落下来，不会刚开播半分钟就下。
  let timer = (1.5 + Math.random() * 1.5) * BASE_WORLD_HOUR * 1000;
  let windGust = 0;

  // 伞挂在主角身上，但由天气决定要不要举起来
  const umbrella = buildUmbrella();
  let umbrellaHost = null;
  let umbrellaIn = 0;

  function schedule() {
    timer = (mode === 'rain'
      ? RAIN_MIN + Math.random() * (RAIN_MAX - RAIN_MIN)
      : CLEAR_MIN + Math.random() * (CLEAR_MAX - CLEAR_MIN)) * 1000;
  }

  function set(next, { instant = false } = {}) {
    if (next !== 'clear' && next !== 'rain') return state();
    mode = next;
    target = next === 'rain' ? 1 : 0;
    if (instant) value = target;
    schedule();
    return state();
  }

  function toggle(options) {
    return set(mode === 'rain' ? 'clear' : 'rain', options);
  }

  // indoor：室内只看窗外，没有雨点落在你头上
  function tick(dt, { center = null, indoor = false } = {}) {
    timer -= dt * 1000 * scale;
    if (timer <= 0) set(mode === 'rain' ? 'clear' : 'rain');

    // 雨来得很慢，走得也慢：6 秒入、9 秒出，不会"啪"一下开始
    const rate = target > value ? dt / 6 : dt / 9;
    if (value !== target) {
      value += Math.sign(target - value) * Math.min(Math.abs(target - value), rate);
      value = Math.max(0, Math.min(1, value));
    }

    const wet = value > 0.001;
    mesh.visible = wet && !indoor;
    material.uniforms.uOpacity.value = value * 0.55;

    // 雨点自己往下掉；风偶尔大一下，整片雨跟着歪
    windGust = Math.sin(performance.now() * 0.00013) * 0.03;
    group.rotation.z = 0.05 + windGust;
    material.uniforms.uTime.value += dt;

    if (center) {
      group.position.set(center.x, 0, center.z);
    } else if (camera) {
      group.position.set(camera.position.x, 0, camera.position.z);
    }

    // 伞
    if (umbrellaHost && !umbrella.parent) umbrellaHost.add(umbrella);
    // 屋里不撑伞：一进门就收，不做收伞动画
    if (indoor) {
      umbrellaIn = 0;
    } else if (value > 0.22) {
      umbrellaIn = Math.min(1, umbrellaIn + dt / 0.45);
    } else {
      umbrellaIn = Math.max(0, umbrellaIn - dt / 0.35);
    }
    umbrella.visible = umbrellaIn > 0.01;
    umbrella.scale.setScalar(0.5 + 0.5 * umbrellaIn);
    umbrella.position.y = 2.35 + (1 - umbrellaIn) * 0.5;
    return state();
  }

  function state() {
    return {
      mode,
      value: +value.toFixed(2),
      raining: mode === 'rain',
      intensity: +value.toFixed(2),
      // 还有多久变天（现实秒）：给大脑一个"要不要现在出门"的依据
      eta: Math.max(0, Math.round(timer / (1000 * scale))),
      umbrella: umbrellaIn > 0.5,
      wet: +(value * 100).toFixed(0)
    };
  }

  return {
    group,
    umbrella,
    set,
    toggle,
    tick,
    state,
    setTimeScale(next) {
      const v = Number(next);
      if (Number.isFinite(v) && v > 0) scale = v;
      return scale;
    },
    // 主角是谁由外面决定：伞要跟着他走
    attach(host) { umbrellaHost = host; },
    get value() { return value; }
  };
}

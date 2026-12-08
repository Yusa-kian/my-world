import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { loadLayout, saveLayout, resetLayout, getApproachSpawn, roomScope } from './layout.js';
import { buildStreet, buildRoom } from './scenes.js';
import { createPlaceholderCharacter, animateCharacter } from './player.js';
import { createCompanion } from './companion.js';
import { attachActor } from './actor.js';
import { createRelationship, HEART_THRESHOLD } from './relationship.js';
import { createRomance } from './romance.js';
import { createFoxAutonomy } from './fox-autonomy.js';
import { createWorldClock, WORLD_SCALE, worldRatio } from './world-clock.js';
import { createRoraBrain } from './companion-brain.js';
import { createDialogueBrain } from './dialogue-brain.js';
import { loadWorldState, getWorldState, patchWorldState, SCHEMA_VERSION } from './world-state.js';
import { readSession, writeSession } from './session.js';
import { createSky, setupEnvironment, SUN_DIRECTION, applySky, environmentFor } from './environment.js';
import { FURNITURE, CATEGORIES, furnitureDef } from './furniture.js';
import {
  resetScreens, listScreens, getScreen, bindScreen, playOnCinema, pickLocalVideo, resetScreen
} from './screens.js';
import { createCodeScreen } from './codescreen.js';
import { createWorkbench } from './workbench.js';
import { createFilm } from './film.js';
import { createLive } from './live.js';
import { createVoice } from './voice.js';
import { createQwenTts } from './qwen-tts.js';
import { createBrain } from './brain.js';
import { createLifeBrain } from './life-brain.js';
import { createAudio } from './audio.js';
import { FogField, createFogLayer } from './fog.js';
import { createMinimap, doorPoint } from './minimap.js';
import { PERIODS, periodByKey, periodByHour } from './daynight.js';
import { createNPCs } from './npc.js';
import { createShopFloor, createShopper, createWallet, createPantry, GOODS, COIN } from './shop.js';
import { createNeeds, foodValue } from './needs.js';
import { createEconomy } from './economy.js';
import { createMemory } from './memory.js';
import { createReflection } from './reflection.js';
import { createImpressions } from './impression.js';
import { disposeTree } from './dispose.js';
import { createWeather } from './weather.js';

// 最终调色：轻微镜头色散 + S 曲线 + 冷暖分离 + 暗角 + 胶片颗粒，往照片感靠
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 1.0 },
    uGrain: { value: 0.014 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uWarm: { value: 0.03 }
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uWarm; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 ca = d * r2 * 0.01;
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + ca).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - ca).b;

      c = mix(c, c * c * (3.0 - 2.0 * c), 0.16);

      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += uWarm * (l - 0.45) * vec3(1.0, 0.5, -0.3);
      // 轻微提饱和：之前是往下压，整体发灰发闷
      c = mix(vec3(l), c, 1.03);
      c += 0.003;

      // 暗角只做「贴边一点点」，从 0.62 半径才开始压，最多压 18%：
      // 之前从 0.22 就开始、四角直接砍半，街上稍远一点就发黑
      float v = 1.0 - smoothstep(0.62, 1.08, sqrt(r2) * uVignette);
      c *= mix(1.0, v, 0.18);

      float g = hash(vUv * uRes + uTime) - 0.5;
      c += g * uGrain * (0.3 + 0.7 * smoothstep(0.0, 0.4, l));
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`
};

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
// 7×24 直播挂机防显存上下文丢失白屏：阻止默认丢弃并在恢复时上报状态
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  fetch('/api/log', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ level: 'warn', source: 'webgl', message: 'webglcontextlost' })
  }).catch(() => {});
}, false);
renderer.domElement.addEventListener('webglcontextrestored', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
}, false);
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// 阴影不每帧重画：这张图上全是静态房子，真正会动的只有几个人。
// 隔帧更新一次，阴影 pass 的一半批次就省下来了（人走动时肉眼看不出一帧的延迟）。
renderer.shadowMap.autoUpdate = false;
// 一帧里 composer 会渲染好几遍（阴影、主画面、bloom、合成），
// three 默认每次 render 都把 info 清零，读出来永远只剩最后一遍。
// 关掉自动清零，改成每帧开头手动 reset，才能拿到"这一帧一共花了多少"。
renderer.info.autoReset = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const composer = new EffectComposer(renderer);
composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const gradePass = new ShaderPass(GradeShader);
gradePass.uniforms.uRes.value.set(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d3d8);
scene.fog = new THREE.Fog(0xc5d0d7, 40, 118);

const sky = createSky(160);
scene.add(sky);

let frustum = 29;
// 窗口高度可能被拉成 0，别让正交相机拿到 Infinity/NaN
function safeAspect() {
  return Math.max(0.2, window.innerWidth / Math.max(1, window.innerHeight));
}
let aspect = safeAspect();
// 机位沿等距视角方向后退的倍数（正交投影下不改变构图，只避免近裁剪切地面）
const CAM_BACK = 3.4;
// 第三人称：等距正交相机；第一人称：头部透视相机
const camera = new THREE.OrthographicCamera(
  -frustum * aspect / 2, frustum * aspect / 2,
  frustum / 2, -frustum / 2, 0.1, 900
);
const fpCamera = new THREE.PerspectiveCamera(74, aspect, 0.08, 900);
// 坐下专用机位：工作台前是过肩镜头，影院座椅上是"坐在座位上看巨幕"
const seatCamera = new THREE.PerspectiveCamera(52, aspect, 0.05, 260);
let seatFocus = null;     // { kind: 'work'|'cinema', seat, screenId }
let seatFill = null;      // 影院里补的那盏幕布反光
let viewMode = 'third';   // 'third' | 'first'
let activeCamera = camera;
let fpYaw = 0;            // 第一人称水平朝向
let fpPitch = 0;          // 第一人称俯仰
const camTarget = new THREE.Vector3();

setupEnvironment(renderer, scene);

// 天气：一阵雨会自己来。它不写剧本，只改"今天能做什么"
const weather = createWeather({ scene, camera, timeScale: worldRatio(WORLD_SCALE) });

const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
// 环境光遮蔽：让墙体交接、物件与地面接触处出现真实的暗部
const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
// 雾层是贴地的一张平面，AO 会把它当成"紧贴地面的遮挡物"，把整片地面算成黑阴影。
// 算 AO 的那一遍先把它藏起来，颜色缓冲里已经画过了，不影响雾本身。
const gtaoRenderBase = gtaoPass.render.bind(gtaoPass);
gtaoPass.render = (...args) => {
  const wasVisible = fogLayer ? fogLayer.visible : false;
  if (fogLayer) fogLayer.visible = false;
  gtaoRenderBase(...args);
  if (fogLayer) fogLayer.visible = wasVisible;
};
gtaoPass.output = GTAOPass.OUTPUT.Default;
gtaoPass.updateGtaoMaterial({ radius: 1.9, distanceExponent: 1.6, thickness: 2.0, scale: 1.1, samples: 16 });
gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
gtaoPass.blendIntensity = 1.0;
// AO 是把整个画面按深度重算一遍暗部，迷雾层再厚也挡不住它——
// 被雾盖住的建筑会在雾面上留下一圈"鬼影"，等于把没探索的区域透了底。
// 这个场景的接地感主要靠 contactShadowTexture 的贴图假阴影，AO 收益很小，
// 所以直接关掉；哪天要做"迷雾之上仍保留 AO"，得把它挪到雾层之前单独合成。
gtaoPass.enabled = false;
composer.addPass(gtaoPass);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.16, 0.72, 1.02);
composer.addPass(bloomPass);
composer.addPass(gradePass);
composer.addPass(new OutputPass());

function applyFrustum() {
  camera.left = -frustum * aspect / 2;
  camera.right = frustum * aspect / 2;
  camera.top = frustum / 2;
  camera.bottom = -frustum / 2;
  camera.updateProjectionMatrix();
}

// ——— 视角：第三人称等距 / 第一人称头部 ———
const EYE_HEIGHT = 1.55;      // 第一人称视点高度（角色归一到 2 米）
let fpLocked = false;         // 鼠标是否已锁定用来转头

function setView(mode) {
  if (mode !== 'third' && mode !== 'first') return;
  if (mode === viewMode) return;
  if (seatFocus) exitSeatFocus();
  if (editing) toggleEdit();  // 编辑需要俯视全局，切视角先退出编辑
  viewMode = mode;
  if (mode === 'first') {
    // 从第三人称的"屏幕上方"顺滑接过来，不突然转身
    fpYaw = Math.atan2(forward.x, forward.z);
    fpPitch = 0;
    player.visible = false;   // 别让自己的后脑勺挡住视线
    renderer.domElement.requestPointerLock?.();
  } else {
    player.visible = true;
    forward.copy(BASE_FORWARD);
    right.copy(BASE_RIGHT);
    if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
  }
  activeCamera = mode === 'first' ? fpCamera : camera;
  renderPass.camera = activeCamera;
  toast(mode === 'first' ? '第一人称 · 鼠标转头，Esc 退出' : '第三人称 · 等距视角');
}

function toggleView() {
  setView(viewMode === 'first' ? 'third' : 'first');
}

/* ---------------- 直播画面：只留一个说话气泡 ---------------- */

// 观众看到的那一屏：没有 HUD、没有小地图、没有提示行，也没有"E 继续"。
// 玩法一点没变——按键照旧，只是不显示；想看数据按 K 就回来。
// 相机顺带推近一点：等距 1:1 的构图是给操作留的余量，不是给镜头留的。
let cinema = document.body.classList.contains('cinema');
let dialogHold = 0;
let autoChoiceTimer = 0;
let autoLineTimer = 0;

function setCinema(on, { quiet = false } = {}) {
  const next = Boolean(on);
  if (next === cinema) return cinema;
  cinema = next;
  document.body.classList.toggle('cinema', cinema);
  // 退出时把没念完的半句停掉，别让它在操作界面上又飘出来
  if (!cinema) voice.stop();
  applyCinemaTags();
  if (!quiet) toast(cinema ? '直播画面 · 按 K 回到操作界面' : '回到操作界面');
  return cinema;
}

// 名牌是挂在人物身上的 3D 精灵，不是 DOM——藏 HUD 那套 CSS 管不到它，得自己去关。
function applyCinemaTags() {
  npcs?.group?.traverse((object) => {
    if (object.isSprite && object.name === 'npc-name') object.visible = !cinema;
  });
}

// 镜头往哪儿看：独自待着就看自己；有人说话就把视线偏向说话的那个人。
// 0.65 不是随手写的——取中点会让两个人各占一半，观众反而不知道在看谁。
const cinemaLook = new THREE.Vector3();
function cinemaTarget() {
  cinemaLook.copy(player.position);
  if (!dialog) return cinemaLook;
  const other = dialog.npc?.rora ? companion.position : dialog.npc?.mesh?.position;
  if (!other) return cinemaLook;
  cinemaLook.set(
    player.position.x * 0.35 + other.x * 0.65,
    player.position.y,
    player.position.z * 0.35 + other.z * 0.65
  );
  return cinemaLook;
}

// 直播时对话自己往下走：观众没法替你按 E。
// 按字数估一拍，念完再留半秒；普通界面下不接管，免得抢你的手。
function tickDialogHold(dt) {
  if (autoMode) { dialogHold = 0; return; }
  if (!dialog || !cinema) { dialogHold = 0; return; }
  dialogHold += dt;
  const line = dialog.lines[dialog.index] || '';
  if (dialogHold < 1.3 + line.length * 0.2) return;
  dialogHold = 0;
  advanceDialog();
}

// 鼠标锁定后用移动差量转头；方向键是给不方便锁鼠标时的备选
function lookBy(dx, dy) {
  if (viewMode !== 'first') return;
  fpYaw -= dx * 0.0024;
  fpPitch = THREE.MathUtils.clamp(fpPitch - dy * 0.0024, -1.35, 1.35);
}

// ——— 坐下后的机位：工作台 / 影院 ———
const seatPoint = new THREE.Vector3();
const seatLook = new THREE.Vector3();

function biggestScreen() {
  const list = listScreens();
  if (!list.length) return null;
  return list.reduce((best, item) => (item.width > best.width ? item : best), list[0]);
}

// 工作看自己桌上的主屏，影院看那块最大的幕
function screenForSeat(kind) {
  if (kind === 'work') return getScreen('电脑主屏') || getScreen('巨幕显示器') || biggestScreen();
  return biggestScreen();
}

function enterSeatFocus(kind, seat) {
  if (viewMode === 'first') setView('third');
  const screen = screenForSeat(kind);
  seatFocus = { kind, seat, screenId: screen?.id ?? null, ready: false };
  // 两种座位都是"从背后看人"：工作台看他的后背和屏幕，影院看两个人的后脑勺和巨幕
  player.visible = true;
  // 影院里唯一的光是银幕，人背对着光会很黑。在观众后方补一盏冷调轮廓光，
  // 从背后擦过头发和肩膀——既能看清是谁，又不会把影厅照亮变假
  if (kind === 'cinema') {
    seatFill = new THREE.PointLight(0xd6e4f5, 9, 14, 2);
    seatFill.position.set(seat.x, 2.75, seat.z + 2.1);
    scene.add(seatFill);
  }
}

function exitSeatFocus() {
  if (!seatFocus) return;
  seatFocus = null;
  if (seatFill) {
    scene.remove(seatFill);
    seatFill.dispose();
    seatFill = null;
  }
  player.visible = viewMode !== 'first';
  if (viewMode === 'third') {
    activeCamera = camera;
    renderPass.camera = camera;
  }
}

function updateSeatFocus(dt) {
  if (!seatFocus) return;
  const entry = seatFocus.screenId ? getScreen(seatFocus.screenId) : null;
  if (entry?.mesh) {
    entry.mesh.updateWorldMatrix(true, false);
    entry.mesh.getWorldPosition(seatLook);
  } else {
    seatLook.set(seatFocus.seat.x, 1.5, seatFocus.seat.z - 2.4);
  }
  const rot = player.rotation.y;
  const fx = Math.sin(rot);
  const fz = Math.cos(rot);
  const rx = Math.cos(rot);
  const rz = -Math.sin(rot);
  const work = seatFocus.kind === 'work';
  // 工作：斜后方过肩，机位抬高越过他头顶，人在画面右下、屏幕占大半
  // 影院：退到两人正后方的高处，两个人的背影在下缘，巨幕占上半部分
  const back = work ? 2.55 : 3.8;
  const side = work ? -1.55 : 0;
  const height = work ? 2.95 : 2.9;
  // 影院以两人中点为轴，别把谁挤到画框外面
  const pairX = (!work && companion.visible && companionSeat)
    ? (player.position.x + companion.position.x) / 2
    : player.position.x;
  const pairZ = (!work && companion.visible && companionSeat)
    ? (player.position.z + companion.position.z) / 2
    : player.position.z;
  seatPoint.set(
    pairX - fx * back + rx * side,
    height,
    pairZ - fz * back + rz * side
  );
  const fov = work ? 43 : 46;
  if (work) {
    // 视线瞄主屏略偏右：主角被推到画面左下，正中间的代码不被后脑勺盖住
    seatLook.x += 0.7;
    seatLook.y -= 0.04;
  } else {
    // 影院把视线压到屏幕中线以下：屏幕在上，人头在下，才像"坐在后面看他们"
    seatLook.y -= 1.15;
    seatLook.x = pairX;
  }
  if (Math.abs(seatCamera.fov - fov) > 0.01) {
    seatCamera.fov = fov;
    seatCamera.updateProjectionMatrix();
  }
  // 第一帧直接切过去，像剪了一刀；之后跟着人物轻微跟拍
  if (!seatFocus.ready) {
    seatCamera.position.copy(seatPoint);
    seatFocus.ready = true;
  } else {
    seatCamera.position.lerp(seatPoint, 1 - Math.exp(-7 * dt));
  }
  seatCamera.lookAt(seatLook);
}

// 日光为主、天光为辅：太阳偏暖，天空/补光偏冷，形成冷暖分离
const hemi = new THREE.HemisphereLight(0xb8d2e8, 0x6a6350, 0.52);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffeed6, 2.55);
sun.position.copy(SUN_DIRECTION).multiplyScalar(60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -34;
sun.shadow.camera.right = 34;
sun.shadow.camera.top = 34;
sun.shadow.camera.bottom = -34;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 170;
sun.shadow.bias = -0.00035;
sun.shadow.normalBias = 0.025;
sun.shadow.radius = 3;
scene.add(sun);
scene.add(sun.target);
// 补光：永远来自太阳的反方向，把背光面从死黑里拉回来
const fill = new THREE.DirectionalLight(0x9db6d6, 0.2);
fill.position.set(-22, 24, -12);
scene.add(fill);

const titleEl = document.getElementById('sceneTitle');
const hintEl = document.querySelector('.hint');
const editPanel = document.getElementById('editPanel');
const selectedInfo = document.getElementById('selectedInfo');
const toastEl = document.getElementById('toast');
const dialogEl = document.getElementById('dialog');
const dialogNameEl = document.getElementById('dialogName');
const dialogRoleEl = document.getElementById('dialogRole');
const dialogTextEl = document.getElementById('dialogText');
const dialogChoicesEl = document.getElementById('dialogChoices');
const fadeEl = document.getElementById('fade');

let layout = loadLayout();
let currentScene = 'street';
let lastStreetSpot = { x: 0, z: 0 };
let world = null;
let streetWorld = null;
let editing = false;
let selectedId = null;
let dragging = false;
let returnBuildingId = null;
let roomVariant = 'house';
let roomLabel = '屋内';
let roomBuildingId = null;   // 当前在谁的房间里（决定楼层怎么切）
let roomFloor = 0;           // 0 = 一层，1 = 二层
let portalCooldown = 0;
let toastTimer = null;
let npcs = null;          // 镇上的居民，只在街道出现
let nearNpc = null;       // 玩家身边可交谈的那位
let nearRora = false;     // rora 也在旁边（而且比那位更近）时，E 先跟她说话
let dialog = null;        // 当前对话：{ npc, index }
let fadeTimer = null;

/* ---------------- 迷雾 / 小地图 / 探索 ---------------- */
const fogField = new FogField({ minX: -72, maxX: 72, minZ: -46, maxZ: 50, cell: 2 });
let fogLayer = null;
let fogRestored = false;
let fogTicker = 0;
let fogSaveTicker = 0;
let fogSavedRevision = -1;
let mmTicker = 0;
const discovered = new Set();
const avoidCells = new Set();
let autoWalk = null;

const minimapCanvas = document.getElementById('minimap');
const minimap = minimapCanvas ? createMinimap(minimapCanvas, { layout, field: fogField }) : null;
const mmPct = document.getElementById('mmPct');
const mmLabel = document.getElementById('mmLabel');

/* ---------------- 昼夜 ---------------- */
let currentPeriod = 'day';
const clockEl = document.getElementById('clock');

// 光照状态：所有随时间段变化的量都收进一个扁平对象，
// 切时段时在 from → to 之间插值，避免灯光"啪"一下跳过去。
function makeLightState() {
  return {
    sunDir: new THREE.Vector3(0, 1, 0),
    sunColor: new THREE.Color(), sunI: 1,
    hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), hemiI: 1,
    skyZenith: new THREE.Color(), skyHorizon: new THREE.Color(),
    skyGround: new THREE.Color(), skySun: new THREE.Color(),
    bg: new THREE.Color(), fogColor: new THREE.Color(), fogNear: 1, fogFar: 1,
    fogTint: new THREE.Color(),
    env: 1, exposure: 1, bloom: 0.16,
    warm: 0.02, vignette: 1, grain: 0.012, fill: 0.18, lamp: 0
  };
}

function stateFromPeriod(p, out) {
  out.sunDir.set(p.sunDir[0], p.sunDir[1], p.sunDir[2]).normalize();
  out.sunColor.setHex(p.sun); out.sunI = p.sunI;
  out.hemiSky.setHex(p.hemiSky); out.hemiGround.setHex(p.hemiGround); out.hemiI = p.hemiI;
  out.skyZenith.setHex(p.skyZenith); out.skyHorizon.setHex(p.skyHorizon);
  out.skyGround.setHex(p.skyGround); out.skySun.setHex(p.skySun);
  out.bg.setHex(p.bg); out.fogColor.setHex(p.fog); out.fogNear = p.fogNear; out.fogFar = p.fogFar;
  out.fogTint.setHex(p.fogTint);
  out.env = p.env; out.exposure = p.exposure; out.bloom = p.bloom;
  out.warm = p.warm; out.vignette = p.vignette; out.grain = p.grain;
  out.fill = p.fill; out.lamp = p.lamp;
  return out;
}

function copyLightState(src, dst) {
  dst.sunDir.copy(src.sunDir);
  for (const key of ['sunColor', 'hemiSky', 'hemiGround', 'skyZenith', 'skyHorizon', 'skyGround', 'skySun', 'bg', 'fogColor', 'fogTint']) {
    dst[key].copy(src[key]);
  }
  for (const key of ['sunI', 'hemiI', 'fogNear', 'fogFar', 'env', 'exposure', 'bloom', 'warm', 'vignette', 'grain', 'fill', 'lamp']) {
    dst[key] = src[key];
  }
  return dst;
}

function mixInto(a, b, t, out) {
  out.sunDir.copy(a.sunDir).lerp(b.sunDir, t).normalize();
  for (const key of ['sunColor', 'hemiSky', 'hemiGround', 'skyZenith', 'skyHorizon', 'skyGround', 'skySun', 'bg', 'fogColor', 'fogTint']) {
    out[key].copy(a[key]).lerp(b[key], t);
  }
  for (const key of ['sunI', 'hemiI', 'fogNear', 'fogFar', 'env', 'exposure', 'bloom', 'warm', 'vignette', 'grain', 'fill', 'lamp']) {
    out[key] = a[key] + (b[key] - a[key]) * t;
  }
  return out;
}

// 把状态灌进真实的灯光 / 后期参数
function applyLightState(s) {
  // 房间里有自己的布光：户外那一套光强（尤其正午的太阳）直接套进室内会把画面冲成一片白，
  // 所以室内只保留「色调随时段变」，强度和曝光都按固定比例缩下来
  // 公园也是 room，但头顶是天空：光强按户外算，别把正午压成室内亮度
  const openAir = world?.kind === 'room' && world.openAir;
  const inRoom = world?.kind === 'room' && !openAir;
  const k = inRoom ? 0.32 : 1;
  sun.color.copy(s.sunColor);
  sun.intensity = s.sunI * k;
  hemi.color.copy(s.hemiSky);
  hemi.groundColor.copy(s.hemiGround);
  hemi.intensity = s.hemiI * (inRoom ? 0.9 : 1);
  fill.intensity = s.fill;
  fill.position.set(-s.sunDir.x * 40, 26, -s.sunDir.z * 40);
  scene.environmentIntensity = s.env * (inRoom ? 0.47 : 1);
  renderer.toneMappingExposure = s.exposure * (inRoom ? 0.78 : 1);
  if (inRoom) {
    // 室内没有天空光，晚上全靠灯：按时段的「开灯程度」给一个下限，
    // 不然 22 点进超市是伸手不见五指
    const lit = s.lamp ?? 0;
    hemi.intensity = Math.max(hemi.intensity, 0.42 + 0.3 * lit);
    renderer.toneMappingExposure = Math.max(renderer.toneMappingExposure, 0.9 + 0.18 * lit);
  }
  bloomPass.strength = s.bloom;
  gradePass.uniforms.uWarm.value = s.warm;
  gradePass.uniforms.uVignette.value = s.vignette;
  gradePass.uniforms.uGrain.value = s.grain;
  applySky(sky, s);
  if (currentScene === 'street' || openAir) {
    if (!scene.background?.isColor) scene.background = new THREE.Color(s.bg);
    scene.background.copy(s.bg);
  }
  // 远景雾只给街道：公园只有二十几米见方，加雾等于把草地洗成一片白
  if (currentScene === 'street') {
    if (scene.fog) {
      scene.fog.color.copy(s.fogColor);
      scene.fog.near = s.fogNear;
      scene.fog.far = s.fogFar;
    } else {
      scene.fog = new THREE.Fog(s.fogColor.getHex(), s.fogNear, s.fogFar);
    }
  }
  if (fogLayer) fogLayer.material.color.copy(s.fogTint);
  world?.setLampGlow?.(s.lamp);
}

// 雨落在光和雾上：太阳被云挡住，曝光压下来，色温往冷里推，雾更近一截。
// 做法是"先按此刻时段把光摆正，再往上叠一层雨"，这样切时段和下雨互不打架。
let lastWet = -1;
const rainGrey = new THREE.Color();
function applyWeather(force = false) {
  const wet = weather.value;
  if (!force && Math.abs(wet - lastWet) < 0.004) return;
  lastWet = wet;
  applyLightState(lightState);
  if (wet <= 0.001) return;
  const s = lightState;
  renderer.toneMappingExposure *= 1 - wet * 0.24;
  sun.intensity *= 1 - wet * 0.62;
  hemi.intensity *= 1 - wet * 0.1;
  gradePass.uniforms.uWarm.value = s.warm - wet * 0.1;
  // 湿地面的反光更强，高光糊成一片——靠 bloom 抬一点，比给地面换材质便宜
  bloomPass.strength = s.bloom * (1 + wet * 0.5);
  // 阴天不是"加一层灰"，是把颜色抽掉：任何时段都该变淡、变闷，夜里也一样
  const desat = (color) => {
    const lum = color.r * 0.3 + color.g * 0.59 + color.b * 0.11;
    rainGrey.setRGB(lum, lum, lum).multiplyScalar(0.92);
    color.lerp(rainGrey, wet * 0.55);
  };
  if (scene.background?.isColor) desat(scene.background);
  if (currentScene === 'street' && scene.fog) {
    scene.fog.near = s.fogNear * (1 - wet * 0.28);
    scene.fog.far = s.fogFar * (1 - wet * 0.22);
    desat(scene.fog.color);
  }
}

const lightState = makeLightState();
const lightFrom = makeLightState();
const lightTo = makeLightState();
let periodT = 1;

function swapEnvironment(key) {
  scene.environment = environmentFor(renderer, key, lightState);
}

// 只调光与大气；房间里有自己的布光，所以只在街道生效
function applyPeriod(key, { silent = false, instant = false } = {}) {
  const p = periodByKey(key);
  if (!p) return null;
  copyLightState(lightState, lightFrom);
  stateFromPeriod(p, lightTo);
  currentPeriod = p.key;
  if (instant) {
    copyLightState(lightTo, lightState);
    applyLightState(lightState);
    swapEnvironment(p.key);
    if (p.key === 'dawn' && !silent) dailySettle();
    periodT = 1;
  } else {
    periodT = 0;
  }
  if (clockEl) clockEl.textContent = `${p.name} ${worldClock?.label || `${String(p.hour).padStart(2, '0')}:00`}`;
  // 对话中按 T 换时段，台词也跟着换成那个时间段该说的话。
  // rora / 蛋没有 memory，得走各自对话框带来的 refresh。
  if (dialog) {
    const fresh = dialog.refresh?.(p.key);
    if (fresh?.length) {
      dialog.lines = fresh;
      dialog.index = 0;
      // 直播自动翻页的计时要归零：否则新第一句会沿用上一句的进度被秒跳；
      // 旧句语音也要停，不然字幕换了、声音还在念上一时段那句。
      dialogHold = 0;
      voice.stop();
      setDialogText(fresh[0]);
      speakDialogLine(dialog.who, fresh[0], dialog.isRora);
    }
  }
  if (!silent) toast(`${p.name} · ${String(p.hour).padStart(2, '0')}:00`);
  syncAudioScene();
  // 按 T 直接跳时段时，雨的调子会被重新摆正的光冲掉，这里补叠回去
  if (instant) applyWeather(true);
  return p;
}

// 每帧推进时段过渡（约 1.2 秒走完）
function tickPeriod(dt) {
  if (periodT >= 1) return;
  periodT = Math.min(1, periodT + dt / 1.2);
  const e = periodT * periodT * (3 - 2 * periodT);
  mixInto(lightFrom, lightTo, e, lightState);
  applyLightState(lightState);
  // 时段过渡会把雨的调子盖掉，过渡期间每帧重新叠一次
  if (weather.value > 0.001) applyWeather(true);
  if (periodT >= 1) swapEnvironment(currentPeriod);
}

// 每天清晨一笔房租水电：钱要有出口，工作台挣的才有着落
function worldDayKey() {
  const date = new Date(2026, 10, 16);
  date.setDate(date.getDate() + Math.max(0, (worldClock?.day || 1) - 1));
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function rentKey() {
  return worldDayKey();
}

function chargeRent() {
  if (rentStamp === rentKey()) return false;
  rentStamp = rentKey();
  saveRentStamp(rentStamp);
  const rent = 30;
  if (wallet.spend(rent, '房租水电')) {
    toast(`清晨 · 房租水电 -${rent} 币`);
  } else {
    toast(`房租水电还差 ${rent - wallet.coins} 币，先欠着`);
  }
  renderWalletHud();
  return true;
}

// rora 的一天。单独拎出来是因为自检也要走这一条：
// 工钱从咖啡馆的钱袋里出，伙食费进面包房，然后把昨天的账抹平——
// 挣多了存起来，花超了多接一班。这就是"收支平衡"：不是不让她挣钱，是不让她凭空挣钱。
function settleRoraDay(options = {}) {
  return roraLife.settle({
    wage: 52,
    employer: (want) => economy.payWage('cafe', want, 'rora 的工钱'),
    fixed: 10,
    fixedReason: '水电',
    today: worldDayKey(),
    ...options
  });
}

// 每天清晨一起结算：房租、存款利息、rora 的一天、店主的进货
// 钱在镇里转一圈：她的工钱从咖啡馆来，早餐钱进面包房，店主的进货款又散出去
function dailySettle() {
  if (!chargeRent()) return null;
  const interest = economy.payInterest({ today: worldDayKey() });
  if (interest.paid > 0) toast(`存款利息 +${interest.paid} 币 · 存了 ${interest.savings} 币`);

  // rora 的一天：工钱从咖啡馆的钱袋里真出，早饭钱真进面包房。
  const roraDay = settleRoraDay();
  if (roraDay.ok) {
    roraLife.memory.note('gained', { amount: roraDay.wage });
    if (roraDay.correctedBy === 'save' && roraDay.corrected > 0) {
      toast(`rora 把这个月多出来的 ${roraDay.corrected} 币存起来了`);
    } else if (roraDay.correctedBy === 'overtime' && roraDay.corrected > 0) {
      toast(`rora 说钱不够花，昨天多接了一班 +${roraDay.corrected}`);
    }
  }

  // 店主按自己的钱袋补货：钱多的店补得勤，钱少的店货架就空着
  for (const shop of economy.state().shops) {
    const budget = economy.stockBudget(shop.id);
    if (budget < 40) continue;
    // 只补当前这间店（其他店的场景没建，补不了；先记一笔进货支出）
    if (shop.id === roomBuildingId && shopFloor) {
      const result = shopFloor.restock(budget);
      if (result.added) economy.spendStock(shop.id, result.cost);
    }
  }
  renderBankPanel();
  // 每天一次：把今天经过的事揉成一句"心里的想法"，写进两个人的记忆。
  // 不 await —— 结账不该等 AI，失败也只是少一句反思，不挡日子。
  settleReflection();
  return { interest, rora: roraWallet.coins };
}

// 睡前那一句。两人的话一次生成，省一半调用。
// 惰性创建：这段代码在模块里出现得比 freshWorld 早，立即读会踩 TDZ。
let reflectionBrain = null;
function getReflectionBrain() {
  if (!reflectionBrain) reflectionBrain = createReflection({ enabled: !freshWorld });
  return reflectionBrain;
}
let lastReflectionDay = '';
async function settleReflection() {
  // 同一天只反思一次（清晨结算理论上一天一次，但手动跳时段可能重复触发）
  const day = worldDayKey();
  if (lastReflectionDay === day) return null;
  lastReflectionDay = day;
  const mom = companion.userData.lifeApi;
  const result = await getReflectionBrain().reflect({
    period: periodByKey(currentPeriod)?.name,
    foxMemory,
    roraMemory: roraLife?.memory,
    relationship: relationship.state(),
    romance: romance.state(),
    needs: needs.state(),
    roraNeeds: mom.describe?.()?.needs,
    plans: { fox: planFor('fox'), rora: planFor('rora') }
  });
  try { foxMemory.note('reflection', { what: result.fox }); } catch {}
  try { roraLife?.memory?.note('reflection', { what: result.rora }); } catch {}
  // 一天过去，火气/热乎劲都会淡一点：印象温度每天朝 0 靠 1 点。
  try { impressions.drift?.(1); } catch {}
  return result;
}

// 补货要店主掏钱：预算不够就少补几件，货架上的"补货中"会一直挂着
function restockCurrentShop() {
  if (!shopFloor || !roomBuildingId) return null;
  const budget = economy.stockBudget(roomBuildingId);
  const result = shopFloor.restock(budget);
  if (!result.added) return result;
  const paid = economy.spendStock(roomBuildingId, result.cost);
  const shop = economy.shopFor(roomBuildingId);
  if (shop) toast(`${shop.name}补了 ${result.added} 件 · ${shop.owner.name}付了 ${paid} 币`);
  renderBankPanel();
  return { ...result, paid };
}

function nextPeriod() {
  const index = PERIODS.findIndex((item) => item.key === currentPeriod);
  const next = PERIODS[(index + 1) % PERIODS.length];
  worldClock?.jump?.(next.hour);
  return applyPeriod(next.key);
}

const dragOffset = new THREE.Vector3();
const keys = new Set();

// 主角 = 小狐狸真模型。占位骨架在 GLB 加载前顶着，加载后由 userData.glb.animate 接管动作。
// 动作编号只在这个模型包里有效，换模型时改这里即可。
const player = createPlaceholderCharacter();
// 占位骨架的所有可见部件都挂在 userData.body 下，加载真模型后整组隐藏
player.userData.placeholder = player.userData.body;
player.rotation.y = Math.PI / 4;
scene.add(player);
attachActor(player, {
  url: '/assets/characters/fox-v2.glb',
  clips: { idle: 'human_000093', walk: 'human_000089', sit: 'human_000085', lie: 'human_000011' },
  height: 2.0, rootScale: 1, lieFreeze: 0.98
});

// 伞挂在主角身上，下雨时自己撑开——没人愿意淋着
weather.attach(player);

// 伴侣 = rora，独立的居民：有自己的日程、身体、钱包和记忆，不跟随玩家。
// 她花钱要真的进店主的口袋，所以这里把 onSpend 接进经济层
const companion = createCompanion({
  field: fogField,
  // 给她街道上真实的座位（长椅 / 玩家摆的家具），吃饭时能走过去坐下
  getSeats: () => {
    try { return world?.seats?.() ?? []; } catch { return []; }
  },
  onSpend: (spot, amount) => {
    economy.sell(spot.shop, amount, `rora 买了${spot.good}`);
    renderBankPanel();
  }
});
companion.visible = false;
scene.add(companion);

// 恋爱关系：靠相处自然累积，决定爱心和主动靠近
const urlParams = new URLSearchParams(location.search);
const freshWorld = urlParams.has('fresh');
const autoMode = urlParams.has('auto') || urlParams.get('live') === '1';
const savedSession = freshWorld ? null : readSession();
const physioScale = worldRatio(WORLD_SCALE);
const relationship = createRelationship({ timeScale: physioScale });
const romance = createRomance({
  relationship,
  companion,
  player,
  onToast: (message) => toast(message),
  onMemory: (type, payload) => roraLife?.memory?.note?.(type, payload),
  enabled: !freshWorld,
  dayProvider: () => worldDayKey()
});
// 现实 4 小时 = 世界 1 天。时钟走得慢，生理节奏就按 worldRatio 一起缩，
// 不然一天里会饿 4 次、睡 4 觉——那不是"日子变长"，是"人被按了快进"。
const worldClock = createWorldClock({ enabled: !freshWorld, startMinute: 8 * 60, startTotal: savedSession?.clock?.total ?? null, scale: WORLD_SCALE });
const roraBrain = createRoraBrain({ enabled: !freshWorld });
const dialogueBrain = createDialogueBrain({ enabled: !freshWorld });
// 双方各自独立的主观印象层：聊完天更新彼此眼里的对方，不靠共享好感一刀切
const impressions = createImpressions({
  enabled: !freshWorld,
  dayProvider: () => worldDayKey(),
  onShift: (delta) => {
    relationship.add(delta, 'talk-impression');
  },
  onMemory: (who, text) => {
    if (who === 'fox') { try { foxMemory?.note?.('talked', { what: text }); } catch {} }
    else if (who === 'rora') { try { roraLife?.memory?.note?.('talked', { what: text }); } catch {} }
  }
});
if (!freshWorld) loadWorldState().then((saved) => {
  relationship.hydrate(saved?.relationship);
  romance.hydrate(saved?.romance);
  impressions.hydrate(saved?.impressions);
  // 今天的打算：只认当天的，隔天的计划不该带到今天。
  for (const key of ['fox', 'rora']) {
    const slot = saved?.plans?.[key];
    if (slot && slot.day === worldDayKey() && slot.text) dayPlans[key] = { day: slot.day, text: String(slot.text).slice(0, 30) };
  }
  // 浏览器清缓存或换机开播时，从服务端恢复世界时钟，避免时间倒回第 1 天早上 8 点
  if (!savedSession?.clock?.total && Number.isFinite(Number(saved?.clock?.total))) {
    worldClock.setTotal(saved.clock.total);
    const p = periodByHour(worldClock.hour);
    if (p && p.key !== currentPeriod) applyPeriod(p.key, { silent: true, instant: true });
  }
}).catch(() => {});
window.__romance = romance;
window.__impressions = impressions;
let lastAutoRoraTalk = 0;
const foxAutonomy = createFoxAutonomy({
  enabled: !freshWorld,
  player,
  companion,
  getNeeds: () => needs,
  walkTo: (x, z, options) => walkTo(x, z, options),
  onInterrupt: () => stopWalk(),
  onNeedAction: (kind) => {
    if (kind === 'eat') {
      const result = eatSomething();
      if (result?.ok) toast(`Fox 自己吃了${result.name}`);
    }
  },
  onArrive: () => {
    if (currentScene !== 'street' || dialog || editing || !nearRora) return;
    if (Date.now() - lastAutoRoraTalk < 45000) return;
    lastAutoRoraTalk = Date.now();
    openRoraDialog();
  }
});
window.__foxAutonomy = foxAutonomy;

/* ---------------- 商业：世界币 / 货架 / 收银 ---------------- */
// 两人的钱各花各的：狐狸的钱包在这里，rora 的钱包在她自己的"日子"里
// （companion.js 用 createLife 开的），这里只是拿个引用，不再另开一个。
// 货架库存归场景（shopFloor），谁都能来买，库存是共享的。
const wallet = createWallet({ id: 'fox', coins: 880 });
// 买回家的东西进储物柜：钱花出去，家里多一件，不是凭空消失
const pantry = createPantry({ id: 'fox' });
// 镇上的钱袋：店主、存款、大件。收银的钱进店主口袋，补货要他自己掏钱
const economy = createEconomy();
// 需求：饿、累、心情。三条都会真的影响走路、干活和卖价
const needs = createNeeds({ id: 'fox' });
// 狐狸自己的记忆流水：买了什么、帮过谁、哪次话没说完
const foxMemory = createMemory({ id: 'fox', dayProvider: () => worldDayKey() });
// rora 的日子：身体 / 钱包 / 记忆都在这一份里，跟狐狸是同一套实现
const roraLife = companion.userData.lifeApi.life;
const roraWallet = roraLife.wallet;
try {
  roraLife.setDayProvider?.(worldDayKey);
  companion.userData.lifeApi.setDayProvider?.(worldDayKey);
  // 她的身体跟世界日一起慢下来：现实 4 小时过完一天，饿/累也撑 4 倍久
  companion.userData.lifeApi.setLifeScale?.(physioScale);
} catch {}

// ——— 工作 / 直播 / 语音 / 声音 ———
// 声音全是现场合成的（src/audio.js），没有一个音频文件；第一次点/按键才解锁
const audio = createAudio();
// 语音统一走 voice：狐狸和 rora 音色不同，字幕同步给直播画面
const voice = createVoice({ onLine: (line) => showSubtitle(line) });
const live = createLive({
  wallet,
  // 真实直播默认不再生成假弹幕；?sim=1 才模拟
  simulate: urlParams.get('sim') === '1',
  voice,
  log: (message) => toast(message),
  // 平台分成跟着大件走（补光与声卡把 70% 提到 85%）
  share: () => economy.bonus().share,
  // 正在和 Rora/镇民说话或在床上睡觉时，直播弹幕/礼物不抢麦打断语音
  isBusy: () => Boolean(dialog) || playerPose?.type === 'lie',
  onGift: (gift) => {
    // 礼物钱进了钱包，平台那一份也得真记在银行的账上，不然面板里永远是 0
    economy.pocketGift(gift?.points || 0);
    audio.sfx('coin');
    needs.feel('gift');
    renderWalletHud();
  }
});

// 千问 TTS：声音只在直播接通时给狐狸 / rora 出声，其他时候只留气泡字幕。
// 用闭包读 live.on——此刻 live 还没赋值，但 engine 是开播后才被调用的。
const tts = createQwenTts({ isLive: () => live.on });
voice.setEngine(tts.engine, tts.stop);
// DeepSeek 直播大脑：观众弹幕交给 it 生成狐狸的一句回应，失败由 live.js 兜底。
const brain = createBrain({ sense: () => perceive() });
live.setResponder(brain.responder);

// ——— 生活大脑：两个主角各自决定"接下来做什么"，不再由规则树 / 四时段坐标写死 ———
// Fox 的实例拿到带直播的感知；Rora 的实例拿到的是一份物理上没有 live 字段的感知。
// 失败 / 超时 / 非法输出时 decide() 返回 null，调用方这一拍什么都不做（不回退脚本）。
const foxLifeBrain = createLifeBrain({ who: 'fox' });
const roraLifeBrain = createLifeBrain({ who: 'rora' });
// 测试阶段全开：生活循环一直跑。将来下播要暂停时调用 setPaused(true) 即可。
let lifePaused = false;

// 今天的打算：不是任务清单，是"我本来想着今天怎么过"。
// 由角色自己在某一拍里说出来，之后每次都带进感知；换了日子就作废。
// 有了它，20–40 秒一拍才有跨小时的连续性，而不是每条都在重新挑一个动作。
const dayPlans = {
  fox: { day: '', text: '' },
  rora: { day: '', text: '' }
};
function planFor(who) {
  const slot = dayPlans[who === 'rora' ? 'rora' : 'fox'];
  const today = worldDayKey();
  if (!slot || slot.day !== today) return '';
  return slot.text || '';
}
function notePlan(who, plan) {
  const key = who === 'rora' ? 'rora' : 'fox';
  const text = String(plan || '').trim().slice(0, 30);
  if (!text) return '';
  dayPlans[key] = { day: worldDayKey(), text };
  // 也要落盘：导演页崩溃重载、换设备接着播时，"今天本来想干什么"不该凭空消失。
  try { patchWorldState({ plans: { [key]: dayPlans[key] } }); } catch {}
  return text;
}

// 把一段记忆流水压成几句"最近发生了什么"，给生活大脑接上日子的上下文。
// 只读自己的记忆实例：Fox 读 foxMemory，Rora 读 roraLife.memory，绝不交叉，更不带 live。
function recentLines(memory, max = 4) {
  try {
    const recent = memory?.state?.().recent || [];
    return recent.slice(-max).map((e) => e.what || e.good || e.type).filter(Boolean).slice(-max);
  } catch { return []; }
}

// Fox 的感知：他这边才有直播——弹幕、礼物、进场只进他的世界。
function foxSense() {
  const p = perceive();
  const ls = p.live || {};
  return {
    period: p.time?.period || '',
    weather: { raining: Boolean(p.weather?.raining), label: p.weather?.name || p.weather?.label || '' },
    needs: p.needs,
    relationship: p.relationship,
    companion: p.companion,
    places: (p.buildings || []).map((b) => b.id),
    work: { running: Boolean(p.work?.running) },
    // 短期连续性：记得最近发生过什么、上一拍想去哪，别像失忆一样反复横跳。
    recent: recentLines(foxMemory),
    myViewOfRora: impressions.view('fox'),
    todayPlan: planFor('fox'),
    lastIntent: foxLifeBrain.state().lastIntent,
    live: {
      on: Boolean(ls.on),
      viewers: ls.viewers || 0,
      giftTotal: ls.giftTotal || 0,
      warmth: ls.warmth || 0,
      recent: (ls.messages || []).slice(-4).map((m) => (m.user ? `${m.user}：${m.text || m.gift || ''}` : (m.text || m.gift || '')).slice(0, 30))
    }
  };
}

// Rora 的感知：她是个普通居民，压根不知道有观众这回事。
// 这里手工挑字段，绝不复制 perceive() 的 live —— 她拿不到，不是拿到假装不知道。
function roraSense() {
  const d = companion.userData.lifeApi.describe();
  return {
    period: currentPeriod,
    weather: { raining: Boolean(weather.state()?.raining), label: weather.state()?.name || '' },
    needs: d.needs,
    coins: d.coins,
    balance: d.balance,
    doing: d.doing,
    worry: d.worry,
    asleep: Boolean(d.asleep),
    dating: Boolean(d.dating),
    foxNear: companion.visible
      ? +Math.hypot(companion.position.x - player.position.x, companion.position.z - player.position.z).toFixed(1)
      : null,
    relationship: relationship.state(),
    romance: romance.state(),
    places: ['cafe', 'home', 'park', 'market', 'book', 'cinema', 'plaza'],
    // 只来自她自己的记忆与她自己的上一拍；没有 live、没有观众、没有 Fox 的直播层。
    recent: recentLines(roraLife.memory),
    myViewOfFox: impressions.view('rora'),
    todayPlan: planFor('rora'),
    lastIntent: roraLifeBrain.state().lastIntent
  };
}

// 生活大脑给的 place 是语义名，这里翻成实际坐标。
// 建筑走 layout 的门点；公园 / 广场是开阔地，用固定点，免得撞进建筑。
const OPEN_PLACES = {
  park: { x: -6, z: 14 },
  plaza: { x: 8, z: 8 }
};
function resolvePlace(id) {
  if (!id) return null;
  if (OPEN_PLACES[id]) return { ...OPEN_PLACES[id] };
  const b = (layout.street.buildings || []).find((item) => item.id === id);
  if (!b) return null;
  const door = doorPoint(b);
  return { x: door.x, z: door.z };
}

let roraPendingSpeak = null;
// 她心里此刻要去的地方。她走一趟要十几二十秒，而生活大脑每 20~40 秒又冒一个主意；
// 不记着上一趟，就会出现在"公园↔家"之间来回走一整晚的样子。
let roraTrip = { place: '', at: 0 };
// "陪着"这件事不会因为一帧的距离判断就结束：刚开口邀约时她可能还在街那头走过来的路上。
let dateApartSince = 0;

// Rora 的意图落地。含蓄恋爱：大脑只写"心事"（进她的记忆）和"想不想靠近"，
// 好感数值照旧靠并肩相处慢慢涨——不会因为你一句话就跳一大截。
function applyRoraIntent(intent) {
  if (!intent || lifePaused) return null;
  const api = companion.userData.lifeApi;
  let acted = 'idle';
  // feeling 是大脑唯一能表达"我自己想不想靠近"的字段。以前解析出来就丢了，
  // 于是她嘴上想缓缓、身体还是照旧贴过去。现在它管着靠近这一件事：
  // pause=这一刻不靠近（正陪着的话，就先散一散）；closer=愿意主动开这个口。
  const feeling = ['closer', 'pause', 'same'].includes(intent.feeling) ? intent.feeling : 'same';
  // 印象真的会影响身体：心里凉着的时候，哪怕"想找他"，也不会真的走过去。
  // 以前 warmth 只用来写台词，行为照样贴上去，看起来就很假。
  const view = impressions.view('rora');
  const coldFeet = Number(view.warmth) <= -12;
  try {
    if (intent.plan) notePlan('rora', intent.plan);
    if (feeling === 'pause' && api.state.dating) {
      api.endDate();
      acted = 'step-back';
    }
    const spoken = ['invite', 'confess', 'apologize'].includes(intent.action);
    const wantsFox = feeling !== 'pause'
      && (intent.with === 'fox' || spoken || (intent.action === 'talk' && feeling === 'closer'));
    if (wantsFox && !api.sleeping && !api.state.dating) {
      const d = Math.hypot(companion.position.x - player.position.x, companion.position.z - player.position.z);
      if (coldFeet) {
        acted = 'keep-distance';
      } else if (d < 16) {
        // 她主动开口这件事，规则只负责"现在合不合适"：心结没解的时候，
        // 她想说的是道歉；关系没到，就只是走近一点，不会凭空告白。
        const stage = romance.state();
        const allowed = intent.action === 'apologize' ? Boolean(stage.pendingConflict)
          : intent.action === 'confess' ? romance.canConfess()
            : romance.canInvite();
        if (allowed || (!spoken && relationship.canDate() && romance.canInvite())) {
          api.inviteToPlayer(player.position.x, player.position.z);
          acted = spoken ? intent.action : 'approach';
          // 走到 Fox 身边后由 Rora 自己主动开口，不再傻等 Fox 几十秒后随机搭话
          roraPendingSpeak = { purpose: spoken ? intent.action : 'chat', at: Date.now() };
        }
      }
    } else if ((intent.action === 'walk' || intent.action === 'visit' || intent.action === 'work') && intent.place) {
      const key = String(intent.place).trim();
      const nowMs = Date.now();
      const enRoute = Boolean(companion.userData.agent?.moving) && nowMs - roraTrip.at < 150000;
      const sameSpotRecently = roraTrip.place === key && nowMs - roraTrip.at < 90000;
      // 还在去某个地方的路上，或者在同一个地方刚站过一会儿：这一拍就别改主意了。
      // 真的饿/困由 companion 自己的生存本能接管（走的是 goEat/goSleep），不受这条限制。
      if ((enRoute && roraTrip.place !== key) || sameSpotRecently) {
        acted = 'keep-course';
      } else {
        const spot = resolvePlace(intent.place);
        if (spot) {
          api.setDestination(spot.x, spot.z, `想去${intent.place}`);
          roraTrip = { place: key, at: nowMs };
          acted = 'walk';
        }
      }
    } else if (intent.action === 'eat') {
      // 真去吃：走到店里、找长椅坐下吃完，不再只是记一句心事
      if (api.goEat?.()) acted = 'eat';
    } else if (intent.action === 'sleep') {
      // 真回家睡：走到家门口、躺下、再睡。不再被生存本能"接管"成空想
      if (api.goSleep?.()) acted = 'sleep';
    } else if (intent.action === 'sit') {
      if (api.sitNearby?.()) acted = 'sit';
    }
    // 心事进她自己的记忆：下次 say() 可能自己想起来。绝不带直播信息。
    if (intent.thought) {
      try { roraLife.memory.note('thought', { what: intent.thought }); } catch {}
    }
    impressions.noteFeeling('rora', feeling);
  } catch { /* 一次意图失败不影响她继续过日子 */ }
  return { who: 'rora', acted, intent };
}

// Fox 的意图落地由导演页编排（工作 / 吃饭 / 睡觉 / 找人这些动作只有那边串得起来）。
// 这里只把"心事"记进他自己的记忆，让他的状态也能被对话大脑读到。
function noteFoxThought(intent) {
  if (!intent) return null;
  if (intent.plan) notePlan('fox', intent.plan);
  if (intent.feeling) impressions.noteFeeling('fox', intent.feeling);
  if (!intent.thought) return null;
  try { foxMemory.note('thought', { what: intent.thought }); } catch {}
  return intent.thought;
}

// 对外：让导演页 / 自检向生活大脑要一个决定。
// decide('fox') 带直播感知；decide('rora') 用的是一份没有 live 的感知。
async function decideLife(who = 'fox', snapshot = null) {
  if (lifePaused) return null;
  if (who === 'rora') {
    const intent = await roraLifeBrain.decide(snapshot || roraSense());
    if (intent) applyRoraIntent(intent);
    return intent;
  }
  const intent = await foxLifeBrain.decide(snapshot || foxSense());
  if (intent) noteFoxThought(intent);
  return intent;
}

// Rora 的自主生活循环：她是镇上的独立居民，不需要导演页也会自己过日子。
// 20–40 秒随机问一次大脑；饿 / 困这些生存本能仍由 companion 自己每秒关照，
// 所以就算大脑暂时不在线，她也不会饿死或站死——只是"没那么有主意"。
let roraLifeTimer = 0;
function startRoraLifeLoop() {
  if (freshWorld) return;   // 自检用 fresh 时不启动，避免随机调用干扰
  const schedule = () => {
    roraLifeTimer = setTimeout(async () => {
      if (!lifePaused) {
        try { await roraLifeBrain.decide(roraSense()).then((i) => { if (i) applyRoraIntent(i); }); } catch {}
      }
      schedule();
    }, 20000 + Math.random() * 20000);
  };
  schedule();
}
startRoraLifeLoop();

// 真实抖音弹幕/礼物：服务端队列 → 浏览器轮询 → live.push
let liveBridgeCursor = 0;
let liveBridgeBusy = false;
async function pollLiveBridge() {
  if (liveBridgeBusy) return;
  liveBridgeBusy = true;
  try {
    const res = await fetch(`/api/live/events?after=${liveBridgeCursor}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (!data?.ok) return;
    for (const msg of data.events || []) {
      liveBridgeCursor = Math.max(liveBridgeCursor, Number(msg.seq) || 0);
      if (msg.type === 'viewers' || msg.type === 'stats') {
        live.setViewers?.(msg.value);
        continue;
      }
      live.push(msg);
    }
  } catch { /* 静态部署/桥接未启动时静默 */ }
  finally { liveBridgeBusy = false; }
}
setInterval(pollLiveBridge, 1200);
pollLiveBridge();
if (new URLSearchParams(location.search).get('live') === '1') {
  setTimeout(() => {
    if (!live.on) live.start();
    setCinema(true, { quiet: true });
    renderLiveHud();
  }, 900);
}

const workbench = createWorkbench({
  wallet,
  log: (message) => toast(message),
  // 大件抬售价、压低料价；心情差了手会抖，作品卖不上价
  pricing: () => ({
    price: economy.bonus().price * needs.effects().price,
    material: economy.bonus().material
  }),
  pacing: () => needs.effects().work,
  // 做完的活要留下名字，不然"今天干了什么"永远只是 work+1。
  // 这笔会进 Fox 的记忆流水，夜里反思和第二天对话都会用到。
  onFinish: (done) => {
    audio.sfx('coin'); needs.feel('deliver'); renderWalletHud();
    if (done?.name) { try { foxMemory.note('crafted', { what: `做完了${done.name}` }); } catch {} }
  }
});
const codeScreen = createCodeScreen();
let cinemaFilm = null;
let cinemaScreenId = null;
let codeDirtyTimer = 0;
let filmTimer = 0;
let shopFloor = null;
const shopper = createShopper({
  id: 'fox',
  wallet,
  pantry,
  floor: () => shopFloor,
  position: () => player.position,
  // 结账的钱进这间店店主的钱袋：不管是按 R，还是大脑自己走进去买
  onCheckout: (receipt) => {
    const sold = economy.sell(roomBuildingId, receipt.total, receipt.items.join('、'));
    if (sold) {
      lastSaleOwner = sold;
      renderBankPanel();
    }
    // 买了什么，两边都记一笔：狐狸自己记得，店主也记得（回头他会说"你上次买的是……"）
    const bought = String(receipt.items?.[0] || '').replace(/×\d+$/, '');
    if (bought) {
      foxMemory.note('bought', { good: bought, shop: roomBuildingId, amount: receipt.total });
      const owner = npcs?.people.find((person) => person.shop === roomBuildingId);
      if (owner) npcs.record(owner, 'bought', { good: bought, shop: roomBuildingId, amount: receipt.total });
    }
    return sold;
  }
});
let lastSaleOwner = null;

// 哪些屋子能做生意、各自卖什么：住宅不摆摊，家里书架不会开口卖书
const ROOM_SHOP_TYPES = {
  shop: ['market-shelf', 'fridge-case', 'produce-stand', 'shop-counter', 'bookshelf', 'display-case', 'wall-shelf'],
  mall: ['clothing-rack', 'display-case', 'cosmetic-counter', 'shop-counter'],
  cinema: ['concession-counter', 'popcorn-machine']
};
// 同样叫 shop 的铺面，卖的东西不一样：洗衣店不卖番茄，面包房不卖风衣
const ROOM_SHOP_BY_BUILDING = {
  'side-b': ['washer', 'laundry-shelf', 'laundry-rack', 'shop-counter'],
  'side-c': ['bakery-case', 'bakery-oven', 'shop-counter']
};
// 咖啡馆的吧台不是收银台，是菜单
const ROOM_SHOP_MENUS = {
  cafe: { 'shop-counter': ['latte', 'croissant', 'cake'] }
};
const ROOM_SHOP_TITLES = {
  cafe: { 'shop-counter': '吧台' }
};

function attachShop(target) {
  shopFloor?.dispose();
  shopFloor = null;
  if (!target?.placeables || target.kind !== 'room') return null;
  const types = ROOM_SHOP_BY_BUILDING[target.buildingId] || ROOM_SHOP_TYPES[target.variant];
  if (!types || !types.length) return null;
  const id = target.buildingId;
  shopFloor = createShopFloor(target, {
    types,
    menus: ROOM_SHOP_MENUS[id] || null,
    titles: ROOM_SHOP_TITLES[id] || null
  });
  return shopFloor;
}

// 每个场景的空气不一样：街上风大，屋里闷，公园有水，影院只有放映机
function syncAudioScene() {
  if (!world) return;
  const night = currentPeriod === 'night';
  if (currentScene === 'street') {
    audio.setScene({ kind: 'street', night });
  } else if (world.openAir) {
    audio.setScene({ kind: 'park', night, buildingId: roomBuildingId });
  } else if (roomVariant === 'cinema') {
    audio.setScene({ kind: 'cinema', night: false, buildingId: roomBuildingId });
  } else if (roomBuildingId === 'side-c') {
    audio.setScene({ kind: 'bakery', night, buildingId: roomBuildingId });
  } else if (shopFloor) {
    audio.setScene({ kind: 'shop', night, buildingId: roomBuildingId });
  } else {
    audio.setScene({ kind: 'room', night, buildingId: roomBuildingId });
  }
}

// 脚下是什么材质：石板、草地、木地板、影院地毯
function surfaceNow() {
  if (!world) return 'wood';
  if (world.kind === 'street') return 'stone';
  if (world.openAir) return 'grass';
  if (roomVariant === 'cinema') return 'carpet';
  if (roomVariant === 'mall' || roomVariant === 'shop') return 'tile';
  return 'wood';
}

let playerPose = null;      // { type: 'sit' | 'lie', y, seat }
let companionPose = null;
let seatedSeat = null;
let companionSeat = null;
let nearSeat = null;
// 公园里的蛋 + 孵出来的小兽
let pet = null;
let petState = { hatched: false, name: '小兽', bond: 0, satiety: 70 };
let petChirp = 14;        // 小兽偶尔哼一声，别每帧叫
let petPawPhase = 0;
let petNear = false;      // 玩家离小兽够近，能摸 / 喂
let petEmote = null;      // 正在播的情绪动作：{ name, t }
let petSaveTimer = 0;     // 养成数值节流存档，别每帧写 localStorage
let eggRef = null;
let eggNear = false;
let hatching = null;
let hatchFlash = null;
let seatTimer = 0;
// 影院约会：这次是她被叫来看电影的，起身后要让她回到街上，不能留在屋里
let cinemaGuest = false;
let romanceOn = false;

/* ---------------- 爱心粒子：两人坐在一起时才出现 ---------------- */

// 小爱心用几何体拼（两个球 + 一个倒锥）：Sprite 在这套后处理链里会被渲染成黑块
function createHeartMesh() {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({
    color: 0xff7fa4, transparent: true, depthWrite: false, toneMapped: false
  });
  for (const side of [-1, 1]) {
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), material);
    lobe.position.set(side * 0.075, 0.05, 0);
    group.add(lobe);
  }
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.26, 10), material);
  tip.rotation.z = Math.PI;
  tip.position.y = -0.1;
  group.add(tip);
  group.userData.material = material;
  return group;
}

const heartGroup = new THREE.Group();
heartGroup.visible = false;
scene.add(heartGroup);
const heartSprites = [];
for (let i = 0; i < 9; i++) {
  const heart = createHeartMesh();
  heart.userData.phase = i / 9;
  heartGroup.add(heart);
  heartSprites.push(heart);
}

function updateHearts(time, active, center) {
  heartGroup.visible = active;
  if (!active) return;
  heartGroup.position.set(center.x, 0, center.z);
  // 爱心始终朝向镜头（等距视角固定，直接对着相机方向即可）
  heartGroup.rotation.y = Math.PI / 4;
  for (const heart of heartSprites) {
    const t = (time * 0.5 + heart.userData.phase) % 1;
    heart.position.set(
      Math.sin(time * 1.3 + heart.userData.phase * 9) * 0.5,
      1.35 + t * 2.1,
      Math.cos(time * 1.1 + heart.userData.phase * 7) * 0.3
    );
    const size = 0.5 + Math.sin(t * Math.PI) * 0.5;
    heart.scale.setScalar(size);
    heart.userData.material.opacity = Math.sin(t * Math.PI);
  }
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
}

// 场景回收统一走 dispose.js：它会把 map / normalMap / emissiveMap 一起释放，
// 只放 map 的话，进出门几次贴图就积一层。
const disposeObject = disposeTree;

function loadStreet(spawn) {
  // 调试 API / 编辑面板可以直接换场景，不一定走 teleport。
  // 自动行走要是没收掉，玩家的腿会在新场景里继续朝街道的老目标走。
  if (autoWalk) finishAuto({ ok: false, reason: 'scene-changed' });
  // 孵化动画持着旧场景蛋对象的引用，切场景后必须在 finishHatch() 触发前取消。
  if (hatching) hatching = null;
  currentScene = 'street';
  roomBuildingId = null;
  roomFloor = 0;
  resetScreens();
  if (world) {
    scene.remove(world.group);
    if (world.kind === 'room') disposeObject(world.group);
  }
  if (!streetWorld) streetWorld = buildStreet(layout);
  world = streetWorld;
  world.kind = 'street';
  attachShop(world);
  // 迷雾层只建一次，但重置布局会换掉整个街道 group，必须重新挂到新 group 上
  if (!fogLayer) fogLayer = createFogLayer(fogField);
  if (fogLayer.parent !== streetWorld.group) streetWorld.group.add(fogLayer);
  fogField.blockColliders(world.colliders);
  if (!fogRestored) {
    const snapshot = FogField.readSave();
    if (snapshot) fogField.load(snapshot);
    fogRestored = true;
  }
  titleEl.textContent = '街道';
  hintEl.textContent = 'WASD 移动 · E 坐下 / 躺下 · V 给屏幕接视频 · T 切换时段 · 走过的地方会驱散迷雾 · 走到门口自动进入 · Tab 编辑布局';
  frustum = 29;
  sky.visible = true;
  applyPeriod(currentPeriod, { silent: true, instant: true });
  applyFrustum();
  scene.add(world.group);
  if (!npcs) {
    npcs = createNPCs({
      field: fogField,
      bounds: world.bounds,
      // 说话的时候要看着人，所以要能拿到玩家实时位置
      playerPosition: () => player.position
    });
    scene.add(npcs.group);
  } else {
    npcs.group.visible = true;
  }
  // 直播画面里名牌也不留：观众看的是街上的人，不是头顶的标签
  applyCinemaTags();
  npcs.setPeriod(currentPeriod);
  closeDialog();
  const at = spawn || { x: 0, z: 0 };
  player.position.set(at.x, 0, at.z);
  player.rotation.y = Math.PI / 4;
  camTarget.copy(player.position);
  resetPoses();
  // 换场景先清掉"刚才站在哪件家具前"：不然新房间里还会挂着上一条提示
  nearSeat = null;
  foodNear = null;
  nearRora = false;
  updatePrompt();
  // 回街道：rora 继续她自己的生活，不传送到玩家身边。位置保留，日程切到当前时段。
  const life = companion.userData.lifeApi;
  // 约会还没走完就离开房间（刚一起看完电影）：这段陪伴不能在这里收掉。
  // 以前一律 endDate() → activeDate 被 fade，第三步（下次还来吗）永远没机会发生。
  const dateOngoing = Boolean(romance.state().activeDate) && life.state.dating;
  if (!dateOngoing) life.endDate();
  life.setPeriod(currentPeriod);
  if (!dateOngoing) {
    // 把"在家陪你"之类的临时 label 换回本时段日程（period 没变时 setPeriod 会短路）
    life.resumeSchedule();
  } else {
    // 她跟着出来了：站在 Fox 旁边，把剩下那一步走完
    const x = player.position.x + 1.3;
    const z = player.position.z - 1.3;
    companion.userData.agent.place?.(x, z, player.rotation.y);
    companion.position.set(x, 0, z);
    companion.rotation.y = player.rotation.y;
    life.state.label = '陪着你';
  }
  companion.visible = true;
  // 落地先把脚下一圈点亮，不然刚进来人是站在黑雾里的
  fogField.reveal(player.position.x, player.position.z, 14);
  fogField.flush();
  eggRef = null;
  eggNear = false;
  ensurePet();
  syncAudioScene();
  shadowRefresh();
  if (mmLabel) mmLabel.textContent = '街区';
}

// 进房间：同一栋楼的一层 / 二层是两个独立场景，家具按「建筑:楼层」分别存档
function loadRoom(building, floor = 0, spawn) {
  // 从街道进屋前记住脚下位置，出门回街时不要瞬移回出生点。
  if (currentScene === 'street') {
    lastStreetSpot = { x: player.position.x, z: player.position.z };
  }
  if (autoWalk) finishAuto({ ok: false, reason: 'scene-changed' });
  closeDialog();
  // 蛋的孵化动画持有旧场景的蛋对象（visual）和坐标。切场景后 finishHatch()
  // 会把小兽生成到新场景的错误位置，还去改一个已释放对象的 rotation。
  // 取消即可：petState 还没 hatched，蛋会在新场景被 findEgg 重新找到、下次再孵。
  if (hatching) hatching = null;
  if (npcs) npcs.group.visible = false;
  nearNpc = null;
  // 楼上只有住宅是卧室；商场/店铺的二层就算真上去了也还是卖场
  const upstairs = building?.type === 'mall' || building?.type === 'shop' ? variantOf(building) : 'bedroom';
  const variant = floor > 0 ? upstairs : variantOf(building);
  currentScene = 'room';
  roomBuildingId = building?.id || null;
  roomFloor = floor;
  roomVariant = variant;
  roomLabel = building?.name || '屋内';
  resetScreens();
  if (world) {
    scene.remove(world.group);
    if (world.kind === 'room') disposeObject(world.group);
  }
  world = buildRoom(layout, roomLabel, {
    variant,
    floor,
    scope: roomScope(roomBuildingId, floor),
    buildingId: roomBuildingId
  });
  world.kind = 'room';
  attachShop(world);
  // 只有住宅说「客厅」，邮局这类公共建筑用 house 户型，但叫「大厅」
  const isHome = ['home', 'home2', 'rora', 'side-a'].includes(roomBuildingId);
  const floorName = floor > 0
    ? '二层 · 卧室'
    : isHome ? '一层 · 客厅' : '一层 · 大厅';
  titleEl.textContent = variant === 'park'
    ? roomLabel
    : variant === 'house' || variant === 'bedroom'
      ? `${roomLabel} · ${floorName}`
      : `${roomLabel} · 屋内`;
  const shopHint = shopFloor && shopFloor.list().length ? ' · 货架 E 拿货 · R 结账' : '';
  hintEl.textContent = variant === 'park'
    ? '走到门口返回街道 · E 坐下 / 和草丛里的蛋说话 · 花坛长椅都能坐 · Tab 编辑布局'
    : variant === 'cinema'
      ? `走到门口返回街道 · 座位按 E 入座 · V 给巨幕接视频/图片 · 滚轮缩放${shopHint} · Tab 打开家具仓库`
      : `走到门口返回街道 · E 坐下 / 躺下${shopHint} · 工作台/影院座位会自动切镜头 · V 给屏幕接画面 · L 开播 · Tab 打开家具仓库`;
  // 取景跟着房间尺寸走：24×18 的住宅和 34×25 的商场不能用同一个视距
  const focus = world.focus || { w: 12.6, d: 9.6, h: 3.6 };
  frustum = Math.max(15, (focus.w + focus.d) * 0.5);
  // 室内的光强/曝光由 applyLightState 按「房间模式」换算，这里只定基准亮度
  applyLightState(lightState);
  periodT = 1;
  // 公园是露天的：天空打开、保留大气雾；其余房间仍是封闭盒子
  const openAir = variant === 'park';
  sky.visible = openAir;
  scene.fog = null;
  scene.background = new THREE.Color(
    openAir ? lightState.bg.getHex() : variant === 'cinema' ? 0x1a1620 : 0xe6dccb
  );
  applyFrustum();
  scene.add(world.group);
  const at = spawn || { x: 0, z: 2.3 };
  player.position.set(at.x, 0, at.z);
  player.rotation.y = Math.PI;
  camTarget.copy(player.position);
  resetPoses();
  nearSeat = null;
  foodNear = null;
  nearRora = false;
  updatePrompt();
  // 进房间：只有 rora 此刻日程正好在家、且两人够亲近，才一起在屋里；
  // 否则她留在街道继续自己的生活——玩家不是走到哪她就跟到哪。
  const life = companion.userData.lifeApi;
  // 你在街上陪着她的时候忽然进屋了：这段陪伴到这儿为止，回去按自己的日程走。
  // 不记"失约"——没有约定，只是碰上了说两句话而已。
  // 例外：真约会走到"进影院坐一会儿"这一步，进的就是约好的地方。
  // 以前这里一刀切 endDate()，dating 一掉，romance.tick 立刻判定"她先散了"，
  // activeDate 被 fade 掉——两个人走到影院门口，Fox 一个人进去，约会静悄悄消失。
  const cinemaDateRoom = roomBuildingId === 'cinema'
    && Boolean(romance.state().activeDate) && life.state.dating;
  if (life.state.dating && !cinemaDateRoom) life.endDate();
  const homeTogether = ['rora', 'home'].includes(roomBuildingId) && life.state.home && relationship.canDate();
  companion.visible = homeTogether;
  if (homeTogether) {
    // 你在家/她在家：睡着了也会醒过来。人被进门声吵醒，比"看不见人"正常
    life.wake();
    companion.position.set(player.position.x + 1.6, 0, player.position.z + 1.2);
    companion.rotation.y = player.rotation.y;
    life.setDestination(player.position.x + 1.6, player.position.z + 1.2, '在家陪你');
  }
  // 仓库默认翻到当前场景的分类，一进商场就先看到商场的东西
  const categoryFor = { house: 'living', bedroom: 'bedroom', shop: 'market', mall: 'mall', park: 'park', cinema: 'cinema' };
  if (categoryFor[variant]) {
    activeCategory = categoryFor[variant];
    renderWarehouse();
  }
  // 公园里找那枚蛋；小兽跟着换场景
  findEgg();
  ensurePet();
  syncAudioScene();
  shadowRefresh();
}

function variantOf(building) {
  if (!building) return 'house';
  if (building.type === 'shop') return 'shop';
  if (building.type === 'mall') return 'mall';
  if (building.type === 'cinema') return 'cinema';
  if (building.type === 'gate') return 'park';
  return 'house';
}

// 兼容旧调用：loadScene('street') / loadScene('room')
function loadScene(name, spawn, label) {
  if (name === 'street') {
    loadStreet(spawn);
  } else {
    const building = layout.street.buildings.find((item) => item.id === roomBuildingId)
      || { id: 'preview', name: label || '预览屋内', type: 'house' };
    loadRoom(building, roomFloor, spawn || { x: 0, z: 2.3 });
  }
}

function fadeSwitch(action) {
  fadeEl.classList.add('show');
  // 过门 / 上下楼：一声过渡，把两个场景接起来
  audio.sfx('whoosh');
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => {
    action();
    requestAnimationFrame(() => fadeEl.classList.remove('show'));
  }, 190);
}

function teleport(portal) {
  if (portalCooldown > 0) return;
  // 自动行走中撞进门里：把行走任务收掉，别让调用方一直等
  if (autoWalk) finishAuto({ ok: false, reason: 'teleported', portal: portal.target });
  portalCooldown = 1.4;
  fadeSwitch(() => {
    if (portal.target === 'street') {
      const building = layout.street.buildings.find((item) => item.id === returnBuildingId);
      const spawn = building ? getApproachSpawn(building) : { x: 0, z: 0 };
      const exitedBuilding = returnBuildingId;
      returnBuildingId = null;
      loadStreet(spawn);
      // 刚出门时先把这扇门的传送禁用，等人走开再重新启用，避免立刻被吸回去
      const doorPortal = world.portals.find((item) => item.buildingId === exitedBuilding);
      if (doorPortal) doorPortal.suspended = true;
      toast('回到街道');
    } else if (portal.target === 'floor-up' || portal.target === 'floor-down') {
      const building = layout.street.buildings.find((item) => item.id === roomBuildingId);
      // 预览房间可能不在布局里，找不到建筑就别把玩家送进无主场景
      if (!building) { toast('当前场景没有可切换的楼层'); return; }
      const nextFloor = portal.target === 'floor-up' ? 1 : 0;
      // 落点留在楼梯附近，但要避开传送圈，免得刚上来就被弹回去
      loadRoom(building, nextFloor, { x: 0, z: 2.8 });
      toast(nextFloor > 0 ? `上到二层 · ${roomLabel}的卧室` : `回到一层 · ${roomLabel}的客厅`);
    } else {
      const building = layout.street.buildings.find((item) => item.id === portal.buildingId);
      if (!building) { toast('找不到这栋建筑'); return; }
      returnBuildingId = portal.buildingId;
      loadRoom(building, 0, { x: 0, z: 2.3 });
      toast(`进入 ${portal.label}`);
    }
  });
}

function resolveCollisions(position, colliders, radius) {
  for (const collider of colliders) {
    if (collider.solid === false) continue;
    const nearestX = THREE.MathUtils.clamp(position.x, collider.minX, collider.maxX);
    const nearestZ = THREE.MathUtils.clamp(position.z, collider.minZ, collider.maxZ);
    const dx = position.x - nearestX;
    const dz = position.z - nearestZ;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq >= radius * radius) continue;
    if (distanceSq > 1e-6) {
      const distance = Math.sqrt(distanceSq);
      position.x += dx / distance * (radius - distance);
      position.z += dz / distance * (radius - distance);
    } else {
      const left = position.x - collider.minX;
      const right = collider.maxX - position.x;
      const top = position.z - collider.minZ;
      const bottom = collider.maxZ - position.z;
      const smallest = Math.min(left, right, top, bottom);
      if (smallest === left) position.x = collider.minX - radius;
      else if (smallest === right) position.x = collider.maxX + radius;
      else if (smallest === top) position.z = collider.minZ - radius;
      else position.z = collider.maxZ + radius;
    }
  }
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

function setPointer(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
}

function groundAt(event) {
  setPointer(event);
  raycaster.setFromCamera(pointer, camera);
  return raycaster.ray.intersectPlane(groundPlane, hitPoint) ? hitPoint.clone() : null;
}

function selectedEntry() {
  if (!selectedId) return null;
  return world?.placeables?.get(selectedId) || null;
}

function updateSelectedInfo() {
  const found = world?.findPlaceable?.(selectedId);
  const entry = selectedEntry();
  const isFurniture = entry?.kind === 'furniture';
  const canTransform = Boolean(found) && found.kind !== 'building';

  if (!found) {
    selectedInfo.textContent = editing
      ? '未选中对象。点一下场景里的东西可以选中并拖动，也可以直接从下面的仓库里拿家具出来。'
      : '未选中对象';
  } else {
    const lines = [`已选中：${found.name}`, `位置 X ${found.x.toFixed(1)} · Z ${found.z.toFixed(1)}`];
    if (canTransform) {
      lines.push(`朝向 ${Math.round((found.rot * 180) / Math.PI)}° · 缩放 ${(found.scale ?? 1).toFixed(2)}×`);
    }
    if (!isFurniture && entry?.kind === 'building') lines.push('建筑不能旋转/缩放，只能移动');
    selectedInfo.textContent = lines.join('\n');
  }

  const setEnabled = (act, enabled) => {
    const button = document.querySelector(`#actionRow [data-act="${act}"]`);
    if (button) button.disabled = !enabled;
  };
  setEnabled('rotate', canTransform);
  setEnabled('scaleUp', isFurniture);
  setEnabled('scaleDown', isFurniture);
  setEnabled('duplicate', isFurniture);
  setEnabled('remove', isFurniture || entry?.kind === 'decor');
}

function rotateSelected(direction = 1) {
  if (!selectedId) return;
  const angle = world?.rotatePlaceable?.(selectedId, direction * (Math.PI / 12));
  if (angle === null || angle === undefined) toast('建筑不能旋转，只能移动');
  else updateSelectedInfo();
}

function scaleSelected(factor) {
  if (!selectedId) return;
  const scale = world?.scalePlaceable?.(selectedId, factor);
  if (scale === null || scale === undefined) {
    toast('只有家具能缩放');
    return;
  }
  updateSelectedInfo();
}

function duplicateSelected() {
  if (!selectedId) return;
  const created = world?.duplicatePlaceable?.(selectedId);
  if (!created) {
    toast('只有家具能复制');
    return;
  }
  selectedId = created.id;
  updateSelectedInfo();
  toast(`已复制：${created.name}`);
}

function removeSelected() {
  const entry = selectedEntry();
  if (!entry) return;
  const name = entry.kind === 'furniture' ? entry.def.name : entry.data.name;
  if (entry.kind !== 'furniture' && entry.kind !== 'decor') {
    toast('建筑和街道固定物件不能删除');
    return;
  }
  if (!world.removePlaceable(selectedId)) {
    toast('这个对象不能删除');
    return;
  }
  selectedId = null;
  updateSelectedInfo();
  toast(`已删除：${name}`);
}

function toggleEdit() {
  editing = !editing;
  selectedId = null;
  dragging = false;
  editPanel.classList.toggle('hidden', !editing);
  document.body.classList.toggle('editing', editing);
  updateSelectedInfo();
}

/* ---------------- 坐 / 躺 / 双人互动 ---------------- */

const promptEl = document.getElementById('prompt');

/* ---------------- 和居民说话 ---------------- */

// 对话框里的每一句都要真的"说"出来。
// 直播画面上没有 HUD，观众能读到的只有气泡；如果这句没有声音，
// 画面就是两个人在无声地对望——气泡再漂亮也不像活人。
// 普通界面下也照说：点开对话能听见他开口，这件事本来就该有。
function speakDialogLine(who, text, isRora = false, speaker = null) {
  if (!text) return;
  const actor = speaker || (isRora ? 'rora' : 'npc');
  const curDialog = dialog;
  const curIndex = curDialog?.index ?? 0;
  // 直播开启且由 Fox/Rora 出声时：等这句 TTS 念完再自然停顿 0.7~1.2 秒翻页，避免话说到一半被掐断。
  const onDone = (autoMode && live.on && (actor === 'fox' || actor === 'rora'))
    ? () => {
      if (!dialog || dialog !== curDialog || dialog.index !== curIndex) return;
      if (dialogChoicesEl && !dialogChoicesEl.hidden) return;
      clearAutoLine();
      autoLineTimer = setTimeout(() => {
        autoLineTimer = 0;
        if (!dialog || dialog !== curDialog || dialog.index !== curIndex) return;
        if (dialogChoicesEl && !dialogChoicesEl.hidden) return;
        advanceDialog();
      }, 650 + Math.random() * 550);
    }
    : null;
  if (actor === 'fox') voice.speak(text, { actor: 'fox', id: 'fox', onDone });
  else if (actor === 'rora') voice.speak(text, { actor: 'rora', id: 'rora', onDone });
  else voice.speak(text, { actor: 'npc', id: who?.id });
}

function syncDialogSpeaker() {
  if (!dialog) return;
  const speaker = dialog.speakers?.[dialog.index] || (dialog.isRora ? 'rora' : 'npc');
  if (speaker === 'fox') {
    dialogNameEl.textContent = 'fox';
    dialogRoleEl.textContent = '小狐狸';
  } else if (speaker === 'rora') {
    dialogNameEl.textContent = 'rora';
    dialogRoleEl.textContent = '咖啡馆帮工';
  } else {
    dialogNameEl.textContent = dialog.npc?.name || '居民';
    dialogRoleEl.textContent = dialog.npc?.role || '';
  }
}

// Fox 在正常对话里也要开口：短、具体、不客服腔。
const FOX_DIALOG_REPLIES = [
  '嗯，我在听。', '你先说。', '不用急。', '那就去。', '我在。', '……好。',
  '今天风不大。', '你别站太久。', '这事我记着。'
];
function foxReplyFor(line, index = 0) {
  const text = String(line || '');
  const n = needs?.state?.();
  if (n && n.hunger > 78) return '我先去吃点东西。';
  if (n && n.fatigue > 82) return '有点困，我坐一会儿。';
  if (text.includes('？') || text.includes('?')) {
    return ['嗯，怎么了？', '我在。', '你说。'][index % 3];
  }
  if (text.includes('吃') || text.includes('饿')) return n?.hunger > 60 ? '我去买点吃的。' : '家里还有吃的。';
  if (text.includes('睡') || text.includes('累')) return '累了就回去歇着。';
  if (text.includes('雨')) return '伞带了。';
  if (text.includes('谢谢')) return '不用谢。';
  if (text.includes('工钱') || text.includes('钱')) return '够花就行。';
  if (currentPeriod === 'night') return '夜里凉，早点回。';
  return FOX_DIALOG_REPLIES[index % FOX_DIALOG_REPLIES.length];
}

function roraExchange(period = currentPeriod) {
  const lines = [];
  const speakers = [];
  const roraLines = companion.userData.lifeApi.say(period);
  roraLines.forEach((line, index) => {
    lines.push(line);
    speakers.push('rora');
    lines.push(foxReplyFor(line, index));
    speakers.push('fox');
  });
  return { lines, speakers };
}

// 换台词时让文字轻轻上来一点：没有这一下，气泡里的字是"跳"过去的，
// 像换了一张幻灯片，不像有人在说下一句。
function setDialogText(text) {
  dialogTextEl.textContent = text;
  dialogTextEl.classList.remove('swap');
  void dialogTextEl.offsetWidth;
  dialogTextEl.classList.add('swap');
}

// 对话框不只服务居民：rora 和公园里的蛋也走这一套，但它们没有 memory / mind。
// 所以换时段要"重新说一遍"这件事不能直接调 npcs.say —— 每个对话框自己带着
// refresh：怎么按新时段重新组织台词。默认才是居民那套。
function clearAutoLine() {
  if (autoLineTimer) { clearTimeout(autoLineTimer); autoLineTimer = 0; }
}

function scheduleAutoLine() {
  clearAutoLine();
  if (!autoMode || !dialog) return;
  const line = dialog.lines[dialog.index] || '';
  const speaker = dialog.speakers?.[dialog.index] || (dialog.isRora ? 'rora' : 'npc');
  const waitTts = live.on && (speaker === 'fox' || speaker === 'rora');
  // 直播有声时交给 speakDialogLine 的 onDone 翻页，这里只留较长的防卡死上限；
  // 无声气泡模式仍按阅读速度自然翻页。
  const delay = waitTts
    ? Math.max(9500, 3500 + String(line).length * 380)
    : 1100 + Math.random() * 1400 + String(line).length * 200;
  autoLineTimer = setTimeout(() => {
    autoLineTimer = 0;
    if (!dialog) return;
    if (dialogChoicesEl && !dialogChoicesEl.hidden) return;
    advanceDialog();
  }, delay);
}

function hideDialogChoices() {
  if (!dialogChoicesEl) return;
  dialogChoicesEl.hidden = true;
  dialogChoicesEl.replaceChildren();
}

function pickAutoChoice() {
  const choices = dialog?.choices;
  if (!Array.isArray(choices) || !choices.length) return 0;
  const labels = choices.map((choice) => String(choice?.label || ''));
  // 只认真正的"退一步"，不要被"不是故意""什么都不说"这种字面里的"不"骗到。
  const negative = labels.findIndex((label) => /不太方便|改天|先到这儿|还没想好|不想解释|算了|下次吧/.test(label));
  const mood = needs?.state?.().mood ?? 60;
  const affinity = relationship?.state?.().affinity ?? 0;
  const tension = romance?.state?.().tension ?? 0;
  const myWarmth = Number(impressions?.view?.('fox')?.warmth ?? 0);
  // 心情低、关系还浅、心里有结、或 Fox 自己对她温度偏凉：会挑"改天/先不"这类退一步的答案。
  const shy = mood < 48 || affinity < 20 || tension >= 40 || myWarmth <= -10;
  if (negative >= 0 && shy) return negative;
  // 心里已经很暖且没心结时不再随机犹豫；关系还生的时候偶尔不接第一句，别像背台词。
  if (myWarmth >= 18 && tension < 30) return 0;
  if (labels.length > 1 && affinity < 40 && Math.random() < 0.15) return 1;
  return 0;
}

function showDialogChoices() {
  if (!dialog || !dialog.choices?.length || !dialogChoicesEl) return;
  dialogChoicesEl.replaceChildren();
  dialog.choices.forEach((choice, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dialog-choice';
    button.textContent = `${index + 1}. ${choice.label}`;
    button.addEventListener('click', () => chooseDialog(index));
    dialogChoicesEl.append(button);
  });
  dialogChoicesEl.hidden = false;
  dialogChoicesEl.querySelector('button')?.focus({ preventScroll: true });
  if (autoMode) {
    clearTimeout(autoChoiceTimer);
    autoChoiceTimer = setTimeout(() => {
      if (dialog && dialogChoicesEl && !dialogChoicesEl.hidden) chooseDialog(pickAutoChoice());
    }, 2200);
  }
}

function chooseDialog(index) {
  if (!dialog?.choices?.length) return;
  const choice = dialog.choices[index];
  if (!choice) return;
  const callback = choice.onSelect;
  const npc = dialog.npc;
  clearTimeout(autoChoiceTimer);
  clearAutoLine();
  hideDialogChoices();
  closeDialog();
  if (typeof callback === 'function') setTimeout(() => callback(npc), 0);
}

function openDialog(npc, { onClose = null, lines = null, refresh = null, speaker = null, choices = null, speakers = null } = {}) {
  if (!npc) return;
  // 已经开着一段对话时先收尾再开新的：覆盖式打开会丢掉旧 dialog 的 onClose，
  // 比如 rora 对话被调试 talk() 顶掉，setTalking(false) 不执行，她就永远停在那里。
  if (dialog) closeDialog();
  // 台词不是从三句备选里抽的：招呼看多久没见，中间三句是今天他惦记的那件事。
  // lines 用于"他刚好说了句别的"这种一次性的话（比如接过东西道谢）
  const spoken = lines && lines.length
    ? lines
    : (npcs?.say(npc, currentPeriod) || npc.lines?.[currentPeriod] || ['……']);
  dialog = {
    npc,
    index: 0,
    lines: spoken,
    onClose,
    // 一次性的话（道谢、蛋的台词）换时段还是那几句；居民才重新说
    refresh: refresh || ((period) => (lines?.length
      ? lines
      : (npcs?.say(npc, period) || npc.lines?.[period] || null))),
    who: speaker ? speaker.who : npc,
    isRora: Boolean(speaker ? speaker.isRora : npc?.rora),
    choices: Array.isArray(choices) ? choices : null,
    speakers: Array.isArray(speakers) ? speakers : null
  };
  npcs?.setTalking(npc, true);
  dialogNameEl.textContent = npc.name;
  dialogRoleEl.textContent = npc.role;
  syncDialogSpeaker();
  dialogHold = 0; // 新对话从头计时，别继承上一段的自动翻页进度
  setDialogText(dialog.lines[0]);
  dialogEl.classList.remove('hidden');
  speakDialogLine(dialog.who, dialog.lines[0], dialog.isRora);
  audio.sfx('tick');
  if (dialog.choices && dialog.lines.length === 1) showDialogChoices();
  scheduleAutoLine();
}

function advanceDialog() {  if (!dialog) return;
  // 手动按 E 推进也要清自动翻页计时：否则直播下 E 和 tickDialogHold 同帧触发，
  // 会一口气跳过两句。
  dialogHold = 0;
  // 已经在最后一句：再按一次就把话说完，不用多按一下
  if (dialog.index >= dialog.lines.length - 1) {
    if (dialog.choices?.length) { showDialogChoices(); return; }
    closeDialog(); return;
  }
  dialog.index += 1;
  setDialogText(dialog.lines[dialog.index]);
  syncDialogSpeaker();
  speakDialogLine(dialog.who, dialog.lines[dialog.index], dialog.isRora, dialog.speakers?.[dialog.index]);
  if (dialog.choices && dialog.index >= dialog.lines.length - 1) showDialogChoices();
  else scheduleAutoLine();
}

function closeDialog() {
  if (!dialog) return;
  const done = dialog.onClose;
  // 话听完了才算"说出来了"：按 Esc 半句就走，不算听
  const heardOut = dialog.index >= dialog.lines.length - 1;
  const who = dialog.npc;
  npcs?.setTalking(dialog.npc, false);
  dialog = null;
  clearTimeout(autoChoiceTimer);
  clearAutoLine();
  hideDialogChoices();
  dialogEl.classList.add('hidden');
  // 半句就走：把还没念完的那句停掉，否则对话框关了，底下还飘出半句字幕
  voice.stop();
  if (heardOut && who) {
    const eased = npcs?.ease(who);
    if (eased?.ok && !eased.already) {
      // 不弹提示，只在心里记一笔：他的步子会松一点，明天的话也软一点
      audio.sfx('warm');
    }
  }
  if (done) done();
}

// 对话结束时把实际说过的几句交给印象层，让双方各自消化刚才聊了什么。
function reflectAfterRoraTalk(closed) {
  if (!closed || freshWorld) return;
  const spokenCount = Math.min(closed.lines?.length || 0, (closed.index ?? 0) + 1);
  if (spokenCount < 2) return;
  const lines = closed.lines.slice(0, spokenCount);
  const speakers = (closed.speakers || []).slice(0, spokenCount);
  impressions.afterTalk({
    lines,
    speakers,
    relationship: relationship.state(),
    romance: romance.state(),
    period: currentPeriod,
    weather: weather.state()
  }).catch(() => {});
}

// 和 rora 说话。走的是跟居民同一套对话框，只是台词由她自己的日子拼出来：
// 招呼看多久没见 → 她记着的那件事 → 此刻 → 心事 → 告别，最后可能话说一半
function openRomanceDialog(special, mom, { initiator = 'rora', purpose = 'date' } = {}) {
  if (!special) return false;
  const shell = { id: 'rora', name: 'rora', role: '咖啡馆帮工', rora: true, mind: mom.mind };
  const waitAi = !freshWorld;
  mom.setTalking(true);
  let fallbackTimer = 0;
  let opened;
  dialog = {
    npc: shell,
    index: 0,
    lines: special.lines,
    speakers: special.lines.map(() => 'rora'),
    choices: special.choices || null,
    refresh: () => dialog?.lines || special.lines,
    who: null,
    isRora: true,
    onClose: () => {
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = 0; }
      mom.setTalking(false);
      reflectAfterRoraTalk(opened);
    }
  };
  opened = dialog;
  dialogNameEl.textContent = 'rora';
  dialogRoleEl.textContent = '咖啡馆帮工';
  dialogHold = 0;
  syncDialogSpeaker();
  dialogEl.classList.remove('hidden');
  audio.sfx('tick');

  const presentFirst = (lines, speakers) => {
    if (dialog !== opened) return;
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = 0; }
    opened.lines = lines;
    opened.speakers = speakers;
    opened.index = 0;
    setDialogText(opened.lines[0]);
    syncDialogSpeaker();
    speakDialogLine(null, opened.lines[0], true, opened.speakers?.[0] || 'rora');
    if (opened.choices && opened.lines.length === 1) showDialogChoices();
    else scheduleAutoLine();
  };

  if (!waitAi) {
    presentFirst(special.lines, special.lines.map(() => 'rora'));
    return true;
  }

  // 正常/直播模式：先静默等 AI 最多 2.6 秒，避免先念模板再中途掐断改口。
  let firstShown = false;
  setDialogText('……');
  fallbackTimer = setTimeout(() => {
    fallbackTimer = 0;
    if (dialog !== opened || firstShown) return;
    firstShown = true;
    presentFirst(special.lines, special.lines.map(() => 'rora'));
  }, 2600);

  // 约会不再念固定剧本：AI 回来直接用他们自己的对话；超时才退回规则台词。
  dialogueBrain.converse({
    mom,
    relationship: relationship.state(),
    romance: romance.state(),
    fox: { needs: needs.state(), work: workbench.state(), pose: playerPose?.type || null },
    period: currentPeriod,
    weather: weather.state(),
    memory: foxMemory,
    roraMemory: roraLife?.memory || null,
    impressions: impressions.state(),
    initiator,
    purpose: special.kind === 'confession' ? 'confess' : special.kind === 'conflict' ? 'apologize' : (purpose || special.kind || 'date'),
    fallback: { lines: special.lines, speakers: special.lines.map(() => 'rora') }
  }).then((result) => {
    if (dialog !== opened || !result?.lines?.length) return;
    if (!firstShown) {
      firstShown = true;
      presentFirst(result.lines, result.speakers);
      return;
    }
    const same = result.lines.length === special.lines.length
      && result.lines.every((line, i) => line === special.lines[i]);
    if (same) return;
    // 首句已经开口：不打断正在念的那句，只把后续还没念的台词换成 AI 的。
    const cur = opened.index;
    const headLines = opened.lines.slice(0, cur + 1);
    const headSpeakers = (opened.speakers || []).slice(0, cur + 1);
    const tailStart = Math.min(cur + 1, result.lines.length);
    if (tailStart < result.lines.length) {
      opened.lines = headLines.concat(result.lines.slice(tailStart));
      opened.speakers = headSpeakers.concat(result.speakers.slice(tailStart));
    }
  }).catch(() => {
    if (dialog === opened && !firstShown) {
      firstShown = true;
      presentFirst(special.lines, special.lines.map(() => 'rora'));
    }
  });
  return true;
}

function openRoraDialog({ initiator = 'rora', purpose = 'chat' } = {}) {
  if (!nearRora || dialog) return false;
  const mom = companion.userData.lifeApi;
  // 她在往家走的路上也别喊：对话里 runSleep() 仍会推进，人会在你面前走到家、
  // hideBody 消失，气泡却还以她的名义说话（直播间就是对着空气聊天）。
  if (mom.sleeping) return false;
  const special = romance?.talk?.();
  if (special) return openRomanceDialog(special, mom, { initiator, purpose });
  const exchange = roraExchange(currentPeriod);
  const lines = exchange.lines;
  const waitAi = !freshWorld;
  mom.setTalking(true);
  let fallbackTimer = 0;
  let opened;
  dialog = {
    // 给对话框一个"像 npc"的壳：closeDialog 里的 easing 直接作用在她的 mind 上
    npc: { id: 'rora', name: 'rora', role: '咖啡馆帮工', mind: mom.mind, rora: true },
    index: 0,
    lines,
    speakers: exchange.speakers,
    // 换时段时她要说新时段的话，由她自己的日子拼，而不是居民那套
    refresh: (period) => roraExchange(period).lines,
    who: null,
    isRora: true,
    onClose: () => {
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = 0; }
      mom.setTalking(false);
      reflectAfterRoraTalk(opened);
    }
  };
  opened = dialog;
  dialogNameEl.textContent = 'rora';
  dialogRoleEl.textContent = '咖啡馆帮工';
  dialogEl.classList.remove('hidden');
  syncDialogSpeaker();
  audio.sfx('tick');

  const presentFirst = (nextLines, nextSpeakers) => {
    if (dialog !== opened) return;
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = 0; }
    opened.lines = nextLines;
    opened.speakers = nextSpeakers;
    opened.index = 0;
    setDialogText(opened.lines[0]);
    syncDialogSpeaker();
    speakDialogLine(null, opened.lines[0], true, opened.speakers?.[0]);
    scheduleAutoLine();
  };

  if (!waitAi) {
    presentFirst(lines, exchange.speakers);
    return true;
  }

  let firstShown = false;
  setDialogText('……');
  fallbackTimer = setTimeout(() => {
    fallbackTimer = 0;
    if (dialog !== opened || firstShown) return;
    firstShown = true;
    presentFirst(lines, exchange.speakers);
  }, 2600);

  dialogueBrain.converse({
    mom,
    relationship: relationship.state(),
    romance: romance.state(),
    fox: { needs: needs.state(), work: workbench.state(), pose: playerPose?.type || null },
    period: currentPeriod,
    weather: weather.state(),
    memory: foxMemory,
    // 恋爱事件是写进她记忆的（约会、失约、道歉、告白），对话如果只看 Fox 的记忆，
    // 写出来的台词就永远不知道两个人昨天刚吵过——所以两边都给它。
    roraMemory: roraLife?.memory || null,
    impressions: impressions.state(),
    initiator,
    purpose,
    fallback: exchange
  }).then(async (result) => {
    if (dialog !== opened || !result?.lines?.length) return;
    const unchanged = result.lines.length === exchange.lines.length
      && result.lines.every((line, i) => line === exchange.lines[i]);
    if (unchanged) {
      // 双人 AI 没回来：至少让 Rora 的开场那句走她自己的单句大脑，别停在纯模板。
      const first = exchange.lines[0];
      const enhanced = await roraBrain.reply({
        mom, relationship: relationship.state(), romance: romance.state(), fallback: [first]
      });
      if (dialog !== opened) return;
      const nextLines = exchange.lines.slice();
      if (enhanced?.[0]) nextLines[0] = enhanced[0];
      if (!firstShown) {
        firstShown = true;
        presentFirst(nextLines, exchange.speakers);
      }
      return;
    }
    if (!firstShown) {
      firstShown = true;
      presentFirst(result.lines, result.speakers);
      return;
    }
    // 首句已用模板开口：不掐断正在念的那句，从下一句起平滑切到 AI 台词。
    const cur = opened.index;
    const headLines = opened.lines.slice(0, cur + 1);
    const headSpeakers = (opened.speakers || []).slice(0, cur + 1);
    const tailStart = Math.min(cur + 1, result.lines.length);
    if (tailStart < result.lines.length) {
      opened.lines = headLines.concat(result.lines.slice(tailStart));
      opened.speakers = headSpeakers.concat(result.speakers.slice(tailStart));
    }
  }).catch(() => {
    if (dialog === opened && !firstShown) {
      firstShown = true;
      presentFirst(lines, exchange.speakers);
    }
  });
  return true;
}

/* ---------------- 帮他一下：心事可介入 ---------------- */

// 心事分三种：给得出东西的、借得出钱的、只能陪着站的。
// 前两种按 G 就是一下的事；第三种得站着不动两秒多——陪人这件事没法按一下就完成。
let comfort = null;

function pantryLine(keys) {
  if (!keys) return null;
  const items = pantry.state().items;
  for (const key of keys) {
    const line = items.find((item) => item.key === key);
    if (line && line.qty > 0) return line;
  }
  return null;
}

// 提示行里那一句：够不够、缺什么，一句话说完
function helpHint(npc) {
  const plan = npcs?.help(npc);
  if (!plan) return null;
  if (plan.kind === 'item') {
    if (pantryLine(plan.goods)) return `G ${plan.label}`;
    const want = GOODS[plan.goods?.[0]]?.name || '东西';
    return `G · 想要${want} · 身上没有`;
  }
  if (plan.kind === 'coin') {
    return wallet.coins >= plan.amount
      ? `G ${plan.label}`
      : `G · 要借 ${plan.amount} 币 · 你不够`;
  }
  return `G ${plan.label}`;
}

function startComfort(npc, plan) {
  comfort = { npc, plan, t: 0, need: 2.4, x: player.position.x, z: player.position.z };
  npcs?.setTalking(npc, true);
  audio.sfx('tick');
  toast(`陪${npc.name}站一会儿 · 站着别动`);
}

// 陪站：玩家挪开、走远、换场景都算没听完
function tickComfort(dt) {
  if (!comfort) return;
  const npc = comfort.npc;
  if (currentScene !== 'street') { comfort = null; npcs?.setTalking(npc, false); return; }
  // 按距离判断，不按"最近的是谁"——街上人多时最近的那个会来回换
  if (Math.hypot(npc.x - player.position.x, npc.z - player.position.z) > 3.2) {
    comfort = null;
    npcs?.setTalking(npc, false);
    // 说好了要听、结果人走了：这件事他会记住，下次见面第一句就是这个
    npcs?.noteMissed(npc, '听我说完那件事');
    toast(`${npc.name}走开了 · 那句话没说完`);
    return;
  }
  // 自己挪了位置也算走开：陪人站着这件事，站着本身就是内容
  if (Math.hypot(player.position.x - comfort.x, player.position.z - comfort.z) > 0.6) {
    comfort = null;
    npcs?.setTalking(npc, false);
    npcs?.noteMissed(npc, '听我说完那件事');
    toast('你走开了 · 他那句话没说完');
    return;
  }
  comfort.t += dt;
  npc.pause = Math.max(npc.pause, 0.6);
  if (comfort.t < comfort.need) return;
  const plan = comfort.plan;
  comfort = null;
  npcs?.setTalking(npc, false);
  const result = npcs?.resolve(npc, plan.key);
  if (!result?.ok) return;
  needs.feel('help');
  audio.sfx('warm');
  openDialog(npc, { lines: [result.thanks] });
  toast(`听完了 · ${result.name}这件事过去了`);
}

function helpNear() {
  if (!nearNpc || currentScene !== 'street') return { ok: false, reason: 'no-npc' };
  const npc = nearNpc;
  const plan = npcs?.help(npc);
  if (!plan) {
    toast(`${npc.name}今天没什么要人帮的`);
    audio.sfx('deny');
    return { ok: false, reason: 'no-worry' };
  }

  if (plan.kind === 'item') {
    const line = pantryLine(plan.goods);
    if (!line) {
      const want = GOODS[plan.goods?.[0]]?.name || '东西';
      toast(`你身上没有${want} · 去商场或面包房买了再来`);
      audio.sfx('deny');
      return { ok: false, reason: 'no-item', want };
    }
    pantry.take(line.key, 1);
    renderWalletHud();
    audio.sfx('handover');
    const result = npcs.resolve(npc, plan.key);
    needs.feel('help');
    openDialog(npc, { lines: [result.thanks] });
    toast(`把${line.name}给了${npc.name} · ${result.name}这件事过去了`);
    return { ok: true, via: 'item', item: line.name, worry: result.name };
  }

  if (plan.kind === 'coin') {
    if (wallet.coins < plan.amount) {
      toast(`还差 ${plan.amount - wallet.coins} 币`);
      audio.sfx('deny');
      return { ok: false, reason: 'no-coins', short: plan.amount - wallet.coins };
    }
    wallet.spend(plan.amount, `借给${npc.name}`);
    renderWalletHud();
    audio.sfx('coin');
    const result = npcs.resolve(npc, plan.key);
    needs.feel('help');
    openDialog(npc, { lines: [result.thanks] });
    toast(`借了 ${plan.amount} 币给${npc.name} · ${result.name}这件事过去了`);
    return { ok: true, via: 'coin', amount: plan.amount, worry: result.name };
  }

  // listen：给不出东西，只能站在这儿。这才是最难的一种
  startComfort(npc, plan);
  return { ok: true, via: 'listen', started: true, need: comfort.need };
}

/* ---------------- 世界币 / 购物 ---------------- */

const walletCoinsEl = document.getElementById('walletCoins');
const walletBasketEl = document.getElementById('walletBasket');
const soundBtnEl = document.getElementById('soundBtn');
const soundVolEl = document.getElementById('soundVolume');

function renderSoundHud() {
  if (soundBtnEl) {
    soundBtnEl.textContent = audio.muted ? '声音 · 关' : '声音 · 开';
    soundBtnEl.classList.toggle('muted', audio.muted);
  }
  if (soundVolEl) soundVolEl.value = String(Math.round(audio.volume * 100));
}

if (soundVolEl) {
  soundVolEl.addEventListener('input', () => {
    audio.unlock();
    const value = Number(soundVolEl.value) / 100;
    audio.setVolume(value);
    if (audio.muted && value > 0) audio.setMuted(false);
    renderSoundHud();
  });
}
soundBtnEl?.addEventListener('click', () => {
  audio.unlock();
  audio.toggleMute();
  renderSoundHud();
  audio.sfx('tick');
});
renderSoundHud();
const liveRowEl = document.getElementById('liveRow');
const liveTextEl = document.getElementById('liveText');
const liveGiftEl = document.getElementById('liveGift');
const streamViewersEl = document.querySelector('[data-stream-viewers]');
const streamChatEl = document.querySelector('[data-stream-chat]');
const streamGiftEl = document.querySelector('[data-stream-gift]');
const voiceLineEl = document.getElementById('voiceLine');
let walletHudTimer = 0;
let restockTimer = 0;
// 房租的"今天交过了"必须写在磁盘上，不能只留在内存里：
// 不然同一天刷新一次，清晨又能扣一遍 30 币。
const RENT_KEY = 'my-world-rent-day-v1';
function saveRentStamp(value) {
  try { localStorage.setItem(RENT_KEY, value); } catch { /* 无痕模式就算了 */ }
}
let rentStamp = (() => {
  try { return localStorage.getItem(RENT_KEY); } catch { return null; }
})();
let voiceLineTimer = 0;
let foodTimer = 0;
let needContextTimer = 0;
let weatherTick = 0;
let rainAnnounced = false;
const needsFlagged = { starving: false, sleepy: false };

function renderLiveHud() {
  const state = live.state();
  if (liveRowEl) {
    liveRowEl.classList.toggle('on', state.on);
    if (liveTextEl) liveTextEl.textContent = state.on ? `直播中 · ${state.viewers} 人在看` : '未开播 · L 开播';
    if (liveGiftEl) {
      liveGiftEl.textContent = state.giftTotal > 0
        ? `礼物 ${state.giftTotal} 分 → ${state.giftCoins} 币 · 牵挂 ${Math.round(state.warmth)}`
        : '';
    }
  }
  if (streamViewersEl) streamViewersEl.textContent = state.on ? `${state.viewers} 人` : '未开播';
  if (streamChatEl) {
    const rows = (state.messages || []).slice(0, 6).reverse();
    streamChatEl.innerHTML = '';
    for (const msg of rows) {
      const el = document.createElement('div');
      el.className = 'stream-msg' + (msg.gift ? ' gift' : '');
      const who = document.createElement('b');
      who.textContent = msg.user;
      el.append(who, document.createTextNode(msg.gift ? `送出「${msg.gift}」` : msg.text));
      streamChatEl.append(el);
    }
  }
  if (streamGiftEl) {
    const latest = (state.messages || []).find((msg) => msg.gift);
    streamGiftEl.textContent = latest ? `${latest.user} 送出「${latest.gift}」` : '';
    streamGiftEl.classList.toggle('on', Boolean(latest && state.on));
  }
}

// 字幕：直播里听到的声音，和画面下方出现的是同一句。
// rora 的台词永远不会挂"对镜头"，因为她不知道有观众。
function showSubtitle(line) {
  if (!voiceLineEl || !line) return;
  // 对话框打开时，这句话已经在对话框里了；再压一条字幕上来，两张嘴会叠在一起
  if (dialog) return;
  const names = { fox: '狐狸', rora: 'rora', narrator: '旁白' };
  voiceLineEl.replaceChildren();
  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = names[line.actor] || '狐狸';
  const text = document.createElement('span');
  text.textContent = line.text;
  voiceLineEl.append(who, text);
  if (line.actor === 'fox' && line.to === 'audience' && live.on) {
    const tag = document.createElement('span');
    tag.className = 'to-audience';
    tag.textContent = '对镜头';
    voiceLineEl.appendChild(tag);
  }
  voiceLineEl.classList.add('show');
  clearTimeout(voiceLineTimer);
  voiceLineTimer = setTimeout(() => voiceLineEl.classList.remove('show'), Math.min(7000, 1500 + line.text.length * 120));
}

function renderWalletHud() {
  if (walletCoinsEl) walletCoinsEl.textContent = String(wallet.coins);
  if (!walletBasketEl) return;
  const basket = shopper.basket;
  if (basket.count > 0) {
    walletBasketEl.textContent = `篮子 ${basket.count} 件 · ${basket.total} 币`;
    walletBasketEl.classList.add('filled');
  } else {
    const stored = pantry.state().count;
    walletBasketEl.textContent = stored > 0 ? `篮子空着 · 家里 ${stored} 件` : '篮子空着';
    walletBasketEl.classList.remove('filled');
  }
}

/* ---------------- 需求：饿了吃、困了睡 ---------------- */

const needHungerEl = document.getElementById('needHunger');
const needFatigueEl = document.getElementById('needFatigue');
const needMoodEl = document.getElementById('needMood');
const needsEmotionEl = document.getElementById('needsEmotion');

function paintNeed(el, fullness) {
  if (!el) return;
  const value = Math.max(0, Math.min(100, fullness));
  el.style.width = `${value}%`;
  el.classList.toggle('low', value < 28);
  el.classList.toggle('mid', value >= 28 && value < 55);
}

function renderNeedsHud() {
  const state = needs.state();
  // 条上显示的是"还剩多少"：饿了条短，困了条短，心情差条短
  paintNeed(needHungerEl, 100 - state.hunger);
  paintNeed(needFatigueEl, 100 - state.fatigue);
  paintNeed(needMoodEl, state.mood);
  if (needsEmotionEl) {
    needsEmotionEl.textContent = state.emotion.name;
    needsEmotionEl.style.color = state.emotion.color;
  }
}

// 家里能吃东西的地方：冰箱（存粮）、灶台、餐边柜。
// 刻意不放餐桌 / 中岛——那两件旁边就是椅子，E 会跟"坐下"抢
const FOOD_SPOTS = new Set(['fridge', 'stove-counter', 'sideboard']);
let foodNear = null;

function findFoodSpot() {
  if (!world?.placeables) return null;
  let best = null;
  for (const entry of world.placeables.values()) {
    if (entry.kind !== 'furniture') continue;
    if (!FOOD_SPOTS.has(entry.data.type)) continue;
    const distance = Math.hypot(entry.data.x - player.position.x, entry.data.z - player.position.z);
    if (distance > 2.3) continue;
    if (!best || distance < best.distance) {
      best = {
        id: entry.data.id,
        type: entry.data.type,
        distance: +distance.toFixed(2),
        name: entry.def?.name || furnitureDef(entry.data.type)?.name || '厨房'
      };
    }
  }
  return best;
}

// 柜子里能吃的：饮料也算，别把毛巾当晚饭
function edibleInPantry() {
  return pantry.state().items
    .filter((line) => {
      const good = GOODS[line.key];
      return good && (good.kind === 'food' || good.kind === 'drink');
    })
    .map((line) => {
      const good = GOODS[line.key];
      return { ...line, good, ...foodValue(good) };
    });
}

// 吃一件：饿了就挑最能顶的，不饿就挑最轻的，别一上来就啃芝士蛋糕
function eatSomething() {
  const edible = edibleInPantry();
  if (!edible.length) {
    toast('家里没吃的了 · 去超市或面包房买点');
    audio.sfx('deny');
    needs.feel('hungry');
    return { ok: false, reason: 'no-food' };
  }
  const hunger = needs.state().hunger;
  const sorted = edible.slice().sort((a, b) => a.satiety - b.satiety);
  const target = sorted.find((item) => item.satiety >= hunger * 0.7) || sorted[sorted.length - 1];
  pantry.take(target.key, 1);
  const result = needs.feed(target.good);
  audio.sfx('eat');
  const left = pantry.state().items.filter((line) => GOODS[line.key]?.kind === 'food' || GOODS[line.key]?.kind === 'drink')
    .reduce((sum, line) => sum + line.qty, 0);
  toast(`吃了${target.name} · 饱腹 +${result.satiety} · 家里还剩 ${left} 件`);
  renderWalletHud();
  renderNeedsHud();
  return { ok: true, name: target.name, satiety: result.satiety, mood: result.mood, before: result.before, after: result.after, left };
}

/* ---------------- 银行 / 大件 / 店的流水 ---------------- */

const bankPanelEl = document.getElementById('bankPanel');
const bankSavingsEl = document.getElementById('bankSavings');
const upgradeListEl = document.getElementById('upgradeList');
const shopLedgerEl = document.getElementById('shopLedger');
const roraPanelEl = document.getElementById('roraPanel');

// 一条"还剩多少"的细条：跟 HUD 上那三条需求条是同一套数字，只是小一号
function roraBar(value) {
  const width = Math.max(2, Math.min(100, value));
  return `<div class="bar"><i class="${width < 30 ? 'low' : ''}" style="width:${width}%"></i></div>`;
}

// rora 的一天：她跟狐狸一样会饿会累，也自己挣钱自己花。
// 面板上只放三样——身体、今天的进出、结余。多了就变成报表了
function renderRoraPanel() {
  if (!roraPanelEl) return;
  const mom = companion.userData.lifeApi;
  const d = mom.describe();
  const n = d.needs;
  const b = d.balance;
  const what = d.asleep ? '在家里睡着了'
    : d.mode === 'eat' ? '在找吃的'
      : d.mode === 'sleep' ? '撑不住，要回家'
        : d.doing;
  const tri = (label, value, hint) => `
    <div class="tri-cell" title="${hint}">
      <span>${label}</span>
      ${roraBar(value)}
    </div>`;
  roraPanelEl.innerHTML = `
    <div class="row"><b>此刻</b><span class="doing">${what}</span></div>
    <div class="tri">
      ${tri('饱', 100 - n.hunger, n.labels.hunger)}
      ${tri('力气', 100 - n.fatigue, n.labels.fatigue)}
      ${tri('心情', n.mood, `${n.labels.mood} · ${n.emotion}`)}
    </div>
    <div class="ledger">
      <div class="cell"><b>+${b.income}</b><span>进账</span></div>
      <div class="cell"><b>-${b.spend}</b><span>花掉</span></div>
      <div class="cell"><b class="aside">${b.saved || 0}</b><span>存起</span></div>
      <div class="cell"><b class="net${b.ok ? ' ok' : ''}">${b.net >= 0 ? '+' : ''}${b.net}</b><span>结余</span></div>
    </div>
    <div class="row"><b>钱</b><span>钱包 ${d.coins} · 存下 ${d.savings} · 记得 ${d.memories} 件事</span></div>
    ${(() => {
      const rel = relationship.state();
      const rom = romance?.state?.() || { stageName: '点头之交', dates: 0, pendingConflict: false };
      const progress = rel.levelName === '恋人' ? '心已亮' : (rel.heartHint || `亲近 ${rel.affinity}/${rel.threshold}`);
      return `<div class="row"><b>相处</b><span>${rel.levelName} · 好感 ${rel.affinity}/100 · ${progress}</span></div>
        <div class="row"><b>关系</b><span>${rom.stageName} · 约过 ${rom.dates} 次${rom.pendingConflict ? ' · 有话没说开' : ''}</span></div>`;
    })()}
  `;
}

function renderBankPanel() {
  const state = economy.state();
  if (bankSavingsEl) bankSavingsEl.textContent = String(state.savings);
  if (upgradeListEl) {
    upgradeListEl.innerHTML = state.upgrades.map((item) => `
      <div class="upgrade${item.owned ? ' owned' : ''}">
        <div class="u-body" title="${item.detail}">
          <div class="u-name">${item.name}${item.owned ? ' · 已有' : ''}</div>
          <div class="u-desc">${item.desc}</div>
        </div>
        ${item.owned ? '' : `<button data-upgrade="${item.id}">${item.cost} 币</button>`}
      </div>
    `).join('');
  }
  if (shopLedgerEl) {
    shopLedgerEl.innerHTML = state.shops.map((shop) => `
      <div class="row">
        <b>${shop.name} · ${shop.owner}</b>
        <span>${shop.coins} 币 · 卖 ${shop.sold}</span>
      </div>
    `).join('');
  }
  renderRoraPanel();
}

function toggleBank(show) {
  if (!bankPanelEl) return false;
  const next = show === undefined ? bankPanelEl.classList.contains('hidden') : show;
  bankPanelEl.classList.toggle('hidden', !next);
  if (next) {
    renderBankPanel();
    audio.sfx('tick');
  }
  return next;
}

// 玩法帮助：只从操作界面进；直播画面上它会被 CSS 藏掉，观众看不到
function toggleHelp(show) {
  const el = document.getElementById('helpPanel');
  if (!el) return false;
  const next = show === undefined ? el.classList.contains('hidden') : show;
  el.classList.toggle('hidden', !next);
  if (next) {
    toggleBank(false);
    if (editing) toggleEdit(); // 关掉编辑面板，别和帮助叠在右侧
    audio.sfx('tick');
  }
  return next;
}
document.getElementById('helpClose')?.addEventListener('click', () => toggleHelp(false));

function bankAction(kind) {
  if (kind === 'deposit100' || kind === 'depositAll') {
    const amount = kind === 'depositAll' ? wallet.coins : Math.min(100, wallet.coins);
    if (!amount) { toast('钱包里没钱可存'); return null; }
    if (!wallet.spend(amount, '存入银行')) return null;
    const result = economy.deposit(amount);
    audio.sfx('coin');
    toast(`存了 ${amount} 币 · 存款 ${result.savings} 币`);
  } else {
    const amount = Math.min(100, economy.savings);
    if (!amount) { toast('存款是空的'); return null; }
    const result = economy.withdraw(amount);
    if (!result.ok) return null;
    wallet.add(amount, '从银行取出');
    audio.sfx('coin');
    toast(`取出 ${amount} 币 · 存款 ${result.savings} 币`);
  }
  renderWalletHud();
  renderBankPanel();
  return true;
}

function buyUpgrade(id) {
  const result = economy.buyUpgrade(id, wallet);
  if (result.ok) {
    audio.sfx('hatch');
    toast(`买了「${result.name}」· ${result.desc} · 余额 ${result.coins}`);
    renderWalletHud();
    renderBankPanel();
  } else if (result.reason === 'not-enough-coins') {
    audio.sfx('deny');
    toast(`钱不够 · 还差 ${result.short} 币（可以去银行存款，或先做几单）`);
  } else if (result.reason === 'already-owned') {
    toast('这个已经有了');
  }
  return result;
}

document.getElementById('bankBtn')?.addEventListener('click', () => toggleBank());
document.getElementById('bankClose')?.addEventListener('click', () => toggleBank(false));
document.getElementById('bankDeposit100')?.addEventListener('click', () => bankAction('deposit100'));
document.getElementById('bankDepositAll')?.addEventListener('click', () => bankAction('depositAll'));
document.getElementById('bankWithdraw100')?.addEventListener('click', () => bankAction('withdraw100'));
upgradeListEl?.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-upgrade]');
  if (button) buyUpgrade(button.dataset.upgrade);
});

// 靠近货架时该显示什么：能拿哪件、能不能结账、怎么换货
function commercePrompt() {
  const focus = shopper.focus();
  if (!focus) return null;
  const parts = [];
  if (focus.good) parts.push(`E 拿 ${focus.good.name} · ${focus.good.price} 币`);
  if (focus.checkout && focus.basket > 0) parts.push(`R 结账 ${focus.total} 币`);
  if (!parts.length) parts.push(focus.checkout ? `${focus.title} · 先到货架拿货` : `${focus.title} · 已售完`);
  if (focus.goods.length > 1) parts.push('Q 换货');
  return parts.join(' · ');
}

function takeGood() {
  const result = shopper.pick();
  if (result.ok) {
    audio.sfx('pick');
    toast(`放进篮子：${result.item} · ${result.price} 币（还没付钱）`);
    renderWalletHud();
    return result;
  }
  audio.sfx('deny');
  if (result.reason === 'sold-out') {
    toast(`${result.good} 卖完了${result.suggest ? ` · 试试 ${result.suggest}` : ''}`);
  } else if (result.reason === 'not-near-shelf') {
    toast('站到货架旁边才能拿');
  } else {
    toast('这件拿不了');
  }
  return result;
}

function cycleGood() {
  const good = shopper.cycle(1);
  if (good) toast(`换到：${good.name} · ${good.price} 币`);
  return good;
}

function payBasket() {
  const result = shopper.checkout();
  if (result.ok) {
    audio.sfx('checkout');
    // 钱不是消失了：进的是这间店店主的钱袋（结账时已经记账，这里只是报一下）
    needs.feel('buy');
    const owner = lastSaleOwner?.owner;
    toast(`结账 ${result.total} 币 · ${result.items.join('、')} · 家里存了 ${result.pantry ?? 0} 件 · 余额 ${result.coins}${owner ? ` · ${owner}收下了` : ''}`);
    renderWalletHud();
    return result;
  }
  audio.sfx('deny');
  needs.feel('deny');
  if (result.reason === 'empty-basket') toast('篮子还是空的');
  else if (result.reason === 'not-at-counter') toast('走到收银台再结账');
  else if (result.reason === 'not-enough-coins') toast(`世界币不够 · 还差 ${result.short} 币`);
  else toast('现在结不了账');
  return result;
}

/* ---------------- 宠物：草丛里的蛋，孵出来就跟着你 ---------------- */
const PET_KEY = 'my-world-pet-v1';

// 读档要保留整份养成数据（亲密 / 饱食），不能只留一个 hatched 布尔。
// 顺手做类型钳制：脏存档、旧版本、手改 localStorage 都不能让数值变成 NaN。
function readPetSave() {
  try {
    const data = JSON.parse(localStorage.getItem(PET_KEY) || 'null');
    if (!data || !data.hatched) return null;
    const clampNum = (value, lo, hi, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
    };
    return {
      hatched: true,
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 12) : '小兽',
      bond: clampNum(data.bond, 0, 100, 0),
      satiety: clampNum(data.satiety, 0, 100, 70)
    };
  } catch {
    return null;
  }
}

function savePet(extra = {}) {
  petState = { ...petState, ...extra };
  try {
    localStorage.setItem(PET_KEY, JSON.stringify({ ...petState, at: Date.now() }));
  } catch { /* 隐私模式：这一次仍然能带着它 */ }
}

// 一行可读的心情 / 成长阶段，都从亲密和饱食派生，不单独存，免得两处对不上
const PET_STAGES = [
  { min: 0, name: '幼兽' },
  { min: 22, name: '少年' },
  { min: 58, name: '成兽' }
];
function petStage() {
  let stage = PET_STAGES[0];
  for (const s of PET_STAGES) if ((petState.bond || 0) >= s.min) stage = s;
  return stage;
}
function petMood() {
  const score = (petState.satiety || 0) * 0.55 + (petState.bond || 0) * 0.45;
  if (score < 25) return '蔫蔫的';
  if (score < 50) return '安静';
  if (score < 78) return '快活';
  return '黏人';
}

petState = readPetSave() || { hatched: false, name: '小兽', bond: 0, satiety: 70 };

// 公园里找那枚蛋；已经孵过就把它藏起来，不删玩家布局
function findEgg() {
  eggRef = null;
  eggNear = false;
  if (!world || world.variant !== 'park') return;
  for (const [id, entry] of world.placeables) {
    if (entry.kind !== 'furniture' || entry.data.type !== 'mystery-egg') continue;
    eggRef = { id, x: entry.data.x, z: entry.data.z, visual: entry.visual };
    break;
  }
  if (eggRef && petState.hatched) eggRef.visual.visible = false;
}

const EGG_LINES = [
  '……（蛋壳里传来很轻的呼吸声，一下，又一下）',
  '（你把手放上去，壳是温的，忽然震了一下）',
  '（咔——一道细缝，从顶上裂开）'
];

function talkToEgg() {
  if (!eggRef || petState.hatched || hatching) return;
  // 蛋不是居民：没有 mind 记"聊过了"，也没有 memory 能出题。
  // 台词要作为 openDialog 的 lines 传，塞在 npc 对象里是不会被读到的。
  openDialog(
    { name: '温热的蛋', role: '公园 · 草丛里' },
    { lines: EGG_LINES, onClose: hatchEgg }
  );
}

function hatchEgg() {
  if (!eggRef || petState.hatched || hatching) return;
  hatching = { t: 0, duration: 1.9, x: eggRef.x, z: eggRef.z, visual: eggRef.visual, cracks: 0 };
  audio.sfx('crack');
  toast('蛋壳在动…');
}

function finishHatch() {
  const at = hatching ? { x: hatching.x, z: hatching.z } : { x: player.position.x, z: player.position.z };
  hatching = null;
  audio.sfx('hatch');
  needs.feel('hatch');
  if (eggRef) {
    world?.removePlaceable(eggRef.id);
    eggRef = null;
    eggNear = false;
  }
  savePet({ hatched: true, name: petState.name || '小兽', bond: petState.bond || 0, satiety: petState.satiety || 70 });
  spawnPet({ x: at.x + 0.9, z: at.z + 0.7 });
  const flash = new THREE.PointLight(0xd8fff0, 14, 9, 2);
  flash.position.set(at.x, 1.1, at.z);
  scene.add(flash);
  hatchFlash = { light: flash, t: 0 };
  toast('蛋壳裂开了 · 一只小兽醒了');
}

function spawnPet(pos) {
  if (pet) {
    pet.position.set(pos.x, 0, pos.z);
    if (pet.parent !== scene) scene.add(pet);
    return pet;
  }
  const root = new THREE.Group();
  root.position.set(pos.x, 0, pos.z);
  scene.add(root);
  pet = root;
  // 30 段四足动作：呼吸、跟步，再挂几段给摸头 / 喂食时撒娇用
  attachActor(root, {
    url: '/assets/characters/beast.glb',
    clips: {
      idle: 'canine_000001',
      walk: 'canine_000010',
      happy: 'canine_000014',   // 撒娇
      eat: 'canine_000002'      // 低头吃东西
    },
    height: 1.05
  });
  // 回复默认动画（撒娇 / 进食播完回到跟人）
  root.userData.petRest = () => {
    const g = root.userData.glb;
    if (g) g.play('idle');
    petEmote = null;
  };
  return root;
}

// 换场景时把宠物带过来，别丢在上一间屋子里
function ensurePet() {
  if (!petState.hatched) return null;
  if (!pet) return spawnPet({ x: player.position.x + 1.2, z: player.position.z + 0.9 });
  if (pet.parent !== scene) {
    scene.add(pet);
    pet.position.set(player.position.x + 1.2, 0, player.position.z + 0.9);
  }
  return pet;
}

function updatePet(dt) {
  if (hatchFlash) {
    hatchFlash.t += dt;
    const k = 1 - hatchFlash.t / 1.1;
    if (k <= 0) {
      scene.remove(hatchFlash.light);
      hatchFlash.light.dispose?.();
      hatchFlash = null;
    } else {
      hatchFlash.light.intensity = 14 * k * k;
    }
  }
  if (hatching) {
    hatching.t += dt;
    const v = hatching.visual;
    if (v) {
      const decay = 1 - hatching.t / hatching.duration;
      v.rotation.z = Math.sin(hatching.t * 34) * 0.18 * decay;
      v.scale.setScalar(1 + Math.sin(hatching.t * 18) * 0.035);
    }
    // 越接近破壳，裂得越勤
    const marks = [0.45, 1.0, 1.5];
    while (hatching.cracks < marks.length && hatching.t >= marks[hatching.cracks]) {
      hatching.cracks += 1;
      audio.sfx('crack');
    }
    if (hatching.t >= hatching.duration) finishHatch();
  }
  if (!pet || !petState.hatched) return;
  const glb = pet.userData.glb;
  // 跟在玩家斜后方，不钻进腿里
  const behind = 1.55;
  const side = 0.55;
  const tx = player.position.x - Math.sin(player.rotation.y) * behind + Math.cos(player.rotation.y) * side;
  const tz = player.position.z - Math.cos(player.rotation.y) * behind - Math.sin(player.rotation.y) * side;
  const dx = tx - pet.position.x;
  const dz = tz - pet.position.z;
  const dist = Math.hypot(dx, dz);
  let moving = false;
  if (dist > 0.9) {
    const speed = dist > 5 ? 4.6 : 2.9;
    const step = Math.min(speed * dt, dist);
    pet.position.x += (dx / dist) * step;
    pet.position.z += (dz / dist) * step;
    const heading = Math.atan2(dx, dz);
    let diff = heading - pet.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    pet.rotation.y += diff * Math.min(1, dt * 7);
    moving = dist > 1.4;
  }
  if (glb) {
    // 情绪动作有优先级：播着撒娇 / 进食时别被 idle / walk 顶掉
    if (petEmote) {
      petEmote.t -= dt;
      if (petEmote.t <= 0) pet.userData.petRest?.();
    } else {
      glb.play(moving ? 'walk' : 'idle');
    }
    glb.mixer.update(dt);
  }
  // 四只爪子：比人轻得多，走起来才是"跟着"而不是飘着
  if (moving) {
    petPawPhase += dist > 4 ? dt * 4.6 : dt * 2.9;
    if (petPawPhase > 0.52) {
      petPawPhase = 0;
      audio.step(surfaceNow(), 0.3);
    }
  }
  // 养成：贴着人走会慢慢亲近，饱食随时间掉。饱食低了不亲近，只在提示里提醒
  const wasBond = petState.bond || 0;
  if (dist < 2.4) petState.bond = Math.min(100, (petState.bond || 0) + dt * 0.06);
  petState.satiety = Math.max(0, (petState.satiety ?? 70) - dt * 0.06);
  // 亲密度跨过成长阶段时给一句话，让玩家看见它长大了
  if (petStage().name !== petStageAt(wasBond).name) {
    toast(`${petState.name}长成${petStage().name}了`);
    audio.sfx('warm');
  }
  petSaveTimer -= dt;
  if (petSaveTimer <= 0) {
    petSaveTimer = 8;
    if (petState.hatched) savePet();
  }
  // 偶尔的呼吸声/哼唧，随机，不吵
  petChirp -= dt;
  if (petChirp <= 0) {
    petChirp = 16 + Math.random() * 38;
    audio.sfx('chirp');
  }
}

function petStageAt(bond) {
  let stage = PET_STAGES[0];
  for (const s of PET_STAGES) if (bond >= s.min) stage = s;
  return stage;
}

// 摸 / 喂：靠近小兽按 E。摸涨亲密，喂要先有食物、再涨饱食和一点亲密
function interactWithPet() {
  if (!pet || !petState.hatched) return { ok: false, reason: 'no-pet' };
  if (!petNear) return { ok: false, reason: 'far' };
  const glb = pet.userData.glb;
  const edible = edibleInPantry();
  const hungry = (petState.satiety ?? 70) < 55;
  if (hungry && edible.length) {
    // 饱食低、家里又有吃的：喂一件，播低头进食
    const target = edible[0];
    pantry.take(target.key, 1);
    petState.satiety = Math.min(100, (petState.satiety ?? 0) + 26);
    petState.bond = Math.min(100, (petState.bond || 0) + 3);
    if (glb?.actions.eat) { petEmote = { name: 'eat', t: 1.6 }; glb.play('eat'); }
    audio.sfx('eat');
    savePet();
    renderWalletHud();
    toast(`喂了${petState.name}一块${target.name} · 饱 ${Math.round(petState.satiety)} · 亲近 ${Math.round(petState.bond)}`);
    return { ok: true, kind: 'feed', satiety: +petState.satiety.toFixed(1), bond: +petState.bond.toFixed(1), mood: petMood() };
  }
  // 否则摸头：涨亲密，撒娇动作
  petState.bond = Math.min(100, (petState.bond || 0) + 4);
  if (glb?.actions.happy) { petEmote = { name: 'happy', t: 1.4 }; glb.play('happy'); }
  audio.sfx('warm');
  savePet();
  needs.feel('warm');
  toast(`摸了摸${petState.name} · 亲近 ${Math.round(petState.bond)} · ${petMood()}`);
  return { ok: true, kind: 'pet', satiety: +petState.satiety.toFixed(1), bond: +petState.bond.toFixed(1), mood: petMood() };
}

// 提示行每帧都会来问一句"现在该提示什么"，但只有真的变了才动 DOM。
// 反复给同一个节点赋同样的文字，浏览器每次都要把这一小块重新排一遍——
// 这是那种"看不出问题、但一直在吃帧"的开销。
let promptText = '';
let promptVisible = false;

// 只回答"该显示什么"，不碰 DOM：null 表示这会儿不该有提示
function wantedPrompt() {
  if (dialog) return null;
  // 陪站的时候只显示还剩几秒，别让别的提示在眼前晃
  if (comfort) {
    const left = Math.max(0, comfort.need - comfort.t);
    return `陪着${comfort.npc.name} · 还差 ${left.toFixed(1)} 秒`;
  }
  if (nearRora) return 'E 和 rora 说话';
  if (nearNpc && currentScene === 'street') {
    const hint = helpHint(nearNpc);
    return hint ? `E 和 ${nearNpc.name} 说话 · ${hint}` : `E 和 ${nearNpc.name} 说话`;
  }
  if (eggNear) return 'E 和蛋说话';
  if (playerPose) return 'E 起身';
  const shopping = commercePrompt();
  if (shopping) return shopping;
  // 站在冰箱 / 灶台前：家里还有吃的就能吃一口
  if (foodNear && !nearSeat) {
    const edible = edibleInPantry();
    if (!edible.length) return `${foodNear.name} · 柜子里没吃的了`;
    const state = needs.state();
    const count = edible.reduce((sum, line) => sum + line.qty, 0);
    return `E 吃点东西 · 家里 ${count} 件 · ${state.labels.hunger}`;
  }
  if (petNear && !nearSeat) {
    const hungry = (petState.satiety ?? 70) < 55;
    const hasFood = edibleInPantry().length > 0;
    const what = hungry && hasFood ? '喂食' : '摸摸';
    return `E ${what}${petState.name} · 亲近 ${Math.round(petState.bond || 0)} · ${petMood()}${hungry && !hasFood ? ' · 家里没吃的了' : ''}`;
  }
  if (!nearSeat) return null;
  const verb = nearSeat.pose === 'lie' ? '躺下' : '坐下';
  const action = nearSeat.view === 'work' ? '坐下开工'
    : nearSeat.category === 'cinema' ? '坐下看电影' : verb;
  const couple = nearSeat.pairCount > 1 ? ' · 可双人' : '';
  return `E ${action} · ${nearSeat.name}${couple}`;
}

function updatePrompt() {
  const text = wantedPrompt();
  if (!text) {
    if (promptVisible) {
      promptVisible = false;
      promptEl.classList.remove('show');
    }
    return;
  }
  if (text !== promptText) {
    promptText = text;
    promptEl.textContent = text;
  }
  if (!promptVisible) {
    promptVisible = true;
    promptEl.classList.add('show');
  }
}

function resetPoses() {
  playerPose = null;
  companionPose = null;
  seatedSeat = null;
  companionSeat = null;
  nearSeat = null;
  romanceOn = false;
  player.userData.pose = null;
  companion.userData.pose = null;
  if (cinemaGuest) {
    companion.visible = false;
    cinemaGuest = false;
  }
  if (seatFocus) exitSeatFocus();
  audio.filmStop();
  workbench.stop('离开座位');
  updatePrompt();
}

// 屏幕上的画面换了之后，贴图要重新上传，不然 canvas 动了屏还是旧的
function markScreenDirty(id) {
  const entry = typeof id === 'string' ? getScreen(id) : id;
  if (entry?.texture) entry.texture.needsUpdate = true;
}

function startWork() {
  const session = workbench.start();
  if (!session) {
    // 木料钱不够：人还坐着，但今天接不了单
    const blocked = workbench.blocked;
    if (blocked?.reason === 'no-material') {
      toast(`木料钱不够 · 还差 ${blocked.short} 币，先去做点别的吧`);
      audio.sfx('deny');
      needs.feel('deny');
    }
    return;
  }
  const screen = getScreen('电脑主屏');
  if (screen) {
    bindScreen(screen.id, codeScreen.canvas, { glow: 1.9 });
    markScreenDirty(screen);
  }
  codeScreen.draw(session, workbench.stats());
}

function startFilm() {
  const target = biggestScreen();
  if (!target) return;
  if (!cinemaFilm) cinemaFilm = createFilm();
  cinemaScreenId = target.id;
  bindScreen(target.id, cinemaFilm.canvas, { glow: 1.12 });
  markScreenDirty(target);
  // 灯暗下来、放映机起转、片头声一起走
  audio.filmStart();
}

function sitOn(seat) {
  // 同一件家具上的所有座位
  const all = world.seats ? world.seats() : [];
  const mates = all.filter((item) => item.itemId === seat.itemId);

  // 三个座位以上（三人沙发）时自动坐到边上的位子，
  // 不然点中间会两个人叠在一起，中间那个位子留给画面
  let sitSeat = seat;
  if (mates.length >= 3) {
    const centerX = mates.reduce((sum, item) => sum + item.x, 0) / mates.length;
    sitSeat = mates.reduce(
      (best, item) => (Math.abs(item.x - centerX) > Math.abs(best.x - centerX) ? item : best),
      mates[0]
    );
  }

  // 只有在屋内同框、且够亲近时，rora 才会坐到旁边的位子——不是无条件塞过来
  const mom = companion.userData.lifeApi;
  // 影院只在"真约会"里才两个人一起看：走到约会第二步、选了"进去坐一会儿"，
  // 她才会跟着进来坐下。平常没事自己坐进来不会凭空把她传过来——
  // 那是刷好感，不是相处（存档里"0 次约会、好感 82"就是一例）。
  const cinemaDate = sitSeat.category === 'cinema' && mates.length > 1
    && Boolean(romance.state().activeDate) && relationship.canDate() && !mom.asleep;
  if (cinemaDate && !companion.visible) {
    companion.visible = true;
    companion.position.set(sitSeat.x, 0, sitSeat.z);
    companion.rotation.y = sitSeat.rot;
    companion.userData.pose = null;
    cinemaGuest = true;
  }
  const together = cinemaDate
    || (companion.visible && relationship.canDate()
      && Math.hypot(companion.position.x - sitSeat.x, companion.position.z - sitSeat.z) < 6);
  let partnerSeat = null;
  if (together) {
    // 影院要挨着坐（镜头要从背后把两个人都收进来），其他场合还是坐开一点
    let bestScore = cinemaDate ? Infinity : -1;
    for (const mate of mates) {
      if (mate.id === sitSeat.id) continue;
      const distance = Math.hypot(mate.x - sitSeat.x, mate.z - sitSeat.z);
      const better = cinemaDate ? distance < bestScore : distance > bestScore;
      if (better) {
        bestScore = distance;
        partnerSeat = mate;
      }
    }
  }

  seatedSeat = sitSeat;
  audio.sfx('creak');
  playerPose = { type: sitSeat.pose, y: sitSeat.y, seat: sitSeat };
  player.userData.pose = playerPose;
  player.position.set(sitSeat.x, 0, sitSeat.z);
  player.rotation.y = sitSeat.rot;
  if (partnerSeat) {
    companionSeat = partnerSeat;
    companionPose = { type: partnerSeat.pose, y: partnerSeat.y, seat: partnerSeat };
    companion.userData.pose = companionPose;
    companion.position.set(partnerSeat.x, 0, partnerSeat.z);
    companion.rotation.y = partnerSeat.rot;
    // 不再 endDate()：一 end 就把"正在陪着你"掐断，日期计时随后到点，她会自己走开，
    // 观众看到的是"两个人都坐下了，她又站起来走出影院"。坐着这段由 companionPose 接管。
    romanceOn = true;
    relationship.noteMoment();
    toast(sitSeat.pose === 'lie' ? `一起躺下了 · ${sitSeat.name}` : `一起坐下了 · ${sitSeat.name}`);
  } else {
    toast(sitSeat.pose === 'lie' ? `躺下了 · ${sitSeat.name}` : `坐下了 · ${sitSeat.name}`);
  }

  // 坐到什么上面，决定镜头和这摊事：
  // 工作台 → 过肩看屏幕，开始接单；影院座椅 → 看巨幕，片源是画出来的
  if (sitSeat.view === 'work') {
    enterSeatFocus('work', sitSeat);
    startWork();
  } else if (sitSeat.category === 'cinema') {
    enterSeatFocus('cinema', sitSeat);
    startFilm();
  }
  updatePrompt();
}

function standUp() {
  if (!playerPose) return;
  audio.sfx('creak');
  const wasCouple = Boolean(companionPose);
  resetPoses();
  // 起身时往朝向迈半步，避免立刻又被判定在座位旁
  player.position.x += Math.sin(player.rotation.y) * 0.9;
  player.position.z += Math.cos(player.rotation.y) * 0.9;
  if (wasCouple) toast('起身了');
  updatePrompt();
}

// 每 0.12 秒扫一次附近座位，别每帧都遍历全部家具
function scanSeats(dt) {
  seatTimer -= dt;
  if (seatTimer > 0) return;
  seatTimer = 0.12;
  if (playerPose) {
    // 坐着的家具被删掉 / 被拖走时自动起身，不然人会悬在半空
    const stillThere = world?.seats ? world.seats().some((item) => item.id === seatedSeat?.id) : false;
    if (!stillThere) standUp();
    updatePrompt();
    return;
  }
  if (editing || !world?.seats) {
    nearSeat = null;
    updatePrompt();
    return;
  }
  const seats = world.seats();
  // 床的躺位在床面上（z 更靠里），床尾凳却挡在床边且离人更近。
  // 如果只按最近距离挑，站在床前永远只会提示"坐床尾凳"，床就躺不了。
  // 所以先把躺位单列出来：只要人已经在床跟前，就优先给躺下选项。
  const lies = seats.filter((item) => item.pose === 'lie');
  // 床是实心家具、人站不上去，只能站在床边；躺位又在床面中间，
  // 所以躺位的检测半径要比普通座位大，否则站在床前够不到躺位。
  let best = null;
  let bestDistance = 3.2;
  for (const seat of lies) {
    const distance = Math.hypot(player.position.x - seat.x, player.position.z - seat.z);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = seat;
    }
  }
  if (!best) {
    bestDistance = 2.0;
    for (const seat of seats) {
      const distance = Math.hypot(player.position.x - seat.x, player.position.z - seat.z);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = seat;
      }
    }
  }
  if (best) best.pairCount = seats.filter((item) => item.itemId === best.itemId).length;
  nearSeat = best;
  updatePrompt();
}

// rora：各过各的。街道上按自己的日程寻路；只有好感够、又离得近，才主动过来陪一会儿。
// 陪完 / 玩家走远 / 换场景，就回到自己的日程。坐下姿势由 companionPose 单独驱动。
//
// 注意这里不再"看不见就不更新"：她的日子跟场景无关。你在屋里待一下午，
// 她在街上照样会饿、会累、会走进面包房买一个可颂。只有走路本身需要"在场上"。
function updateCompanion(dt, time) {
  const mom = companion.userData.lifeApi;
  const distance = Math.hypot(player.position.x - companion.position.x, player.position.z - companion.position.z);
  const active = companion.visible && currentScene === 'street' && !companionPose;

  if (currentScene === 'street' && companion.visible && !companionPose && !mom.asleep) {
    // 判定要不要主动靠近：够亲近 + 心里不凉 + 玩家在附近 + 还没在陪 + 玩家没坐下
    const roraWarmth = Number(impressions.view('rora')?.warmth ?? 0);
    if (relationship.canDate() && roraWarmth > -12 && !mom.state.dating && mom.state.dateCooldown <= 0
        && !playerPose && distance < 9 && distance > 1.5 && !editing && !dialog) {
      mom.inviteToPlayer(player.position.x, player.position.z);
    }
    // Rora 主动走近 Fox 后，自己开口说话，不用干站着等 Fox 随机搭话
    if (roraPendingSpeak) {
      if (Date.now() - roraPendingSpeak.at > 40000) {
        roraPendingSpeak = null;
      } else if (!freshWorld && !dialog && !editing && !mom.sleeping && distance < 2.9
          && Date.now() - lastAutoRoraTalk > 20000) {
        const purpose = roraPendingSpeak.purpose;
        roraPendingSpeak = null;
        lastAutoRoraTalk = Date.now();
        nearRora = true;
        openRoraDialog({ initiator: 'rora', purpose });
      }
    }
    // 陪着时玩家走远了，就结束这段陪伴，回去过自己的生活。
    // 这里不算"失约"：这只是随口陪着站一会儿，没有谁跟谁约好。以前记 missed，
    // 她会拿"上次你走开了"去说一件根本没发生过的约会。
    // 要"一直走远"才算：刚邀约时她常还在十几米外往这边走，一帧判死会让约会当场散掉。
    if (mom.state.dating && distance > 15) {
      if (!dateApartSince) dateApartSince = Date.now();
      else if (Date.now() - dateApartSince > 12000) { mom.endDate(); dateApartSince = 0; }
    } else {
      dateApartSince = 0;
    }
    // 站定了就转过来看着彼此——说话时 Fox 也要慢慢转面向 Rora，别背对着说话
    const facingYou = mom.state.dating || Boolean(dialog?.npc?.rora);
    if (facingYou && distance < 3.6) {
      mom.agent.heading = Math.atan2(
        player.position.x - companion.position.x,
        player.position.z - companion.position.z
      );
      if (dialog?.npc?.rora && !playerPose) {
        const targetRot = Math.atan2(
          companion.position.x - player.position.x,
          companion.position.z - player.position.z
        );
        let diff = targetRot - player.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        player.rotation.y += diff * Math.min(1, dt * 6);
      }
    }
  }

  // 真约会进行中：把她"陪一会儿"的 8~16 秒计时续上。
  // 否则 8 分钟的约会在第 12 秒就被她自己的陪伴计时截断，她起身走人，
  // 约会三步根本走不完（存档里 dates:0 就是这么来的）。
  if (mom.state.dating && romance.state().activeDate) mom.extendDate?.(30);
  const moving = mom.tick(dt, { active });
  if (!companion.visible) return;

  // 她自己主动坐/躺（吃饭落座、到家躺下）——优先于普通走路动画。
  // 只有没跟 Fox 同框坐（companionPose）时才用，两人一起坐的场景仍归 companionPose。
  const selfPose = mom.state?.selfPose;
  if (!companionPose && selfPose) {
    animateCharacter(companion, { time, pose: selfPose, dt });
    return;
  }

  if (companionPose) {
    animateCharacter(companion, { time, pose: companionPose, dt });
    return;
  }

  const tired = mom.needs.raw.fatigue / 100 * 0.9;
  if (currentScene === 'street') {
    const roraSpeaking = Boolean(dialog?.npc?.rora) && (dialog.speakers?.[dialog.index] || 'rora') === 'rora';
    animateCharacter(companion, {
      moving, time, pose: null, dt,
      speed: mom.speed ? mom.speed() : 1,
      tired,
      talking: roraSpeaking
    });
  } else {
    // 屋内：只有同框才动，小范围朝日程点挪一步，不做跟随
    if (world) {
      resolveCollisions(companion.position, world.colliders, 0.36);
      companion.position.x = THREE.MathUtils.clamp(companion.position.x, world.bounds.minX, world.bounds.maxX);
      companion.position.z = THREE.MathUtils.clamp(companion.position.z, world.bounds.minZ, world.bounds.maxZ);
    }
    animateCharacter(companion, { moving, time, pose: null, dt, speed: mom.speed ? mom.speed() : 1, tired });
  }
  // 头顶爱心：够亲近且此刻在一起才亮
  const heart = companion.userData.heart;
  if (heart) {
    const showHeart = relationship.canHeart()
      && (companionPose || (companion.visible && distance < 4.5));
    heart.visible = showHeart;
    if (showHeart) heart.position.y = 2.16 + Math.sin(time * 2.4) * 0.06;
  }
}

// 把每帧的相处状态喂给关系系统
let lastLoveLevel = relationship.level().key;
let heartAnnounced = relationship.canHeart();
const relationshipFlagged = { together: false };

function tickRelationship(dt) {
  // 时段一变，rora 的日程跟着更新（setPeriod 内部有短路，不是每帧重算）
  companion.userData.lifeApi.setPeriod(currentPeriod);
  const seatedTogether = Boolean(companionPose && playerPose && companion.visible);
  let distance = null;
  let sameRoom = false;
  if (companion.visible) {
    distance = Math.hypot(player.position.x - companion.position.x, player.position.z - companion.position.z);
    sameRoom = currentScene === 'room';
  }
  relationship.tick(dt, {
    distance,
    sameRoom,
    seatedTogether,
    talking: Boolean(dialog)
  });
  // 关系是走出来的，不是开局设定：升一级说一句，心第一次够格也说一句
  const lv = relationship.level();
  if (lv.key !== lastLoveLevel) {
    lastLoveLevel = lv.key;
    toast(`和 rora · ${lv.name}`);
  }
  if (!heartAnnounced && relationship.canHeart()) {
    heartAnnounced = true;
    toast('她看你的眼神，和以前不太一样了');
    needs.feel('heart', 1.4);
  }
  // 并肩坐着的时候，心里是"爱"和"喜"——不是每帧加，攒够一次相处才记一笔
  if (seatedTogether && !relationshipFlagged.together) {
    relationshipFlagged.together = true;
    needs.feel('together');
  } else if (!seatedTogether) {
    relationshipFlagged.together = false;
  }
}

renderer.domElement.addEventListener('pointerdown', (event) => {
  if (!editing || !world?.placeables) return;
  setPointer(event);
  raycaster.setFromCamera(pointer, camera);
  const meshes = [];
  for (const entry of world.placeables.values()) {
    entry.visual.traverse((object) => { if (object.isMesh) meshes.push(object); });
  }
  const hits = raycaster.intersectObjects(meshes, false);
  if (!hits.length) return;
  selectedId = hits[0].object.userData.placeableId;
  const point = groundAt(event);
  const found = world.findPlaceable(selectedId);
  if (point && found) dragOffset.set(found.x - point.x, 0, found.z - point.z);
  dragging = true;
  document.body.classList.add('dragging');
  updateSelectedInfo();
});

window.addEventListener('pointermove', (event) => {
  if (!editing || !dragging || !selectedId) return;
  const point = groundAt(event);
  if (!point) return;
  const x = Math.round((point.x + dragOffset.x) * 10) / 10;
  const z = Math.round((point.z + dragOffset.z) * 10) / 10;
  world.movePlaceable(selectedId, x, z);
  updateSelectedInfo();
});

// 第一人称：鼠标锁定后用移动差量转头
document.addEventListener('mousemove', (event) => {
  if (viewMode !== 'first' || !fpLocked) return;
  lookBy(event.movementX || 0, event.movementY || 0);
});
document.addEventListener('pointerlockchange', () => {
  fpLocked = document.pointerLockElement === renderer.domElement;
});

// 家具能不能摆到别的东西上面：看这个点落在谁的占地面积里，取最高的那个顶面
const supportBox = new THREE.Box3();
function supportHeightAt(x, z, excludeId) {
  if (!world?.placeables) return 0;
  let best = 0;
  for (const entry of world.placeables.values()) {
    if (entry.kind !== 'furniture') continue;
    if (entry.data.id === excludeId) continue;
    entry.visual.updateMatrixWorld(true);
    supportBox.setFromObject(entry.visual);
    if (x < supportBox.min.x || x > supportBox.max.x) continue;
    if (z < supportBox.min.z || z > supportBox.max.z) continue;
    // 家具自己声明了台面高度就用它（茶几上的花瓶不该把台面抬高）
    const surface = typeof entry.def.top === 'number' ? Math.min(entry.def.top, supportBox.max.y) : supportBox.max.y;
    if (surface > best) best = surface;
  }
  // 高过 1.9 米就别叠了，不然直接贴到天花板
  return best > 1.9 ? 0 : best;
}

window.addEventListener('pointerup', () => {
  if (dragging && selectedId && world?.placeables) {
    const entry = world.placeables.get(selectedId);
    if (entry && entry.kind === 'furniture') {
      const height = supportHeightAt(entry.data.x, entry.data.z, selectedId);
      world.movePlaceable(selectedId, entry.data.x, entry.data.z, height);
      if (height > 0.06) toast(`摆到了 ${height.toFixed(2)} m 高处`);
    }
  }
  dragging = false;
  document.body.classList.remove('dragging');
});

document.getElementById('saveBtn').addEventListener('click', () => {
  saveLayout(layout);
  toast('布局已保存到本机');
});
document.getElementById('resetBtn').addEventListener('click', () => {
  layout = resetLayout();
  streetWorld = null;
  selectedId = null;
  const scene = currentScene;
  loadScene(scene, scene === 'street' ? { x: 0, z: 0 } : { x: 0, z: 2.3 }, roomLabel);
  updateSelectedInfo();
  toast('已恢复默认布局');
});
document.getElementById('closeBtn').addEventListener('click', toggleEdit);

/* ---------------- 家具仓库 ---------------- */

const catTabs = document.getElementById('catTabs');
const itemGrid = document.getElementById('itemGrid');
const CATEGORY_COLORS = {
  living: '#7f95a8', bedroom: '#b08968', kitchen: '#7f8f6a', study: '#4f9dd6',
  mall: '#8a7f9c', market: '#c07a5a', park: '#6f9c6a', cinema: '#a8455a',
  works: '#b8843f', decor: '#c08b6a'
};
let activeCategory = 'living';

// 记住指针在画布上的位置：点卡片时就把家具放到鼠标指的那块地上
let pointerMoved = false;
renderer.domElement.addEventListener('pointermove', (event) => {
  if (!editing) return;
  setPointer(event);
  pointerMoved = true;
});

function placementPoint() {
  let base;
  if (pointerMoved) {
    raycaster.setFromCamera(pointer, camera);
    base = raycaster.ray.intersectPlane(groundPlane, hitPoint) ? hitPoint.clone() : player.position.clone();
  } else {
    // 还没在画布上移动过鼠标：默认放到人物靠近镜头的一侧，别被人物挡住
    base = player.position.clone().add(new THREE.Vector3(1.1, 0, 1.1));
  }
  // 落点正好压在人物身上时往镜头方向推一点
  if (Math.hypot(base.x - player.position.x, base.z - player.position.z) < 1.4) {
    base.x += 1.1;
    base.z += 1.1;
  }
  const bounds = world?.bounds;
  let x = Math.round(base.x * 10) / 10;
  let z = Math.round(base.z * 10) / 10;
  if (bounds) {
    x = THREE.MathUtils.clamp(x, bounds.minX + 0.4, bounds.maxX - 0.4);
    z = THREE.MathUtils.clamp(z, bounds.minZ + 0.4, bounds.maxZ - 0.4);
  }
  return { x, z };
}

function addFurnitureAt(type) {
  if (!world?.addFurniture) {
    toast('当前场景不能摆放家具');
    return;
  }
  const def = furnitureDef(type);
  if (!def) return;
  const half = { x: def.size[0] / 2, z: def.size[1] / 2 };
  const bounds = world.bounds;
  const base = placementPoint();

  // 按实际占地判断是否叠在一起：占不下就往 +x 排，排到头再换下一行
  const fits = (x, z) => ![...world.placeables.values()].some((entry) => (
    entry.kind === 'furniture'
    && Math.abs(entry.data.x - x) < (entry.halfX ?? 0) + half.x - 0.2
    && Math.abs(entry.data.z - z) < (entry.halfZ ?? 0) + half.z - 0.2
  ));

  let { x, z } = base;
  const stepX = half.x * 2 + 0.5;
  const stepZ = half.z * 2 + 0.5;
  for (let row = 0; row < 6; row++) {
    let placed = false;
    for (let col = 0; col < 6; col++) {
      const tryX = base.x + col * stepX;
      const tryZ = base.z + row * stepZ;
      if (bounds && (tryX > bounds.maxX - half.x || tryZ > bounds.maxZ - half.z)) break;
      if (fits(tryX, tryZ)) {
        x = tryX;
        z = tryZ;
        placed = true;
        break;
      }
    }
    if (placed) break;
  }
  x = Math.round(x * 10) / 10;
  z = Math.round(z * 10) / 10;
  const created = world.addFurniture(type, x, z);
  if (!created) {
    toast('这件家具放不进来');
    return;
  }
  selectedId = created.id;
  const restHeight = supportHeightAt(x, z, created.id);
  if (restHeight > 0.06) world.movePlaceable(created.id, x, z, restHeight);
  updateSelectedInfo();
  toast(restHeight > 0.06 ? `已放置：${created.name}（${restHeight.toFixed(2)} m 高处）` : `已放置：${created.name}`);
}

function renderWarehouse() {
  catTabs.replaceChildren();
  for (const category of CATEGORIES) {
    const button = document.createElement('button');
    button.textContent = category.name;
    if (category.key === activeCategory) button.classList.add('active');
    button.addEventListener('click', () => {
      activeCategory = category.key;
      renderWarehouse();
    });
    catTabs.appendChild(button);
  }

  itemGrid.replaceChildren();
  for (const def of FURNITURE.filter((item) => item.category === activeCategory)) {
    const card = document.createElement('button');
    card.className = 'card';
    card.title = `点一下放到场景里：${def.name}`;

    const name = document.createElement('span');
    name.className = 'card-name';
    const dot = document.createElement('span');
    dot.className = 'card-dot';
    dot.style.background = CATEGORY_COLORS[def.category] || '#8fa3b0';
    name.appendChild(dot);
    name.appendChild(document.createTextNode(def.name));

    const meta = document.createElement('span');
    meta.className = 'card-meta';
    meta.textContent = `${def.size[0].toFixed(1)} × ${def.size[1].toFixed(1)} m`;

    card.append(name, meta);
    card.addEventListener('click', () => addFurnitureAt(def.key));
    itemGrid.appendChild(card);
  }
}

document.getElementById('actionRow').addEventListener('click', (event) => {
  const action = event.target?.dataset?.act;
  if (!action) return;
  if (action === 'rotate') rotateSelected(1);
  else if (action === 'scaleUp') scaleSelected(1.1);
  else if (action === 'scaleDown') scaleSelected(1 / 1.1);
  else if (action === 'duplicate') duplicateSelected();
  else if (action === 'remove') removeSelected();
});

renderWarehouse();


// 浏览器不许页面自己出声：第一次点或按键时才解锁音频，之后一直是开的
function unlockAudioOnce() {
  audio.unlock();
  if (audio.state().unlocked) {
    window.removeEventListener('pointerdown', unlockAudioOnce);
    window.removeEventListener('keydown', unlockAudioOnce);
  }
}
window.addEventListener('pointerdown', unlockAudioOnce);
window.addEventListener('pointerdown', () => foxAutonomy?.interrupt?.(), { passive: true });
window.addEventListener('keydown', unlockAudioOnce);

window.addEventListener('keydown', (event) => {
  foxAutonomy?.interrupt?.();
  // 音量滑杆这类控件拿到焦点后，按键属于控件：方向键该调音量，不该把人走跑。
  // （现在只有滑杆，但文本输入以后加上也照这条走。）
  const target = event.target;
  const inField = target instanceof HTMLElement
    && target.matches('input, textarea, select, [contenteditable="true"]');
  // 按钮只让 Space / Enter 走原生点击；E、T 这些游戏键照常能用，
  // 免得点过一次"保存布局"以后，按 E 突然没反应。
  const onButton = target instanceof HTMLElement && target.tagName === 'BUTTON'
    && (event.code === 'Space' || event.code === 'Enter');
  if (inField || onButton) {
    if (event.code === 'Escape' && inField) target.blur();
    return;
  }
  if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.code === 'Tab' && !event.repeat) toggleEdit();
  // 非编辑状态下 E 是「坐下 / 起身」，编辑状态下 E 才是逆时针旋转
  if (event.code === 'KeyP' && !event.repeat && !editing && !inField) {
    const on = foxAutonomy.setEnabled(!foxAutonomy.state().enabled);
    toast(on ? 'Fox 自主 · 开' : 'Fox 自主 · 关');
    return;
  }
  if ((event.code === 'KeyE' || event.code === 'Space') && !event.repeat && !editing) {
    if (dialog) advanceDialog();
    // 陪站进行中别开新对话：2.4 秒后 tickComfort 的道谢会开一段，
    // 现在开的那段会被顶掉，带 onClose 的话（rora / 蛋）还会留下卡死状态。
    else if (comfort) return;
    else if (nearRora && currentScene === 'street') openRoraDialog();
    else if (nearNpc && currentScene === 'street') openDialog(nearNpc);
    else if (eggNear) talkToEgg();
    else if (petNear && !nearSeat) interactWithPet();
    else if (playerPose) standUp();
    else if (shopper.focus()?.good) takeGood();
    else if (nearSeat) sitOn(nearSeat);
    else if (foodNear) eatSomething();
    return;
  }
  if (event.code === 'Escape' && !event.repeat) {
    const helpEl = document.getElementById('helpPanel');
    if (helpEl && !helpEl.classList.contains('hidden')) toggleHelp(false);
    else if (dialog) closeDialog();
    else if (playerPose) standUp();
    return;
  }
  // G：帮他一下——递东西、借点钱，或者只是陪着站一会儿
  if (event.code === 'KeyG' && !event.repeat && !editing && !dialog) {
    helpNear();
    return;
  }
  // Q：同一货架上换一件（价签上三样货，不用走开重选）
  if (event.code === 'KeyQ' && !event.repeat && !editing && !dialog) {    cycleGood();
    return;
  }
  // R：在货架 / 收银台前结账，付世界币
  if (event.code === 'KeyR' && !event.repeat && !editing && !dialog) {
    payBasket();
    return;
  }
  // Y：让天变一变（平时雨自己来，这个是"想看看雨"的时候用的）
  if (event.code === 'KeyY' && !event.repeat && !editing) {
    const state = weather.toggle();
    toast(state.raining ? '天阴下来了' : '雨停了');
    return;
  }
  // T：切换昼夜（清晨 / 白天 / 黄昏 / 夜晚）
  if (event.code === 'KeyT' && !event.repeat && !editing) {
    worldClock?.pause?.(120);
    nextPeriod();
    return;
  }
  // F：切换第一人称 / 第三人称视角
  if (event.code === 'KeyF' && !event.repeat && !editing) {
    toggleView();
    return;
  }
  // L：开播 / 关播。开播顺手切到观众看的那一屏——那一屏只有气泡，没有 HUD
  if (event.code === 'KeyL' && !event.repeat && !editing) {
    const state = live.toggle();
    renderLiveHud();
    setCinema(state.on, { quiet: true });
    toast(state.on ? '直播已开 · 观众只看到气泡 · K 回到操作界面' : '直播已关');
    return;
  }
  // K：直播画面 / 操作界面。不开播也能用：录屏、截图、试镜头
  if (event.code === 'KeyK' && !event.repeat && !editing) {
    setCinema(!cinema);
    return;
  }
  // M：静音 / 恢复（声音本身在第一次操作时就已经解锁）
  if (event.code === 'KeyM' && !event.repeat && !editing) {
    audio.toggleMute();
    renderSoundHud();
    toast(audio.muted ? '静音了' : '声音回来了');
    return;
  }
  // B：银行（存款、利息、大件、各家店的流水）
  if (event.code === 'KeyB' && !event.repeat && !editing) {
    toggleBank();
    return;
  }
  // H：玩法说明。直播画面上不弹——观众那一屏只有气泡
  if (event.code === 'KeyH' && !event.repeat && !cinema) {
    toggleHelp();
    return;
  }
  // V：给场景里最大的那块屏接一段本地视频（影院巨幕 / 客厅电视 / 电脑主屏都行）
  if (event.code === 'KeyV' && !event.repeat && !editing) {
    const screens = listScreens();
    if (!screens.length) {
      toast('这个场景里没有可接画面的屏幕');
      return;
    }
    const biggest = screens.slice().sort((a, b) => b.width * b.height - a.width * a.height)[0];
    pickLocalVideo(biggest.id).then((result) => {
      if (result) toast(`已接上视频：${result.name}`);
    });
    return;
  }
  if (!editing || !selectedId || event.repeat) return;
  if (event.code === 'KeyR') rotateSelected(1);
  else if (event.code === 'KeyE') rotateSelected(-1);
  else if (event.code === 'BracketRight') scaleSelected(1.1);
  else if (event.code === 'BracketLeft') scaleSelected(1 / 1.1);
  else if (event.code === 'KeyC') duplicateSelected();
  else if (event.code === 'Delete' || event.code === 'Backspace') {
    event.preventDefault();
    removeSelected();
  }
});
// 对话选项：鼠标点，或按 1/2 选。
window.addEventListener('keydown', (event) => {
  if (!dialog?.choices?.length || dialogChoicesEl?.hidden !== false) return;
  const index = event.code === 'Digit1' || event.code === 'Numpad1' ? 0
    : event.code === 'Digit2' || event.code === 'Numpad2' ? 1
      : event.code === 'Digit3' || event.code === 'Numpad3' ? 2 : -1;
  if (index < 0) return;
  event.preventDefault();
  chooseDialog(index);
});

window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());
// 关页面前把手上的探索进度落盘，别丢最后几秒
window.addEventListener('beforeunload', () => fogField.save());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return;
  // 切标签页时浏览器不一定发 blur，按住的方向键会残留，回来人自己一直走
  keys.clear();
  dragging = false;
  document.body.classList.remove('dragging');
  fogField.save();
});

window.addEventListener('resize', () => {
  aspect = safeAspect();
  applyFrustum();
  fpCamera.aspect = aspect;
  fpCamera.updateProjectionMatrix();
  seatCamera.aspect = aspect;
  seatCamera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  gradePass.uniforms.uRes.value.set(window.innerWidth, window.innerHeight);
});

renderer.domElement.addEventListener('wheel', (event) => {
  event.preventDefault();
  if (viewMode === 'first') {
    // 第一人称滚轮调视野角度
    fpCamera.fov = THREE.MathUtils.clamp(fpCamera.fov + event.deltaY * 0.02, 45, 100);
    fpCamera.updateProjectionMatrix();
    return;
  }
  // 10 拉到最近看细节，52 拉到最远看全镇（机位已经退远，拉远不会再露天空下半球）
  frustum = THREE.MathUtils.clamp(frustum + event.deltaY * 0.012, 10, 52);
  applyFrustum();
}, { passive: false });

const forward = new THREE.Vector3(-1, 0, -1).normalize();
const right = new THREE.Vector3(1, 0, -1).normalize();
const BASE_FORWARD = forward.clone();
const BASE_RIGHT = right.clone();
const move = new THREE.Vector3();
const romanceCenter = new THREE.Vector3();
const clock = new THREE.Clock();

/* ---------------- 探索：自动行走、感知、迷雾 ---------------- */

function finishAuto(result) {
  if (!autoWalk) return;
  const job = autoWalk;
  autoWalk = null;
  // 兜底定时器要一起撤掉，否则它到点会把下一段自动行走也当成超时结束
  if (job.guard) { clearTimeout(job.guard); job.guard = 0; }
  try { job.resolve?.(result); } catch (err) { /* ignore */ }
}

// 直线朝目标走，到了/卡住/超时都会 resolve，不会把调用方吊死。
// 街道走迷雾网格的 A*；室内没有网格，直接朝目标走 + 碰撞滑动——
// 这样"大脑"进店以后也能自己走到货架前，不必依赖玩家按键。
function walkTo(x, z, { timeout = 14000, speed = 5.4, arrive = 0.85 } = {}) {
  return new Promise((resolve) => {
    if (autoWalk) finishAuto({ ok: false, reason: 'superseded' });
    let path = null;
    let cellKey = -1;
    if (currentScene === 'street') {
      // 目标正好落在建筑/树上时，先吸附到旁边能站的地方
      const open = fogField.nearestOpen(x, z);
      if (open) { x = open.x; z = open.z; }
      // 先按网格规划一条路线，绕开建筑；规划不出来就退化成直线
      path = fogField.findPath(player.position.x, player.position.z, x, z);
      const cell = fogField.index(x, z);
      cellKey = cell >= 0 ? cell : -1;
    } else if (world?.bounds) {
      x = THREE.MathUtils.clamp(x, world.bounds.minX, world.bounds.maxX);
      z = THREE.MathUtils.clamp(z, world.bounds.minZ, world.bounds.maxZ);
    }
    autoWalk = {
      x, z, speed, arrive, path, pathIndex: 0, last: Infinity, stuck: 0,
      endAt: performance.now() + timeout,
      cellKey,
      resolve
    };
    // 兜底：超时判断写在渲染循环里，可对话/编辑模式会把整段移动冻住——
    // 那时循环根本不推进这个任务，"到了没有"永远问不到，walkTo() 的 Promise
    // 就一直挂着。导演页的 act() 被这么吊死过一次：整个直播定格在人站着不动。
    const job = autoWalk;
    job.guard = setTimeout(() => {
      if (autoWalk === job) finishAuto({ ok: false, reason: 'timeout-guard' });
    }, timeout + 400);
  });
}

function stopWalk() {
  if (autoWalk) finishAuto({ ok: false, reason: 'stopped' });
}

// 走一步探索：挑最近的未探索边界，走过去
async function exploreStep({ tries = 3, timeout = 16000 } = {}) {
  if (currentScene !== 'street') return { ok: false, reason: 'not-street' };
  let last = null;
  for (let i = 0; i < tries; i++) {
    const spot = fogField.frontier(player.position.x, player.position.z, { avoid: avoidCells });
    if (!spot) return { ok: false, reason: 'fully-explored', fog: fogField.ratio() };
    const result = await walkTo(spot.x, spot.z, { timeout });
    last = { ...result, target: { x: +spot.x.toFixed(1), z: +spot.z.toFixed(1), step: spot.step } };
    if (result.ok) {
      fogField.reveal(player.position.x, player.position.z, 11.5);
      fogField.flush();
      fogField.save();
      return { ...last, fog: fogField.ratio() };
    }
  }
  return { ...(last || { ok: false }), fog: fogField.ratio() };
}

function checkDiscoveries() {
  if (currentScene !== 'street') return;
  for (const b of layout.street.buildings || []) {
    if (discovered.has(b.id)) continue;
    const door = doorPoint(b);
    const d = Math.hypot(player.position.x - door.x, player.position.z - door.z);
    if (d > 5.5) continue;
    discovered.add(b.id);
    toast(`发现：${b.name}`);
    // 走到没去过的地方，"新"这口欲就被喂了一点，心里也会亮一下
    needs.feel('explore');
  }
}

// 给“大脑”看的当前状态：人在哪、周围有什么、还有哪里没去过
function perceive() {
  const pos = player.position;
  const entries = [];
  for (const seat of world?.seats?.() ?? []) {
    entries.push({ type: 'seat', name: seat.name, x: +seat.x.toFixed(1), z: +seat.z.toFixed(1) });
  }
  for (const portal of world?.portals ?? []) {
    entries.push({
      type: 'portal', name: portal.label || portal.target,
      x: +portal.x.toFixed(1), z: +portal.z.toFixed(1),
      target: portal.target, buildingId: portal.buildingId ?? null
    });
  }
  for (const screen of listScreens()) {
    entries.push({ type: 'screen', name: screen.name, id: screen.id, w: screen.width, h: screen.height });
  }
  const nearby = entries
    .map((item) => ({ ...item, distance: item.x === undefined ? null : +Math.hypot(item.x - pos.x, item.z - pos.z).toFixed(2) }))
    .sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99))
    .slice(0, 8);

  const buildings = (layout.street.buildings || []).map((b) => {
    const door = doorPoint(b);
    return {
      id: b.id, name: b.name, type: b.type,
      x: b.x, z: b.z, door,
      distance: +Math.hypot(door.x - pos.x, door.z - pos.z).toFixed(1),
      discovered: discovered.has(b.id)
    };
  }).sort((a, b) => a.distance - b.distance);

  const fog = fogField.ratio();
  const frontier = currentScene === 'street'
    ? fogField.frontier(pos.x, pos.z, { avoid: avoidCells })
    : null;

  return {
    scene: currentScene,
    room: { buildingId: roomBuildingId, floor: roomFloor, variant: roomVariant, label: roomLabel },
    position: { x: +pos.x.toFixed(2), z: +pos.z.toFixed(2) },
    facing: +player.rotation.y.toFixed(2),
    view: viewMode,
    walking: Boolean(autoWalk),
    pose: playerPose?.type ?? null,
    nearby,
    buildings,
    fog: { explored: fog.explored, total: fog.total, percent: +(fog.ratio * 100).toFixed(1) },
    frontier: frontier ? { x: +frontier.x.toFixed(1), z: +frontier.z.toFixed(1), step: frontier.step } : null,
    screens: listScreens(),
    people: currentScene === 'street' && npcs
      ? npcs.describe().filter((n) => Math.hypot(n.x - pos.x, n.z - pos.z) < 14)
      : [],
    talking: dialog ? { name: dialog.npc.name, line: dialog.lines[dialog.index] } : null,
    time: { period: currentPeriod, name: (periodByKey(currentPeriod) || {}).name || '' },
    // 天气：下雨会改掉今天能做的事，所以它也进感知
    weather: weather.state(),
    // 恋爱关系与伴侣生活：给"两个大脑各自生活"用的传感器
    relationship: relationship.state(),
    // 各自心里的对方：导演页据此决定"今天要不要主动找他说话"
    impressions: { fox: impressions.view('fox'), rora: impressions.view('rora') },
    // 正在进行的约会：导演页据此判断"这一拍别把他拉走"
    romance: { activeDate: romance.state().activeDate, dates: romance.state().dates, stage: romance.state().stage },
    companion: companion.visible ? companion.userData.lifeApi.describe() : null,
    // 商业：钱包、篮子、够得着的货架 —— 大脑想自己买东西全靠这一块
    commerce: {
      ...shopper.describe(),
      // 这间店是谁的、他钱袋里还有多少（结账的钱就是进这里）
      shop: (() => {
        const shop = economy.shopFor(roomBuildingId);
        return shop ? { id: shop.id, name: shop.name, owner: shop.owner.name, coins: shop.coins } : null;
      })()
    },
    // 工作与直播：狐狸自己知道在开播，rora 的感知里没有 live 这一项
    work: workbench.state(),
    live: live.state(),
    voice: voice.state(),
    // 身体：饿了会慢、困了会慢、心情差卖不上价。大脑要照看的就是这三条
    needs: needs.state(),
    // 耳朵：环境是什么、是不是夜里、放映机有没有转
    audio: audio.state().hearing,
    // 宠物：孵出来之后才有这一项
    pet: petState.hatched
      ? { hatched: true, name: petState.name || '小兽', near: pet ? +Math.hypot(player.position.x - pet.position.x, player.position.z - pet.position.z).toFixed(1) : null }
      : null
  };
}

async function gotoBuilding(id, floor = 0) {
  const building = (layout.street.buildings || []).find((item) => item.id === id);
  if (!building) return { ok: false, reason: 'no-such-building', id };
  if (currentScene === 'room') {
    loadStreet({ x: 0, z: 0 });
    await new Promise((resolve) => setTimeout(resolve, 420));
  }
  const door = doorPoint(building);
  const walked = await walkTo(door.x, door.z, { timeout: 20000 });
  await new Promise((resolve) => setTimeout(resolve, 460));
  if (currentScene === 'room') {
    return { ok: true, scene: 'room', walked: walked.ok, room: { buildingId: roomBuildingId, floor: roomFloor, variant: roomVariant } };
  }
  // 没走到门口（被挡或超时）就直接切，别把调用方卡死
  loadRoom(building, floor, { x: 0, z: 2.8 });
  return { ok: true, scene: 'room', walked: false, forced: true, room: { buildingId: id, floor } };
}

function tickFog(dt) {
  if (!world || currentScene !== 'street') return;
  fogTicker += dt;
  if (fogTicker > 0.1) {
    fogTicker = 0;
    fogField.reveal(player.position.x, player.position.z, 11.5);
    fogField.flush();
    checkDiscoveries();
  }
  fogSaveTicker += dt;
  if (fogSaveTicker > 4 && fogField.revision !== fogSavedRevision) {
    fogSaveTicker = 0;
    if (fogField.save()) fogSavedRevision = fogField.revision;
  }
}

function tickMinimap(dt) {
  if (!minimap) return;
  mmTicker += dt;
  if (mmTicker < 0.22) return;
  mmTicker = 0;
  minimap.update(player.position, player.rotation.y, currentScene);
  const stats = fogField.ratio();
  if (mmPct) mmPct.textContent = `${Math.round(stats.ratio * 100)}%`;
  if (mmLabel) mmLabel.textContent = currentScene === 'street' ? '街区' : '室内';
}

// ——— 阴影发条 ———
// shadowMap.autoUpdate 关掉之后，什么时候重画由这里说了算：
// 平时隔一帧画一次（人走动时影子最多晚 16ms，看不出来）；
// 换场景、换时段、搬家具这种"满屏影子都变了"的时刻立刻补一帧，避免旧影子留在原地。
let shadowEvery = 2;
let shadowTick = 0;
let shadowDirty = true;
function shadowRefresh() { shadowDirty = true; }

const perf = { frames: 0, shadowUpdates: 0, calls: 0, triangles: 0 };

function tick() {
  requestAnimationFrame(tick);
  renderer.info.reset();
  perf.frames += 1;
  // 低帧率时也别让世界变慢：时间片放大，移动再拆成小步走，避免穿墙
  const dt = Math.min(clock.getDelta(), 0.35);
  const time = clock.elapsedTime;
  portalCooldown = Math.max(0, portalCooldown - dt);

  let moving = false;
  let walkSpeed = 0;
  if (!editing && !dialog && world) {
    // 坐着的时候按方向键直接起身，不用先按 E
    const wantsMove = keys.has('KeyW') || keys.has('KeyA') || keys.has('KeyS') || keys.has('KeyD');
    if (playerPose) {
      if (wantsMove || autoWalk) standUp();
    }
    if (!playerPose) {
      move.set(0, 0, 0);
      // 饿得发慌 / 累到散架的时候走不快，这是需求系统管到腿上的那一下
      let speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 7.2 : 4.8) * needs.effects().walk;
      if (viewMode === 'first') {
        // 第一人称：W 朝视线水平方向走，A/D 横移
        forward.set(Math.sin(fpYaw), 0, Math.cos(fpYaw));
        right.set(Math.cos(fpYaw), 0, -Math.sin(fpYaw));
        if (keys.has('ArrowLeft')) fpYaw += 1.8 * dt;
        if (keys.has('ArrowRight')) fpYaw -= 1.8 * dt;
        if (keys.has('ArrowUp')) fpPitch = THREE.MathUtils.clamp(fpPitch + 1.4 * dt, -1.35, 1.35);
        if (keys.has('ArrowDown')) fpPitch = THREE.MathUtils.clamp(fpPitch - 1.4 * dt, -1.35, 1.35);
      }
      if (keys.has('KeyW')) move.add(forward);
      if (keys.has('KeyS')) move.sub(forward);
      if (keys.has('KeyD')) move.add(right);
      if (keys.has('KeyA')) move.sub(right);

      // 自动行走：给“大脑”用的 walkTo()，直线朝目标走，卡住或超时就交回控制权
      if (autoWalk) {
        const job = autoWalk;
        const now = performance.now();
        speed = job.speed;

        // 推进路线点：走到一个就换下一个
        if (job.path && job.pathIndex < job.path.length) {
          const wp = job.path[job.pathIndex];
          if (Math.hypot(wp.x - player.position.x, wp.z - player.position.z) < 0.6) {
            job.pathIndex += 1;
            // 换点时"最近距离"要重置，否则新点天生比旧点远，会被误判成卡住
            job.last = Infinity;
            job.stuck = 0;
          }
        }
        const toward = (job.path && job.pathIndex < job.path.length)
          ? job.path[job.pathIndex]
          : { x: job.x, z: job.z };

        const dx = toward.x - player.position.x;
        const dz = toward.z - player.position.z;
        const distance = Math.hypot(dx, dz);
        const finalDistance = Math.hypot(job.x - player.position.x, job.z - player.position.z);
        // 一帧别越过路点：低帧率下一帧能走两米，会直接从路点旁边弹过去来回摆
        speed = Math.min(speed, distance / Math.max(dt, 1e-3));

        if (finalDistance < (job.arrive ?? 0.85)) {
          finishAuto({ ok: true, distance: 0 });
        } else if (now > job.endAt) {
          finishAuto({ ok: false, reason: 'timeout', distance: +finalDistance.toFixed(2) });
        } else if (distance < 0.08) {
          if (job.path && job.pathIndex < job.path.length) job.pathIndex += 1;
          job.last = Infinity;
          job.stuck = 0;
        } else {
          if (distance < job.last - 0.02) { job.last = distance; job.stuck = 0; }
          else job.stuck += dt;
          if (job.sideUntil && now < job.sideUntil) {
            // 撞上了：先横着挪一下，往往能贴着墙角滑过去
            move.set((-dz / distance) * job.side, 0, (dx / distance) * job.side);
          } else if (job.stuck > 0.9) {
            job.stuck = 0;
            if (!job.side) {
              job.side = 1;
              job.sideUntil = now + 900;
            } else if (job.side === 1) {
              job.side = -1;
              job.sideUntil = now + 900;
            } else {
              // 只有街道网格才有"这个格子走不通"的概念；室内直接放弃
              if (job.cellKey >= 0) avoidCells.add(job.cellKey);
              finishAuto({ ok: false, reason: 'blocked', distance: +finalDistance.toFixed(2) });
            }
          } else {
            move.set(dx / distance, 0, dz / distance);
          }
        }
      }

      if (move.lengthSq() > 0) {
        move.normalize();
        // 拆成不超过 0.3 米的小步，墙再薄也不会被一步跨过去
        const travel = speed * dt;
        const subSteps = Math.max(1, Math.min(8, Math.ceil(travel / 0.3)));
        for (let i = 0; i < subSteps; i += 1) {
          player.position.addScaledVector(move, travel / subSteps);
          resolveCollisions(player.position, world.colliders, 0.42);
        }
        const heading = Math.atan2(move.x, move.z);
        let difference = heading - player.rotation.y;
        while (difference > Math.PI) difference -= Math.PI * 2;
        while (difference < -Math.PI) difference += Math.PI * 2;
        player.rotation.y += difference * Math.min(1, dt * 12);
        moving = true;
        walkSpeed = speed;
      }
      resolveCollisions(player.position, world.colliders, 0.42);
      player.position.x = THREE.MathUtils.clamp(player.position.x, world.bounds.minX, world.bounds.maxX);
      player.position.z = THREE.MathUtils.clamp(player.position.z, world.bounds.minZ, world.bounds.maxZ);

      if (portalCooldown <= 0) {
        for (const portal of world.portals) {
          const dx = player.position.x - portal.x;
          const dz = player.position.z - portal.z;
          if (portal.suspended) {
            if (dx * dx + dz * dz > 2.6 * 2.6) portal.suspended = false;
            continue;
          }
          const inside = portal.zone
            ? (player.position.x >= portal.zone.minX && player.position.x <= portal.zone.maxX
              && player.position.z >= portal.zone.minZ && player.position.z <= portal.zone.maxZ)
            : dx * dx + dz * dz < 1.5 * 1.5;
          if (inside) {
            teleport(portal);
            break;
          }
        }
      }
    }
  }

  // 脚步：按走过的距离落地，石板 / 草地 / 木地板 / 地毯各是各的声
  audio.walk(dt, { surface: surfaceNow(), speed: walkSpeed, moving });

  scanSeats(dt);
  // 蛋只在公园里、且还没孵出来时才算"可交互"
  eggNear = Boolean(eggRef && !petState.hatched && !hatching
    && Math.hypot(player.position.x - eggRef.x, player.position.z - eggRef.z) < 2.1);
  // 小兽孵出来后跟着人，靠近就能摸 / 喂
  petNear = Boolean(pet && petState.hatched && !dialog
    && Math.hypot(player.position.x - pet.position.x, player.position.z - pet.position.z) < 2.2);
  // 家里能吃的东西在哪：每 0.25 秒扫一次，别每帧遍历家具
  foodTimer -= dt;
  if (foodTimer <= 0) {
    foodTimer = 0.25;
    foodNear = currentScene === 'room' ? findFoodSpot() : null;
  }
  shopper.scan(dt);
  // 店里的货不会永远空着：每两分钟补一次。补货要店主掏钱，钱不够就只补几件
  restockTimer += dt;
  if (restockTimer > 120) {
    restockTimer = 0;
    restockCurrentShop();
  }
  // 需求：饿、累、心情。躺着就是睡觉，疲劳掉得快
  // dt 乘生理倍率：世界一天变长 4 倍，肚子里那点东西也撑 4 倍久。
  needs.tick(dt * physioScale, {
    moving,
    working: workbench.running,
    sleeping: playerPose?.type === 'lie',
    night: currentPeriod === 'night'
  });
  // 六欲里的"伴/名/新"要外部数据：好感、探索度、做过多少活
  needContextTimer -= dt;
  if (needContextTimer <= 0) {
    needContextTimer = 2;
    needs.setContext({
      affinity: relationship.state().affinity,
      explored: Math.round(fogField.ratio().ratio * 100),
      works: workbench.works().length,
      company: companion.visible ? 1 : 0
    });
  }
  // 饿了、困了要提醒一句，不然人是不会自己知道的
  if (needs.effects().starving && !needsFlagged.starving) {
    needsFlagged.starving = true;
    needs.feel('hungry');
    toast('饿得发慌了 · 回家吃点东西（冰箱 / 餐桌旁按 E）');
  } else if (!needs.effects().starving) {
    needsFlagged.starving = false;
  }
  if (needs.effects().sleepy && !needsFlagged.sleepy) {
    needsFlagged.sleepy = true;
    needs.feel('tired');
    toast('眼睛快睁不开了 · 躺一会儿吧');
  } else if (!needs.effects().sleepy) {
    needsFlagged.sleepy = false;
  }
  walletHudTimer += dt;
  if (walletHudTimer > 0.2) {
    walletHudTimer = 0;
    renderWalletHud();
    renderLiveHud();
    renderNeedsHud();
  }
  updateCompanion(dt, time);
  try {
    const distance = companion.visible
      ? Math.hypot(player.position.x - companion.position.x, player.position.z - companion.position.z)
      : null;
    romance?.tick?.(dt, { distance, currentScene });
    const moving = Boolean(playerPose) || ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].some((code) => keys.has(code));
    foxAutonomy?.tick?.(dt, { currentScene, dialog, editing, autoWalk, moving });
  } catch { /* 恋爱事件不能拖垮主循环 */ }
  updatePet(dt);
  tickRelationship(dt);
  const worldHour = worldClock?.tick?.(dt);
  if (worldHour !== null && worldHour !== undefined) {
    if (!freshWorld) patchWorldState({ clock: { total: Math.round(worldClock.state().total) } });
    const p = periodByHour(worldHour);
    if (p && p.key !== currentPeriod) {
      applyPeriod(p.key, { silent: true, instant: false });
      if (p.key === 'dawn') dailySettle();
    }
  }
  if (clockEl && worldClock) clockEl.textContent = `${periodByKey(currentPeriod)?.name || ''} ${worldClock.label}`.trim();

  // 工作台：一边敲一边把代码刷到屏上，写完自动结算并入库
  workbench.update(dt);
  const job = workbench.session;
  if (job) {
    codeDirtyTimer -= dt;
    if (codeDirtyTimer <= 0) {
      codeDirtyTimer = 0.11;
      codeScreen.draw(job, workbench.stats());
      markScreenDirty('电脑主屏');
    }
  }
  // 直播：观众的话只进牵挂值，不进好感
  live.tick(dt);
  // 打字声跟着"敲"的速度走，别每帧都响
  audio.typing(dt, job ? job.speed : 0);
  // 环境声（风、鸟、虫、水、机器）和那点琴
  audio.update(dt);
  // 影院：片子 12fps 推进，不必每帧重画整张 canvas
  if (cinemaFilm && seatFocus?.kind === 'cinema') {
    filmTimer -= dt;
    if (filmTimer <= 0) {
      filmTimer = 1 / 12;
      cinemaFilm.update(1 / 12);
      markScreenDirty(cinemaScreenId);
    }
    // 配音：和弦按片子的段落换，人走路时脚下有响
    audio.filmUpdate(dt, cinemaFilm.time);
  }
  // 主角也吃这套：饿着累着，肩膀是塌的、步子也拖着
  const foxSpeaking = Boolean(dialog?.npc?.rora) && dialog.speakers?.[dialog.index] === 'fox';
  animateCharacter(player, {
    moving,
    time,
    pose: playerPose,
    talking: foxSpeaking,
    dt,
    // 4.8 是平时的步速，换算成"1 = 正常走"；跑起来步幅自然就大
    speed: moving ? Math.max(0.35, walkSpeed / 4.8) : 1,
    tired: Math.min(1, needs.raw.fatigue / 100 * 0.9)
  });
  const heartBurst = companion.visible && relationship.canHeart()
    && (romanceOn && companionPose
      || (Math.hypot(player.position.x - companion.position.x, player.position.z - companion.position.z) < 4.5));
  if (heartBurst) {
    romanceCenter.set(
      (player.position.x + companion.position.x) / 2, 0,
      (player.position.z + companion.position.z) / 2
    );
    updateHearts(time, true, romanceCenter);
  } else {
    updateHearts(time, false, player.position);
  }
  if (world) world.update?.(dt, time);
  // 天气：雨自己来、自己走。它跟着人走，所以雨域永远围在你四周
  const indoorNow = currentScene !== 'street' && !(world?.kind === 'room' && world.openAir);
  weather.tick(dt, { center: player.position, indoor: indoorNow });
  weatherTick += dt;
  if (weatherTick > 0.2) {
    weatherTick = 0;
    audio.setRain(weather.value, { indoor: indoorNow });
    npcs?.setWeather(weather.value);
    companion.userData.lifeApi.setWeather?.(weather.value);
    const raining = weather.state().raining;
    if (raining !== rainAnnounced) {
      rainAnnounced = raining;
      if (raining) {
        toast(currentScene === 'street' ? '下雨了 · 伞自己撑开了' : '外面下雨了 · 听得见');
        audio.sfx('whoosh');
      } else if (weather.value > 0.05) {
        toast('雨停了');
      }
    }
    // 每 0.2 秒重摆一次：进出门、跳时段都会把雨的调子冲掉，这里补回来
    applyWeather(weather.value > 0.001);
  }
  tickPeriod(dt);
  tickDialogHold(dt);
  // 直播画面：镜头缓推近一点，视线跟着说话的人走
  camTarget.lerp(cinema ? cinemaTarget() : player.position, 1 - Math.exp(-(cinema ? 3.2 : 4) * dt));
  // 房间的取景本来就是"刚好装下一间屋"，推 1.9 倍会把墙推出去、只剩一块地板；
  // 所以室内只轻轻推一点，推近主要还是给街道用的
  const cinemaZoom = currentScene === 'street'
    ? (dialog ? 2.9 : 1.9)
    : (dialog ? 1.35 : 1.15);
  const wantZoom = cinema ? cinemaZoom : 1;
  if (Math.abs(camera.zoom - wantZoom) > 0.0008) {
    camera.zoom += (wantZoom - camera.zoom) * (1 - Math.exp(-2.6 * dt));
    camera.updateProjectionMatrix();
  }
  if (viewMode === 'first') {
    // 第一人称：视点在人物头部，坐着 / 躺着时相应放低
    const eye = playerPose ? (playerPose.type === 'lie' ? 0.55 : 1.05) : EYE_HEIGHT;
    fpCamera.position.set(player.position.x, player.position.y + eye, player.position.z);
    const lookX = player.position.x + Math.sin(fpYaw) * Math.cos(fpPitch);
    const lookY = fpCamera.position.y + Math.sin(fpPitch);
    const lookZ = player.position.z + Math.cos(fpYaw) * Math.cos(fpPitch);
    fpCamera.lookAt(lookX, lookY, lookZ);
  } else {
    // 标准等距角：方位 45°、仰角 35.26°，视点对准人物胸口。
    // 正交投影的成像和机位远近无关，所以把机位退到 CAM_BACK 倍远：
    // 地面是延伸的平面，机位太近时近裁剪面会切掉「相机身后那半块地」，
    // 画面下缘就会露出天空球下半球的色带。退远之后拉多大都不会露。
    camera.position.set(camTarget.x + 15 * CAM_BACK, camTarget.y + 1.05 + 15 * CAM_BACK, camTarget.z + 15 * CAM_BACK);
    camera.lookAt(camTarget.x, camTarget.y + 1.05, camTarget.z);
  }
  // 坐下的机位压过普通视角：工作台是过肩看屏幕，影院是抬头看巨幕
  if (seatFocus) updateSeatFocus(dt);
  activeCamera = seatFocus ? seatCamera : (viewMode === 'first' ? fpCamera : camera);
  renderPass.camera = activeCamera;
  // 贴地迷雾平面在等距俯视下是"盖住未探索区的一层云"，
  // 但第一人称平视时它会横在视线里变成一条白带。第一人称改由场景大气雾负责纵深感。
  if (fogLayer) fogLayer.visible = viewMode === 'third' && !seatFocus;
  // 天空球跟着镜头走，保证天光渐变永远稳定
  sky.position.copy(activeCamera.position);
  // 影子的方向按时段的太阳位置走，范围跟着角色，近处阴影才够清晰
  sun.position.copy(camTarget).addScaledVector(lightState.sunDir, 62);
  sun.target.position.copy(camTarget);
  if (currentScene === 'street' && npcs?.group.visible) {
    npcs.tick(dt, time, currentPeriod);
    nearNpc = npcs.nearest(player.position.x, player.position.z, 3.2);
  } else {
    nearNpc = null;
    comfort = null;
  }
  // rora 也算"旁边的人"：站得比那位居民更近，就先跟她说话。
  // 她睡着的时候不算——人睡着不该被喊起来聊天（要喊就进屋）
  {
    const mom = companion.userData.lifeApi;
    const distRora = companion.visible && !mom.sleeping
      ? Math.hypot(companion.position.x - player.position.x, companion.position.z - player.position.z)
      : Infinity;
    const distNpc = nearNpc ? Math.hypot(nearNpc.x - player.position.x, nearNpc.z - player.position.z) : Infinity;
    nearRora = currentScene === 'street' && distRora < 3.0 && distRora < distNpc;
  }
  tickComfort(dt);
  updatePrompt();
  tickFog(dt);
  tickMinimap(dt);
  gradePass.uniforms.uTime.value = time;
  // 编辑模式下手上有东西在拖，影子必须跟手，退化成每帧更新
  const every = editing ? 1 : shadowEvery;
  shadowTick = (shadowTick + 1) % every;
  if (shadowDirty || shadowTick === 0) {
    renderer.shadowMap.needsUpdate = true;
    shadowDirty = false;
    perf.shadowUpdates += 1;
  }
  composer.render();
  perf.calls = renderer.info.render.calls;
  perf.triangles = renderer.info.render.triangles;
}

// 支持 ?x=&z= 直接落到指定位置，方便调场景和截图
const params = new URLSearchParams(window.location.search);
const variantParam = params.get('variant');
const spawnX = Number.parseFloat(params.get('x'));
const spawnZ = Number.parseFloat(params.get('z'));
const wantsRoom = params.get('scene') === 'room' || Boolean(variantParam);
const hasSpawnParam = Number.isFinite(spawnX) || Number.isFinite(spawnZ);
const canResume = !freshWorld && !wantsRoom && !hasSpawnParam && savedSession;
const resumeRoom = Boolean(canResume && savedSession.scene?.name === 'room' && savedSession.scene.buildingId);
if (wantsRoom) {
  // ?variant=house|bedroom|shop|mall|park|cinema 直接预览某个房间
  const previewId = variantParam === 'cinema' ? 'cinema'
    : variantParam === 'mall' ? 'mall'
      : variantParam === 'shop' ? 'market'
        : variantParam === 'park' ? 'park' : 'home';
  const building = layout.street.buildings.find((item) => item.id === previewId)
    || { id: previewId, name: '预览屋内', type: 'house' };
  const floorParam = Number.parseInt(params.get('floor'), 10);
  const floor = variantParam === 'bedroom' ? 1
    : (Number.isFinite(floorParam) ? Math.max(0, Math.min(1, floorParam)) : 0);
  loadRoom(building, floor, {
    x: Number.isFinite(spawnX) ? spawnX : 0,
    z: Number.isFinite(spawnZ) ? spawnZ : 2.3
  });
} else if (resumeRoom) {
  const building = layout.street.buildings.find((item) => item.id === savedSession.scene.buildingId)
    || { id: savedSession.scene.buildingId, name: savedSession.scene.label || '屋内', type: 'house' };
  loadRoom(building, savedSession.scene.floor || 0, {
    x: Number(savedSession.player?.x) || 0,
    z: Number(savedSession.player?.z) || 2.3
  });
} else {
  const spawn = canResume && savedSession.player
    ? { x: Number(savedSession.player.x) || 0, z: Number(savedSession.player.z) || 0 }
    : { x: Number.isFinite(spawnX) ? spawnX : 0, z: Number.isFinite(spawnZ) ? spawnZ : 0 };
  loadStreet(spawn);
}

// 刷新恢复：场景装载完再覆盖一次位置/朝向/Rora 位置和时段。
if (canResume) {
  if (savedSession.streetSpot) {
    lastStreetSpot = { x: Number(savedSession.streetSpot.x) || 0, z: Number(savedSession.streetSpot.z) || 0 };
  }
  if (savedSession.player && Number.isFinite(Number(savedSession.player.rot))) {
    player.rotation.y = Number(savedSession.player.rot);
  }
  if (savedSession.companion && savedSession.companion.visible && companion) {
    const life = companion.userData.lifeApi;
    life.agent.place(savedSession.companion.x, savedSession.companion.z, savedSession.companion.rot || 0);
    companion.position.set(savedSession.companion.x, 0, savedSession.companion.z);
    companion.rotation.y = savedSession.companion.rot || 0;
    companion.visible = true;
  }
  if (savedSession.clock && Number.isFinite(Number(savedSession.clock.hour))) {
    applyPeriod(periodByHour(Number(savedSession.clock.hour)).key, { silent: true, instant: true });
  }
}

function saveSessionNow() {
  if (freshWorld) return;
  const life = companion.userData.lifeApi;
  writeSession({
    scene: { name: currentScene, buildingId: roomBuildingId, floor: roomFloor, label: roomLabel },
    player: { x: +player.position.x.toFixed(2), z: +player.position.z.toFixed(2), rot: +player.rotation.y.toFixed(3) },
    clock: worldClock?.state?.() || null,
    streetSpot: { x: +lastStreetSpot.x.toFixed(2), z: +lastStreetSpot.z.toFixed(2) },
    companion: {
      x: +companion.position.x.toFixed(2),
      z: +companion.position.z.toFixed(2),
      rot: +companion.rotation.y.toFixed(3),
      visible: Boolean(companion.visible)
    }
  });
}
setInterval(saveSessionNow, 1500);
window.addEventListener('beforeunload', saveSessionNow);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSessionNow(); });
saveSessionNow();

updateSelectedInfo();
tick();

// 调试钩子：无头浏览器里查姿态、座位和爱心用
window.__debug = {
  composer,
  gtaoPass,
  bloomPass,
  gradePass,
  fogLayer: () => fogLayer,
  player,
  companion,
  heartGroup,
  heartSprites,
  get pose() { return playerPose; },
  get seated() { return seatedSeat; },
  get near() { return nearSeat ? { name: nearSeat.name, x: nearSeat.x, z: nearSeat.z } : null; },
  get editing() { return editing; },
  get world() { return world; },
  get seats() { return world?.seats?.() ?? []; },
  get scene() { return currentScene; },
  get room() { return { buildingId: roomBuildingId, floor: roomFloor, variant: roomVariant, label: roomLabel }; },
  get screens() { return listScreens(); },
  enterRoom(id, floor = 0) {
    const building = layout.street.buildings.find((item) => item.id === id);
    if (building) loadRoom(building, floor, { x: 0, z: 2.8 });
  },
  goStreet() {
    loadStreet({ x: lastStreetSpot.x, z: lastStreetSpot.z });
  },
  get fog() { return fogField; },
  supportHeightAt,
  THREE,
  // scene 是上面的 currentScene 字符串；Three 的场景对象另起名字，别用重复键覆盖掉
  threeScene: scene, camera, renderer,
  get view() { return viewMode; },
  setView,
  toggleView,
  get activeCamera() { return activeCamera; },
  lookBy,
  get npcs() { return npcs; },
  get discovered() { return [...discovered]; },
  walkTo,
  exploreStep,
  perceive,
  get relationship() { return relationship.state(); },
  get romance() { return romance.state(); },
  clock: () => worldClock?.state?.(),
  relationshipApi: {
    state: () => relationship.state(),
    add: (points, reason = 'debug') => relationship.add(points, reason),
    // 测试用：补一次"并肩坐过"，爱心要有这个才可能触发
    noteMoment: () => relationship.noteMoment(),
    heart: () => relationship.canHeart(),
    reset: () => relationship.reset()
  },
  companionLife: () => companion.userData.lifeApi.describe(),
  // 商业调试：不用按键也能拿货 / 结账
  get shop() { return shopper.describe(); },
  get shopFloor() { return shopFloor; },
  wallet,
  pantry,
  takeGood,
  cycleGood,
  payBasket,
  workbench,
  live,
  voice,
  get seatFocus() { return seatFocus ? { kind: seatFocus.kind, screenId: seatFocus.screenId } : null; }
};

// 屏幕 / 视频接口：后期接直播、摄像头、播放器都从这儿进
//   myWorld.screens.list()                  → 当前场景所有屏幕
//   myWorld.screens.bind('影院巨幕', url)     → 图片 / 视频地址 / canvas / video 元素
//   myWorld.screens.play(url)                → 直接投到影院巨幕
//   myWorld.screens.pick()                   → 弹出选文件框
window.myWorld = {
  // 心跳：导演页靠它判断"这一帧还活着吗"，页面假死时自动重载 iframe。
  ping: () => Date.now(),
  // 存档版本：自检和迁移都靠它，不要删。
  worldState: {
    version: SCHEMA_VERSION,
    get: () => getWorldState(),
    plan: (who = 'fox') => planFor(who)
  },
  screens: {
    list: listScreens,
    bind: bindScreen,
    play: playOnCinema,
    pick: pickLocalVideo,
    reset: resetScreen
  },
  enterRoom: (id, floor = 0) => window.__debug.enterRoom(id, floor),
  goStreet: () => window.__debug.goStreet(),
  get layout() { return layout; },

  // ——— 视角：first 第一人称 / third 第三人称 ———
  view: {
    get mode() { return viewMode; },
    set: setView,
    toggle: toggleView
  },

  // ——— 直播画面：只剩一个说话气泡的那一屏 ———
  //   myWorld.cinema.set(true)      → 切给观众看
  //   myWorld.cinema.on             → 现在是不是这一屏
  cinema: {
    get on() { return cinema; },
    set: (on, options) => setCinema(on, options),
    toggle: () => setCinema(!cinema),
    // 镜头推近了多少：1 是操作界面的老构图
    get zoom() { return +camera.zoom.toFixed(3); }
  },

  // ——— 镇上的居民 ———
  people: {
    list: () => npcs?.describe() || [],
    nearby: (radius = 8) => npcs?.describe().filter((n) => Math.hypot(n.x - player.position.x, n.z - player.position.z) < radius) || [],
    talk: (id) => {
      const npc = npcs?.people.find((n) => n.id === id || n.name === id);
      if (!npc) return false;
      openDialog(npc);
      return true;
    },
    // 帮他一下：得先站到人家旁边，跟游戏里按 G 是同一套逻辑
    help: (id) => {
      const npc = npcs?.people.find((n) => n.id === id || n.name === id);
      if (!npc) return { ok: false, reason: 'no-such-npc' };
      const distance = Math.hypot(npc.x - player.position.x, npc.z - player.position.z);
      if (distance > 3.2) return { ok: false, reason: 'not-near', distance: +distance.toFixed(1) };
      // 街上人多时"最近的那个"未必是你要帮的那个，这里以传进来的为准
      nearNpc = npc;
      return helpNear();
    },
    // 陪站到哪一步了
    assist: () => (comfort
      ? { npc: comfort.npc.name, left: +(comfort.need - comfort.t).toFixed(2), of: comfort.need }
      : null),
    close: closeDialog
  },

  // ——— 恋爱关系：靠相处自然累积，不写剧本 ———
  // ——— 公园里的蛋 / 小兽 ———
  pet: {
    state: () => ({
      hatched: Boolean(petState.hatched),
      name: petState.name || '小兽',
      bond: +(petState.bond || 0).toFixed(1),
      satiety: +(petState.satiety ?? 70).toFixed(1),
      mood: petMood(),
      stage: petStage().name,
      near: petNear,
      position: pet ? { x: +pet.position.x.toFixed(2), z: +pet.position.z.toFixed(2) } : null,
      loaded: Boolean(pet?.userData?.glb)
    }),
    // 调试 / 剧情跳过：不用对话也能孵
    hatch: () => {
      if (petState.hatched) return { ok: false, reason: 'already-hatched' };
      if (eggRef) { eggRef.visual.visible = false; }
      petState.hatched = true;
      savePet({ hatched: true, name: petState.name || '小兽', bond: petState.bond || 0, satiety: petState.satiety ?? 70 });
      spawnPet({ x: player.position.x + 1.1, z: player.position.z + 0.8 });
      return { ok: true };
    },
    // 摸 / 喂：把小兽挪到脚边再互动，给自检和调试用
    touch: () => {
      if (!pet || !petState.hatched) return { ok: false, reason: 'no-pet' };
      pet.position.set(player.position.x + 0.8, 0, player.position.z + 0.8);
      petNear = true;
      return interactWithPet();
    },
    // 直接设数值：验证读档保留、成长阶段、饱食边界
    setNeeds: ({ bond, satiety } = {}) => {
      if (Number.isFinite(bond)) petState.bond = Math.max(0, Math.min(100, bond));
      if (Number.isFinite(satiety)) petState.satiety = Math.max(0, Math.min(100, satiety));
      savePet();
      return { bond: petState.bond, satiety: petState.satiety };
    },
    egg: () => (eggRef && !petState.hatched
      ? { x: +eggRef.x.toFixed(2), z: +eggRef.z.toFixed(2), near: eggNear }
      : null)
  },

  love: {
    state: () => relationship.state(),
    partner: () => companion.userData.lifeApi.describe(),
    reset: () => { relationship.reset(); toast('关系已重置'); return relationship.state(); }
  },

  // ——— 商业：世界币 / 货架 / 结账 ———
  // 大脑照着用：stops() 拿到能买的点 → walkTo(approach) → pick(name) → checkout()
  shop: {
    wallet: () => ({ ...wallet.state(), currency: COIN }),
    earn: (amount, reason = '收入') => {
      wallet.add(amount, reason);
      renderWalletHud();
      return wallet.state();
    },
    menu: () => GOODS,
    shelves: () => shopFloor?.list() ?? [],
    stops: () => (shopFloor?.stops() ?? []).map((fixture) => ({
      ...fixture,
      approach: { x: +fixture.x.toFixed(1), z: +(fixture.z + (fixture.halfZ ?? 0.5) + 0.75).toFixed(1) }
    })),
    nearby: () => shopper.describe(),
    pick: (item) => shopper.pick(item),
    next: () => shopper.cycle(1),
    checkout: () => payBasket(),
    emptyBasket: () => { shopper.clear(); renderWalletHud(); return shopper.basket; },
    // 买回家的东西：查 / 用掉 / 清空
    pantry: () => pantry.state(),
    use: (name, qty = 1) => {
      const next = pantry.take(name, qty);
      renderWalletHud();
      if (!next) return { ok: false, reason: 'not-in-pantry' };
      return { ok: true, ...next };
    },
    clearPantry: () => { const next = pantry.clear(); renderWalletHud(); return next; },
    // 调试 / 剧情：直接把东西放进家里的柜子（正常流程还是结账搬回去）
    store: (items) => {
      const list = (Array.isArray(items) ? items : [items]).filter(Boolean).map((line) => ({
        key: line.key,
        name: line.name || GOODS[line.key]?.name || line.key,
        kind: line.kind || GOODS[line.key]?.kind || 'food',
        qty: Math.max(1, Math.round(line.qty || 1))
      }));
      const next = pantry.add(list);
      renderWalletHud();
      return next;
    },
    // 给别的角色开钱包（rora 接自己的大脑时用，钱各花各的）
    newWallet: (id, coins = 500) => createWallet({ id, coins })
  },

  // ——— 工作：设计家具 → 自动结算 → 直接进仓库 ———
  work: {
    start: () => { startWork(); return workbench.state(); },
    stop: () => workbench.stop('大脑叫停'),
    finish: () => workbench.finish(),
    state: () => workbench.state(),
    works: () => workbench.works(),
    stats: () => workbench.stats(),
    // 调试 / 快进用：1 = 正常速度，10 = 十倍速敲键盘
    boost: (value) => workbench.boost(value),
    get blocked() { return workbench.blocked; }
  },

  // ——— 直播：外界只有"看"和"送"，不能下指令 ———
  live: {
    start: () => { const state = live.start(); renderLiveHud(); return state; },
    stop: () => { const state = live.stop(); renderLiveHud(); return state; },
    toggle: () => { const state = live.toggle(); renderLiveHud(); return state; },
    state: () => live.state(),
    // 真弹幕从这里进来：{ user, text, gift, value }
    push: (msg) => live.push(msg),
    // 接上大脑之后由它接管回复：fn(msg) => '说出口的一句话'
    responder: (fn) => live.setResponder(fn),
    say: (text) => live.say(text),
    mute: (value) => live.mute(value)
  },

  // ——— 语音：千问 TTS（直播才出声）+ 气泡字幕 ———
  voice: {
    speak: (text, options) => voice.speak(text, options),
    setEngine: (fn, stopFn) => voice.setEngine(fn, stopFn),
    mute: (value) => voice.mute(value),
    state: () => voice.state(),
    tts: () => tts.state()
  },

  // ——— 直播大脑：DeepSeek 生成狐狸的弹幕回复 ———
  // 叫 brainChat，不叫 brain——后者是外部总控大脑的传感器 / 执行器，别覆盖它
  brainChat: {
    state: () => brain.state(),
    // 临时换一个 responder，测完传 null 恢复 DeepSeek
    responder: (fn) => live.setResponder(fn || brain.responder)
  },

  // ——— 生活大脑：两个主角各自决定"接下来做什么" ———
  lifeBrain: {
    // decide('fox'|'rora', 可选自定义感知) → 结构化意图或 null
    decide: decideLife,
    // 只看她能感知到的东西（自检用来证明里面没有 live）
    sense: (who = 'rora') => (who === 'fox' ? foxSense() : roraSense()),
    // 今天的打算：导演页拿到 Fox 的意图后把它记下来，下一拍还会出现在感知里
    notePlan: (who, plan) => notePlan(who, plan),
    apply: (who, intent) => (who === 'rora' ? applyRoraIntent(intent) : (noteFoxThought(intent), { who: 'fox' })),
    state: () => ({
      paused: lifePaused,
      fox: foxLifeBrain.state(),
      rora: roraLifeBrain.state()
    }),
    // 测试阶段默认全开；将来下播要暂停生活时调 setPaused(true)
    setPaused: (value) => { lifePaused = Boolean(value); return lifePaused; }
  },

  // ——— 主观印象：Fox 与 Rora 各自心里眼中的对方（可不对称） ———
  impressions: {
    state: () => impressions.state(),
    view: (who) => impressions.view(who),
    reset: () => impressions.reset()
  },

  // ——— 声音：全部当场合成，仓库里没有一个音频文件 ———
  // hearing 是"此刻耳朵里有什么"：换场景、入夜，它自己就变了
  audio: {
    state: () => audio.state(),
    unlock: () => audio.unlock(),
    sfx: (name) => audio.sfx(name),
    scene: (next) => audio.setScene(next),
    mute: (value) => { const next = audio.setMuted(value); renderSoundHud(); return next; },
    volume: (value) => {
      const next = value === undefined ? audio.volume : audio.setVolume(value);
      renderSoundHud();
      return next;
    },
    film: (on) => { if (on) audio.filmStart(); else audio.filmStop(); return audio.state(); }
  },

  // ——— 天气：一阵雨会自己来 ———
  weather: {
    state: () => weather.state(),
    set: (mode, options) => weather.set(mode, options),
    toggle: (options) => weather.toggle(options),
    // 雨的大小（0..1）：给"要不要出门"这类判断用
    wet: () => weather.value
  },

  // ——— 迷雾：查询 / 手动揭开 / 重置 ———
  fog: {
    percent: () => +(fogField.ratio().ratio * 100).toFixed(1),
    stats: () => fogField.ratio(),
    frontier: () => fogField.frontier(player.position.x, player.position.z, { avoid: avoidCells }),
    reveal: (x = player.position.x, z = player.position.z, radius = 8) => {
      const changed = fogField.reveal(x, z, radius);
      fogField.flush();
      if (changed) fogField.save();
      return fogField.ratio();
    },
    save: () => fogField.save(),
    reset: () => {
      fogField.reset();
      fogSavedRevision = -1;
      discovered.clear();
      avoidCells.clear();
      fogField.reveal(player.position.x, player.position.z, 11);
      fogField.flush();
      toast('迷雾已重置');
      return fogField.ratio();
    },
    get field() { return fogField; }
  },

  // ——— 身体与心情：饿、累、七情六欲 ———
  needs: {
    state: () => needs.state(),
    // 吃一口：自己挑柜子里最合适的那件，吃完 hunger/fatigue/mood 都变
    eat: () => eatSomething(),
    feel: (name, scale = 1) => needs.feel(name, scale),
    food: () => edibleInPantry().map((line) => ({ name: line.name, kind: line.good.kind, qty: line.qty, satiety: line.satiety })),
    // 调试 / 自检：直接设值，不用等它自然变化
    set: (values) => needs.set(values),
    reset: () => needs.reset()
  },

  // ——— 银行 / 大件 ———
  bank: {
    state: () => economy.state(),
    savings: () => economy.savings,
    deposit: (amount) => {
      const value = Math.min(Math.max(0, Math.round(amount)), wallet.coins);
      if (!value) return { ok: false, reason: 'no-coins' };
      wallet.spend(value, '存入银行');
      const result = economy.deposit(value);
      renderWalletHud();
      renderBankPanel();
      return result;
    },
    withdraw: (amount) => {
      const result = economy.withdraw(amount);
      if (result.ok) { wallet.add(result.amount, '从银行取出'); renderWalletHud(); renderBankPanel(); }
      return result;
    },
    buy: (id) => buyUpgrade(id),
    // force 只给自检用：同一天里验算式，不用真等到明天
    interest: (force = false) => economy.payInterest({ force }),
    open: (show) => toggleBank(show)
  },

  // ——— 镇上的店：谁在收钱、谁补货、卖了多少 ———
  shops: {
    list: () => economy.state().shops,
    owner: (buildingId) => {
      const shop = economy.shopFor(buildingId);
      return shop ? { id: shop.id, shop: shop.name, owner: shop.owner.name, role: shop.owner.role, coins: shop.coins } : null;
    },
    // 让某个镇民上门买一件（不传就是随机一家）
    visit: (buildingId) => economy.visit(buildingId),
    restockNow: () => restockCurrentShop(),
    // 每天清晨那套结算：房租 + 利息 + rora 的一天
    settle: () => dailySettle()
  },

  // rora 自己的日子：钱包、身体、记忆、账本。
  // 她跟狐狸一样，只有一件事不一样——她看不见弹幕和礼物，所以这里没有 live
  // ——— 渲染开销：给自检和以后的性能 HUD 用 ———
  perf: {
    state: () => {
      const info = renderer.info;
      return {
        frames: perf.frames,
        // 最近一帧一共画了多少批 / 多少三角形（含阴影与后期）
        calls: perf.calls,
        triangles: perf.triangles,
        // 阴影重画了几次 / 一共几帧：正常应该接近一半
        shadowUpdates: perf.shadowUpdates,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? null
      };
    },
    // 重置计数，方便"只看这一段"
    reset: () => {
      perf.frames = 0;
      perf.shadowUpdates = 0;
    }
  },

  rora: {
    // 她这一刻的状态：mode / 姿势（selfPose）/ 在干什么（label），调试和自检用
    state: () => companion.userData.lifeApi.describe(),
    wallet: () => roraWallet.state(),
    life: () => roraLife.state(),
    needs: () => roraLife.needs.state(),
    ledger: (day) => roraLife.balance(day),
    memories: () => roraLife.memory.state(),
    // 只把事件写进她自己的记忆，不改她的角色逻辑；下一次 say() 可能自己想起来。
    note: (type, payload) => roraLife.memory.note(type, payload),
    agent: () => companion.userData.lifeApi.agent.state(),
    say: () => companion.userData.lifeApi.say(currentPeriod),
    // 已在睡或正在回家睡的路上——这两种都不该被喊去对话
    get sleeping() { return companion.userData.lifeApi.sleeping; },
    talk: (options) => { nearRora = true; return openRoraDialog(options); },
    close: closeDialog,
    // 清晨那套结算：工钱从咖啡馆出，饭钱进面包房，然后把账抹平
    settle: (options = {}) => settleRoraDay(options),
    // 调试：把她按到某个状态，省得干等半小时
    starve: (hunger = 88) => roraLife.setNeeds({ hunger }),
    exhaust: (fatigue = 92) => roraLife.setNeeds({ fatigue }),
    wake: () => companion.userData.lifeApi.wake(),
    // 调试 / 自检：让她走去某个地方（不给的话她会按自己的日程走）
    walk: (x, z) => { companion.userData.lifeApi.setDestination(x, z, '走过去看看'); return true; },
    // 调试 / 自检：直接把她放到某个位置，省得为了站近一点等半分钟
    place: (x, z) => {
      companion.userData.agent.place(x, z);
      companion.position.set(x, 0, z);
      return { x: companion.position.x, z: companion.position.z };
    },
    // 破绽的发条：自检要看她会不会在路口犹豫、会不会走错
    flaws: () => companion.userData.agent.flaws,
    // 她的感知：有身体、有天气、有街上的事，永远没有直播
    perceives: () => {
      const d = companion.userData.lifeApi.describe();
      return { needs: d.needs, weather: weather.state().mode, coins: d.coins, balance: d.balance, live: null };
    }
  },

  // ——— 记忆流水：狐狸自己那本（买了什么、帮过谁）———
  memory: {
    state: () => foxMemory.state(),
    note: (type, payload) => foxMemory.note(type, payload),
    script: () => foxMemory.script({ limit: 2 }),
    clear: () => foxMemory.clear(),
    // 镇上某个居民记得什么
    of: (id) => {
      const npc = npcs?.people.find((n) => n.id === id || n.name === id);
      return npc ? npc.memory.state() : null;
    }
  },

  // ——— 昼夜 ———
  time: {
    list: () => PERIODS.map((p) => ({ key: p.key, name: p.name, hour: p.hour })),
    get: () => currentPeriod,
    set: (keyOrHour, options = {}) => {
      const p = typeof keyOrHour === 'number' ? periodByHour(keyOrHour) : periodByKey(keyOrHour);
      return p ? applyPeriod(p.key, options) : null;
    },
    next: nextPeriod,
    clock: () => worldClock?.state?.()
  },

  // ——— 给“大脑”的传感器和执行器 ———
  // 接入之后，让它循环：看 perceive() → 选目标 → walkTo() / exploreStep() / goto()
  brain: {
    perceive,
    walkTo,
    stop: stopWalk,
    exploreStep,
    goto: gotoBuilding,
    sit: () => {
      if (nearSeat) { sitOn(nearSeat); return { ok: true, seat: nearSeat.name }; }
      return { ok: false, reason: 'no-seat-nearby' };
    },
    stand: () => { standUp(); return { ok: true }; },
    // 一句话买齐：自己走到货架 → 拿 → 结账。
    // 大脑只决定"买什么"，走路和付钱由这里执行（进店用 goto('market')）
    async buy(items, { timeout = 12000 } = {}) {
      const wanted = (Array.isArray(items) ? items : [items]).filter(Boolean);
      if (!wanted.length) return { ok: false, reason: 'nothing-to-buy' };
      const log = [];
      let lastStop = null;
      for (const name of wanted) {
        const stop = (shopFloor?.list() ?? []).find((fixture) => (
          fixture.goods.some((good) => (good.name === name || good.key === name) && good.stock > 0)
        ));
        if (!stop) { log.push({ item: name, ok: false, reason: 'not-sold-here' }); continue; }
        lastStop = stop;
        const approach = { x: stop.x, z: stop.z + (stop.halfZ ?? 0.5) + 0.5 };
        await walkTo(approach.x, approach.z, { timeout, arrive: 0.35 });
        shopper.scan(1);
        let picked = shopper.pick(name);
        if (!picked.ok && picked.reason === 'not-near-shelf') {
          // 没贴够近：再往前挤半步，别因为差 10 厘米就放弃
          await walkTo(stop.x, stop.z + (stop.halfZ ?? 0.5) + 0.45, { timeout: 4000, arrive: 0.2 });
          shopper.scan(1);
          picked = shopper.pick(name);
        }
        log.push({ item: name, ...picked });
      }
      shopper.scan(1);
      let paid = shopper.checkout();
      if (!paid.ok && paid.reason === 'not-at-counter' && lastStop) {
        await walkTo(lastStop.x, lastStop.z + (lastStop.halfZ ?? 0.5) + 0.5, { timeout, arrive: 0.35 });
        shopper.scan(1);
        paid = shopper.checkout();
      }
      renderWalletHud();
      return { ok: Boolean(paid.ok), log, receipt: paid, wallet: wallet.state(), basket: shopper.basket };
    },
    state: () => ({
      scene: currentScene,
      walking: Boolean(autoWalk),
      auto: autoWalk ? { x: +autoWalk.x.toFixed(1), z: +autoWalk.z.toFixed(1), stuck: +autoWalk.stuck.toFixed(2) } : null,
      seated: seatedSeat ? seatedSeat.name : null,
      pose: playerPose?.type ?? null
    }),
    // 一口气把剩下的雾走完（有上限，防止无限跑）
    async exploreLoop({ steps = 24, timeout = 16000 } = {}) {
      const log = [];
      for (let i = 0; i < steps; i += 1) {
        const r = await exploreStep({ tries: 2, timeout });
        log.push(r);
        if (!r.ok) break;
      }
      return { steps: log.length, last: log[log.length - 1] || null, fog: fogField.ratio(), log };
    }
  }
};

// 把指定 GLB 的若干动作定格成缩略图，用来挑选 idle/walk/sit/lie。
// 用法：npm run preview-anims -- rora human_000000,human_000006,...
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const key = process.argv[2] || 'rora';
const names = (process.argv[3] || '').split(',').filter(Boolean);
const fraction = Number(process.argv[4] || 0.5);
const out = `check-shot/anim-${key}`;
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox']
});
const page = await browser.newPage({ viewport: { width: 480, height: 640 } });
await page.goto('http://127.0.0.1:5174/?x=0&z=2');
await page.waitForFunction(() => window.myWorld);
await page.evaluate(async (k) => {
  const THREE = window.__debug.THREE;
  const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(`/assets/characters/${k}.glb`);
  const scene = window.__debug.threeScene;
  // 隐藏街道，只留角色和灯
  for (const child of scene.children) {
    if (child.isMesh || child.isGroup) child.visible = false;
  }
  const model = gltf.scene;
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.scale.setScalar(4.2 / Math.max(size.y, 0.001));
  box.setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.set(-center.x + 0, -box.min.y, -center.z + 2);
  scene.add(model);
  window.__debug.camera.zoom = 5;
  window.__debug.camera.updateProjectionMatrix();
  window.__debug.composer.setSize(480, 640);
  scene.background = new THREE.Color(0x4a4a52);
  const mixer = new THREE.AnimationMixer(model);
  window.__animTest = { mixer, gltf, model, THREE };
}, key);

for (const name of names) {
  await page.evaluate(async ({ clipName, fraction }) => {
    const { mixer, gltf, model, THREE } = window.__animTest;
    mixer.stopAllAction();
    const clip = gltf.animations.find((c) => c.name === clipName);
    if (!clip) return;
    const copy = clip.clone();
    copy.tracks = copy.tracks.map((t) => {
      if (!/(hips|root)/i.test(t.name) || !t.name.endsWith('.position')) return t;
      const v = new Float32Array(t.values);
      const x = v[0], z = v[2];
      for (let i = 0; i < v.length; i += 3) { v[i] = x; v[i + 2] = z; }
      const fixed = t.clone(); fixed.values = v; return fixed;
    });
    const action = mixer.clipAction(copy);
    action.reset().play();
    mixer.setTime(clip.duration * fraction);
    model.updateMatrixWorld(true);
  }, { clipName: name, fraction });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name);
}
await browser.close();

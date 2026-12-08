// 在一个 3D 场景里把同一角色的所有动作并排摆开，定格看姿态。
// 用法：node tools/pose-grid.mjs fox 0.8
import { chromium } from 'playwright-core';

const key = process.argv[2] || 'fox';
const fraction = Number(process.argv[3] || 0.8);
const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1400, height: 1800 } });
await page.goto('http://127.0.0.1:5174/?x=0&z=2');
await page.waitForFunction(() => window.myWorld);
await page.evaluate(async ({ k, frac }) => {
  const THREE = window.__debug.THREE;
  const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
  const { clone } = await import('/node_modules/three/examples/jsm/utils/SkeletonUtils.js');
  const gltf = await new GLTFLoader().loadAsync(`/assets/characters/${k}.glb`);
  const scene = window.__debug.threeScene;
  for (const child of scene.children) if (child.isMesh || child.isGroup || child.isSprite) child.visible = false;
  scene.background = new THREE.Color(0x22222a);

  const clips = gltf.animations;
  const cols = 5;
  const gap = 3.2;
  const rowH = 4.6;
  const rows = Math.ceil(clips.length / cols);
  const mixers = [];
  clips.forEach((clip, i) => {
    const model = clone(gltf.scene);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    model.scale.setScalar(2.6 / Math.max(size.y, 0.001));
    box.setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.set(-center.x + (i % cols) * gap - (cols - 1) * gap / 2, -box.min.y, -center.z - Math.floor(i / cols) * rowH);
    const copy = clip.clone();
    copy.tracks = copy.tracks.map((t) => {
      if (!/(hips|root)/i.test(t.name) || !t.name.endsWith('.position')) return t;
      const v = new Float32Array(t.values);
      const x = v[0], z = v[2];
      for (let n = 0; n < v.length; n += 3) { v[n] = x; v[n + 2] = z; }
      const f = t.clone(); f.values = v; return f;
    });
    const mixer = new THREE.AnimationMixer(model);
    const action = mixer.clipAction(copy);
    action.play();
    mixer.setTime(clip.duration * frac);
    model.updateMatrixWorld(true);
    scene.add(model);
    mixers.push(mixer);

    const tag = document.createElement('div');
    tag.textContent = clip.name.replace('human_', '');
    Object.assign(tag.style, {
      position: 'fixed', color: '#fe8', font: '11px monospace', pointerEvents: 'none',
      left: '0', top: '0'
    });
    document.body.appendChild(tag);
    window.__tags = window.__tags || [];
    const pos = new THREE.Vector3(model.position.x + center.x, 0, model.position.z + center.z).project(window.__debug.camera);
    window.__tags.push({ el: tag, x: (pos.x * 0.5 + 0.5) * 1400, y: (-pos.y * 0.5 + 0.5) * 1800 });
  });
  const cam = window.__debug.camera;
  cam.position.set(0, 18, 22);
  cam.lookAt(0, 0, -Math.floor(rows / 2) * rowH / 2 - 4);
  cam.zoom = 13;
  cam.updateProjectionMatrix();
  window.__debug.gridInfo = { rows, cols, clips: clips.length };
}, { k: key, frac: fraction });
await page.waitForTimeout(300);
await page.evaluate(() => {
  for (const t of (window.__tags || [])) { t.el.style.left = t.x + 'px'; t.el.style.top = t.y + 'px'; }
});
await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
await page.screenshot({ path: `check-shot/anim-${key}/GRID.png` });
console.log(await page.evaluate(() => window.__debug.gridInfo));
await browser.close();

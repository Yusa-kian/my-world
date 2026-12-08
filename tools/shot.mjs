// 截图自检工具：用无头 Edge 以软件渲染打开游戏，批量出图。
// 用法：npm run shot -- <输出目录> '<计划 JSON>'
//   计划项：{ name, x, z, time, zoom, mist, trail, enter }
//     name  文件名（自动补 .png）
//     x/z   街道出生坐标
//     time  dawn | day | dusk | night
//     zoom  相机 zoom，1 = 默认，0.5 = 拉远看全景
//     mist  true = 只留角色周围一小圈已探索
//     trail [[x,z], ...] = 模拟走过这条折线后的探索痕迹
//     enter 建筑 id，直接进室内
// 例：npm run shot -- shots '[{"name":"street","x":0,"z":2,"time":"day"}]'
// 需要先启动开发服务器：npm run dev
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const outDir = process.argv[2] || 'shots';
const plans = JSON.parse(process.argv[3] || '[{"name":"default"}]');
const baseURL = process.env.SHOT_URL || 'http://127.0.0.1:5173';
const edgePath = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: edgePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

// 软件渲染只有 1fps 左右，page.waitForTimeout 可能只截到旧缓冲。
// 必须等真正的 requestAnimationFrame 走满几帧再截图。
const frames = (n = 3) => page.evaluate((count) => new Promise((res) => {
  let k = 0;
  const step = () => { k += 1; if (k >= count) res(); else requestAnimationFrame(step); };
  requestAnimationFrame(step);
}), n);

for (const plan of plans) {
  const { name, x = 0, z = 2, time = 'day', zoom = 1, mist = false, trail = null, enter = null, talk = null } = plan;
  await page.goto(`${baseURL}/?x=${x}&z=${z}`, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.myWorld), null, { timeout: 30000 });
  await page.waitForTimeout(700);
  if (enter) {
    await page.evaluate((id) => window.myWorld.enterRoom(id, 0), enter);
    await page.waitForTimeout(500);
  }
  if (talk) await page.evaluate((id) => window.myWorld.people.talk(id), talk);
  await page.evaluate(({ time, zoom, mist, trail }) => {
    if (window.myWorld.time) window.myWorld.time.set(time, { instant: true });
    if (window.__debug?.camera) {
      window.__debug.camera.zoom = zoom;
      window.__debug.camera.updateProjectionMatrix();
    }
    const f = window.__debug?.fog;
    if (f) {
      f.data.fill(1);
      if (mist) {
        f.data.fill(0);
        f.reveal(window.__debug.player.position.x, window.__debug.player.position.z, 12);
      }
      if (trail) {
        f.data.fill(0);
        for (let i = 0; i < trail.length - 1; i += 1) {
          const a = trail[i], b = trail[i + 1];
          for (let k = 0; k <= 24; k += 1) {
            f.reveal(a[0] + (b[0] - a[0]) * k / 24, a[1] + (b[1] - a[1]) * k / 24, 6.5);
          }
        }
      }
      f.repaint();
    }
  }, { time, zoom, mist, trail });
  await frames(3);
  await page.waitForTimeout(300);
  const path = `${outDir}/${name}.png`;
  await page.screenshot({ path });
  console.log('shot', path);
}

console.log('ERRORS', errors.length ? errors.slice(0, 8).join(' | ') : 'none');
await browser.close();

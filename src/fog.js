import * as THREE from 'three';
import { mistTexture } from './textures.js';

// 迷雾（战争迷雾）
// 用一张「每格 2 米」的强度网格记录探索程度，再把它画成一张带柔和边缘的贴图贴在地面上。
// 网格是唯一真相，贴图只是它的可视化——这样存档只要存网格（几十字节），不用存图片。
//
// 表现原则（很重要）：
//   已走过的地方 → 完全透明，一点雾都不留，该多亮就多亮；
//   没走过的地方 → 整块不透明的云雾挡住，连房子、树一起蒙住。
//   中间只留一条窄窄的过渡带，看起来像云在散开，而不是"人周围罩了一圈纱"。

export const FOG_CELL = 2;
const SAVE_KEY = 'my-world-fog-v1';
const PIXELS_PER_CELL = 5;      // 贴图放大的倍数，越大边缘越柔

// 0 = 已探索（雾全散），1 = 从没去过（雾最厚）
function densityOf(v) {
  // 陡一点的曲线：v > 0.72 就当作完全清晰，v < 0.34 就当作完全没探索，
  // 中间一段平滑过渡，边界才不像切出来的硬边
  const t = Math.min(1, Math.max(0, (v - 0.34) / (0.72 - 0.34)));
  return 1 - t * t * (3 - 2 * t);
}

function hashNoise(i, j) {
  let n = (i * 374761393 + j * 668265263) | 0;
  n = (n ^ (n >> 13)) * 1274126177 | 0;
  return ((n ^ (n >> 16)) & 255) / 255;
}

export class FogField {
  constructor({ minX = -40, maxX = 40, minZ = -40, maxZ = 40, cell = FOG_CELL } = {}) {
    this.minX = minX;
    this.minZ = minZ;
    this.maxX = maxX;
    this.maxZ = maxZ;
    this.cell = cell;
    this.cols = Math.ceil((maxX - minX) / cell);
    this.rows = Math.ceil((maxZ - minZ) / cell);
    this.data = new Float32Array(this.cols * this.rows);
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.dirty = true;
    this.revision = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.cols * PIXELS_PER_CELL;
    this.canvas.height = this.rows * PIXELS_PER_CELL;
    this.ctx = this.canvas.getContext('2d');
    this.raw = document.createElement('canvas');
    this.raw.width = this.cols;
    this.raw.height = this.rows;
    this.rawCtx = this.raw.getContext('2d');
    // 直接上 DataTexture：canvas 纹理在这套后处理管线里出现过采样不到内容的问题，
    // 而 DataTexture 是把一块内存直接交给 GPU，最稳
    this.buffer = new Uint8Array(this.cols * this.rows * 4);
    this.texture = new THREE.DataTexture(this.buffer, this.cols, this.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.needsUpdate = true;
    this.repaint();
  }

  index(x, z) {
    const i = Math.floor((x - this.minX) / this.cell);
    const j = Math.floor((z - this.minZ) / this.cell);
    if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return -1;
    return j * this.cols + i;
  }

  cellCenter(i, j) {
    return {
      x: this.minX + (i + 0.5) * this.cell,
      z: this.minZ + (j + 0.5) * this.cell
    };
  }

  // 半径内揭开；内圈全揭开，外圈渐变，边缘自然
  reveal(x, z, radius = 7) {
    const c = (x - this.minX) / this.cell;
    const r = (z - this.minZ) / this.cell;
    const rc = Math.max(0.6, radius / this.cell);
    const i0 = Math.max(0, Math.floor(c - rc));
    const i1 = Math.min(this.cols - 1, Math.ceil(c + rc));
    const j0 = Math.max(0, Math.floor(r - rc));
    const j1 = Math.min(this.rows - 1, Math.ceil(r + rc));
    let changed = false;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = i + 0.5 - c;
        const dz = j + 0.5 - r;
        const d = Math.hypot(dx, dz) / rc;
        if (d > 1) continue;
        const v = Math.pow(1 - d * d, 0.62);
        const k = j * this.cols + i;
        if (this.data[k] < v - 0.012) {
          this.data[k] = v;
          changed = true;
        }
      }
    }
    if (changed) {
      this.dirty = true;
      this.revision += 1;
    }
    return changed;
  }

  // 把碰撞体标成不可走，用于「找一块走过去能探索的地方」
  blockColliders(colliders = []) {
    this.blocked.fill(0);
    for (const c of colliders) {
      if (!c || c.maxX === undefined) continue;
      const pad = 0.35;
      const i0 = Math.max(0, Math.floor((c.minX + pad - this.minX) / this.cell));
      const i1 = Math.min(this.cols - 1, Math.floor((c.maxX - pad - this.minX) / this.cell));
      const j0 = Math.max(0, Math.floor((c.minZ + pad - this.minZ) / this.cell));
      const j1 = Math.min(this.rows - 1, Math.floor((c.maxZ - pad - this.minZ) / this.cell));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) this.blocked[j * this.cols + i] = 1;
      }
    }
    // 边缘一圈也当不可走，避免目标落在越界处
    for (let i = 0; i < this.cols; i++) {
      this.blocked[i] = 1;
      this.blocked[(this.rows - 1) * this.cols + i] = 1;
    }
    for (let j = 0; j < this.rows; j++) {
      this.blocked[j * this.cols] = 1;
      this.blocked[j * this.cols + this.cols - 1] = 1;
    }
  }

  // 从人物位置做 BFS，找最近的「还没探索、而且走得过去」的格子
  frontier(x, z, { minSteps = 3, maxSteps = 26, avoid = null } = {}) {
    const start = this.index(x, z);
    if (start < 0) return null;
    const seen = new Int16Array(this.cols * this.rows).fill(-1);
    const queue = [start];
    seen[start] = 0;
    let head = 0;
    let near = null;
    while (head < queue.length) {
      const k = queue[head++];
      const step = seen[k];
      const i = k % this.cols;
      const j = (k / this.cols) | 0;
      const unexplored = this.data[k] < 0.34 && !this.blocked[k] && !(avoid && avoid.has(k));
      if (unexplored) {
        if (!near) near = { k, step };
        if (step >= minSteps) {
          const p = this.cellCenter(i, j);
          return { ...p, step, cell: { i, j } };
        }
      }
      if (step >= maxSteps) continue;
      for (let d = 0; d < 4; d++) {
        const ni = i + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const nj = j + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (ni < 0 || nj < 0 || ni >= this.cols || nj >= this.rows) continue;
        const nk = nj * this.cols + ni;
        if (seen[nk] >= 0 || this.blocked[nk]) continue;
        if (avoid && avoid.has(nk) && this.data[nk] < 0.34) { seen[nk] = step + 1; continue; }
        seen[nk] = step + 1;
        queue.push(nk);
      }
    }
    if (near) {
      const i = near.k % this.cols;
      const j = (near.k / this.cols) | 0;
      const p = this.cellCenter(i, j);
      return { ...p, step: near.step, cell: { i, j } };
    }
    return null;
  }

  // 只统计「走得过去」的格子，不然被建筑永久挡住的区域会让探索度永远到不了 100%
  // 目标落在墙里/树上时，吸附到最近的可走格
  nearestOpen(x, z, maxR = 5) {
    const k = this.index(x, z);
    if (k < 0) return null;
    if (!this.blocked[k]) return this.cellCenter(k % this.cols, (k / this.cols) | 0);
    const i0 = k % this.cols;
    const j0 = (k / this.cols) | 0;
    for (let r = 1; r <= maxR; r += 1) {
      let best = -1;
      let bestD = 1e9;
      for (let dj = -r; dj <= r; dj += 1) {
        for (let di = -r; di <= r; di += 1) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const ni = i0 + di;
          const nj = j0 + dj;
          if (ni < 0 || nj < 0 || ni >= this.cols || nj >= this.rows) continue;
          const nk = nj * this.cols + ni;
          if (this.blocked[nk]) continue;
          const d = di * di + dj * dj;
          if (d < bestD) { bestD = d; best = nk; }
        }
      }
      if (best >= 0) return this.cellCenter(best % this.cols, (best / this.cols) | 0);
    }
    return null;
  }

  // 网格寻路：8 邻域 BFS（步数最短），顺带把共线点压掉，返回拐点
  findPath(x0, z0, x1, z1) {
    const start = this.index(x0, z0);
    let goal = this.index(x1, z1);
    if (start < 0 || goal < 0) return null;
    if (this.blocked[goal]) {
      const gi = goal % this.cols;
      const gj = (goal / this.cols) | 0;
      let best = -1;
      let bestD = 1e9;
      for (let dj = -3; dj <= 3; dj += 1) {
        for (let di = -3; di <= 3; di += 1) {
          const ni = gi + di;
          const nj = gj + dj;
          if (ni < 0 || nj < 0 || ni >= this.cols || nj >= this.rows) continue;
          const nk = nj * this.cols + ni;
          if (this.blocked[nk]) continue;
          const d = di * di + dj * dj;
          if (d < bestD) { bestD = d; best = nk; }
        }
      }
      if (best < 0) return null;
      goal = best;
    }
    const total = this.cols * this.rows;
    const prev = new Int32Array(total).fill(-1);
    const seen = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (head < tail) {
      const k = queue[head++];
      if (k === goal) break;
      const i = k % this.cols;
      const j = (k / this.cols) | 0;
      for (const [di, dj] of dirs) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= this.cols || nj >= this.rows) continue;
        const nk = nj * this.cols + ni;
        if (seen[nk] || this.blocked[nk]) continue;
        // 斜着走要两个正交格都空，避免擦墙角卡住
        if (di && dj) {
          if (this.blocked[j * this.cols + ni] || this.blocked[nj * this.cols + i]) continue;
        }
        seen[nk] = 1;
        prev[nk] = k;
        queue[tail++] = nk;
      }
    }
    if (!seen[goal]) return null;
    const cells = [];
    for (let k = goal; k !== -1; k = prev[k]) cells.push(k);
    cells.reverse();
    // 压掉共线点
    const points = [];
    for (let n = 0; n < cells.length; n += 1) {
      if (n === 0 || n === cells.length - 1) {
        const i = cells[n] % this.cols;
        const j = (cells[n] / this.cols) | 0;
        points.push(this.cellCenter(i, j));
        continue;
      }
      const a = cells[n - 1];
      const b = cells[n];
      const c = cells[n + 1];
      const ai = a % this.cols, aj = (a / this.cols) | 0;
      const bi = b % this.cols, bj = (b / this.cols) | 0;
      const ci = c % this.cols, cj = (c / this.cols) | 0;
      if ((bi - ai) !== (ci - bi) || (bj - aj) !== (cj - bj)) {
        points.push(this.cellCenter(bi, bj));
      }
    }
    // 首点就是脚下，去掉
    return points.slice(1);
  }

  ratio() {
    let on = 0;
    let total = 0;
    for (let k = 0; k < this.data.length; k++) {
      if (this.blocked[k]) continue;
      total += 1;
      if (this.data[k] > 0.45) on += 1;
    }
    if (!total) return { explored: on, total: this.data.length, ratio: on / this.data.length };
    return { explored: on, total, ratio: on / total };
  }

  repaint() {
    const { cols, rows } = this;
    const img = this.rawCtx.createImageData(cols, rows);
    const px = img.data;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const v = Math.min(1, Math.max(0, this.data[k]));
        const density = densityOf(v) * 255;
        const grain = (hashNoise(i, j) - 0.5) * 10;
        const g = Math.max(0, Math.min(255, Math.round(density + grain)));
        const o = k * 4;
        px[o] = g;
        px[o + 1] = g;
        px[o + 2] = g;
        px[o + 3] = 255;
      }
    }
    this.rawCtx.putImageData(img, 0, 0);
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.raw, 0, 0, this.canvas.width, this.canvas.height);

    // DataTexture：每格一个像素，灰度写进 RGB，A 固定 255（alphaMap 读绿通道）
    const buf = this.buffer;
    for (let k = 0; k < this.data.length; k += 1) {
      const v = Math.min(1, Math.max(0, this.data[k]));
      const density = densityOf(v) * 255;
      const grain = (hashNoise(k % this.cols, (k / this.cols) | 0) - 0.5) * 10;
      const g = Math.max(0, Math.min(255, Math.round(density + grain)));
      const o = k * 4;
      buf[o] = g;
      buf[o + 1] = g;
      buf[o + 2] = g;
      buf[o + 3] = 255;
    }
    this.texture.needsUpdate = true;
    this.dirty = false;
  }

  flush() {
    if (!this.dirty) return false;
    this.repaint();
    return true;
  }

  // ——— 存档 ———
  serialize() {
    const bytes = new Uint8Array(this.data.length);
    for (let k = 0; k < this.data.length; k++) bytes[k] = Math.round(this.data[k] * 255);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return { v: 1, cols: this.cols, rows: this.rows, cell: this.cell, minX: this.minX, minZ: this.minZ, data: btoa(bin) };
  }

  load(snapshot) {
    if (!snapshot || snapshot.v !== 1) return false;
    if (snapshot.cols !== this.cols || snapshot.rows !== this.rows) return false;
    // 网格配置变了的话，同样的行列也代表不同的地图坐标，宁可丢弃旧档
    if (snapshot.cell !== this.cell || snapshot.minX !== this.minX || snapshot.minZ !== this.minZ) return false;
    if (typeof snapshot.data !== 'string') return false;
    try {
      const bin = atob(snapshot.data);
      if (bin.length < this.data.length) return false;
      for (let k = 0; k < this.data.length; k++) this.data[k] = (bin.charCodeAt(k) || 0) / 255;
      this.dirty = true;
      this.revision += 1;
      this.repaint();
      return true;
    } catch (err) {
      return false;
    }
  }

  save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.serialize()));
      return true;
    } catch (err) {
      return false;
    }
  }

  static readSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  static clearSave() {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch (err) { /* ignore */ }
  }

  reset() {
    this.data.fill(0);
    this.dirty = true;
    this.revision += 1;
    this.repaint();
    FogField.clearSave();
  }
}

// 地面雾层：一张平面，盖住整个街区
export function createFogLayer(field, { y = 0.07 } = {}) {
  const w = field.cols * field.cell;
  const d = field.rows * field.cell;
  const geometry = new THREE.PlaneGeometry(w, d);
  const mist = mistTexture();
  // 重复次数别太高：雾的云絮一旦按十几米一圈重复，就会看出"壁纸"的网格感，
  // 拉大到一张覆盖大半个屏幕，反而只剩几团大云
  mist.repeat.set(1.9, 1.3);
  // 用 alphaMap 而不是带 alpha 的 map：部分显卡/软渲染下 CanvasTexture 的 alpha 会丢，
  // 而 alphaMap 读的是灰度值，稳定得多
  const material = new THREE.MeshBasicMaterial({
    // 底色由时段决定（白天是淡云雾、夜里是暗云），map 只是叠在上面的云絮
    color: new THREE.Color(0xdfe7ee),
    map: mist,
    alphaMap: field.texture,
    transparent: true,
    // 不透明度拉满：没走过的地方要真的看不见，而不是"蒙一层灰"
    opacity: 1,
    // 贴地平面如果参与深度测试，会被建筑、树、车这些立起来的东西挡住，
    // 结果只有地面变白、楼上完全不受影响，迷雾就形同虚设。
    // 关掉深度测试并最后绘制，把它当「盖在整个场景上的一层云」，
    // 未探索的格子连建筑一起蒙住，这才是迷雾该有的样子
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geometry, material);
  // 绕 X 轴 +90°：平面的 +Y 对齐世界 +Z，贴图的 v 才和网格的行号同向。
  // 用 -90° 的话整张遮罩会在 Z 上镜像——已探索的亮圈会跑到"北边"去，
  // 看着就像人站在另一条街上。（DoubleSide，正反面都能画）
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(field.minX + w / 2, y, field.minZ + d / 2);
  mesh.renderOrder = 999;
  mesh.name = 'fog-layer';
  mesh.raycast = () => {};
  return mesh;
}

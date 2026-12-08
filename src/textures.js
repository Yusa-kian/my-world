import * as THREE from 'three';

// 程序化 PBR 素材：每套表面都带颜色图、法线图和（必要时）粗糙度图。
// 半写实的关键不是贴图画得细，而是斜视时表面要有凹凸和反射变化。

const cache = new Map();

function canvasOf(size, height = size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')];
}

function cssColor(value) {
  return `#${value.toString(16).padStart(6, '0')}`;
}

function finish(canvas, repeatX, repeatY, srgb = true) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  // finish() 产出的贴图都进全局缓存，切场景时不能跟着某个房间一起 dispose
  texture.userData.shared = true;
  return texture;
}

// 由颜色图亮度反推法线（亮的凸、暗的凹），足够表现砖缝、路面颗粒、木纹
function normalFromCanvas(canvas, strength, repeatX, repeatY) {
  const w = canvas.width;
  const h = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const [outCanvas, ctx] = canvasOf(w, h);
  const image = ctx.createImageData(w, h);
  const lum = (x, y) => {
    const i = (((y + h) % h) * w + ((x + w) % w)) * 4;
    return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (lum(x - 1, y) - lum(x + 1, y)) * strength;
      const dy = (lum(x, y - 1) - lum(x, y + 1)) * strength;
      const length = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      image.data[i] = Math.round((dx / length * 0.5 + 0.5) * 255);
      image.data[i + 1] = Math.round((dy / length * 0.5 + 0.5) * 255);
      image.data[i + 2] = Math.round((1 / length * 0.5 + 0.5) * 255);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return finish(outCanvas, repeatX, repeatY, false);
}

function speckle(ctx, size, count, colors, alpha = 0.12, maxRadius = 1.8) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = alpha * (0.35 + Math.random() * 0.65);
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, 0.4 + Math.random() * maxRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function blobs(ctx, size, count, color, alpha, minR, maxR) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = minR + Math.random() * (maxR - minR);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, color.replace('ALPHA', alpha));
    gradient.addColorStop(1, color.replace('ALPHA', 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function cached(key, factory) {
  if (!cache.has(key)) {
    const value = factory();
    if (value?.isTexture) value.userData.shared = true;
    cache.set(key, value);
  }
  return cache.get(key);
}

/* ---------------- 草地 ---------------- */

export function grassSurface() {
  return cached('grass', () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    // 底色比原来亮一档：之前 '#5f7839' 在日光下压成一片墨绿，远景发闷
    ctx.fillStyle = '#6d8942';
    ctx.fillRect(0, 0, size, size);

    blobs(ctx, size, 46, 'rgba(74,98,46,ALPHA)', 0.38, 20, 90);
    blobs(ctx, size, 34, 'rgba(154,150,86,ALPHA)', 0.26, 16, 70);
    blobs(ctx, size, 22, 'rgba(56,78,38,ALPHA)', 0.36, 24, 80);

    for (let i = 0; i < 11000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const length = 2 + Math.random() * 7;
      const tone = Math.random();
      ctx.strokeStyle = tone > 0.7
        ? 'rgba(132,146,84,0.5)'
        : tone > 0.35
          ? 'rgba(84,106,52,0.55)'
          : 'rgba(48,66,34,0.5)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 3.2, y - length);
      ctx.stroke();
    }

    speckle(ctx, size, 500, ['#8a7a52', '#4f5c33', '#6c7d42'], 0.3, 2.4);

    const map = finish(canvas, 20, 20);
    return { map, normalMap: normalFromCanvas(canvas, 1.9, 20, 20), roughness: 0.97 };
  });
}

// 大尺度草地斑驳：叠在地表上打破平铺感
export function groundMacroTexture() {
  return cached('grassMacro', () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    ctx.clearRect(0, 0, size, size);
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 40 + Math.random() * 140;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
      const dry = Math.random() > 0.55;
      gradient.addColorStop(0, dry ? 'rgba(126,120,66,0.5)' : 'rgba(38,58,28,0.55)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1.6, 1.6);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}

/* ---------------- 迷雾层的云絮 ---------------- */

// 未探索区域的雾不是一块死板的色块，得有云絮才像"雾"。
// 这张图是接近白的中性灰底 + 软团絮，乘到雾的 tint 上，白天是淡云雾、夜里是暗云。
export function mistTexture() {
  return cached('mist', () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = '#e8edf2';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 50 + Math.random() * 180;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
      const tone = Math.random();
      gradient.addColorStop(0, tone > 0.5 ? 'rgba(255,255,255,0.72)' : 'rgba(160,176,194,0.62)');
      gradient.addColorStop(0.58, tone > 0.5 ? 'rgba(255,255,255,0.26)' : 'rgba(160,176,194,0.24)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}

/* ---------------- 柏油路 ---------------- */

export function asphaltSurface() {
  return cached('asphalt', () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = '#4b5155';
    ctx.fillRect(0, 0, size, size);

    speckle(ctx, size, 9000, ['#5c6367', '#3d4347', '#686e72', '#545a5e'], 0.5, 1.6);
    blobs(ctx, size, 26, 'rgba(38,43,46,ALPHA)', 0.22, 40, 140);
    blobs(ctx, size, 18, 'rgba(96,102,106,ALPHA)', 0.12, 30, 110);

    // 细裂纹（不画大块补丁，避免平铺时出现重复的矩形）
    for (let i = 0; i < 110; i++) {
      ctx.strokeStyle = 'rgba(32,36,39,0.22)';
      ctx.lineWidth = 0.6 + Math.random() * 0.8;
      ctx.beginPath();
      let x = Math.random() * size;
      let y = Math.random() * size;
      ctx.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += (Math.random() - 0.5) * 22;
        y += (Math.random() - 0.5) * 22;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 粗糙度：整体干糙，低洼处形成深色湿痕
    const [roughCanvas, roughCtx] = canvasOf(256);
    roughCtx.fillStyle = '#d2d2d2';
    roughCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 14; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 12 + Math.random() * 40;
      const gradient = roughCtx.createRadialGradient(x, y, 0, x, y, r);
      gradient.addColorStop(0, 'rgba(40,40,40,0.9)');
      gradient.addColorStop(1, 'rgba(40,40,40,0)');
      roughCtx.fillStyle = gradient;
      roughCtx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    return {
      map: finish(canvas, 24, 2),
      normalMap: normalFromCanvas(canvas, 1.9, 24, 2),
      roughnessMap: finish(roughCanvas, 24, 2, false),
      roughness: 1,
      metalness: 0.02
    };
  });
}

/* ---------------- 人行道石板 ---------------- */

export function pavementSurface() {
  return cached('pavement', () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = '#a29d92';
    ctx.fillRect(0, 0, size, size);

    const cell = size / 2;
    for (let gy = 0; gy < 2; gy++) {
      for (let gx = 0; gx < 2; gx++) {
        const shade = 0.94 + Math.random() * 0.12;
        ctx.fillStyle = `rgba(${Math.round(166 * shade)},${Math.round(161 * shade)},${Math.round(149 * shade)},1)`;
        ctx.fillRect(gx * cell + 3, gy * cell + 3, cell - 6, cell - 6);
      }
    }
    // 深色接缝
    ctx.strokeStyle = 'rgba(104,100,92,0.85)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * cell);
      ctx.lineTo(size, i * cell);
      ctx.stroke();
    }
    speckle(ctx, size, 2600, ['#a29d92', '#c6c1b5', '#8f8a80'], 0.3, 1.8);
    blobs(ctx, size, 16, 'rgba(88,84,76,ALPHA)', 0.25, 20, 80);
    // 污渍与水痕
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = 'rgba(96,92,82,0.18)';
      ctx.beginPath();
      ctx.ellipse(Math.random() * size, Math.random() * size, 3 + Math.random() * 14, 2 + Math.random() * 8, Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      map: finish(canvas, 46, 1.12),
      normalMap: normalFromCanvas(canvas, 2.6, 46, 1.12),
      roughness: 0.9
    };
  });
}

/* ---------------- 抹灰墙 ---------------- */

export function wallSurface(color) {
  return cached(`wall-${color}`, () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(0, 0, size, size);

    // 抹灰的细微斑驳：多尺度低对比色块，避免出现重复的竖条纹
    blobs(ctx, size, 60, 'rgba(120,104,88,ALPHA)', 0.05, 30, 150);
    blobs(ctx, size, 40, 'rgba(255,255,255,ALPHA)', 0.06, 24, 110);
    speckle(ctx, size, 4200, ['#ffffff', '#000000', '#cdbba8'], 0.028, 1.8);

    // 极淡的雨痕（宽而柔，不能变成条带）
    for (let i = 0; i < 14; i++) {
      const x = Math.random() * size;
      const w = 10 + Math.random() * 34;
      const gradient = ctx.createLinearGradient(0, 0, 0, size);
      gradient.addColorStop(0, 'rgba(110,100,86,0.05)');
      gradient.addColorStop(1, 'rgba(110,100,86,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(x, 0, w, size);
    }

    return {
      map: finish(canvas, 2.6, 1.6),
      normalMap: normalFromCanvas(canvas, 0.7, 2.6, 1.6),
      roughness: 0.93
    };
  });
}

/* ---------------- 砖墙（墙裙、门口） ---------------- */

export function brickSurface(color) {
  return cached(`brick-${color}`, () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = '#9c9488';
    ctx.fillRect(0, 0, size, size);

    const brickH = 16;
    const brickW = 42;
    const base = new THREE.Color(color);
    for (let row = 0; row < size / brickH; row++) {
      const offset = row % 2 === 0 ? 0 : brickW / 2;
      for (let x = -brickW; x < size; x += brickW) {
        const shade = 0.86 + Math.random() * 0.26;
        const c = base.clone().multiplyScalar(shade);
        ctx.fillStyle = `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`;
        ctx.fillRect(x + offset + 1.5, row * brickH + 1.5, brickW - 3, brickH - 3);
      }
    }
    speckle(ctx, size, 1800, ['#ffffff', '#000000'], 0.06, 1.4);
    blobs(ctx, size, 10, 'rgba(70,62,54,ALPHA)', 0.14, 14, 50);

    return {
      map: finish(canvas, 2.4, 2.4),
      normalMap: normalFromCanvas(canvas, 3.2, 2.4, 2.4),
      roughness: 0.94
    };
  });
}

/* ---------------- 屋面瓦 ---------------- */

export function roofSurface(color) {
  return cached(`roof-${color}`, () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    const base = new THREE.Color(color);
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(0, 0, size, size);

    const rowH = 18;
    const tileW = 30;
    for (let row = 0; row < size / rowH + 1; row++) {
      const offset = row % 2 === 0 ? 0 : tileW / 2;
      for (let x = -tileW; x < size; x += tileW) {
        const shade = 0.82 + Math.random() * 0.3;
        const c = base.clone().multiplyScalar(shade);
        ctx.fillStyle = `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},0.9)`;
        ctx.fillRect(x + offset, row * rowH, tileW - 2, rowH - 2);
        // 瓦片下沿投影
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + offset, row * rowH + rowH - 3, tileW - 2, 2.5);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(0, row * rowH - 1, size, 2);
    }
    speckle(ctx, size, 900, ['#ffffff', '#000000', '#6f6a5c'], 0.07, 2);

    return {
      map: finish(canvas, 3.2, 2.2),
      normalMap: normalFromCanvas(canvas, 2.8, 3.2, 2.2),
      roughness: 0.95
    };
  });
}

/* ---------------- 平屋顶碎石防水层 ---------------- */

export function flatRoofSurface() {
  return cached('flatRoof', () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = '#8d8a80';
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, 5200, ['#7c796f', '#9c998e', '#6d6a61', '#a8a59a'], 0.45, 1.6);
    blobs(ctx, size, 12, 'rgba(70,68,60,ALPHA)', 0.2, 16, 60);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = 'rgba(96,94,86,0.3)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 10 + Math.random() * 40, 1.2);
    }
    return {
      map: finish(canvas, 5, 5),
      normalMap: normalFromCanvas(canvas, 1.8, 5, 5),
      roughness: 0.98
    };
  });
}

/* ---------------- 木地板 ---------------- */

export function woodSurface() {
  return cached('wood', () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = '#c8a878';
    ctx.fillRect(0, 0, size, size);
    const plankH = 42;
    for (let y = 0; y < size; y += plankH) {
      const shade = 0.9 + Math.random() * 0.2;
      ctx.fillStyle = `rgba(${Math.round(200 * shade)},${Math.round(168 * shade)},${Math.round(120 * shade)},1)`;
      ctx.fillRect(0, y, size, plankH - 2);
      ctx.fillStyle = 'rgba(92,66,42,0.5)';
      ctx.fillRect(0, y + plankH - 2, size, 2);
      // 木纹
      for (let i = 0; i < 26; i++) {
        ctx.strokeStyle = 'rgba(126,92,56,0.14)';
        ctx.lineWidth = 0.8;
        const yy = y + Math.random() * plankH;
        ctx.beginPath();
        ctx.moveTo(0, yy);
        ctx.bezierCurveTo(size * 0.3, yy + (Math.random() - 0.5) * 5, size * 0.6, yy + (Math.random() - 0.5) * 5, size, yy + (Math.random() - 0.5) * 3);
        ctx.stroke();
      }
      // 拼缝错位
      const seam = Math.random() * size;
      ctx.fillStyle = 'rgba(92,66,42,0.45)';
      ctx.fillRect(seam, y, 2, plankH - 2);
    }
    return {
      map: finish(canvas, 5, 4),
      normalMap: normalFromCanvas(canvas, 2.2, 5, 4),
      roughness: 0.55
    };
  });
}

/* ---------------- 墙纸 ---------------- */

export function wallpaperSurface(color = 0xf3f0e8) {
  return cached(`wallpaper-${color}`, () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 18) {
      ctx.fillStyle = x % 36 === 0 ? 'rgba(255,255,255,0.3)' : 'rgba(150,140,120,0.08)';
      ctx.fillRect(x, 0, 4, size);
    }
    speckle(ctx, size, 600, ['#ffffff', '#000000'], 0.03, 1.2);
    return {
      map: finish(canvas, 6, 1.4),
      normalMap: normalFromCanvas(canvas, 1.4, 6, 1.4),
      roughness: 0.9
    };
  });
}

/* ---------------- 石材（台基、门柱、路缘） ---------------- */

export function stoneSurface(color = 0xa8a294) {
  return cached(`stone-${color}`, () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, 3400, ['#c9c3b4', '#8b8578', '#b2ac9e', '#767062'], 0.35, 2);
    blobs(ctx, size, 10, 'rgba(80,76,68,ALPHA)', 0.18, 12, 50);
    return {
      map: finish(canvas, 2, 2),
      normalMap: normalFromCanvas(canvas, 1.6, 2, 2),
      roughness: 0.93
    };
  });
}

/* ---------------- 接触阴影 ---------------- */

let contactShadow = null;
export function contactShadowTexture() {
  if (contactShadow) return contactShadow;
  const size = 128;
  const [canvas, ctx] = canvasOf(size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(30,32,28,0.62)');
  gradient.addColorStop(0.5, 'rgba(30,32,28,0.3)');
  gradient.addColorStop(1, 'rgba(30,32,28,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  contactShadow = new THREE.CanvasTexture(canvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.userData.shared = true;
  return contactShadow;
}

/* ---------------- 屋内挂画 ---------------- */

let painting = null;
export function paintingTexture() {
  if (painting) return painting;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, 0, 200);
  sky.addColorStop(0, '#9cc4de');
  sky.addColorStop(0.6, '#e2edf1');
  sky.addColorStop(1, '#f2e4c8');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 320, 200);
  ctx.fillStyle = 'rgba(255,245,215,0.9)';
  ctx.beginPath();
  ctx.arc(238, 52, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7fa06f';
  ctx.beginPath();
  ctx.moveTo(0, 168);
  ctx.quadraticCurveTo(88, 96, 176, 160);
  ctx.quadraticCurveTo(250, 198, 320, 142);
  ctx.lineTo(320, 200);
  ctx.lineTo(0, 200);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5f8250';
  ctx.beginPath();
  ctx.moveTo(0, 186);
  ctx.quadraticCurveTo(110, 148, 210, 190);
  ctx.quadraticCurveTo(270, 212, 320, 182);
  ctx.lineTo(320, 200);
  ctx.lineTo(0, 200);
  ctx.closePath();
  ctx.fill();
  painting = new THREE.CanvasTexture(canvas);
  painting.colorSpace = THREE.SRGBColorSpace;
  painting.anisotropy = 8;
  painting.userData.shared = true;
  return painting;
}

/* ---------------- 招牌 ---------------- */

/* ---------------- 雨棚条纹布 ---------------- */

export function stripedFabricTexture(colorA, colorB, stripes = 6) {
  const key = `fabric-${colorA}-${colorB}-${stripes}`;
  return cached(key, () => {
    const width = 512;
    const height = 512;
    const [canvas, ctx] = canvasOf(width);
    const band = width / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = cssColor(i % 2 === 0 ? colorA : colorB);
      ctx.fillRect(Math.floor(i * band), 0, Math.ceil(band) + 1, height);
    }
    // 布面经纬与褶皱
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
      ctx.fillRect(Math.random() * width, Math.random() * height, 1.6, 1 + Math.random() * 3);
    }
    for (let y = 0; y < height; y += 9) {
      ctx.fillStyle = 'rgba(0,0,0,0.05)';
      ctx.fillRect(0, y, width, 1.6);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

export function shopInteriorTexture() {
  return cached('shopInterior', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 320;
    const ctx = canvas.getContext('2d');

    // 室内暖光墙面
    const wall = ctx.createLinearGradient(0, 0, 0, 320);
    wall.addColorStop(0, '#7a6248');
    wall.addColorStop(0.45, '#5e4b38');
    wall.addColorStop(1, '#33291f');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, 640, 320);

    // 顶灯
    for (let i = 0; i < 4; i++) {
      const x = 80 + i * 160;
      const glow = ctx.createRadialGradient(x, 22, 0, x, 22, 90);
      glow.addColorStop(0, 'rgba(255,226,180,0.55)');
      glow.addColorStop(1, 'rgba(255,226,180,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 90, 0, 180, 150);
    }

    const goods = ['#a5694f', '#b3a06a', '#6f8460', '#8d6f88', '#bdb2a0', '#7f8e98', '#c08a5e'];
    for (const shelfY of [96, 186, 276]) {
      // 货架板
      ctx.fillStyle = '#8a7256';
      ctx.fillRect(0, shelfY, 640, 7);
      ctx.fillStyle = 'rgba(30,22,16,0.55)';
      ctx.fillRect(0, shelfY - 4, 640, 5);
      // 商品
      for (let x = 14; x < 640; x += 30 + Math.random() * 16) {
        const w = 16 + Math.random() * 14;
        const h = 30 + Math.random() * 26;
        ctx.fillStyle = goods[Math.floor(Math.random() * goods.length)];
        ctx.fillRect(x, shelfY - h, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x + 2, shelfY - h + 3, w - 4, 5);
      }
    }
    // 玻璃后的整体雾感
    ctx.fillStyle = 'rgba(255,230,200,0.06)';
    ctx.fillRect(0, 0, 640, 320);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

export function signTexture(text, options = {}) {
  const {
    bg = '#2f3a3f', fg = '#f4ecdd', accent = '#c9a96a', sub = ''
  } = options;
  return cached(`sign-${text}-${bg}-${fg}`, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 640, 200);

    // 细边框
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 612, 172);

    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 字号跟着文案长度走：定死 122px 时长名字会被画布裁掉
    let fontSize = 122;
    const fontOf = (size) => `bold ${size}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.font = fontOf(fontSize);
    while (ctx.measureText(text).width > 572 && fontSize > 44) {
      fontSize -= 4;
      ctx.font = fontOf(fontSize);
    }
    ctx.fillText(text, 320, sub ? 92 : 102);
    if (sub) {
      ctx.font = '34px "Microsoft YaHei", sans-serif';
      ctx.globalAlpha = 0.75;
      ctx.fillText(sub, 320, 150);
      ctx.globalAlpha = 1;
    }

    // 招牌表面的轻微不均匀
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(Math.random() * 640, Math.random() * 200, Math.random() * 40, 1);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

/* ---------------- 树皮 ---------------- */

// 纵向深纹 + 横向皮孔，斜视时能看出圆柱上的凹凸
export function barkSurface() {
  return cached('bark', () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = '#6b5748';
    ctx.fillRect(0, 0, size, size);

    // 纵向大色块，打破纯色
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * size;
      const w = 4 + Math.random() * 22;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(46,36,29,0.16)' : 'rgba(140,120,98,0.14)';
      ctx.fillRect(x, Math.random() * size, w, 30 + Math.random() * 120);
    }
    // 竖向裂纹
    for (let i = 0; i < 150; i++) {
      let x = Math.random() * size;
      let y = Math.random() * size;
      ctx.strokeStyle = `rgba(34,26,20,${0.2 + Math.random() * 0.45})`;
      ctx.lineWidth = 0.7 + Math.random() * 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (Math.random() - 0.5) * 4;
        y += 10 + Math.random() * 22;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // 横向皮孔
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle = 'rgba(40,31,24,0.35)';
      ctx.fillRect(x, y, 3 + Math.random() * 12, 1);
    }
    speckle(ctx, size, 700, ['#8a7460', '#3b2e25', '#5b4a3c'], 0.22, 1.6);

    return {
      map: finish(canvas, 1, 2),
      normalMap: normalFromCanvas(canvas, 2.4, 1, 2),
      roughness: 0.96,
      metalness: 0
    };
  });
}

/* ---------------- 路面/人行道大尺度脏污 ---------------- */

// 叠在柏油和人行道上的半透明脏污层：油渍、补丁、裂纹。
// 远景里真正让人「不觉得是塑料」的是这种大尺度的不均匀。
export function streetMacroTexture() {
  return cached('streetMacro', () => {
    const size = 512;
    const [canvas, ctx] = canvasOf(size);
    ctx.clearRect(0, 0, size, size);

    for (let i = 0; i < 46; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 26 + Math.random() * 130;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() > 0.42;
      gradient.addColorStop(0, dark ? 'rgba(24,28,31,0.26)' : 'rgba(186,186,176,0.15)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // 沥青裂缝与修补痕迹
    for (let i = 0; i < 8; i++) {
      let x = Math.random() * size;
      let y = Math.random() * size;
      ctx.strokeStyle = `rgba(18,20,22,${0.18 + Math.random() * 0.22})`;
      ctx.lineWidth = 0.8 + Math.random() * 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 8; s++) {
        x += (Math.random() - 0.5) * 70;
        y += (Math.random() - 0.5) * 46;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    const texture = finish(canvas, 8, 1);
    return texture;
  });
}

/* ---------------- 室内窗光 ---------------- */

// 窗外阳光落在地板上的光斑（含窗棂投影），用加色混合叠在地面上
export function windowLightTexture() {
  return cached('windowLight', () => {
    const w = 512;
    const h = 512;
    const [canvas, ctx] = canvasOf(w, h);
    ctx.clearRect(0, 0, w, h);

    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, 'rgba(255,226,178,0.95)');
    gradient.addColorStop(0.55, 'rgba(255,214,160,0.72)');
    gradient.addColorStop(1, 'rgba(255,206,150,0.1)');
    ctx.fillStyle = gradient;
    ctx.fillRect(18, 18, w - 36, h - 36);

    // 窗棂：横竖各一道，留出暗缝
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fillRect(0, h / 2 - 7, w, 14);
    ctx.fillRect(w / 2 - 7, 0, 14, h);
    ctx.globalCompositeOperation = 'source-over';

    // 边缘柔化：把四周擦淡，避免出现硬边矩形
    const fade = ctx.createRadialGradient(w / 2, h / 2, w * 0.16, w / 2, h / 2, w * 0.7);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.55, 'rgba(0,0,0,0.45)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}

/* ---------------- 家具材质：布艺 / 地毯 / 屏幕 ---------------- */

// 布艺：细密织纹 + 轻微绒感，沙发和床用它才不像塑料
export function fabricSurface(color = 0x8b9aa8) {
  return cached(`fabric-${color}`, () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(0, 0, size, size);

    // 经纬织纹
    for (let i = 0; i < size; i += 3) {
      ctx.fillStyle = i % 6 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(0, i, size, 1);
      ctx.fillRect(i, 0, 1, size);
    }
    speckle(ctx, size, 900, ['#ffffff', '#000000'], 0.06, 1.1);
    // 大尺度深浅，避免整块纯色
    blobs(ctx, size, 14, 'rgba(255,255,255,ALPHA)', 0.05, 20, 70);
    blobs(ctx, size, 12, 'rgba(0,0,0,ALPHA)', 0.05, 20, 70);

    return {
      map: finish(canvas, 3, 3),
      normalMap: normalFromCanvas(canvas, 0.8, 3, 3),
      roughness: 0.95,
      metalness: 0
    };
  });
}

// 地毯：绒毛噪点 + 磨旧的深浅块
// 商用方砖：大块砖 + 细缝 + 轻微色差，商场 / 超市用这个当地面
export function tileSurface(color = 0xece9e2) {
  return cached(`tile-${color}`, () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(0, 0, size, size);

    const cells = 4;
    const cell = size / cells;
    // 每块砖轻微色差，避免一整片死平
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const shade = ((x * 3 + y * 7) % 5) / 5;
        ctx.fillStyle = `rgba(255,255,255,${0.04 + shade * 0.06})`;
        ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
      }
    }
    // 砖缝
    ctx.strokeStyle = 'rgba(120,116,108,0.26)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= cells; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(size, i * cell); ctx.stroke();
    }
    speckle(ctx, size, 420, ['#ffffff', '#000000'], 0.03, 1.1);

    return {
      map: finish(canvas, 1, 1),
      normalMap: normalFromCanvas(canvas, 0.6, 1, 1),
      roughness: 0.34,
      metalness: 0.05
    };
  });
}

export function carpetSurface(color = 0xb8a89a) {
  return cached(`carpet-${color}`, () => {
    const size = 256;
    const [canvas, ctx] = canvasOf(size);
    ctx.fillStyle = cssColor(color);
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, 2600, ['#ffffff', '#000000', cssColor(color)], 0.16, 2.2);
    blobs(ctx, size, 18, 'rgba(0,0,0,ALPHA)', 0.06, 24, 80);
    blobs(ctx, size, 22, 'rgba(255,255,255,ALPHA)', 0.06, 20, 70);

    return {
      map: finish(canvas, 1, 1),
      normalMap: normalFromCanvas(canvas, 1.6, 1, 1),
      roughness: 0.98,
      metalness: 0
    };
  });
}

// 屏幕：画一块真的「亮着的桌面」——代码窗口 + 侧栏 + 任务栏。
// 用作 map 的同时当 emissiveMap，屏幕才会自己发光，而不是靠环境照亮。
export function screenTexture(variant = 0) {
  return cached(`screen-${variant}`, () => {
    const w = 640;
    const h = 360;
    const [canvas, ctx] = canvasOf(w, h);

    const palettes = [
      { bg0: '#3c5470', bg1: '#18222e', accent: '#7fc4ee', bar: '#26333f' },
      { bg0: '#4a3450', bg1: '#1f1826', accent: '#d79ae0', bar: '#2b2231' },
      { bg0: '#2a4438', bg1: '#12201a', accent: '#79d3a8', bar: '#1e3028' }
    ];
    const p = palettes[variant % palettes.length];

    const bg = ctx.createRadialGradient(w * 0.35, h * 0.3, 40, w * 0.5, h * 0.5, w * 0.8);
    bg.addColorStop(0, p.bg0);
    bg.addColorStop(1, p.bg1);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 主窗口
    const wx = 54;
    const wy = 40;
    const ww = w - 108;
    const wh = h - 110;
    ctx.fillStyle = 'rgba(18,26,36,0.86)';
    ctx.fillRect(wx, wy, ww, wh);
    ctx.fillStyle = p.bar;
    ctx.fillRect(wx, wy, ww, 26);
    // 红黄绿三个按钮
    ['#e06c5f', '#e0b25f', '#63b36a'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(wx + 16 + i * 16, wy + 13, 4.4, 0, Math.PI * 2);
      ctx.fill();
    });
    // 标签页
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(wx + 78, wy + 6, 96, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(wx + 182, wy + 6, 74, 16);

    // 行号栏
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(wx, wy + 26, 40, wh - 26);

    // 代码行：不同缩进与颜色的短条
    const colors = [p.accent, '#e0c07a', '#8fbf7f', '#c98f9f', '#9aa8b8'];
    for (let i = 0; i < 15; i++) {
      const y = wy + 46 + i * 17;
      if (y > wy + wh - 18) break;
      const indent = (i % 4) * 14 + 46;
      let x = wx + indent;
      const segments = 2 + ((i * 7) % 3);
      for (let s = 0; s < segments; s++) {
        const bw = 16 + ((i * 31 + s * 53) % 62);
        ctx.fillStyle = colors[(i + s) % colors.length];
        ctx.globalAlpha = 0.86 + ((i + s) % 3) * 0.08;
        ctx.fillRect(x, y, bw, 7);
        x += bw + 8;
        if (x > wx + ww - 30) break;
      }
      ctx.globalAlpha = 1;
    }
    // 光标
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(wx + 96, wy + 46 + 8 * 17, 2, 10);

    // 右侧小面板（图表）
    const px = wx + ww + 12;
    const pw = w - px - 40;
    if (pw > 40) {
      ctx.fillStyle = 'rgba(20,28,38,0.8)';
      ctx.fillRect(px, wy, pw, wh);
      for (let i = 0; i < 8; i++) {
        const bh = 10 + ((i * 37) % 44);
        ctx.fillStyle = i % 3 === 0 ? p.accent : 'rgba(255,255,255,0.24)';
        ctx.fillRect(px + 10 + i * ((pw - 20) / 8), wy + wh - 14 - bh, (pw - 20) / 8 - 5, bh);
      }
    }

    // 任务栏
    ctx.fillStyle = 'rgba(8,11,15,0.9)';
    ctx.fillRect(0, h - 26, w, 26);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i === 0 ? p.accent : 'rgba(255,255,255,0.22)';
      ctx.fillRect(12 + i * 22, h - 20, 12, 12);
    }

    // 屏幕反光：左上淡淡一道斜光
    const glare = ctx.createLinearGradient(0, 0, w, h);
    glare.addColorStop(0, 'rgba(255,255,255,0.10)');
    glare.addColorStop(0.4, 'rgba(255,255,255,0.02)');
    glare.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glare;
    ctx.fillRect(0, 0, w, h);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

// 影院巨幕的默认画面：一张“电影开场”式的宽幅图（黄昏山脊 + 片名 + 胶片颗粒）。
// 之后给这块屏 bindScreen('cinema', 视频/图片) 就会整块换掉。
export function cinemaScreenTexture() {
  return cached('cinema-screen', () => {
    const w = 1280;
    const h = 720;
    const [canvas, ctx] = canvasOf(w, h);

    // 天空：暖橙到深紫
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#2a1d3c');
    sky.addColorStop(0.38, '#6b3a5a');
    sky.addColorStop(0.62, '#c9724f');
    sky.addColorStop(0.78, '#e8b072');
    sky.addColorStop(1, '#3a2b33');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 太阳
    const sun = ctx.createRadialGradient(w * 0.66, h * 0.63, 8, w * 0.66, h * 0.63, 190);
    sun.addColorStop(0, 'rgba(255,238,200,0.95)');
    sun.addColorStop(0.35, 'rgba(255,190,120,0.5)');
    sun.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    ctx.arc(w * 0.66, h * 0.63, 62, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe9bd';
    ctx.fill();

    // 三层山脊剪影
    const ridge = (baseY, amp, color, phase) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) {
        const y = baseY + Math.sin(x * 0.004 + phase) * amp + Math.sin(x * 0.011 + phase * 2) * amp * 0.4;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    ridge(h * 0.78, 34, '#4a3244', 0.6);
    ridge(h * 0.86, 26, '#2c2030', 2.1);
    ridge(h * 0.93, 16, '#171319', 4.2);

    // 水面反光
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 26; i++) {
      const y = h * 0.8 + i * 5;
      ctx.fillStyle = i % 3 ? 'rgba(255,200,140,0.5)' : 'rgba(255,240,214,0.7)';
      ctx.fillRect(w * 0.6 - (i % 5) * 22 + (i % 3) * 14, y, 60 + (i % 7) * 26, 1.6);
    }
    ctx.globalAlpha = 1;

    // 片名
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,246,228,0.96)';
    ctx.font = '600 92px "Songti SC", "SimSun", serif';
    ctx.fillText('星 光 影 院', w / 2, h * 0.29);
    ctx.font = '400 30px "Helvetica Neue", Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,232,200,0.7)';
    ctx.fillText('S T A R L I G H T   C I N E M A', w / 2, h * 0.355);
    ctx.strokeStyle = 'rgba(255,220,170,0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 200, h * 0.39);
    ctx.lineTo(w / 2 + 200, h * 0.39);
    ctx.stroke();

    // 上下黑边（宽银幕感）
    ctx.fillStyle = '#07070a';
    ctx.fillRect(0, 0, w, h * 0.055);
    ctx.fillRect(0, h * 0.945, w, h * 0.055);

    // 胶片颗粒
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

// 镜面：真实反射（envMap）在室内会黑成一块，所以画一张“映着房间”的贴图更稳
export function mirrorTexture() {
  return cached('mirror-surface', () => {
    const [canvas, ctx] = canvasOf(256, 384);
    const g = ctx.createLinearGradient(0, 0, 60, 384);
    g.addColorStop(0, '#e8f1f4');
    g.addColorStop(0.45, '#cdd9da');
    g.addColorStop(1, '#b9c4c2');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 384);
    // 映出来的暖色墙面
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#d9c3a4';
    ctx.fillRect(150, 40, 106, 300);
    ctx.globalAlpha = 1;
    // 斜向高光
    const streak = ctx.createLinearGradient(0, 0, 256, 384);
    streak.addColorStop(0.18, 'rgba(255,255,255,0)');
    streak.addColorStop(0.3, 'rgba(255,255,255,0.55)');
    streak.addColorStop(0.42, 'rgba(255,255,255,0.05)');
    streak.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = streak;
    ctx.fillRect(0, 0, 256, 384);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}

// 竖版电影海报（影院外墙灯箱 / 侧墙海报架用），三种配色
export function moviePosterTexture(variant = 0) {
  return cached(`movie-poster-${variant}`, () => {
    const w = 480;
    const h = 700;
    const [canvas, ctx] = canvasOf(w, h);
    const presets = [
      { a: '#141c30', b: '#7a3a4e', glow: '#ffb27a', title: '夜行列车', sub: 'N I G H T   T R A I N' },
      { a: '#241f16', b: '#b06a30', glow: '#ffe2a8', title: '夏日回声', sub: 'S U M M E R   E C H O' },
      { a: '#161c26', b: '#3f6f92', glow: '#bfe4ff', title: '星河之下', sub: 'U N D E R   T H E   S T A R S' }
    ];
    const p = presets[variant % presets.length];
    const bg = ctx.createLinearGradient(0, 0, w * 0.4, h);
    bg.addColorStop(0, p.a);
    bg.addColorStop(1, p.b);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 逆光光斑
    const glow = ctx.createRadialGradient(w * 0.62, h * 0.44, 6, w * 0.62, h * 0.44, 210);
    glow.addColorStop(0, 'rgba(255,240,210,0.85)');
    glow.addColorStop(0.4, 'rgba(255,190,130,0.28)');
    glow.addColorStop(1, 'rgba(255,180,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // 远景山脊
    const ridge = (baseY, amp, color, phase) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 6) {
        const y = baseY + Math.sin(x * 0.012 + phase) * amp + Math.sin(x * 0.03 + phase * 2) * amp * 0.35;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    ridge(h * 0.62, 26, 'rgba(20,16,22,0.85)', 0.8);
    ridge(h * 0.74, 18, 'rgba(12,10,16,0.95)', 2.4);

    // 人物剪影
    ctx.fillStyle = 'rgba(10,8,12,0.94)';
    ctx.beginPath();
    ctx.arc(w * 0.42, h * 0.585, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w * 0.42 - 30, h * 0.74);
    ctx.quadraticCurveTo(w * 0.42 - 22, h * 0.62, w * 0.42, h * 0.61);
    ctx.quadraticCurveTo(w * 0.42 + 22, h * 0.62, w * 0.42 + 30, h * 0.74);
    ctx.closePath();
    ctx.fill();

    // 片名
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,247,232,0.97)';
    ctx.font = '600 58px "Songti SC", "SimSun", serif';
    ctx.fillText(p.title, w / 2, h * 0.2);
    ctx.fillStyle = 'rgba(255,236,206,0.65)';
    ctx.font = '400 15px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText(p.sub, w / 2, h * 0.245);
    // 副标题分隔线
    ctx.strokeStyle = 'rgba(255,225,180,0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(w * 0.3, h * 0.27);
    ctx.lineTo(w * 0.7, h * 0.27);
    ctx.stroke();

    // 底部演职员条
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, h * 0.84, w, h * 0.16);
    ctx.fillStyle = 'rgba(255,236,208,0.6)';
    ctx.font = '400 13px "Helvetica Neue", Arial, sans-serif';
    for (let i = 0; i < 3; i++) {
      ctx.fillText('STARRING  ·  ' + (i === 0 ? 'A. LIN' : i === 1 ? 'R. TAN' : 'M. YUU'), w / 2, h * 0.885 + i * 20);
    }

    // 颗粒
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4);
    }

    // 金色内框
    ctx.strokeStyle = 'rgba(224,178,95,0.85)';
    ctx.lineWidth = 6;
    ctx.strokeRect(9, 9, w - 18, h - 18);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

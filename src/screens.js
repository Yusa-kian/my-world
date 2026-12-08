import * as THREE from 'three';
import { screenTexture, cinemaScreenTexture } from './textures.js';

// 屏幕注册表：所有显示器 / 电视 / 影院巨幕建成后都登记在这里，
// 后期要往屏幕上放东西（图片、canvas、视频流、摄像头）都走 bindScreen()。
// 场景切换时会 resetScreens()，所以 id 只在当前场景内有效。

const registry = new Map();
let seq = 0;

export function resetScreens() {
  for (const entry of registry.values()) {
    entry.material.dispose();
    if (entry.video) {
      entry.video.pause();
      entry.video.removeAttribute('src');
      entry.video.load?.();
    }
    if (entry.ownedTexture) entry.ownedTexture.dispose?.();
  }
  registry.clear();
  seq = 0;
}

/* ---------------- 建屏 ---------------- */

// w / h 是屏幕面的实际尺寸（米），aspect 会写进注册表，方便外部按比例准备素材
export function createScreenMesh({
  w, h, variant = 0, name = '屏幕', glow = 2.4, kind = null, content = null
} = {}) {
  const id = `screen-${++seq}`;
  // 影院巨幕建造时只写了 content:'cinema'，没写 kind；让 kind 跟着内容走，
  // 否则注册表里它是 monitor，playOnCinema() 的 resolve('cinema') 永远找不到它。
  if (kind === null) kind = content === 'cinema' ? 'cinema' : 'monitor';
  const base = content === 'cinema' ? cinemaScreenTexture() : screenTexture(variant);
  const material = new THREE.MeshStandardMaterial({
    map: base,
    emissive: 0xffffff,
    emissiveMap: base,
    emissiveIntensity: glow,
    roughness: 0.2,
    metalness: 0.04,
    toneMapped: true
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  mesh.renderOrder = 1;
  const entry = { id, name, kind, mesh, material, texture: base, aspect: w / h, w, h, video: null, ownedTexture: null };
  registry.set(id, entry);
  mesh.userData.screenId = id;
  return mesh;
}

/* ---------------- 查找 ---------------- */

function resolve(source) {
  if (!source) return [...registry.values()][0] || null;
  if (registry.has(source)) return registry.get(source);
  const needle = String(source).toLowerCase();
  for (const entry of registry.values()) {
    if (entry.id.toLowerCase() === needle) return entry;
    if (entry.name.toLowerCase() === needle) return entry;
  }
  for (const entry of registry.values()) {
    if (entry.name.toLowerCase().includes(needle) || entry.kind === needle) return entry;
  }
  return null;
}

export function listScreens() {
  return [...registry.values()].map((entry) => ({
    id: entry.id, name: entry.name, kind: entry.kind,
    width: entry.w, height: entry.h, aspect: Number(entry.aspect.toFixed(3)),
    playing: Boolean(entry.video && !entry.video.paused)
  }));
}

export function getScreen(source) {
  return resolve(source);
}

/* ---------------- 接画面 ---------------- */

function apply(entry, texture, { glow } = {}) {
  if (entry.video) {
    entry.video.pause();
    entry.video.removeAttribute('src');
    entry.video = null;
  }
  if (entry.ownedTexture && entry.ownedTexture !== texture) entry.ownedTexture.dispose?.();
  entry.ownedTexture = null;
  entry.texture = texture;
  entry.material.map = texture;
  entry.material.emissiveMap = texture;
  if (typeof glow === 'number') entry.material.emissiveIntensity = glow;
  entry.material.needsUpdate = true;
}

const VIDEO_EXT = /\.(mp4|webm|ogv|mov|m4v)(\?|#|$)/i;

// 一个万能接口：传 Texture / Canvas / Video / 图片或视频 URL 都行
export function bindScreen(source, media, options = {}) {
  const entry = resolve(source);
  if (!entry) {
    console.warn('[screens] 找不到屏幕：', source, listScreens());
    return null;
  }
  if (!media) return entry;

  if (media instanceof THREE.Texture) {
    apply(entry, media, options);
    return entry;
  }

  if (typeof HTMLVideoElement !== 'undefined' && media instanceof HTMLVideoElement) {
    // 先走 apply() 把旧视频停掉、旧贴图释放，再挂新的；
    // 直接覆盖会让上一路视频还在后台解码、旧 VideoTexture 泄漏。
    const texture = new THREE.VideoTexture(media);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    apply(entry, texture, options);
    entry.ownedTexture = texture;
    entry.video = media;
    media.play?.().catch(() => {});
    return entry;
  }

  if (typeof HTMLCanvasElement !== 'undefined' && media instanceof HTMLCanvasElement) {
    const texture = new THREE.CanvasTexture(media);
    texture.colorSpace = THREE.SRGBColorSpace;
    apply(entry, texture, options);
    entry.ownedTexture = texture;
    return entry;
  }

  if (typeof media === 'string') {
    if (VIDEO_EXT.test(media)) {
      const video = document.createElement('video');
      video.src = media;
      video.crossOrigin = 'anonymous';
      video.loop = options.loop !== false;
      video.muted = options.muted !== false;
      video.playsInline = true;
      video.autoplay = true;
      return bindScreen(source, video, options);
    }
    new THREE.TextureLoader().load(media, (texture) => {
      // 加载期间可能已经切了场景：resetScreens() 把 entry 从注册表移除并释放了材质。
      // 此时这张纹理没人会回收，直接丢弃，别写回悬空的 entry。
      if (registry.get(entry.id) !== entry) { texture.dispose(); return; }
      texture.colorSpace = THREE.SRGBColorSpace;
      apply(entry, texture, options);
      entry.ownedTexture = texture;
    });
    return entry;
  }

  console.warn('[screens] 不支持的画面类型：', media);
  return entry;
}

// 影院专用：给最大的一块屏接视频（https 地址或本地 blob 都行）
export function playOnCinema(url, options = {}) {
  const entry = resolve('cinema-screen') || resolve('cinema') || resolve('影院巨幕') || resolve('巨幕');
  if (!entry) return null;
  return bindScreen(entry.id, url, { glow: 1.5, ...options });
}

// 打开系统文件选择框，把本地视频直接投到影院大屏
export function pickLocalVideo(source = 'cinema') {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        input.remove();
        done(null);
        return;
      }
      const url = URL.createObjectURL(file);
      const entry = bindScreen(source, url, { glow: 1.5, loop: true, muted: false });
      input.remove();
      done(entry ? { name: file.name, id: entry.id } : null);
    });
    input.click();
  });
}

// 恢复出厂画面（重新接回程序化贴图）
export function resetScreen(source) {
  const entry = resolve(source);
  if (!entry) return null;
  const base = entry.kind === 'cinema' ? cinemaScreenTexture() : screenTexture(0);
  apply(entry, base, { glow: entry.kind === 'cinema' ? 1.8 : 2.4 });
  return entry;
}

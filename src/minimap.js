// 小地图：跟着迷雾一起变，没走到的地方是黑的
// 直接用迷雾网格画，所以小地图和地面雾永远是同一份数据

import { getDoorPosition as doorPoint } from './layout.js';

const FOG_FILL = 'rgba(9,12,18,0.88)';

// 街道走向（和 scenes.js 里的 LANE 保持一致）：主街横着 z=0，支路竖着 x=-14
const LANE = { x: -14, half: 3.5, walk: 2.4, from: 3.7, to: 46 };
const MAIN_HALF = 6.35;   // 主街含人行道的半宽

export function createMinimap(canvas, { layout, field }) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const spanX = field.cols * field.cell;
  const spanZ = field.rows * field.cell;
  const scale = Math.min(w / spanX, h / spanZ);
  const offX = (w - spanX * scale) / 2;
  const offZ = (h - spanZ * scale) / 2;
  const toPx = (x) => offX + (x - field.minX) * scale;
  const toPz = (z) => offZ + (z - field.minZ) * scale;

  const buildingColor = {
    house: '#c98a6b',
    shop: '#5fae92',
    mall: '#6f92c9',
    cinema: '#c9606f',
    gate: '#7fbf63'
  };

  function discoveredAt(b) {
    const idx = field.index(b.x, b.z);
    if (idx < 0) return false;
    return field.data[idx] > 0.3;
  }

  function update(player, facing = 0, sceneName = 'street') {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 10);
    ctx.clip();

    // 底：夜色地面
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#182231');
    bg.addColorStop(1, '#0f151e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 路网：主街横着一条，支路从 x=-14 竖着岔出去，形成一个 T
    const road = 'rgba(132,148,170,0.20)';
    const lane = 'rgba(226,200,138,0.5)';
    ctx.fillStyle = road;
    ctx.fillRect(0, toPz(-MAIN_HALF), w, MAIN_HALF * 2 * scale);
    ctx.fillRect(toPx(LANE.x - LANE.half), toPz(-MAIN_HALF), LANE.half * 2 * scale, (LANE.to + MAIN_HALF) * scale);

    // 中心虚线
    ctx.fillStyle = lane;
    for (let x = -68; x < 68; x += 6) {
      if (x > LANE.x - LANE.half && x < LANE.x + LANE.half) continue;
      ctx.fillRect(toPx(x), toPz(0) - 1, 3.2 * scale, 2);
    }
    for (let z = LANE.from + 2; z < LANE.to; z += 6) {
      ctx.fillRect(toPx(LANE.x) - 1, toPz(z), 2, 3.2 * scale);
    }
    // 支路尽头的小回转场
    ctx.beginPath();
    ctx.fillStyle = road;
    ctx.arc(toPx(LANE.x), toPz(LANE.to - 2.4), 6.2 * scale, 0, Math.PI * 2);
    ctx.fill();

    // 建筑：只有走到过的才显示
    for (const b of layout.street.buildings || []) {
      if (!discoveredAt(b)) continue;
      // 转了 90° 的房子长宽互换，不然地图上是一条横着的方块
      const quarter = Math.abs(Math.sin(b.rot || 0)) > 0.7;
      const bw = quarter ? b.d : b.w;
      const bd = quarter ? b.w : b.d;
      const px = toPx(b.x - bw / 2);
      const pz = toPz(b.z - bd / 2);
      const pw = bw * scale;
      const ph = bd * scale;
      ctx.fillStyle = buildingColor[b.type] || '#8fa4bd';
      ctx.globalAlpha = 0.85;
      ctx.fillRect(px, pz, pw, ph);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, pz + 0.5, pw - 1, ph - 1);
      // 门的位置点一下
      const door = doorPoint(b);
      ctx.fillStyle = 'rgba(255,236,196,0.9)';
      ctx.beginPath();
      ctx.arc(toPx(door.x), toPz(door.z), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // 迷雾：没探索的地方压黑
    ctx.fillStyle = FOG_FILL;
    const cw = field.cell * scale;
    for (let j = 0; j < field.rows; j++) {
      for (let i = 0; i < field.cols; i++) {
        const v = field.data[j * field.cols + i];
        if (v > 0.86) continue;
        ctx.globalAlpha = Math.min(1, (1 - v) * 0.92);
        ctx.fillRect(toPx(field.minX + i * field.cell), toPz(field.minZ + j * field.cell), cw + 0.6, cw + 0.6);
      }
    }
    ctx.globalAlpha = 1;

    // 人物：一个带朝向的小三角
    if (sceneName === 'street') {
      const px = toPx(player.x);
      const pz = toPz(player.z);
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(-facing);
      ctx.fillStyle = '#ffd479';
      ctx.beginPath();
      ctx.moveTo(0, -5.4);
      ctx.lineTo(3.8, 4.2);
      ctx.lineTo(0, 2.1);
      ctx.lineTo(-3.8, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,16,10,0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      // 视野圈
      ctx.strokeStyle = 'rgba(255,212,121,0.18)';
      ctx.beginPath();
      ctx.arc(px, pz, 7 * scale, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(200,214,235,0.55)';
      ctx.font = '11px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('室内', w / 2, h - 10);
    }

    ctx.restore();
    // 描边
    ctx.strokeStyle = 'rgba(160,190,230,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(0.5, 0.5, w - 1, h - 1, 10);
    ctx.stroke();
  }

  return { update, scale, toPx, toPz };
}

// 门的位置统一由 layout.js 算：那边会按 building.rot 把门脸转到世界坐标。
// 以前这里自己复制了一份公式，支路上转了 90° 的三栋楼门点就落在墙里，
// 寻路、发现提示、小地图全跟着一起错。
export { doorPoint };

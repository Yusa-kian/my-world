// 影院片源：整部片子是画出来的，没有一帧来自别人的素材。
// 所以不存在版权问题，也不用联网——大屏接的就是这块 canvas。

const TOTAL = 34;

function ease(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
}

const STARS = Array.from({ length: 90 }, (_, index) => ({
  x: (index * 97.3) % 960,
  y: ((index * 53.7) % 300) + 10,
  r: 0.6 + ((index * 7) % 10) / 10,
  phase: (index % 17) * 0.37
}));

const FIREFLIES = Array.from({ length: 26 }, (_, index) => ({
  x: (index * 131) % 900 + 30,
  y: 300 + ((index * 71) % 180),
  phase: (index % 11) * 0.6
}));

const LINES = [
  { from: 9, to: 13, text: '天黑了，镇上只剩几盏灯。' },
  { from: 13.5, to: 17.5, text: '她说过，走到坡顶就能看见整条街。' },
  { from: 18, to: 22, text: '于是我每天多走一段路。' },
  { from: 22.5, to: 26, text: '灯亮着的时候，就还有人等我。' }
];

export function createFilm({ title = '今晚放映 · 狐狸与灯' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  let time = 0;

  function sky() {
    const g = ctx.createLinearGradient(0, 0, 0, 420);
    g.addColorStop(0, '#0b1020');
    g.addColorStop(0.55, '#1b2440');
    g.addColorStop(1, '#3a3550');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 960, 540);
  }

  function stars(t) {
    for (const star of STARS) {
      const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(t * 0.9 + star.phase));
      ctx.beginPath();
      ctx.fillStyle = `rgba(230,240,255,${twinkle * 0.9})`;
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function moon(t) {
    const x = 760;
    const y = 92 + Math.sin(t * 0.25) * 4;
    const glow = ctx.createRadialGradient(x, y, 6, x, y, 78);
    glow.addColorStop(0, 'rgba(255,244,214,0.5)');
    glow.addColorStop(1, 'rgba(255,244,214,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 78, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = '#fdf3d4';
    ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.fill();
  }

  function hills() {
    ctx.beginPath();
    ctx.fillStyle = '#151a2c';
    ctx.moveTo(0, 410);
    ctx.quadraticCurveTo(240, 330, 480, 405);
    ctx.quadraticCurveTo(720, 470, 960, 372);
    ctx.lineTo(960, 540);
    ctx.lineTo(0, 540);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.fillStyle = '#0d1120';
    ctx.moveTo(0, 470);
    ctx.quadraticCurveTo(300, 402, 620, 468);
    ctx.quadraticCurveTo(800, 502, 960, 458);
    ctx.lineTo(960, 540);
    ctx.lineTo(0, 540);
    ctx.closePath();
    ctx.fill();
  }

  // 坡顶上一间亮着窗的小屋，整部片子的"目的地"
  function house(t) {
    const x = 690;
    const y = 356;
    const flicker = 0.72 + Math.sin(t * 3.1) * 0.08 + Math.sin(t * 7.7) * 0.04;
    ctx.fillStyle = '#1b1622';
    ctx.fillRect(x, y, 78, 56);
    ctx.beginPath();
    ctx.moveTo(x - 8, y);
    ctx.lineTo(x + 39, y - 30);
    ctx.lineTo(x + 86, y);
    ctx.closePath();
    ctx.fill();

    const glow = ctx.createRadialGradient(x + 39, y + 26, 2, x + 39, y + 26, 64);
    glow.addColorStop(0, `rgba(255,196,120,${0.42 * flicker})`);
    glow.addColorStop(1, 'rgba(255,196,120,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x + 39, y + 26, 64, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(255,206,138,${flicker})`;
    ctx.fillRect(x + 24, y + 18, 14, 16);
    ctx.fillRect(x + 48, y + 18, 14, 16);
  }

  // 提灯走路的剪影：从左边一路走到坡顶
  function walker(t) {
    const progress = ease((t - 8) / 15);
    if (progress <= 0 || progress >= 1) return;
    const x = -40 + progress * 640;
    const y = 470 - progress * 74 + Math.sin(t * 6.4) * 2.2;
    const step = Math.sin(t * 6.4);

    ctx.strokeStyle = '#05070d';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y - 30);
    ctx.lineTo(x, y - 14);
    ctx.moveTo(x, y - 14);
    ctx.lineTo(x - 5 + step * 2, y);
    ctx.moveTo(x, y - 14);
    ctx.lineTo(x + 5 - step * 2, y);
    ctx.moveTo(x, y - 28);
    ctx.lineTo(x + 6, y - 20);
    ctx.stroke();

    ctx.beginPath();
    ctx.fillStyle = '#05070d';
    ctx.arc(x + 1, y - 35, 5.2, 0, Math.PI * 2);
    ctx.fill();
    // 耳朵
    ctx.beginPath();
    ctx.moveTo(x - 3.4, y - 39);
    ctx.lineTo(x - 5.6, y - 46);
    ctx.lineTo(x - 0.6, y - 41);
    ctx.closePath();
    ctx.moveTo(x + 3.4, y - 39);
    ctx.lineTo(x + 5.6, y - 46);
    ctx.lineTo(x + 0.6, y - 41);
    ctx.closePath();
    ctx.fill();

    // 灯：一个小小的暖色光球 + 呼吸
    const lanternX = x + 8;
    const lanternY = y - 18 + Math.sin(t * 5.1) * 1.2;
    const halo = ctx.createRadialGradient(lanternX, lanternY, 1, lanternX, lanternY, 42);
    halo.addColorStop(0, 'rgba(255,214,150,0.62)');
    halo.addColorStop(1, 'rgba(255,214,150,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(lanternX, lanternY, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe3ae';
    ctx.beginPath();
    ctx.arc(lanternX, lanternY, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // 地上的光斑跟着走
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,206,140,0.12)';
    ctx.ellipse(x + 12, y + 4, 34, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function fireflies(t) {
    for (const fly of FIREFLIES) {
      const x = fly.x + Math.sin(t * 0.7 + fly.phase) * 16;
      const y = fly.y + Math.cos(t * 0.9 + fly.phase * 1.4) * 11;
      const alpha = 0.32 + 0.42 * Math.abs(Math.sin(t * 1.7 + fly.phase));
      ctx.beginPath();
      ctx.fillStyle = `rgba(226,236,160,${alpha})`;
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function subtitle(t) {
    const line = LINES.find((item) => t >= item.from && t < item.to);
    if (!line) return;
    const fade = Math.min(1, (t - line.from) / 0.8, (line.to - t) / 0.8);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '26px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = `rgba(0,0,0,${0.5 * fade})`;
    const width = ctx.measureText(line.text).width;
    ctx.fillRect(480 - width / 2 - 16, 462, width + 32, 44);
    ctx.fillStyle = `rgba(248,242,230,${fade})`;
    ctx.fillText(line.text, 480, 485);
  }

  function letterbox() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 960, 42);
    ctx.fillRect(0, 498, 960, 42);
  }

  function opening(t) {
    const fade = Math.min(1, t / 1.4, (7.5 - t) / 1.6);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '15px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = `rgba(200,190,170,${0.75 * fade})`;
    ctx.fillText('星光影业 出品', 480, 206 + (1 - ease(t / 2)) * 10);
    ctx.font = '34px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = `rgba(250,246,238,${fade})`;
    ctx.fillText(title, 480, 262);
    ctx.font = '14px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = `rgba(180,172,158,${0.7 * fade})`;
    ctx.fillText('一部关于走夜路的短片 · 片长 34 秒', 480, 306);
  }

  const CREDITS = [
    ['导演', '狐狸'],
    ['灯光', '路灯与月亮'],
    ['取景', '星光影院'],
    ['观众', '正在看的你'],
    ['本片无任何第三方素材', '']
  ];

  function credits(t) {
    const local = t - 27;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    CREDITS.forEach((row, index) => {
      const appear = Math.max(0, Math.min(1, (local - index * 0.42) / 0.7));
      if (appear <= 0) return;
      const y = 210 + index * 46;
      ctx.globalAlpha = appear;
      ctx.font = '14px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#9a9384';
      ctx.fillText(row[0], 480, y);
      if (row[1]) {
        ctx.font = '20px "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#f4ecdc';
        ctx.fillText(row[1], 480, y + 24);
      }
      ctx.globalAlpha = 1;
    });
    const out = Math.min(1, Math.max(0, (34 - t) / 1.2));
    ctx.globalAlpha = out;
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // credits() 收尾把 alpha 渐隐到 0；短片循环回片头时必须归位，
    // 否则第二遍起整片都是透明的（只剩黑边和片尾字）。
    ctx.globalAlpha = 1;
    if (time < 7.5) {
      ctx.fillStyle = '#07090f';
      ctx.fillRect(0, 0, 960, 540);
      opening(time);
    } else if (time < 27) {
      sky();
      stars(time);
      moon(time);
      hills();
      house(time);
      fireflies(time);
      walker(time);
      // 远景压一层雾，让坡看起来更远
      const haze = ctx.createLinearGradient(0, 330, 0, 470);
      haze.addColorStop(0, 'rgba(58,53,80,0)');
      haze.addColorStop(1, 'rgba(58,53,80,0.35)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, 330, 960, 140);
      subtitle(time);
    } else {
      ctx.fillStyle = '#07090f';
      ctx.fillRect(0, 0, 960, 540);
      credits(time);
    }
    letterbox();
  }

  draw();

  return {
    canvas,
    title,
    get time() { return time; },
    update(dt) {
      time = (time + dt) % TOTAL;
      draw();
      return time;
    },
    seek(seconds) {
      time = seconds % TOTAL;
      draw();
    }
  };
}

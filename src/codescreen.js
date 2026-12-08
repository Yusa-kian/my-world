// 代码屏：把"在写代码"画成一块真正的编辑器画面。
// 屏幕上出现的每一行，都对应仓库里即将成型的那件家具——
// 不是循环播放的假动画，而是把这一单的设计参数逐字敲出来。

const KEYWORDS = new Set([
  'import', 'from', 'export', 'const', 'let', 'return', 'for', 'of', 'if',
  'else', 'new', 'true', 'false', 'null', 'function', 'await', 'async'
]);

const C = {
  bg: '#1a1e24',
  bar: '#14181d',
  gutter: '#5a6570',
  plain: '#c8d1da',
  keyword: '#c678dd',
  string: '#98c379',
  number: '#d19a66',
  comment: '#5c6773',
  func: '#61afef',
  type: '#e5c07b',
  accent: '#e8c17a'
};

function tokenize(line) {
  const out = [];
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    if (rest.startsWith('//')) {
      out.push({ text: rest, color: C.comment });
      break;
    }
    const str = /^(['"`])(?:\\.|(?!\1).)*\1/.exec(rest);
    if (str) {
      out.push({ text: str[0], color: C.string });
      i += str[0].length;
      continue;
    }
    const num = /^\d+(?:\.\d+)?/.exec(rest);
    if (num) {
      out.push({ text: num[0], color: C.number });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(rest);
    if (word) {
      const w = word[0];
      let color = C.plain;
      if (KEYWORDS.has(w)) color = C.keyword;
      else if (/^[A-Z]/.test(w)) color = C.type;
      else if (line[i + w.length] === '(') color = C.func;
      out.push({ text: w, color });
      i += w.length;
      continue;
    }
    out.push({ text: line[i], color: '#8b98a5' });
    i += 1;
  }
  return out;
}

export function createCodeScreen({ width = 960, height = 440 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const titleH = 34;
  const gutterW = 52;
  const lineH = 24;
  const padX = gutterW + 14;
  const font = '16px "Cascadia Code", "JetBrains Mono", Consolas, monospace';

  let lastSignature = '';

  function drawHeader(session, stats) {
    ctx.fillStyle = C.bar;
    ctx.fillRect(0, 0, width, titleH);
    const dots = ['#e06c75', '#e5c07b', '#98c379'];
    dots.forEach((color, index) => {
      ctx.beginPath();
      ctx.fillStyle = color;
      ctx.arc(18 + index * 16, titleH / 2, 4.2, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#8b98a5';
    ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(session.file, 76, titleH / 2 + 0.5);

    // 文件名右边：累计战绩，给重复接单一个会往上涨的数字目标
    if (stats && stats.count > 0) {
      const fileW = ctx.measureText(session.file).width;
      ctx.fillStyle = '#9aa7b3';
      ctx.fillText(`第 ${stats.count + 1} 单 · 累计净赚 ${stats.totalNet}`, 76 + fileW + 18, titleH / 2 + 0.5);
    }

    // 右侧：这一单的进度，像编译条一样慢慢爬
    const pct = Math.round((session.progress || 0) * 100);
    const barW = 150;
    const barX = width - barW - 18;
    const barY = titleH / 2 - 3;
    ctx.fillStyle = '#262c33';
    ctx.fillRect(barX, barY, barW, 6);
    ctx.fillStyle = C.accent;
    ctx.fillRect(barX, barY, barW * (session.progress || 0), 6);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7f8b96';
    ctx.fillText(`${pct}%`, barX - 12, titleH / 2 + 0.5);
  }

  function draw(session, stats = null) {
    if (!session) {
      // 空态不是一种"画面进度"：清掉签名，下次同参数的真实 session 才会重绘，
      // 否则会停在"等你坐下"这张空图上。
      lastSignature = '';
      ctx.fillStyle = C.bg;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#7f8b96';
      ctx.font = '15px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('等你坐下，我才开始写', width / 2, height / 2);
      return;
    }
    const tally = stats ? `${stats.count}/${stats.totalNet}` : '';
    const signature = `${session.file}|${session.typed}|${Math.round((session.progress || 0) * 200)}|${tally}`;
    if (signature === lastSignature) return;
    lastSignature = signature;

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, width, height);
    drawHeader(session, stats);

    const lines = session.lines || [];
    const maxLines = Math.floor((height - titleH - 16) / lineH);
    // 打字超过一屏就开始滚，始终盯着光标那一行
    const typedLines = Math.min(
      lines.length,
      lines.reduce((acc, line) => acc + line.length + 1, 0) <= session.typed
        ? lines.length
        : 1 + lines.findIndex((_, index) => {
          let before = 0;
          for (let i = 0; i < index; i += 1) before += lines[i].length + 1;
          return before > session.typed;
        })
    );
    const first = Math.max(0, typedLines - maxLines);

    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    // 行号槽
    ctx.fillStyle = '#171b20';
    ctx.fillRect(0, titleH, gutterW - 6, height - titleH);
    ctx.textAlign = 'right';
    ctx.fillStyle = C.gutter;
    ctx.font = '14px "Cascadia Code", Consolas, monospace';

    let remaining = session.typed;
    let cursorY = titleH + 20;
    let cursorX = padX;

    for (let index = first; index < lines.length; index += 1) {
      const row = index - first;
      const y = titleH + 20 + row * lineH;
      if (y > height - 10) break;
      ctx.fillStyle = C.gutter;
      ctx.font = '14px "Cascadia Code", Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(String(index + 1), gutterW - 14, y);

      const line = lines[index];
      const shown = Math.max(0, Math.min(line.length, remaining));
      let x = padX;
      ctx.textAlign = 'left';
      ctx.font = font;
      if (shown > 0) {
        for (const token of tokenize(line.slice(0, shown))) {
          ctx.fillStyle = token.color;
          ctx.fillText(token.text, x, y);
          x += ctx.measureText(token.text).width;
        }
      }
      if (remaining <= line.length) {
        cursorY = y;
        cursorX = x + 1;
      }
      remaining -= line.length + 1;
      if (remaining < 0) break;
    }

    // 光标：一直闪，像真的在等人敲下一个字符
    const blink = (performance.now() / 520) % 2 < 1;
    if (blink) {
      ctx.fillStyle = C.accent;
      ctx.fillRect(cursorX, cursorY - 9, 2, 18);
    }
  }

  return { canvas, draw };
}

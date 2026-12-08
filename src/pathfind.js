// 共用寻路：居民、rora、执行器都在同一张迷雾网格上算路。
//
// 之前 npc.js 和 companion.js 各有一份几乎一样的 A*，后来各自微调过——
// 改一处忘一处，最后两个人的走路规矩不一样（一个人绕车道，一个人不太绕）。
// 抽出来以后，"怎么走路"只有一份答案，谁要不一样就传参数。

// 车道格子加惩罚：BFS 的最短距离会让人抄近道走马路中间，三个人并排站在车道上很怪。
// 绕 4 米走人行道永远比穿 8 米车道便宜，自然就沿街边走了。
export function laneCost(x, z) {
  if (Math.abs(z) < 4.0) return 6;                    // 东西向主街的车道
  if (z > 3.7 && Math.abs(x + 14) < 3.7) return 6;    // 南北向支路的车道
  return 0;
}

// 目标点可能落在建筑/树上：吸附到旁边能站的地方
export function resolveGoal(field, x, z, radius = 6) {
  if (!field) return { x, z };
  const k = field.index(x, z);
  if (k < 0) return null;
  if (!field.blocked[k]) return { x, z };
  return field.nearestOpen(x, z, radius);
}

// A* → 压掉共线的点 → 一串路点。
// offsetFor(point) 用来给并排走的人各错开半米，免得像排队。
export function routePath(field, fromX, fromZ, toX, toZ, { lanePenalty = 0.62, offsetFor = null } = {}) {
  if (!field) return [];
  const s = field.index(fromX, fromZ);
  let g = field.index(toX, toZ);
  if (s < 0 || g < 0) return [];
  if (field.blocked[g]) {
    const open = field.nearestOpen(toX, toZ, 6);
    if (!open) return [];
    g = field.index(open.x, open.z);
  }
  const cols = field.cols, rows = field.rows;
  const N = cols * rows;
  const cost = new Float32Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const f = new Float32Array(N).fill(Infinity);
  const open = [s];
  cost[s] = 0;
  const gi = g % cols, gj = (g / cols) | 0;
  const heuristic = (k) => {
    const i = k % cols, j = (k / cols) | 0;
    return Math.max(Math.abs(i - gi), Math.abs(j - gj));
  };
  f[s] = heuristic(s);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k += 1) if (f[open[k]] < f[open[bi]]) bi = k;
    const cur = open.splice(bi, 1)[0];
    if (cur === g) break;
    closed[cur] = 1;
    const i = cur % cols, j = (cur / cols) | 0;
    for (const [di, dj] of dirs) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
      const nk = nj * cols + ni;
      if (closed[nk] || field.blocked[nk]) continue;
      // 斜着走不许穿墙角
      if (di && dj && (field.blocked[j * cols + ni] || field.blocked[nj * cols + i])) continue;
      const p = field.cellCenter(ni, nj);
      const step = (di && dj ? 1.414 : 1) + laneCost(p.x, p.z) * lanePenalty;
      const next = cost[cur] + step;
      if (next >= cost[nk]) continue;
      cost[nk] = next;
      prev[nk] = cur;
      f[nk] = next + heuristic(nk);
      if (!open.includes(nk)) open.push(nk);
    }
  }
  if (prev[g] < 0 && g !== s) return [];
  const cells = [];
  for (let k = g; k !== -1; k = prev[k]) cells.push(k);
  cells.reverse();
  const points = [];
  for (let n = 1; n < cells.length - 1; n += 1) {
    const a = cells[n - 1], b = cells[n], c = cells[n + 1];
    const ai = a % cols, aj = (a / cols) | 0;
    const bi = b % cols, bj = (b / cols) | 0;
    const ci = c % cols, cj = (c / cols) | 0;
    if ((bi - ai) !== (ci - bi) || (bj - aj) !== (cj - bj)) {
      const p = field.cellCenter(bi, bj);
      const shift = offsetFor ? offsetFor(p) : 0;
      points.push({ x: p.x + shift, z: p.z });
    }
  }
  if (cells.length > 1) points.push(field.cellCenter(gi, gj));
  return points;
}

// 路有多长：判断"要不要为这件事走一趟"时用得上
export function pathLength(points, fromX, fromZ) {
  if (!points || !points.length) return 0;
  let total = 0;
  let px = fromX, pz = fromZ;
  for (const p of points) {
    total += Math.hypot(p.x - px, p.z - pz);
    px = p.x; pz = p.z;
  }
  return total;
}

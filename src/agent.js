import { routePath, resolveGoal } from './pathfind.js';

// 执行器：给它一个意图（去哪儿、去干什么），它负责把腿迈过去。
//
// 之前"走路"这件事写在三个地方：主角的自动行走、居民、rora。谁都能走，但规矩不一样，
// 而且没有办法让一个角色"自己决定去面包房"——那需要意图 + 执行分开。
// 现在：意图层（谁来这儿干什么）在各自的脑子上，执行层（腿怎么迈）在这里。
//
// 顺手把"破绽"放在这一层，因为破绽本来就是走路时的破绽：
//   路口犹豫 —— 拐弯前会顿一下，不是导航点对点那么顺
//   走错折返 —— 偶尔多走一米才发现，站住、回头
// 完美寻路是最不像人的地方。

const wrapPi = (angle) => {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

// 破绽的发条。可以关掉（自检时不想让结论被随机性带跑），默认开着。
export function createFlaws({ hesitate = 0.3, strayFirst = 12, strayGap = 34, enabled = true } = {}) {
  let t = 0;
  let nextStray = strayFirst + Math.random() * strayFirst;
  return {
    get enabled() { return enabled; },
    tick(dt) { t += dt; },
    // 拐弯时要不要顿一下：转弯越急越容易愣住
    corner(turn) {
      if (!enabled) return 0;
      const sharp = Math.abs(turn);
      if (sharp < 0.9) return 0;
      const chance = Math.min(0.55, hesitate * (sharp / 1.6));
      return Math.random() < chance ? 0.4 + Math.random() * 0.9 : 0;
    },
    // 到点了没有：走错这件事隔一阵才犯一次
    strayReady() {
      if (!enabled || t < nextStray) return false;
      nextStray = t + strayGap * (0.7 + Math.random() * 0.8);
      return true;
    },
    get clock() { return t; }
  };
}

export function createAgent({ field, baseSpeed = 1.7, arrive = 0.45, flaws = true } = {}) {
  const s = {
    x: 0, z: 0,
    heading: Math.PI / 4,
    path: null,
    waypoint: 0,
    speed: 0,          // 当前速度（m/s），从 0 缓动上去——不是一按开关就满速
    pause: 0,          // 站住不动的时间
    intent: null,      // { kind, x, z, label, ... }：此刻要干什么
    stray: null,       // 走错的那一小段：{ x, z, side }
    turns: 0,          // 这条路上拐过几次（第一个路口一定先看一眼）
    slips: { hesitate: 0, stray: 0 },
    walked: 0
  };
  const twitch = createFlaws({ enabled: flaws });

  function place(x, z, heading = s.heading) {
    s.x = x; s.z = z; s.heading = heading;
    s.path = null; s.waypoint = 0; s.stray = null; s.pause = 0; s.speed = 0;
  }

  // 算一条路。返回 false 表示"到不了"——这时意图要作废，别让人一直站着等
  function moveTo(x, z, label = '') {
    const goal = resolveGoal(field, x, z);
    if (!goal) return false;
    const path = routePath(field, s.x, s.z, goal.x, goal.z);
    s.path = path.length ? path : [goal];
    s.waypoint = 0;
    s.pause = 0;
    s.stray = null;
    s.turns = 0;
    if (label) s.label = label;
    return true;
  }

  // 下意图。走路和"到了要干什么"分开：这里只管走过去
  function intend(intent) {
    if (!intent) { s.intent = null; return null; }
    s.intent = { ...intent, startedAt: performance.now(), fired: false };
    if (Number.isFinite(intent.x) && Number.isFinite(intent.z)) {
      const ok = moveTo(intent.x, intent.z, intent.label || '');
      if (!ok) {
        s.intent = null;
        return null;
      }
    }
    return s.intent;
  }

  function clearIntent() {
    s.intent = null;
  }

  // 到点了：路走完、没在罚站
  function arrived() {
    if (s.pause > 0) return false;
    if (s.stray) return false;
    return !s.path || s.waypoint >= s.path.length;
  }

  function hold(seconds) {
    s.pause = Math.max(s.pause, seconds);
  }

  function stop() {
    s.path = null;
    s.waypoint = 0;
    s.pause = 0;
    s.stray = null;
  }

  // 每帧推进。speedScale 让需求、天气、心事都有机会改步速（拖着走 / 急着走）
  function tick(dt, { speedScale = 1 } = {}) {
    let moving = false;
    twitch.tick(dt);

    let want = 0;
    if (s.pause > 0) {
      s.pause -= dt;
    } else if (s.stray) {
      const dx = s.stray.x - s.x;
      const dz = s.stray.z - s.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 0.28) {
        // 到了那个错误的地方，站一下才回过神
        s.stray = null;
        s.pause = 0.55 + Math.random() * 0.5;
      } else {
        const headingWant = Math.atan2(dx, dz);
        const allow = Math.abs(wrapPi(headingWant - s.heading)) > 1.1 ? 0 : 1;
        want = baseSpeed * 0.82 * allow * speedScale;
        s.heading = headingWant;
      }
    } else if (s.path && s.waypoint < s.path.length) {
      const wp = s.path[s.waypoint];
      const dx = wp.x - s.x;
      const dz = wp.z - s.z;
      const distance = Math.hypot(dx, dz);
      if (distance < arrive) {
        s.waypoint += 1;
        if (s.waypoint < s.path.length) {
          // 路口犹豫：下一个路点在另一条街上，人会先顿一下才拐。
          // 一条路的第一个路口一定顿（真的会左右看一眼），后面的就看心情
          const next = s.path[s.waypoint];
          const turn = Math.atan2(next.x - wp.x, next.z - wp.z) - Math.atan2(wp.x - s.x, wp.z - s.z);
          const sharp = Math.abs(turn) > 0.9;
          s.pause = sharp && s.turns === 0 ? 0.35 + Math.random() * 0.5 : twitch.corner(turn);
          if (sharp) {
            s.turns += 1;
            if (s.pause > 0) s.slips.hesitate += 1;
          }
        }
      } else {
        const headingWant = Math.atan2(dx, dz);
        // 方向差得多就先站住转身——人不会横着平移过去
        const turn = Math.abs(wrapPi(headingWant - s.heading));
        const allow = turn > 1.1 ? 0 : 1;
        // 快到的时候自己慢下来，不是一脚刹住
        const ease = Math.min(1, distance / 1.4 + 0.25);
        want = baseSpeed * allow * ease * speedScale;
        s.heading = headingWant;
        // 走错折返：走得好好的，忽然多走一步再说"不对"
        if (allow && distance > 2.4 && twitch.strayReady() && field) {
          const side = Math.random() < 0.5 ? 1 : -1;
          const sx = s.x - (dz / distance) * 1.15 * side;
          const sz = s.z + (dx / distance) * 1.15 * side;
          const k = field.index(sx, sz);
          if (k >= 0 && !field.blocked[k]) {
            s.stray = { x: sx, z: sz };
            s.slips.stray += 1;
          }
        }
      }
    }

    // 速度不是开关：起步要半秒多才到全速，停下来比起步快
    const dv = want - s.speed;
    const accel = dv > 0 ? 2.9 : 7.2;
    s.speed += Math.sign(dv) * Math.min(Math.abs(dv), accel * dt);

    const target = s.stray || (s.path && s.waypoint < s.path.length ? s.path[s.waypoint] : null);
    if (s.speed > 0.05 && target && s.pause <= 0) {
      const dx = target.x - s.x;
      const dz = target.z - s.z;
      const distance = Math.hypot(dx, dz) || 1;
      const step = Math.min(s.speed * dt, distance);
      s.x += dx / distance * step;
      s.z += dz / distance * step;
      s.walked += step;
      moving = true;
    }

    // 意图到点了就打个标记，别让调用方每帧自己比对坐标
    if (s.intent && !s.intent.fired && arrived()) {
      const waited = performance.now() - s.intent.startedAt;
      // 刚下意图的那一帧 path 还没走就被判"到了"，所以要求至少过了 120ms
      if (waited > 120 || !Number.isFinite(s.intent.x)) s.intent.fired = true;
    }
    return moving;
  }

  return {
    place,
    moveTo,
    intend,
    clearIntent,
    arrived,
    hold,
    stop,
    tick,
    flaws: twitch,
    get x() { return s.x; },
    get z() { return s.z; },
    get heading() { return s.heading; },
    set heading(value) { s.heading = value; },
    get speed() { return s.speed; },
    get moving() { return s.speed > 0.06; },
    get pause() { return s.pause; },
    set pause(value) { s.pause = value; },
    get intent() { return s.intent; },
    get label() { return s.label || ''; },
    get straying() { return Boolean(s.stray); },
    // 自检要看：这个人是不是真的在走错、在犹豫
    state: () => ({
      x: +s.x.toFixed(2), z: +s.z.toFixed(2),
      speed: +s.speed.toFixed(2),
      waypoint: s.waypoint,
      of: s.path ? s.path.length : 0,
      pause: +s.pause.toFixed(2),
      stray: Boolean(s.stray),
      intent: s.intent ? { kind: s.intent.kind, label: s.intent.label || '', fired: s.intent.fired } : null,
      // 这条路上顿过几次、走错过几次：破绽不是"可能发生"，得数得出来
      twitch: { ...s.slips },
      walked: +s.walked.toFixed(1)
    })
  };
}

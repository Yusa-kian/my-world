// 恋爱关系：不写剧本，从"点头之交"开始，靠一起经历慢慢长出来。
// 好感只由相处驱动——靠得近、同处一室、并肩坐下/躺下。
// 心是后期的东西：好感过线、而且真的一起坐过几次，头顶才会冒出来。
import { patchWorldState } from './world-state.js';

const SAVE_KEY = 'my-world-relationship-v2';

export const LEVELS = [
  { min: 0,   key: 'stranger', name: '点头之交' },
  { min: 25,  key: 'friend',   name: '熟络' },
  { min: 50,  key: 'close',    name: '亲近' },
  { min: 72,  key: 'love',     name: '恋人' }
];

// 唯一的等级判定：romance 也用它，避免"关系说亲近、恋爱层说恋人"两套真相打架。
export function levelFor(affinity, committed = false) {
  let out = LEVELS[0];
  for (const item of LEVELS) if (affinity >= item.min) out = item;
  // “恋人”不是数值到了就自动成立：要告白事件确认后，level 才真正显示恋人。
  if (out.key === 'love' && !committed) return LEVELS[2];
  return out;
}

export const INITIAL_AFFINITY = 8;
// 会主动靠近 / 答应同坐 / 一起进影院的门槛
export const DATE_THRESHOLD = 24;
// 爱心门槛：好感够 + 一起坐/躺过够多次。两项缺一不可，开局绝不会冒心
export const HEART_THRESHOLD = 55;
export const HEART_MOMENTS = 3;

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function readSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (typeof data.affinity !== 'number' || !Number.isFinite(data.affinity)) return null;
    return data;
  } catch {
    return null;
  }
}

export function createRelationship({ timeScale = 1 } = {}) {
  // 新版存档从"刚认识"起算；旧版的恋人基线（v1）不再沿用，
  // 不然刷新一次心又回来了，违背"后期才触发"。
  let scale = Number.isFinite(Number(timeScale)) && Number(timeScale) > 0 ? Number(timeScale) : 1;
  const saved = readSave();
  let affinity = saved ? clamp(saved.affinity, 0, 100) : INITIAL_AFFINITY;
  // 脏存档里 moments 可能是字符串 / 负数 / 小数 / NaN；不校验会让 noteMoment()
  // 变成字符串拼接、heartHint() 出现 NaN、canHeart() 永远为假。
  let moments = saved && Number.isFinite(saved.moments) ? Math.max(0, Math.floor(saved.moments)) : 0; // 一起坐/躺的次数
  let committed = Boolean(saved?.committed);
  let lastLevelKey = level().key;
  let dirty = false;
  let saveTimer = 0;
  let levelFlash = null;

  function level() {
    return levelFor(affinity, committed);
  }

  function add(points, reason) {
    const before = affinity;
    affinity = clamp(affinity + points, 0, 100);
    if (affinity !== before) dirty = true;
    const now = level();
    if (now.key !== lastLevelKey) {
      levelFlash = { name: now.name, at: performance.now() };
      lastLevelKey = now.key;
    }
    return { delta: +(affinity - before).toFixed(2), reason };
  }

  // 每帧按"这一刻的相处状态"累积。distance 为空表示不同场景 / 见不到面。
  // 被动靠近的好感涨速按世界时间 scale 缩放并压低（0.4 倍），
  // 避免 4 小时一天里站在一起几分钟就刷满好感；真正推动感情的是对话印象、约会和事件。
  function tick(dt, { distance = null, sameRoom = false, seatedTogether = false, talking = false } = {}) {
    const rateDt = dt * scale * 0.4;
    if (distance === null) {
      // 各过各的：长时间见不到会缓慢回落，但守住"认识"这条底线，不会清零
      if (affinity > DATE_THRESHOLD) add(-0.03 * rateDt, 'apart');
    } else if (seatedTogether) {
      add(0.8 * rateDt, 'together');
    } else if (distance < 3.5) {
      add(0.3 * rateDt, 'near');
    } else if (distance < 8) {
      add(0.09 * rateDt, 'around');
    } else if (sameRoom) {
      add(0.05 * rateDt, 'room');
    }
    if (talking) add(0.12 * rateDt, 'talk');

    saveTimer += dt;
    if (saveTimer > 4 && dirty) {
      saveTimer = 0;
      flush();
    }
    if (levelFlash && performance.now() - levelFlash.at > 3200) levelFlash = null;
  }

  function noteMoment() {
    moments += 1;
    dirty = true;
    return add(4, 'moment');
  }

  function canDate() { return affinity >= DATE_THRESHOLD; }

  // 心：好感够了，而且不是第一次坐一起就冒——要至少三次并肩
  function canHeart() {
    return affinity >= HEART_THRESHOLD && moments >= HEART_MOMENTS;
  }

  function heartHint() {
    if (affinity < HEART_THRESHOLD) return `好感还差 ${Math.ceil(HEART_THRESHOLD - affinity)} 点`;
    if (moments < HEART_MOMENTS) return `再一起坐 ${HEART_MOMENTS - moments} 次`;
    return '';
  }

  function snapshot() {
    return { affinity: +affinity.toFixed(2), moments, committed, savedAt: Date.now() };
  }

  function flush() {
    if (!dirty) return false;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot()));
      dirty = false;
      patchWorldState({ relationship: snapshot() });
      return true;
    } catch {
      return false;
    }
  }

  function hydrate(raw) {
    if (!raw || typeof raw !== 'object') return state();
    if (Number.isFinite(Number(raw.affinity))) affinity = clamp(Number(raw.affinity), 0, 100);
    if (Number.isFinite(Number(raw.moments))) moments = Math.max(0, Math.floor(Number(raw.moments)));
    if (typeof raw.committed === 'boolean') committed = raw.committed;
    lastLevelKey = level().key;
    dirty = false;
    return state();
  }

  function state() {
    const lv = level();
    return {
      affinity: +affinity.toFixed(1),
      level: lv.key,
      levelName: lv.name,
      moments,
      momentsNeeded: HEART_MOMENTS,
      threshold: HEART_THRESHOLD,
      canDate: canDate(),
      canHeart: canHeart(),
      heartHint: heartHint(),
      committed,
      flash: levelFlash?.name || null
    };
  }

  function reset() {
    affinity = INITIAL_AFFINITY;
    moments = 0;
    committed = false;
    lastLevelKey = level().key;
    levelFlash = null;
    dirty = true;
    flush();
  }

  // 页面隐藏时保存
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  return { tick, add, noteMoment, canDate, canHeart, heartHint, state, snapshot, hydrate, flush, reset, level,
    setTimeScale(v) { const n = Number(v); if (Number.isFinite(n) && n > 0) scale = n; return scale; },
    setCommitted(value = true) { committed = Boolean(value); dirty = true; lastLevelKey = level().key; flush(); return committed; }
  };
}

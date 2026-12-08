// 世界状态：服务器优先，localStorage 兜底。
// 关系、恋爱事件、Fox 自主状态都走这里，避免刷新/换设备丢进度。
const SAVE_KEY = 'my-world-server-state-v1';

// 存档结构版本。改字段含义/删字段时 +1，并在 migrate() 里写清楚怎么搬。
// 没有版本号时，旧档会被新代码"猜"着读——历史上 romance.committed 就是这么
// 和 relationship.committed 各存一份、互相打架的。
export const SCHEMA_VERSION = 2;

let state = {};
let loaded = false;
let loading = null;
let saveTimer = 0;
// 读服务器存档期间产生的改动：加载完要补回去，否则会被服务器那份整体盖掉。
let pendingPatch = null;

function merge(target, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return target;
  const out = target && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = merge(out[k], v);
    else out[k] = v;
  }
  return out;
}

// 把任意旧档搬到当前版本。只做"能确定"的搬运，不猜数值。
export function migrateWorldState(raw) {
  const s = raw && typeof raw === 'object' ? { ...raw } : {};
  const from = Number(s.schemaVersion) || 1;
  if (from < 2) {
    // v1：romance.committed 与 relationship.committed 是两份真相。
    // 以"任一为真即恋人"为准，搬进 relationship，然后把旧字段删掉，避免再被误读。
    const legacyCommitted = Boolean(s.romance && s.romance.committed);
    if (legacyCommitted) {
      s.relationship = { ...(s.relationship || {}), committed: true };
    }
    if (s.romance && typeof s.romance === 'object' && 'committed' in s.romance) {
      const { committed, ...rest } = s.romance;   // eslint-disable-line no-unused-vars
      s.romance = rest;
    }
    // v2 新增：双方各自的主观印象（不对称）。缺省留空，hydrate 会补默认值。
    if (!s.impressions || typeof s.impressions !== 'object') {
      s.impressions = { fox: {}, rora: {} };
    }
  }
  s.schemaVersion = SCHEMA_VERSION;
  return s;
}

function readLocal() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') || {}; } catch { return {}; }
}

export function getWorldState() { return state; }

export function loadWorldState() {
  if (loading) return loading;
  loading = (async () => {
    const local = readLocal();
    state = local;
    try {
      const res = await fetch('/api/world/state', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && data.state && typeof data.state === 'object') {
          // 服务器是主存档；本地只补服务器还没有的字段。
          state = merge(local, data.state);
        }
      }
    } catch { /* 静态部署：继续用本地 */ }
    state = migrateWorldState(state);
    // 加载期间玩家已经在玩了，这中间写进来的改动（关系、恋爱事件）要补回去。
    if (pendingPatch) {
      state = migrateWorldState(merge(state, pendingPatch));
      pendingPatch = null;
    }
    loaded = true;
    return state;
  })();
  return loading;
}

export function patchWorldState(patch) {
  if (!patch || typeof patch !== 'object') return state;
  if (!loaded) pendingPatch = merge(pendingPatch || {}, patch);
  state = merge(state, patch);
  state.schemaVersion = SCHEMA_VERSION;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch {}
  if (saveTimer) return state;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    fetch('/api/world/state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state })
    }).catch(() => {});
  }, 350);
  saveTimer.unref?.();
  return state;
}

export function isWorldStateLoaded() { return loaded; }

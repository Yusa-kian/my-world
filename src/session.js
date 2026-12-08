// 刷新/重启后的会话恢复：只保存“人在哪里、世界几点、在哪个场景”，
// 不碰 Fox/Rora 的角色逻辑和模型。
const SAVE_KEY = 'my-world-session-v1';

export function readSession() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!raw || typeof raw !== 'object' || raw.version !== 1) return null;
    return raw;
  } catch {
    return null;
  }
}

export function writeSession(data) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 1, ...data, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function clearSession() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* 隐私模式 */ }
}

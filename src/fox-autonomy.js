// Fox 的自主生活：玩家停手一段时间后，他会自己决定靠近 rora。
// 玩家一按键/点击就立刻交回控制权；不会和对话框、编辑器抢。
export function createFoxAutonomy({ player, companion, walkTo, onArrive, onNeedAction = null, getNeeds = null, onInterrupt = null, enabled = true, roamPoints = [[-18,4],[12,4],[-8,-6],[20,-6],[0,10],[-26,10]] } = {}) {
  const state = {
    enabled,
    idle: 0,
    busy: false,
    cooldown: 0,
    lastReason: null,
    trips: 0
  };
  let cancelled = 0;

  function interrupt() {
    state.idle = 0;
    cancelled += 1;
    try { onInterrupt?.(); } catch {}
    if (state.busy) {
      state.busy = false;
      state.lastReason = 'player-input';
    }
  }

  function setEnabled(value) {
    state.enabled = Boolean(value);
    if (!state.enabled) interrupt();
    return state.enabled;
  }

  async function tick(dt, { currentScene, dialog, editing, autoWalk, moving = false } = {}) {
    if (!state.enabled) { state.idle = 0; return; }
    if (moving) { state.idle = 0; return; }
    state.cooldown = Math.max(0, state.cooldown - dt);
    if (dialog || editing || currentScene !== 'street' || !companion?.visible) {
      state.idle = 0;
      return;
    }
    if (autoWalk || state.busy) return;
    state.idle += dt;
    if (state.idle < 6 || state.cooldown > 0) return;
    const distance = Math.hypot(player.position.x - companion.position.x, player.position.z - companion.position.z);
    const needs = getNeeds?.()?.state?.() || null;
    if (distance < 2.4 && state.trips % 3 !== 2) {
      // 不是每次走到她旁边都开同一段对话；隔几次才停下来。
      state.cooldown = 12;
      state.idle = 0;
      onArrive?.();
      return;
    }
    // 饿了先找最近的食物点，而不是继续巡逻。Fox 也会照顾自己。
    const hungry = needs && needs.hunger > 72;
    const shouldVisitRora = !hungry && distance <= 22 && state.trips % 3 === 0;
    state.busy = true;
    state.lastReason = hungry ? 'eat' : shouldVisitRora ? 'approach-rora' : 'roam';
    const token = ++cancelled;
    state.idle = 0;
    try {
      const point = hungry
        ? [-14, -4.2]
        : shouldVisitRora
          ? [companion.position.x + (player.position.x >= companion.position.x ? -1.7 : 1.7), companion.position.z + 0.8]
          : roamPoints[state.trips % roamPoints.length];
      const result = await walkTo(point[0], point[1], { timeout: 10000, speed: 3.2, arrive: 0.9 });
      if (token !== cancelled || !result?.ok) return;
      state.trips += 1;
      state.cooldown = shouldVisitRora ? 12 : 5;
      // 饿了要判断"我有没有走到吃饭的地方"，不是"我离 rora 多远"。
      // 以前两件事共用一个距离：饿着走到饭点也可能不触发，或者离她近就凭空吃了。
      const toRora = Math.hypot(player.position.x - companion.position.x, player.position.z - companion.position.z);
      const toFood = Math.hypot(player.position.x - point[0], player.position.z - point[1]);
      if (hungry && toFood < 5) onNeedAction?.('eat');
      if (shouldVisitRora && toRora < 3.2) onArrive?.();
    } finally {
      if (token === cancelled) state.busy = false;
    }
  }

  return {
    tick, interrupt, setEnabled,
    state: () => ({ ...state, synced: state.busy ? false : true })
  };
}

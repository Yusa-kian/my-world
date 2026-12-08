// 世界时间：不跟现实 24 小时走。现在默认现实 4 小时 = 世界 1 天。
//
// 换算：世界一天 1440 分钟 / 现实 240 分钟 = 6（世界分钟/现实分钟），
// 也就是每现实秒走 0.1 个世界分钟。一天里能看到 06:00→18:00 慢慢挪，
// 直播不再是"一小时过完一天"，两个人有足够时间把一顿饭、一段路走完。
//
// 生理节奏（饿、累、情绪）必须跟着"世界日"走，而不是现实秒：
// BASE_SCALE 是历史基准（现实 1 小时 = 世界 1 天），把 dt 乘 worldRatio() 之后，
// 一天里吃几顿、睡多久、情绪多久散掉，和以前一模一样——只是播放速度慢了 4 倍。
// 玩家按 T 手动切时段时暂停自动推进 2 分钟，避免测试/操作被自动时段顶掉。

export const WORLD_DAY_REAL_MINUTES = 240;
// createWorldClock 的 scale 单位是「世界分钟 / 现实分钟」：
// 1440 世界分钟 / 240 现实分钟 = 6。每天的 total 加 dt * 6 / 60 世界分钟。
export const WORLD_SCALE = 1440 / WORLD_DAY_REAL_MINUTES;
// 旧基准：现实 1 小时 = 世界 1 天（scale 24）。生理常数都是按这个基准写的。
export const BASE_SCALE = 24;

// 现实分钟 → scale。想试 2 小时一天就传 120。
export function scaleForRealDay(realMinutes) {
  const m = Math.max(1, Number(realMinutes) || WORLD_DAY_REAL_MINUTES);
  return 1440 / m;
}

// 当前流速相对旧基准的比值：4 小时一天时是 0.25。
export function worldRatio(scale = WORLD_SCALE) {
  return Math.max(0.01, Number(scale) || WORLD_SCALE) / BASE_SCALE;
}

export function createWorldClock({ startMinute = 8 * 60, startTotal = null, scale = WORLD_SCALE, enabled = true } = {}) {
  let total = Number.isFinite(Number(startTotal)) ? Math.max(0, Number(startTotal)) : startMinute;
  let pausedUntil = 0;
  let lastPeriod = null;
  return {
    get enabled() { return enabled; },
    get scale() { return scale; },
    get minuteOfDay() { return ((total % 1440) + 1440) % 1440; },
    get hour() { return Math.floor(this.minuteOfDay / 60); },
    get minute() { return Math.floor(this.minuteOfDay % 60); },
    get day() { return Math.floor(total / 1440) + 1; },
    get label() { return `${String(this.hour).padStart(2, '0')}:${String(this.minute).padStart(2, '0')}`; },
    tick(dt) {
      if (!enabled) return null;
      if (Date.now() < pausedUntil) return null;
      total += dt * scale / 60; // dt 秒 * 世界分钟/现实秒
      const hour = this.hour;
      if (hour !== lastPeriod) {
        lastPeriod = hour;
        return hour;
      }
      return null;
    },
    pause(seconds = 120) { pausedUntil = Date.now() + Math.max(0, seconds) * 1000; },
    setTotal(value) {
      const next = Number(value);
      if (!Number.isFinite(next)) return false;
      total = Math.max(0, next);
      lastPeriod = null;
      return true;
    },
    jump(hour) {
      const day = Math.floor(total / 1440);
      const h = ((Number(hour) || 0) % 24 + 24) % 24;
      total = day * 1440 + h * 60;
      lastPeriod = null;
    },
    state() {
      return {
        day: this.day,
        hour: this.hour,
        minute: this.minute,
        label: this.label,
        total,
        scale,
        realDayMinutes: WORLD_DAY_REAL_MINUTES,
        paused: Date.now() < pausedUntil
      };
    }
  };
}

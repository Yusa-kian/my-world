// 千问 TTS 引擎：声音只在直播接通时给狐狸 / rora 出声。
//
// 策略（用户明确要求）：
//   - 狐狸、rora：只有直播开着才发声，音色分别是龙杰力豆 / 龙铃。
//   - 其他 NPC、旁白：永远不发声，只留气泡字幕。
//   - 没直播时：一律只留气泡字幕，不放声音。
//
// 字幕和声音是两条线：voice.js 的 onLine 回调负责气泡，这里只管"出不出声"。
// 走本地 /api/tts（密钥留在服务端），拿回 mp3 用 Audio 播放；接口不可用时
// 静默降级成气泡，绝不退回浏览器自带 TTS——那会破坏上面这套声音策略。

export function createQwenTts({ isLive = () => false, fetcher = null } = {}) {
  let current = null;      // 当前正在播放的 Audio，切换时被顶掉
  let lastError = null;
  let played = 0;
  let skipped = 0;
  const getFetch = () => fetcher || (typeof fetch === 'function' ? fetch : null);

  function stopAudio() {
    if (!current) return;
    const a = current;
    current = null;
    try { a.pause(); } catch { /* 已经结束 */ }
    try { a.src = ''; } catch { /* 有些环境禁止改 src */ }
  }

  function playMp3(blob, text = '') {
    return new Promise((resolve) => {
      let url;
      try { url = URL.createObjectURL(blob); }
      catch { resolve(); return; }
      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = url;
      current = audio;
      let settled = false;
      let guard = 0;
      const done = () => {
        if (settled) return;
        settled = true;
        if (guard) clearTimeout(guard);
        if (current === audio) current = null;
        // 兜底超时触发时音频往往还在播。这里必须真的停掉它：
        // 只把 current 置空的话，stopAudio() 就再也找不到它，
        // 下一句会在这句还没念完时叠上来（两个声音同时说话）。
        try { audio.pause(); } catch { /* 已经结束 */ }
        try { URL.revokeObjectURL(url); } catch { /* 忽略 */ }
        resolve();
      };
      audio.onended = done;
      audio.onerror = done;
      // 兜底：某些环境不给 ended，按句子长度给上限放行，别堵住语音队列。
      // 写死 12 秒会把长句从中间掐断（中文大约每秒 5 个字），所以按字数估。
      const chars = String(text || '').length;
      const guardMs = Math.min(30000, 6000 + chars * 400);
      guard = setTimeout(done, guardMs);
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => { lastError = 'play-rejected'; done(); });
    });
  }

  // engine 签名见 voice.js：async ({ text, actor, to }) => boolean
  // 返回 true 表示"我处理完了"（含吞掉不发声），false 才会回退浏览器 TTS——
  // 这里永远不返回 false，避免冒出第五种声音。
  async function engine({ text, actor } = {}) {
    const who = actor === 'fox' || actor === 'rora' ? actor : null;
    // NPC / 旁白：只出气泡
    if (!who) { skipped += 1; return true; }
    // 没开播：只出气泡
    if (!isLive()) { skipped += 1; return true; }
    const f = getFetch();
    if (!f) { lastError = 'no-fetch'; return true; }
    stopAudio();
    try {
      const res = await f('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, actor: who })
      });
      if (!res.ok) { lastError = `http-${res.status}`; return true; }
      const blob = await res.blob();
      if (!blob || blob.size < 64) { lastError = 'empty-audio'; return true; }
      lastError = null;
      played += 1;
      await playMp3(blob, text);
      return true;
    } catch (e) {
      lastError = String(e?.message || e);
      return true;
    }
  }

  return {
    engine,
    stop: stopAudio,
    state: () => ({
      playing: Boolean(current),
      played,
      skipped,
      lastError,
      live: Boolean(isLive())
    })
  };
}

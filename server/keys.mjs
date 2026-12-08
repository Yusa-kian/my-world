// 服务端密钥：只在这里出现，绝不被 Vite 打进浏览器 bundle。
// 浏览器只调本地 /api/*，由 server/api.mjs 转发到各家的云服务。
// 只读环境变量：要换 key 只改启动脚本，不用动代码、也不会写进仓库。
function fromEnv(name) {
  return String(process.env[name] || '').trim();
}

export const KEYS = {
  // 千问 / 百炼 TTS
  qwenTts: fromEnv('MY_WORLD_QWEN_TTS_KEY'),
  // DeepSeek 大脑（直播弹幕回复、生活大脑、对话）
  deepseek: fromEnv('MY_WORLD_DEEPSEEK_KEY')
};

// cosyvoice-v2 实测：这对音色和这个模型配套，v3 音色会报 418。
export const TTS = {
  model: 'cosyvoice-v2',
  voices: {
    fox: 'longjielidou_v2',   // 龙杰力豆
    rora: 'longling_v2'       // 龙铃
  },
  format: 'mp3',
  sampleRate: 22050
};

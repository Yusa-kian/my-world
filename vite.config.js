import { defineConfig } from 'vite';
import { ttsHandler, chatHandler } from './server/api.mjs';
import { createWorldStore, worldStateHandler } from './server/world-state.mjs';

// 把本地 AI 接口挂在 Vite 的开发/预览服务器上。
// 只在这两个环境存在：build 出来的静态页面没有后端，此时前端会自动降级
// （语音回退气泡字幕、大脑回退本地兜底回复），不会白屏或报错。
function localApi() {
  const store = createWorldStore('data/world-state.json');
  const attach = (server) => {
    server.middlewares.use('/api/tts', ttsHandler);
    server.middlewares.use('/api/chat', chatHandler);
    server.middlewares.use(worldStateHandler(store));
  };
  return {
    name: 'local-ai-api',
    configureServer: attach,
    configurePreviewServer: attach
  };
}

export default defineConfig({
  plugins: [localApi()]
});

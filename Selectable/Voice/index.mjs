import path from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './manifest.json' with { type: 'json' };

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_DIR = path.join(MODULE_DIR, 'console');

export const CONSOLE_COLUMN = Object.freeze({
  id: 'voice',
  title: '语音',
  note: '云端TTS',
  icon: '声',
  subtitle: '云端实时语音与发声设置。',
  description: '管理语音总开关、AI 发语音工具、云端/本地 TTS 地址与限流，并支持一键试听与试发到 QQ。',
  sectionId: 'section-voice'
});

export { manifest };

export function create(ctx = {}) {
  const staging = ctx.staging;
  return {
    async start() {
      if (staging && typeof staging.console === 'function') {
        staging.console({
          column: CONSOLE_COLUMN,
          sectionId: CONSOLE_COLUMN.sectionId,
          assets: [
            { path: 'section.html', file: path.join(CONSOLE_DIR, 'section.html'), type: 'text/html; charset=utf-8' },
            { path: 'panel.js', file: path.join(CONSOLE_DIR, 'panel.js'), type: 'text/javascript; charset=utf-8' }
          ],
          endpoints: [
            '/api/voice/tts/status',
            '/api/voice/tts/config',
            '/api/voice/tts/start',
            '/api/voice/tts/preview',
            '/api/voice/send'
          ]
        });
      }
    },
    async stop() {}
  };
}

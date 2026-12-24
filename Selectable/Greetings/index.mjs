import path from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './manifest.json' with { type: 'json' };

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_DIR = path.join(MODULE_DIR, 'console');

export const CONSOLE_COLUMN = Object.freeze({
  id: 'greetings',
  title: '定时问候',
  note: '早晚安',
  icon: '☀',
  subtitle: '早晚安与纪念日自动问候。',
  description: '配置早安、晚安与自定义纪念日定时提醒，支持文字或云端语音，带近期对话防打扰。',
  sectionId: 'section-greetings'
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
            '/api/greetings/status',
            '/api/greetings/config',
            '/api/greetings/test'
          ]
        });
      }
    },
    async stop() {}
  };
}

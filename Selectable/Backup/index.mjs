import path from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './manifest.json' with { type: 'json' };

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_DIR = path.join(MODULE_DIR, 'console');

export const CONSOLE_COLUMN = Object.freeze({
  id: 'backup',
  title: '备份与体检',
  note: '数据安全',
  icon: '盾',
  subtitle: '核心记忆一键备份与系统健康体检。',
  description: '检查 DSH、SnowLuma、FFmpeg、云端语音与记忆文件健康状态，支持一键及每日自动备份核心数据。',
  sectionId: 'section-backup'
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
            '/api/backup/status',
            '/api/backup/config',
            '/api/backup/run'
          ]
        });
      }
    },
    async stop() {}
  };
}

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './manifest.json' with { type: 'json' };
import { registerArknightsTools, ARKNIGHTS_TOOL_NAMES } from './tools.mjs';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_DIR = path.join(MODULE_DIR, 'console');

export const CONSOLE_COLUMN = Object.freeze({
  id: 'arknights',
  title: '方舟资料',
  note: 'PRTS只读',
  icon: '舟',
  subtitle: '明日方舟 PRTS Wiki 只读资料速查。',
  description: '接入 PRTS MediaWiki API，供 AI 查干员精二材料、技能、关卡与最新剧情，支持在控制台直接试查。',
  sectionId: 'section-arknights'
});

export { manifest, registerArknightsTools, ARKNIGHTS_TOOL_NAMES };
export { registerArknightsTools as registerTools };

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
            '/api/arknights/status',
            '/api/arknights/config',
            '/api/arknights/test',
            '/api/arknights/lore/check',
            '/api/arknights/lore/sync'
          ]
        });
      }
      if (staging && typeof staging.prompts === 'function') {
        staging.prompts({
          heading: '【明日方舟资料速查：PRTS Wiki（只读）】',
          fragmentPath: path.join(MODULE_DIR, 'prompt', 'qq-chat-v2.yml'),
          presets: ['qq-chat-v2']
        });
      }
      if (staging && typeof staging.tools === 'function') {
        for (const name of ARKNIGHTS_TOOL_NAMES) {
          staging.tools({ name, module: 'arknights' });
        }
      }
    },
    async stop() {}
  };
}

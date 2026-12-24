import { z } from 'zod';
import { serializeModelData } from '../../shared/qq-model-view.mjs';

export const ARKNIGHTS_TOOL_NAMES = Object.freeze([
  'qq_arknights_search',
  'qq_arknights_wiki'
]);

export function registerArknightsTools({ registerTool, agentApi }) {
  if (typeof registerTool !== 'function') throw new Error('registerArknightsTools: registerTool 必填');
  if (typeof agentApi !== 'function') throw new Error('registerArknightsTools: agentApi 必填');

  const registered = [];
  registerTool(
    'qq_arknights_search',
    '在明日方舟 PRTS Wiki 搜索干员、材料、关卡、活动或剧情词条（只读）。遇到方舟相关数据或剧情问题不确定时先查再答，绝不凭印象编造数值。',
    {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      query: z.string().describe('搜索关键词，如「阿米娅」「银灰」「相变临界」「双芯片」'),
      limit: z.number().int().positive().optional().describe('返回条数（默认 8，上限 15）')
    },
    async ({ key, token, query, limit }) => {
      try {
        const data = await agentApi('/api/socialV2/arknights/search', {
          method: 'POST',
          body: JSON.stringify({ key, query, limit }),
          headers: { 'x-agent-token': token }
        });
        return { content: [{ type: 'text', text: serializeModelData(data) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `PRTS 搜索失败：${error?.message ?? error}` }], isError: true };
      }
    }
  );
  registered.push('qq_arknights_search');

  registerTool(
    'qq_arknights_wiki',
    '读取明日方舟 PRTS Wiki 指定词条的正文内容（只读），可查干员精二材料、技能、天赋、模组、关卡信息或活动剧情。支持传 section 关键词（如「精英化」「技能」「模组」「干员档案」）精准定位片段。',
    {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      title: z.string().describe('PRTS 词条标题（如「阿米娅」「银灰」「相变临界」）'),
      section: z.string().optional().describe('可选：段落定位关键词，如「精英化」「技能」「模组」「剧情」'),
      maxChars: z.number().int().positive().optional().describe('返回最大字数（默认 4500，上限 8000）')
    },
    async ({ key, token, title, section, maxChars }) => {
      try {
        const data = await agentApi('/api/socialV2/arknights/wiki', {
          method: 'POST',
          body: JSON.stringify({ key, title, section, maxChars }),
          headers: { 'x-agent-token': token }
        });
        return { content: [{ type: 'text', text: serializeModelData(data) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `PRTS 读取失败：${error?.message ?? error}` }], isError: true };
      }
    }
  );
  registered.push('qq_arknights_wiki');

  return registered;
}

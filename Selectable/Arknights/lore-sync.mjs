import fs from 'node:fs';
import path from 'node:path';
import { safeFetch } from '../../shared/safe-fetch.mjs';

const PRTS_API = 'https://prts.wiki/api.php';
export const LORE_SYNC_START = '<!-- ARKNIGHTS_LORE_SYNC:START -->';
export const LORE_SYNC_END = '<!-- ARKNIGHTS_LORE_SYNC:END -->';

function parseSmwDate(raw) {
  const s = String(raw || '').trim();
  const m = /^\d+\/(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(s);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function cleanEventTitle(page, rawName) {
  const p = String(page || '').trim();
  if (p) return p;
  return String(rawName || '')
    .replace(/^主题曲【([^】]+)】.*$/, '$1')
    .replace(/^SideStory「([^」]+)」.*$/, '$1')
    .replace(/^故事集「([^」]+)」.*$/, '$1')
    .trim();
}

async function queryPrtsAsk(askQuery, { allowFakeIp = false } = {}) {
  const qs = new URLSearchParams({
    action: 'ask',
    query: askQuery,
    format: 'json'
  });
  const res = await safeFetch(`${PRTS_API}?${qs.toString()}`, 350000, {
    allowFakeIp: allowFakeIp === true,
    enforceAllowedPorts: true,
    headers: { 'user-agent': 'qq-bridge-plus-arknights/1.0' }
  });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(`PRTS API 返回 HTTP ${res.statusCode}`);
  }
  const data = JSON.parse(res.body || '{}');
  const rawResults = data?.query?.results || {};
  return Object.entries(rawResults).map(([page, entry]) => {
    const printouts = entry?.printouts || {};
    const name = String(printouts['名称']?.[0] || page);
    const date = parseSmwDate(printouts['活动开始时间']?.[0]?.raw || '');
    const cats = (printouts['分类'] || []).map((c) => String(c?.fulltext || c || ''));
    return {
      page,
      title: cleanEventTitle(page, name),
      rawName: name,
      date,
      cats,
      url: `https://prts.wiki/w/${encodeURIComponent(page)}`
    };
  });
}

export async function fetchLatestArknightsLore({ allowFakeIp = false, maxMain = 6, maxSide = 8 } = {}) {
  const [mainRaw, sideRaw] = await Promise.all([
    queryPrtsAsk(
      '[[分类:有活动信息的页面]][[分类:主线]]|?名称|?分类|?活动开始时间#ISO|sort=活动开始时间|order=desc|limit=24',
      { allowFakeIp }
    ),
    queryPrtsAsk(
      '[[分类:有活动信息的页面]][[分类:支线故事]]|?名称|?分类|?活动开始时间#ISO|sort=活动开始时间|order=desc|limit=40',
      { allowFakeIp }
    )
  ]);

  const seenMain = new Set();
  const mainChapters = [];
  for (const item of mainRaw) {
    if (/预热|前瞻|签到|复刻/.test(item.rawName) || /预热|前瞻/.test(item.page)) continue;
    if (seenMain.has(item.title)) continue;
    seenMain.add(item.title);
    mainChapters.push({ title: item.title, date: item.date, url: item.url });
    if (mainChapters.length >= maxMain) break;
  }

  const seenSide = new Set();
  const recentSideStories = [];
  for (const item of sideRaw) {
    if (item.cats.includes('分类:复刻活动') || /复刻/.test(item.rawName)) continue;
    if (seenSide.has(item.title)) continue;
    seenSide.add(item.title);
    recentSideStories.push({ title: item.title, date: item.date, url: item.url });
    if (recentSideStories.length >= maxSide) break;
  }

  const syncedAt = new Date().toLocaleDateString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).replace(/\//g, '-');

  const latestMain = mainChapters[0] || null;
  const mainLine = mainChapters.map((c) => `《${c.title}》${c.date ? `(${c.date})` : ''}`).join(' ← ');
  const sideLine = recentSideStories.map((s) => `《${s.title}》${s.date ? `(${s.date})` : ''}`).join('、');

  const lines = [
    LORE_SYNC_START,
    `### 最新剧情进度速览（自动同步自 PRTS Wiki，同步时间：${syncedAt}）`,
    latestMain
      ? `- 主线最新篇章：《${latestMain.title}》（${latestMain.date || '未知日期'}）`
      : '- 主线最新篇章：暂无数据',
    mainLine ? `- 主线近期进程（新→旧）：${mainLine}` : '',
    sideLine ? `- 近期新 SideStory（新→旧）：${sideLine}` : '',
    '- 提示：遇到未写进上方背景的更新篇章时，可调用 PRTS 速查工具核对细节，切勿凭空编造。',
    LORE_SYNC_END
  ].filter(Boolean);

  return {
    ok: true,
    syncedAt,
    latestMain,
    mainChapters,
    recentSideStories,
    renderedBlock: lines.join('\n')
  };
}

export function replaceLoreSyncBlock(markdown, renderedBlock) {
  const src = String(markdown || '');
  const startIdx = src.indexOf(LORE_SYNC_START);
  const endIdx = src.indexOf(LORE_SYNC_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = src.slice(0, startIdx).trimEnd();
    const after = src.slice(endIdx + LORE_SYNC_END.length).trimStart();
    return `${before}\n\n${renderedBlock}\n\n${after}`;
  }
  // Fallback: insert right before "## 性格" if present, else append at end
  const marker = '\n## 性格';
  const mIdx = src.indexOf(marker);
  if (mIdx >= 0) {
    return `${src.slice(0, mIdx).trimEnd()}\n\n${renderedBlock}\n${src.slice(mIdx)}`;
  }
  return `${src.trimEnd()}\n\n${renderedBlock}\n`;
}

export function extractCurrentLoreSyncBlock(markdown) {
  const src = String(markdown || '');
  const startIdx = src.indexOf(LORE_SYNC_START);
  const endIdx = src.indexOf(LORE_SYNC_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    return src.slice(startIdx, endIdx + LORE_SYNC_END.length);
  }
  return '';
}

export async function syncAmiyaRoleCards({
  projectRoot,
  ownerQQ = '',
  allowFakeIp = false,
  dryRun = false,
  initFromTemplate = false
} = {}) {
  const root = String(projectRoot || process.cwd());
  const lore = await fetchLatestArknightsLore({ allowFakeIp });

  const templateCandidates = [
    path.join(root, 'roles', '阿米娅.example.md'),
    path.join(root, 'Basic', 'roles', '阿米娅.example.md')
  ];
  const templatePath = templateCandidates.find((p) => fs.existsSync(p)) || null;

  const targetPaths = [
    path.join(root, 'Basic', 'roles', '阿米娅.md'),
    path.join(root, 'roles', '阿米娅.md')
  ];

  const results = [];
  for (const filePath of targetPaths) {
    const exists = fs.existsSync(filePath);
    if (!exists && !initFromTemplate) {
      results.push({ path: filePath, status: 'skipped-missing' });
      continue;
    }

    let current = '';
    if (exists) {
      current = fs.readFileSync(filePath, 'utf8');
    } else if (templatePath) {
      current = fs.readFileSync(templatePath, 'utf8');
      const qq = String(ownerQQ || '').trim();
      if (qq) current = current.replace(/\{\{OWNER_QQ\}\}/g, qq);
    } else {
      results.push({ path: filePath, status: 'skipped-no-template' });
      continue;
    }

    const oldBlock = extractCurrentLoreSyncBlock(current);
    const updated = replaceLoreSyncBlock(current, lore.renderedBlock);
    const changed = updated !== current;

    if (!dryRun && (changed || !exists)) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      if (exists) {
        fs.writeFileSync(`${filePath}.bak`, current, 'utf8');
      }
      fs.writeFileSync(filePath, updated, 'utf8');
    }

    results.push({
      path: filePath,
      status: !exists ? (dryRun ? 'would-create' : 'created') : (changed ? (dryRun ? 'would-update' : 'updated') : 'up-to-date'),
      changed,
      previousBlock: oldBlock
    });
  }

  return {
    ok: true,
    dryRun,
    syncedAt: lore.syncedAt,
    latestMain: lore.latestMain,
    mainChapters: lore.mainChapters,
    recentSideStories: lore.recentSideStories,
    renderedBlock: lore.renderedBlock,
    files: results
  };
}

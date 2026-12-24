#!/usr/bin/env node
/**
 * 明日方舟阿米娅角色卡：根据 PRTS Wiki 最新游戏剧情一键同步脚本
 *
 * 用法：
 *   node scripts/update-amiya-lore.mjs --dry-run            # 仅预览 PRTS 最新主线与 SideStory
 *   node scripts/update-amiya-lore.mjs --apply              # 更新本地 Basic/roles/阿米娅.md & roles/阿米娅.md
 *   node scripts/update-amiya-lore.mjs --init --owner 12345 # 首次从开源模板生成本地阿米娅角色卡并同步最新剧情
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncAmiyaRoleCards } from '../Selectable/Arknights/lore-sync.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    apply: false,
    init: false,
    ownerQQ: '',
    allowFakeIp: false,
    configPath: process.env.QQ_BRIDGE_CONFIG_FILE || path.join(PROJECT_ROOT, 'config.json')
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') opts.apply = true;
    else if (a === '--dry-run') opts.apply = false;
    else if (a === '--init') { opts.init = true; opts.apply = true; }
    else if (a === '--allow-fake-ip') opts.allowFakeIp = true;
    else if (a === '--owner' && argv[i + 1]) { opts.ownerQQ = argv[++i]; }
    else if (a === '--config' && argv[i + 1]) { opts.configPath = argv[++i]; }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (fs.existsSync(opts.configPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(opts.configPath, 'utf8'));
      if (!opts.ownerQQ && cfg.ownerQQ) opts.ownerQQ = String(cfg.ownerQQ);
      if (cfg.webFetch?.allowFakeIp === true) opts.allowFakeIp = true;
    } catch {}
  }

  console.log('[amiya-lore-sync] 正在从 PRTS Wiki 获取最新明日方舟主线与 SideStory 进度...');
  const res = await syncAmiyaRoleCards({
    projectRoot: PROJECT_ROOT,
    ownerQQ: opts.ownerQQ,
    allowFakeIp: opts.allowFakeIp,
    dryRun: !opts.apply,
    initFromTemplate: opts.init
  });

  console.log('\n--- 最新剧情块预览 ---');
  console.log(res.renderedBlock);
  console.log('----------------------\n');

  for (const f of res.files) {
    console.log(`- ${f.path}: ${f.status}`);
  }

  if (!opts.apply) {
    console.log('\n当前为预览模式（--dry-run），未写入文件。如需写入请加上 --apply。');
  } else {
    console.log('\n✓ 同步完成（已有文件已自动备份为 .bak）。');
  }
}

main().catch((err) => {
  console.error('[amiya-lore-sync] 同步失败:', err?.message || err);
  process.exit(1);
});

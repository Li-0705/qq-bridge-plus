import fs from 'node:fs';
import path from 'node:path';

function beijingStamp(ts = Date.now()) {
  const iso = new Date(ts + 8 * 3600 * 1000).toISOString();
  return iso.slice(0, 19).replace('T', '_').replace(/:/g, '-');
}

export function beijingDay(ts = Date.now()) {
  return new Date(ts + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export function normalizeBackupConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    autoDaily: src.autoDaily !== false,
    keep: Math.max(1, Math.min(30, Number.isInteger(Number(src.keep)) ? Number(src.keep) : 7))
  };
}

function dirStats(dir) {
  let files = 0;
  let bytes = 0;
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) {
        files += 1;
        try { bytes += fs.statSync(full).size; } catch {}
      }
    }
  };
  try { walk(dir); } catch {}
  return { files, bytes };
}

export function listBackups(stateDir) {
  const root = path.join(stateDir, 'auto-backups');
  if (!fs.existsSync(root)) return [];
  const items = [];
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (!ent.isDirectory() || !ent.name.startsWith('backup-')) continue;
    const full = path.join(root, ent.name);
    const st = fs.statSync(full);
    const stats = dirStats(full);
    items.push({
      id: ent.name,
      at: st.mtimeMs,
      files: stats.files,
      bytes: stats.bytes
    });
  }
  return items.sort((a, b) => b.at - a.at);
}

export function runBackup({ configFile, stateDir, diaryRoot, keep = 7 } = {}) {
  const root = path.join(stateDir, 'auto-backups');
  fs.mkdirSync(root, { recursive: true });
  const id = `backup-${beijingStamp()}`;
  const dest = path.join(root, id);
  fs.mkdirSync(dest, { recursive: true });

  const copied = [];
  const copySafe = (src, relDest) => {
    if (!src || !fs.existsSync(src)) return;
    const target = path.join(dest, relDest);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(src, target);
    copied.push(relDest);
  };

  copySafe(configFile, 'config.json');
  const stateFiles = [
    'sessions.json', 'social-v2.json', 'current-role.json', 'mode.json',
    'stickers.json', 'slang.json', 'voice-tts-usage.json', 'greetings-state.json',
    'qzone-plugin-state.sqlite'
  ];
  for (const f of stateFiles) {
    copySafe(path.join(stateDir, f), path.join('state', f));
  }

  if (diaryRoot) {
    const fishDir = path.join(diaryRoot, 'Fish Diary');
    if (fs.existsSync(fishDir)) {
      for (const f of ['Fish Diary Notebook.txt', 'Fish Privy Diary Notebook.txt']) {
        copySafe(path.join(fishDir, f), path.join('diary', f));
      }
    }
  }

  // Prune old backups beyond keep
  const maxKeep = Math.max(1, Math.min(30, Number(keep) || 7));
  const all = listBackups(stateDir);
  let removed = 0;
  for (const old of all.slice(maxKeep)) {
    try {
      fs.rmSync(path.join(root, old.id), { recursive: true, force: true });
      removed += 1;
    } catch {}
  }

  const stats = dirStats(dest);
  return {
    ok: true,
    id,
    day: beijingDay(),
    files: copied.length,
    bytes: stats.bytes,
    removed,
    kept: Math.min(all.length, maxKeep)
  };
}

export async function buildHealthReport({ dshReady, botReady, cfg, stateDir, diaryRoot, moduleStates = [] } = {}) {
  const checks = [];
  const push = (name, level, detail) => checks.push({ name, level, detail });

  push('DSH Desktop 连接', dshReady ? 'ok' : 'err', dshReady ? `已就绪 (${cfg?.dsh?.baseUrl || ''})` : '未就绪或断线');
  push('SnowLuma OneBot 网关', botReady ? 'ok' : 'err', botReady ? `已连接 (${cfg?.snowluma?.wsUrl || ''})` : '未连接');

  const ff = String(cfg?.socialV2?.voice?.ffmpegPath || '').trim();
  const ffOk = ff ? fs.existsSync(ff) : false;
  push('FFmpeg（动图/语音转码）', ffOk ? 'ok' : 'warn', ffOk ? ff : '未配置显式路径（依赖 PATH）');

  const cloudUrl = String(cfg?.socialV2?.voice?.tts?.endpoints?.cloud || 'http://127.0.0.1:8767');
  let cloudOk = false;
  try {
    const r = await fetch(cloudUrl, { signal: AbortSignal.timeout(1200) });
    cloudOk = r.status > 0;
  } catch {}
  push('云端语音转发服务 (voxd)', cloudOk ? 'ok' : 'warn', cloudOk ? `在线 (${cloudUrl})` : `未启动 (${cloudUrl})`);

  const fileCheck = (label, filePath, required = true) => {
    if (filePath && fs.existsSync(filePath)) {
      const sz = fs.statSync(filePath).size;
      push(label, 'ok', `正常 (${(sz / 1024).toFixed(1)} KB)`);
    } else {
      push(label, required ? 'err' : 'warn', '文件不存在');
    }
  };
  fileCheck('DSH 会话映射 (sessions.json)', path.join(stateDir, 'sessions.json'), true);
  fileCheck('社交与共享记忆 (social-v2.json)', path.join(stateDir, 'social-v2.json'), true);
  fileCheck('QQ 空间插件库 (qzone-plugin-state.sqlite)', path.join(stateDir, 'qzone-plugin-state.sqlite'), false);
  if (diaryRoot) {
    fileCheck('鱼缸日常日记', path.join(diaryRoot, 'Fish Diary', 'Fish Diary Notebook.txt'), false);
  }

  const readyCount = moduleStates.filter((m) => m.state === 'ready').length;
  const badMods = moduleStates.filter((m) => m.state === 'unavailable').map((m) => m.id);
  push('可选模块装配', badMods.length === 0 ? 'ok' : 'warn', `就绪 ${readyCount}/${moduleStates.length}` + (badMods.length ? `（异常：${badMods.join(', ')}）` : ''));

  const backups = listBackups(stateDir);
  push('本地自动备份', backups.length > 0 ? 'ok' : 'warn', backups.length > 0 ? `共 ${backups.length} 份，最新：${backups[0].id}` : '尚未创建备份');

  return { ok: true, at: Date.now(), checks };
}

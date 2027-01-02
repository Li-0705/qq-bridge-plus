import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE_PROB = 0.3;
const DEFAULT_PITY_TURNS = 4;
const DEFAULT_KEEPALIVE_DAYS = 5;

export function createVoicePacingStore(stateDir) {
  const filePath = path.join(stateDir, 'voice-pacing.json');
  let cache = null;

  function load() {
    if (cache) return cache;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        cache = {
          version: 1,
          keys: parsed.keys && typeof parsed.keys === 'object' ? parsed.keys : {},
          minimaxKeepAlive: parsed.minimaxKeepAlive && typeof parsed.minimaxKeepAlive === 'object'
            ? parsed.minimaxKeepAlive
            : { lastApiCallAt: 0, lastKeepAliveAt: 0, voiceId: '' }
        };
        return cache;
      }
    } catch {}
    cache = {
      version: 1,
      keys: {},
      minimaxKeepAlive: { lastApiCallAt: 0, lastKeepAliveAt: 0, voiceId: '' }
    };
    return cache;
  }

  function save() {
    try {
      fs.mkdirSync(stateDir, { recursive: true });
      const tmp = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(cache, null, 2) + '\n', 'utf8');
      fs.renameSync(tmp, filePath);
    } catch {}
  }

  function ensureKey(key) {
    const doc = load();
    if (!doc.keys[key] || typeof doc.keys[key] !== 'object') {
      doc.keys[key] = { textStreak: 0, lastVoiceAt: 0 };
    }
    return doc.keys[key];
  }

  function onVoiceSent(key, at = Date.now()) {
    if (!String(key || '').startsWith('private:')) return;
    const entry = ensureKey(key);
    entry.textStreak = 0;
    entry.lastVoiceAt = at;
    save();
  }

  function onTextReply(key) {
    if (!String(key || '').startsWith('private:')) return;
    const entry = ensureKey(key);
    entry.textStreak = Math.min(50, (Number(entry.textStreak) || 0) + 1);
    save();
  }

  /**
   * 抽卡 + 保底判定（仅用于私聊唤醒提示）。
   */
  function rollPrivateVoiceHint(key, opts = {}) {
    if (!String(key || '').startsWith('private:')) return '';
    const baseProb = Number.isFinite(Number(opts.baseProb))
      ? Math.max(0, Math.min(1, Number(opts.baseProb)))
      : DEFAULT_BASE_PROB;
    const pityTurns = Number.isInteger(Number(opts.pityTurns)) && Number(opts.pityTurns) >= 1
      ? Number(opts.pityTurns)
      : DEFAULT_PITY_TURNS;
    const rand = typeof opts.rand === 'function' ? opts.rand() : Math.random();

    const entry = ensureKey(key);
    const streak = Number(entry.textStreak) || 0;

    if (streak >= pityTurns) {
      return `【本次语音节奏｜触发保底】你已经连续 ${streak} 轮纯打字了（保底阈值 ${pityTurns} 轮）。只要本轮不是报数据/列清单/长段解释，建议优先用 qq_send_voice 开口说一句短话（自然带 1~2 处语气词）。\n\n`;
    }
    if (rand < baseProb) {
      return `【本次语音节奏｜抽中开口（${Math.round(baseProb * 100)}%）】本轮抽中了语音机会（当前连打字 ${streak}/${pityTurns} 轮）。只要语境自然且不是列数据，可以用 qq_send_voice 开口回一句。\n\n`;
    }
    return `【本次语音节奏｜常规打字】本轮默认打字即可（当前保底进度 ${streak}/${pityTurns} 轮）；但如果遇到明显情绪波动（逛贴吧/小黑盒/空间看到特别触动的事、开心/安慰/害羞/被逗笑/早晚安）或博士发了语音/明确要求开口，可直接破例用 qq_send_voice。\n\n`;
  }

  function recordMinimaxApiCall(voiceId = '', { isKeepAlive = false, at = Date.now() } = {}) {
    const doc = load();
    doc.minimaxKeepAlive = doc.minimaxKeepAlive || {};
    doc.minimaxKeepAlive.lastApiCallAt = at;
    if (isKeepAlive) doc.minimaxKeepAlive.lastKeepAliveAt = at;
    if (voiceId) doc.minimaxKeepAlive.voiceId = String(voiceId);
    save();
  }

  function getMinimaxKeepAliveStatus(now = Date.now(), intervalDays = DEFAULT_KEEPALIVE_DAYS) {
    const doc = load();
    const ka = doc.minimaxKeepAlive || {};
    const lastAt = Number(ka.lastApiCallAt) || 0;
    const intervalMs = Math.max(1, Number(intervalDays) || DEFAULT_KEEPALIVE_DAYS) * 24 * 3600 * 1000;
    const expireMs = 7 * 24 * 3600 * 1000;
    const elapsedMs = lastAt > 0 ? Math.max(0, now - lastAt) : null;
    const due = lastAt === 0 || (elapsedMs !== null && elapsedMs >= intervalMs);
    const daysLeftBefore7d = elapsedMs === null
      ? null
      : Math.max(0, Math.round(((expireMs - elapsedMs) / (24 * 3600 * 1000)) * 10) / 10);
    return {
      lastApiCallAt: lastAt,
      lastKeepAliveAt: Number(ka.lastKeepAliveAt) || 0,
      voiceId: String(ka.voiceId || ''),
      intervalDays: Math.max(1, Number(intervalDays) || DEFAULT_KEEPALIVE_DAYS),
      due,
      daysLeftBefore7d
    };
  }

  return {
    onVoiceSent,
    onTextReply,
    rollPrivateVoiceHint,
    recordMinimaxApiCall,
    getMinimaxKeepAliveStatus
  };
}

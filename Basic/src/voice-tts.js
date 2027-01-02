// 本地 TTS 客户端：把一段文字变成「能交给 sendVoiceV2 的本地音频文件」。
//
// 只做一件事，且失败要**可读**——桥接那层会把它翻译成 502 交给模型，
// 模型据此决定「改回打字」而不是编一句「我发了语音」。
//
// 与 voxd 的契约见 ../voice/README.md：POST /v1/speak/file → wav 字节，
// X-Duration-Ms 是时长（毫秒），X-Cached 表示是否命中服务端缓存。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_BASE_URL = 'http://127.0.0.1:8765';

/** 按内容寻址：同一句话重复发不会在磁盘上堆文件（voxd 端也有缓存）。 */
export function ttsKey({ baseUrl, text, character, voice, style, cacheVersion }) {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify([baseUrl, cacheVersion ?? null, text, character ?? null, voice ?? null, style ?? null]))
    .digest('hex');
}

/** 从 wav 头算时长（本地命中缓存时没有响应头可用）。坏文件返回 0，不抛。 */
export function wavDurationMs(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) return 0;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return 0;
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ' && off + 20 <= buf.length) byteRate = buf.readUInt32LE(off + 16);
    if (id === 'data') {
      if (!byteRate || !size) return 0;
      return Math.round((size / byteRate) * 1000);
    }
    off += 8 + size + (size % 2);
  }
  return 0;
}

/**
 * @returns {Promise<{path:string,durationMs:number,cached:boolean}>}
 * @throws  Error（message 已可直接展示给模型/操作者）
 */
export async function synthesizeToFile({
  text,
  character = '',
  voice = '',
  style = null,
  baseUrl = DEFAULT_BASE_URL,
  timeoutMs = 60000,
  cacheVersion = null,
  outDir,
  fetchImpl = fetch
} = {}) {
  const say = String(text ?? '').trim();
  if (!say) throw new Error('要合成的内容是空的');
  if (!outDir) throw new Error('缺少 outDir（TTS 缓存目录）');
  fs.mkdirSync(outDir, { recursive: true });

  const url = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const key = ttsKey({ baseUrl: url, text: say, character, voice, style, cacheVersion });
  const file = path.join(outDir, `${key}.wav`);
  if (fs.existsSync(file)) {
    const st = fs.statSync(file);
    if (st.size > 44) return { path: file, durationMs: wavDurationMs(fs.readFileSync(file)), cached: true };
  }

  const body = { text: say, format: 'wav', sr: 24000, cache: true };
  if (character) body.character = String(character);
  if (voice) body.voice = String(voice);
  if (style && typeof style === 'object') body.style = style;

  let res;
  try {
    res = await fetchImpl(`${url}/v1/speak/file`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    const hint =
      error?.name === 'TimeoutError'
        ? `合成超时（>${Math.round(timeoutMs / 1000)}s）`
        : 'TTS 服务没起来（voxd 是否在运行？）';
    throw new Error(`${hint}：${error?.message ?? error}`);
  }

  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = j?.detail ?? j?.error ?? '';
    } catch {}
    throw new Error(`TTS 服务返回 ${res.status}${detail ? `：${detail}` : ''}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length <= 44) throw new Error('TTS 返回了空音频');

  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
  pruneCache(outDir);

  const dur = Number(res.headers.get('x-duration-ms')) || 0;
  return { path: file, durationMs: dur, cached: res.headers.get('x-cached') === '1' };
}

const MINIMAX_EMOTION_RULES = [
  [/\[(笑|轻笑|偷笑|大笑|哈哈|开心|高兴|愉快|兴奋)\]/, 'happy'],
  [/\[(叹气|轻叹|难过|伤心|失落|低落)\]/, 'sad'],
  [/\[(生气|愤怒|恼火)\]/, 'angry'],
  [/\[(害怕|紧张|慌张)\]/, 'fearful'],
  [/\[(惊讶|倒吸气|吃惊|震惊)\]/, 'surprised'],
  [/\[(小声|轻声|悄悄)\]/, 'whisper'],
  [/\[(温柔|认真|平静|温和)\]/, 'calm']
];

const MINIMAX_28_INTERJECTIONS = new Set([
  'laughs', 'chuckle', 'coughs', 'clear-throat', 'groans', 'breath', 'pant',
  'inhale', 'exhale', 'gasps', 'sniffs', 'sighs', 'snorts', 'burps',
  'lip-smacking', 'humming', 'hissing', 'emm', 'sneezes'
]);

const MINIMAX_ZH_TO_INTERJECTION = [
  [/\[(轻笑|笑|偷笑)\]/g, '(chuckle)'],
  [/\[(大笑|哈哈)\]/g, '(laughs)'],
  [/\[(叹气|轻叹)\]/g, '(sighs)'],
  [/\[(惊讶|倒吸气)\]/g, '(gasps)'],
  [/\[(嗯|思索|犹豫)\]/g, '(emm)'],
  [/\[(呼吸|换气)\]/g, '(breath)'],
  [/\[(呼气|松口气)\]/g, '(exhale)'],
  [/\[(吸气)\]/g, '(inhale)'],
  [/\[(轻咳|咳嗽)\]/g, '(coughs)'],
  [/\[(清嗓|清嗓子)\]/g, '(clear-throat)'],
  [/\[(哼歌|哼鸣)\]/g, '(humming)'],
  [/\[(吸鼻子)\]/g, '(sniffs)'],
  [/\[(停顿)\]/g, '<#0.5#>']
];

export function extractMinimaxEmotionAndText(rawText, model = 'speech-2.8-turbo') {
  const src = String(rawText ?? '').trim();
  const supports28 = /^speech-2\.8/i.test(String(model || '').trim());
  let emotion = '';
  let bestIdx = Infinity;
  for (const [re, emo] of MINIMAX_EMOTION_RULES) {
    const m = re.exec(src);
    if (m && m.index < bestIdx) { bestIdx = m.index; emotion = emo; }
  }
  let text = src;
  if (supports28) {
    for (const [re, tag] of MINIMAX_ZH_TO_INTERJECTION) {
      text = text.replace(re, ` ${tag} `);
    }
    // 保留合法的 speech-2.8 官方英文拟声标签；剔除非法英文括号标签，防止被当英文读出
    text = text.replace(/\(([a-z-]+)\)/gi, (_m, name) => {
      const low = String(name || '').toLowerCase();
      return MINIMAX_28_INTERJECTIONS.has(low) ? `(${low})` : ' ';
    });
  } else {
    // 非 2.8 模型不支持括号拟声标签，统一剥离避免读出英文
    text = text.replace(/\(([a-z-]+)\)/gi, (_m, name) =>
      MINIMAX_28_INTERJECTIONS.has(String(name || '').toLowerCase()) ? ' ' : _m
    );
  }
  // 清理剩余中文方括号情绪标记（如 [温柔] [小声] [认真]）
  const cleanText = text
    .replace(/\[[^\]]{1,12}\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { cleanText: cleanText || src, emotion };
}

/**
 * MiniMax T2A v2 直连合成（无需本地 Python 转发服务）。
 * POST https://api.minimaxi.com/v1/t2a_v2 → hex 编码 WAV → 写入本地缓存文件。
 */
export async function synthesizeMinimaxToFile({
  text,
  apiKey = '',
  groupId = '',
  baseUrl = 'https://api.minimaxi.com',
  model = 'speech-02-hd',
  voiceId = '',
  speed = 1.0,
  vol = 1.0,
  pitch = 0,
  timeoutMs = 60000,
  skipCache = false,
  outDir,
  fetchImpl = fetch
} = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('要合成的内容是空的');
  if (!outDir) throw new Error('缺少 outDir（TTS 缓存目录）');
  const keyStr = String(apiKey || '').trim();
  if (!keyStr) throw new Error('未配置 MiniMax API Key（请在控制台「语音」专栏填写）');
  const vid = String(voiceId || '').trim();
  if (!vid) throw new Error('未配置 MiniMax Voice ID（请在控制台「语音」专栏填写音色 ID）');

  fs.mkdirSync(outDir, { recursive: true });
  const mdl = String(model || 'speech-2.8-turbo').trim();
  const { cleanText, emotion } = extractMinimaxEmotionAndText(raw, mdl);
  const endpointBase = String(baseUrl || 'https://api.minimaxi.com').trim().replace(/\/+$/, '');
  const spd = Math.max(0.5, Math.min(2.0, Number.isFinite(Number(speed)) ? Number(speed) : 1.0));
  const v = Math.max(0.1, Math.min(10.0, Number.isFinite(Number(vol)) ? Number(vol) : 1.0));
  const pt = Math.max(-12, Math.min(12, Number.isInteger(Number(pitch)) ? Number(pitch) : 0));

  const cacheKey = ttsKey({
    baseUrl: `minimax:${endpointBase}:${mdl}`,
    text: cleanText,
    voice: vid,
    style: { speed: spd, vol: v, pitch: pt, emotion: emotion || null }
  });
  const file = path.join(outDir, `${cacheKey}.wav`);
  if (!skipCache && fs.existsSync(file)) {
    const st = fs.statSync(file);
    if (st.size > 44) return { path: file, durationMs: wavDurationMs(fs.readFileSync(file)), cached: true };
  }

  const qs = String(groupId || '').trim() ? `?GroupId=${encodeURIComponent(String(groupId).trim())}` : '';
  const url = `${endpointBase}/v1/t2a_v2${qs}`;
  const voiceSetting = { voice_id: vid, speed: spd, vol: v, pitch: pt };
  if (emotion) voiceSetting.emotion = emotion;

  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${keyStr}`
      },
      body: JSON.stringify({
        model: mdl,
        text: cleanText,
        stream: false,
        voice_setting: voiceSetting,
        audio_setting: {
          sample_rate: 32000,
          bitrate: 128000,
          format: 'wav',
          channel: 1
        }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    const hint = error?.name === 'TimeoutError'
      ? `MiniMax 合成超时（>${Math.round(timeoutMs / 1000)}s）`
      : '无法连接 MiniMax API';
    throw new Error(`${hint}：${error?.message ?? error}`);
  }

  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const msg = data?.base_resp?.status_msg || data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`MiniMax 返回错误：${msg}`);
  }
  const statusCode = data?.base_resp?.status_code;
  if (statusCode !== undefined && statusCode !== 0) {
    throw new Error(`MiniMax 业务错误 (${statusCode})：${data?.base_resp?.status_msg || '未知错误'}`);
  }
  const hexAudio = String(data?.data?.audio || '').trim();
  if (!hexAudio) throw new Error('MiniMax 未返回音频数据');
  const buf = Buffer.from(hexAudio, 'hex');
  if (buf.length <= 44) throw new Error('MiniMax 返回了空音频');

  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
  pruneCache(outDir);

  const dur = Number(data?.extra_info?.audio_length) || wavDurationMs(buf);
  return { path: file, durationMs: dur, cached: false };
}

/**
 * 合成缓存是有上限的：按字节数寻址意味着**每句新话都多一个文件**，长期跑会长到几万个。
 * 这里按 mtime 从旧到新删，直到回到水位以下（默认 400 个 / 150MB）。
 * 失败一律吞掉——缓存清理绝不能影响"这条语音能不能发出去"。
 */
export function pruneCache(dir, { maxFiles = 400, maxBytes = 150 * 1024 * 1024 } = {}) {
  let entries;
  try {
    entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.wav'))
      .map((e) => {
        const p = path.join(dir, e.name);
        try {
          const st = fs.statSync(p);
          return { p, size: st.size, at: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return { removed: 0, files: 0, bytes: 0 };
  }
  let total = entries.reduce((n, e) => n + e.size, 0);
  let count = entries.length;
  if (count <= maxFiles && total <= maxBytes) return { removed: 0, files: count, bytes: total };

  entries.sort((a, b) => a.at - b.at);
  let removed = 0;
  for (const e of entries) {
    if (count <= maxFiles && total <= maxBytes) break;
    try {
      fs.unlinkSync(e.p);
      count -= 1;
      total -= e.size;
      removed += 1;
    } catch {}
  }
  return { removed, files: count, bytes: total };
}

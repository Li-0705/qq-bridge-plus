import fs from 'node:fs';
import path from 'node:path';

export function beijingParts(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600 * 1000);
  const iso = d.toISOString();
  return {
    day: iso.slice(0, 10),         // YYYY-MM-DD
    mmdd: iso.slice(5, 10),        // MM-DD
    hhmm: iso.slice(11, 16),       // HH:mm
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes()
  };
}

function validHhmm(s, fallback) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || '').trim());
  return m ? `${m[1]}:${m[2]}` : fallback;
}

function hhmmToMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

export function normalizeGreetingsConfig(raw = {}, fallbackTarget = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const morning = src.morning && typeof src.morning === 'object' ? src.morning : {};
  const night = src.night && typeof src.night === 'object' ? src.night : {};
  const anniversaries = Array.isArray(src.anniversaries) ? src.anniversaries : [];

  return {
    enabled: src.enabled === true,
    target: String(src.target || fallbackTarget || '').trim(),
    skipIfActiveWithinMin: Math.max(0, Math.min(240, Number.isFinite(Number(src.skipIfActiveWithinMin)) ? Number(src.skipIfActiveWithinMin) : 30)),
    morning: {
      enabled: morning.enabled !== false,
      time: validHhmm(morning.time, '08:00'),
      modality: morning.modality === 'voice' ? 'voice' : 'text',
      text: String(morning.text || '早上好，新的一天开始啦，记得吃早饭哦').trim().slice(0, 200)
    },
    night: {
      enabled: night.enabled === true,
      time: validHhmm(night.time, '23:00'),
      modality: night.modality === 'voice' ? 'voice' : 'text',
      text: String(night.text || '夜深了，早点休息吧，晚安').trim().slice(0, 200)
    },
    anniversaries: anniversaries
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({
        date: /^\d{2}-\d{2}$/.test(String(a.date || '').trim()) ? String(a.date).trim() : '',
        time: validHhmm(a.time, '09:00'),
        title: String(a.title || '').trim().slice(0, 40),
        modality: a.modality === 'voice' ? 'voice' : 'text',
        text: String(a.text || '').trim().slice(0, 200)
      }))
      .filter((a) => a.date && a.text)
      .slice(0, 30)
  };
}

export function createGreetingsStore(stateDir) {
  const filePath = path.join(stateDir, 'greetings-state.json');

  function read() {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (raw && typeof raw === 'object') return raw;
    } catch {}
    return { version: 1, sent: {}, history: [] };
  }

  function save(doc) {
    fs.mkdirSync(stateDir, { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, filePath);
  }

  return {
    read,
    wasSent(slotKey, day) {
      const doc = read();
      return doc.sent?.[slotKey] === day;
    },
    markSent(slotKey, day, meta = {}) {
      const doc = read();
      doc.sent = doc.sent || {};
      doc.sent[slotKey] = day;
      doc.history = Array.isArray(doc.history) ? doc.history : [];
      doc.history.unshift({ at: Date.now(), day, slotKey, ...meta });
      doc.history = doc.history.slice(0, 40);
      save(doc);
      return doc;
    }
  };
}

/**
 * Pure planner: decide which greeting slots are due right now (within a 15-minute window after scheduled time).
 */
export function findDueGreetings({ config, store, now = Date.now(), lastChatAt = 0 } = {}) {
  if (!config || config.enabled !== true || !config.target) return [];
  const { day, mmdd, minutes } = beijingParts(now);
  const quietMs = (Number(config.skipIfActiveWithinMin) || 0) * 60 * 1000;
  const recentlyActive = quietMs > 0 && lastChatAt > 0 && (now - lastChatAt) < quietMs;

  const due = [];
  const checkSlot = (slotKey, slot, isAnniversary = false) => {
    if (!slot || !slot.text) return;
    if (!isAnniversary && slot.enabled !== true) return;
    if (store.wasSent(slotKey, day)) return;
    const schedMin = hhmmToMinutes(slot.time);
    const diff = minutes - schedMin;
    if (diff < 0 || diff > 15) return;
    if (!isAnniversary && recentlyActive) return;
    due.push({
      slotKey,
      day,
      target: config.target,
      modality: slot.modality === 'voice' ? 'voice' : 'text',
      text: slot.text,
      title: slot.title || slotKey
    });
  };

  checkSlot('morning', config.morning, false);
  checkSlot('night', config.night, false);
  for (let i = 0; i < (config.anniversaries || []).length; i++) {
    const ann = config.anniversaries[i];
    if (ann.date === mmdd) {
      checkSlot(`anniversary:${ann.date}:${i}`, ann, true);
    }
  }
  return due;
}

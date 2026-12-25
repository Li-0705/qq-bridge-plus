import fs from 'node:fs';
import path from 'node:path';

const MORNING_RE = /早安|早上好|早呀|早啊|起来了|起床了|早饭/;
const NIGHT_RE = /晚安|早点睡|去睡了|睡觉了|休息吧|好梦/;

function beijingInfo(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600 * 1000);
  const iso = d.toISOString();
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return {
    day: iso.slice(0, 10),
    hhmm: iso.slice(11, 16),
    weekday: weekdays[d.getUTCDay()],
    hour: h,
    minutes: h * 60 + m
  };
}

function formatMinOfDay(min) {
  const norm = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = String(Math.floor(norm / 60)).padStart(2, '0');
  const m = String(norm % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function median(nums) {
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function createHabitTracker(stateDir) {
  const filePath = path.join(stateDir, 'user-habits.json');
  let cache = null;

  function load() {
    if (cache) return cache;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.keys) {
        cache = parsed;
        return cache;
      }
    } catch {}
    cache = { version: 1, keys: {} };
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

  function ensureEntry(key) {
    const doc = load();
    if (!doc.keys[key] || typeof doc.keys[key] !== 'object') {
      doc.keys[key] = { days: {}, greeted: {} };
    }
    return doc.keys[key];
  }

  function pruneOldDays(entry) {
    const dayKeys = Object.keys(entry.days || {}).sort();
    if (dayKeys.length > 14) {
      for (const old of dayKeys.slice(0, dayKeys.length - 14)) {
        delete entry.days[old];
      }
    }
    const greetKeys = Object.keys(entry.greeted || {}).sort();
    if (greetKeys.length > 7) {
      for (const old of greetKeys.slice(0, greetKeys.length - 7)) {
        delete entry.greeted[old];
      }
    }
  }

  function markGreetingText(entry, day, text) {
    const t = String(text || '');
    if (!t) return false;
    let changed = false;
    entry.greeted[day] = entry.greeted[day] || {};
    if (MORNING_RE.test(t) && !entry.greeted[day].morning) {
      entry.greeted[day].morning = true;
      changed = true;
    }
    if (NIGHT_RE.test(t) && !entry.greeted[day].night) {
      entry.greeted[day].night = true;
      changed = true;
    }
    return changed;
  }

  function recordIncoming(key, text = '', ts = Date.now()) {
    if (!String(key || '').startsWith('private:')) return;
    const entry = ensureEntry(key);
    const info = beijingInfo(ts);
    const dayRec = entry.days[info.day] || (entry.days[info.day] = {});

    // Wake window: 05:00 - 13:00
    if (info.hour >= 5 && info.hour < 13) {
      if (dayRec.firstMorningMin === undefined || info.minutes < dayRec.firstMorningMin) {
        dayRec.firstMorningMin = info.minutes;
      }
    }
    // Night / sleep window: 20:00 - 23:59 (same day) or 00:00 - 04:00 (counts as previous night > 1440)
    if (info.hour >= 20) {
      if (dayRec.lastNightMin === undefined || info.minutes > dayRec.lastNightMin) {
        dayRec.lastNightMin = info.minutes;
      }
    } else if (info.hour < 4) {
      const prevInfo = beijingInfo(ts - 12 * 3600 * 1000);
      const prevRec = entry.days[prevInfo.day] || (entry.days[prevInfo.day] = {});
      const shifted = 1440 + info.minutes;
      if (prevRec.lastNightMin === undefined || shifted > prevRec.lastNightMin) {
        prevRec.lastNightMin = shifted;
      }
    }

    markGreetingText(entry, info.day, text);
    pruneOldDays(entry);
    save();
  }

  function recordOutgoing(key, text = '', ts = Date.now()) {
    if (!String(key || '').startsWith('private:')) return;
    const entry = ensureEntry(key);
    const info = beijingInfo(ts);
    if (markGreetingText(entry, info.day, text)) {
      pruneOldDays(entry);
      save();
    }
  }

  function formatHabitHint(key, now = Date.now()) {
    const entry = ensureEntry(key);
    const info = beijingInfo(now);
    const days = Object.values(entry.days || {});
    const wakes = days.map((d) => d.firstMorningMin).filter((n) => Number.isFinite(n));
    const sleeps = days.map((d) => d.lastNightMin).filter((n) => Number.isFinite(n));
    const medWake = median(wakes);
    const medSleep = median(sleeps);
    const todayGreet = entry.greeted?.[info.day] || {};

    const habitParts = [];
    if (medWake !== null) habitParts.push(`近期通常在 ${formatMinOfDay(medWake)} 左右起床活跃（样本 ${wakes.length} 天）`);
    if (medSleep !== null) habitParts.push(`近期通常在 ${formatMinOfDay(medSleep)} 左右睡前安静（样本 ${sleeps.length} 天）`);
    const habitLine = habitParts.length
      ? habitParts.join('；')
      : '作息样本还在积累中（可结合当前时间与你的感觉自然判断）';

    const greetStatus = [
      `今天早安：${todayGreet.morning ? '已互相问候过（不必重复道早安）' : '尚未道过早安'}`,
      `今晚晚安：${todayGreet.night ? '已道过晚安（不必再打扰）' : '尚未道晚安'}`
    ].join('；');

    return `当前北京时间：${info.day} ${info.hhmm}（${info.weekday}）\n对方近期作息习惯：${habitLine}\n今日问候状态：${greetStatus}`;
  }

  return { recordIncoming, recordOutgoing, formatHabitHint };
}

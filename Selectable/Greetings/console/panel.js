(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }

  function setMsg(text, kind) {
    var el = $('greetMsg');
    if (!el) return;
    el.textContent = text;
    el.className = 'meta' + (kind ? ' ' + kind : '');
  }

  function formatAnniversaries(list) {
    return (list || []).map(function (a) {
      return [a.date, a.time || '09:00', a.title || '', a.modality || 'text', a.text || ''].join(' | ');
    }).join('\n');
  }

  function parseAnniversaries(raw) {
    var out = [];
    String(raw || '').split(/\r?\n/).forEach(function (line) {
      var s = line.trim();
      if (!s || s.startsWith('#')) return;
      var parts = s.split('|').map(function (x) { return x.trim(); });
      if (parts.length >= 5) {
        out.push({ date: parts[0], time: parts[1], title: parts[2], modality: parts[3] === 'voice' ? 'voice' : 'text', text: parts.slice(4).join(' | ') });
      }
    });
    return out;
  }

  function render(data) {
    var c = (data && data.config) || {};
    var m = c.morning || {};
    var n = c.night || {};
    if ($('greetEnabled')) $('greetEnabled').checked = !!c.enabled;
    if ($('greetTarget')) $('greetTarget').value = c.target || data.defaultTarget || '';
    if ($('greetSkipMin')) $('greetSkipMin').value = String(c.skipIfActiveWithinMin ?? 30);
    if ($('greetMorningOn')) $('greetMorningOn').checked = !!m.enabled;
    if ($('greetMorningTime')) $('greetMorningTime').value = m.time || '08:00';
    if ($('greetMorningMode')) $('greetMorningMode').value = m.modality === 'voice' ? 'voice' : 'text';
    if ($('greetMorningText')) $('greetMorningText').value = m.text || '';
    if ($('greetNightOn')) $('greetNightOn').checked = !!n.enabled;
    if ($('greetNightTime')) $('greetNightTime').value = n.time || '23:00';
    if ($('greetNightMode')) $('greetNightMode').value = n.modality === 'voice' ? 'voice' : 'text';
    if ($('greetNightText')) $('greetNightText').value = n.text || '';
    if ($('greetAnniversaries')) $('greetAnniversaries').value = formatAnniversaries(c.anniversaries);

    var hBox = $('greetHistoryTable');
    var hist = (data && data.state && data.state.history) || [];
    if (hBox) {
      if (!hist.length) {
        hBox.innerHTML = '<div class="meta">暂无自动发送记录</div>';
      } else {
        hBox.innerHTML = '<table><tr><th>日期</th><th>项目</th><th>形式</th><th>目标</th><th>内容</th></tr>'
          + hist.slice(0, 15).map(function (row) {
            return '<tr><td>' + esc(row.day || '') + '</td><td>' + esc(row.slotKey || '') + '</td><td>' + esc(row.modality || '') + '</td><td>' + esc(row.target || '') + '</td><td>' + esc(row.text || '') + '</td></tr>';
          }).join('')
          + '</table>';
      }
    }
  }

  async function loadStatus() {
    try {
      var r = await api('/api/greetings/status');
      render(r);
      setMsg('');
    } catch (e) {
      setMsg('读取失败：' + (e.message || e), 'err');
    }
  }

  async function saveConfig() {
    setMsg('保存中…');
    try {
      var payload = {
        enabled: !!$('greetEnabled').checked,
        target: $('greetTarget').value.trim(),
        skipIfActiveWithinMin: Number($('greetSkipMin').value) || 0,
        morning: {
          enabled: !!$('greetMorningOn').checked,
          time: $('greetMorningTime').value.trim(),
          modality: $('greetMorningMode').value,
          text: $('greetMorningText').value.trim()
        },
        night: {
          enabled: !!$('greetNightOn').checked,
          time: $('greetNightTime').value.trim(),
          modality: $('greetNightMode').value,
          text: $('greetNightText').value.trim()
        },
        anniversaries: parseAnniversaries($('greetAnniversaries').value)
      };
      await api('/api/greetings/config', 'POST', payload);
      setMsg('✓ 定时问候配置已保存并立即生效', 'ok');
      await loadStatus();
    } catch (e) {
      setMsg('保存失败：' + (e.message || e), 'err');
    }
  }

  async function testSlot(slot) {
    setMsg('正在发送测试问候…');
    try {
      var r = await api('/api/greetings/test', 'POST', { slot: slot });
      setMsg('✓ 测试已发送（' + (r.modality || 'text') + ' → ' + (r.target || '') + '）', 'ok');
      await loadStatus();
    } catch (e) {
      setMsg('测试发送失败：' + (e.message || e), 'err');
    }
  }

  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    if ($('greetSaveBtn')) $('greetSaveBtn').addEventListener('click', saveConfig);
    if ($('greetReloadBtn')) $('greetReloadBtn').addEventListener('click', loadStatus);
    if ($('greetTestMorning')) $('greetTestMorning').addEventListener('click', function () { testSlot('morning'); });
    if ($('greetTestNight')) $('greetTestNight').addEventListener('click', function () { testSlot('night'); });
  }

  if (window.qqbConsoleShell && typeof window.qqbConsoleShell.registerPage === 'function') {
    window.qqbConsoleShell.registerPage('greetings', {
      getView: function () {
        return {
          title: '定时问候',
          subtitle: '早晚安与纪念日自动问候。',
          description: '配置早安、晚安与自定义纪念日定时提醒，支持文字或云端语音，带近期对话防打扰。'
        };
      },
      mount: mount,
      enter: function () { loadStatus(); }
    });
  }
})();

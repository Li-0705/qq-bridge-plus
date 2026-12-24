(function () {
  'use strict';

  var lastAudioUrl = '';

  function $(id) { return document.getElementById(id); }

  function setMsg(id, text, kind) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'meta' + (kind ? ' ' + kind : '');
  }

  function renderStatus(data) {
    var box = $('voiceTtsStatusTable');
    if (!box) return;
    var tts = (data && data.tts) || {};
    var cloudBadge = tts.cloudOnline ? '<b style="color:#16a34a">在线</b>' : '<b style="color:#dc2626">未启动</b>';
    var localBadge = tts.localOnline ? '<b style="color:#16a34a">在线</b>' : '未启动';
    var rows = [
      ['语音总开关', data.enabled ? '<b>已开启</b>' : '已关闭'],
      ['AI 发语音工具 (qq_send_voice)', data.sendVoiceTool ? '<b>已开启</b>' : '已关闭'],
      ['当前合成路由', tts.route === 'local' ? '本地语音 (8765)' : '<b>云端语音 (8767)</b>'],
      ['云端语音服务状态', cloudBadge + ' （' + esc(tts.cloudUrl || '') + '）'],
      ['本地语音服务状态', localBadge + ' （' + esc(tts.localUrl || '') + '）'],
      ['FFmpeg 路径', esc(data.ffmpegPath || 'PATH 默认')]
    ];
    box.innerHTML = '<table><tr><th>项目</th><th>当前状态</th></tr>'
      + rows.map(function (r) { return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>'; }).join('')
      + '</table>';

    if ($('voiceTtsEnabled')) $('voiceTtsEnabled').checked = !!data.enabled;
    if ($('voiceTtsSendTool')) $('voiceTtsSendTool').checked = !!data.sendVoiceTool;
    if ($('voiceTtsRoute')) $('voiceTtsRoute').value = tts.route === 'local' ? 'local' : 'cloud';
    if ($('voiceTtsCloudUrl')) $('voiceTtsCloudUrl').value = tts.cloudUrl || 'http://127.0.0.1:8767';
    if ($('voiceTtsLocalUrl')) $('voiceTtsLocalUrl').value = tts.localUrl || 'http://127.0.0.1:8765';
    if ($('voiceTtsVolume')) $('voiceTtsVolume').value = String(data.defaultVolume ?? 1);
    if ($('voiceTtsMaxPerMin')) $('voiceTtsMaxPerMin').value = String(data.maxPerMinute ?? 2);
    if ($('voiceTtsMaxPerHour')) $('voiceTtsMaxPerHour').value = String(data.maxPerHour ?? 10);
    if ($('voiceTtsTestTarget') && !$('voiceTtsTestTarget').value && data.defaultTarget) {
      $('voiceTtsTestTarget').value = data.defaultTarget;
    }
  }

  async function loadVoiceStatus() {
    try {
      var r = await api('/api/voice/tts/status');
      renderStatus(r);
      setMsg('voiceTtsStartMsg', '');
    } catch (e) {
      setMsg('voiceTtsStartMsg', '读取状态失败：' + (e.message || e), 'err');
    }
  }

  async function saveVoiceConfig() {
    setMsg('voiceTtsSaveMsg', '保存中…');
    try {
      var payload = {
        enabled: !!$('voiceTtsEnabled').checked,
        sendVoiceTool: !!$('voiceTtsSendTool').checked,
        route: $('voiceTtsRoute').value,
        cloudUrl: $('voiceTtsCloudUrl').value.trim(),
        localUrl: $('voiceTtsLocalUrl').value.trim(),
        defaultVolume: Number($('voiceTtsVolume').value) || 1,
        maxPerMinute: Number($('voiceTtsMaxPerMin').value) || 2,
        maxPerHour: Number($('voiceTtsMaxPerHour').value) || 10
      };
      await api('/api/voice/tts/config', 'POST', payload);
      setMsg('voiceTtsSaveMsg', '✓ 已保存并生效', 'ok');
      await loadVoiceStatus();
    } catch (e) {
      setMsg('voiceTtsSaveMsg', '保存失败：' + (e.message || e), 'err');
    }
  }

  async function startCloudTts() {
    setMsg('voiceTtsStartMsg', '正在拉起云端语音服务…');
    try {
      var r = await api('/api/voice/tts/start', 'POST', {});
      setMsg('voiceTtsStartMsg', '✓ ' + (r.message || '已启动，稍后点刷新状态'), 'ok');
      setTimeout(loadVoiceStatus, 6000);
    } catch (e) {
      setMsg('voiceTtsStartMsg', '启动失败：' + (e.message || e), 'err');
    }
  }

  async function previewTts() {
    var text = ($('voiceTtsTestText') && $('voiceTtsTestText').value || '').trim();
    if (!text) { setMsg('voiceTtsTestMsg', '请先输入测试台词', 'err'); return; }
    setMsg('voiceTtsTestMsg', '正在合成语音…');
    try {
      var headers = { 'Content-Type': 'application/json', 'x-console-admin': '1' };
      var tok = '';
      try { tok = localStorage.getItem('consoleToken') || ''; } catch (_) {}
      if (tok) headers['x-console-token'] = tok;
      var res = await fetch('/api/voice/tts/preview', {
        method: 'POST',
        headers: headers,
        credentials: 'same-origin',
        body: JSON.stringify({ text: text, route: $('voiceTtsRoute').value })
      });
      if (!res.ok) {
        var errJson = await res.json().catch(function () { return {}; });
        throw new Error(errJson.error || ('HTTP ' + res.status));
      }
      var blob = await res.blob();
      if (lastAudioUrl) URL.revokeObjectURL(lastAudioUrl);
      lastAudioUrl = URL.createObjectURL(blob);
      var player = $('voiceTtsPlayer');
      if (player) {
        player.src = lastAudioUrl;
        player.style.display = 'block';
        player.play().catch(function () {});
      }
      var dur = res.headers.get('X-Duration-Ms') || '?';
      setMsg('voiceTtsTestMsg', '✓ 合成成功（时长 ' + dur + 'ms）', 'ok');
    } catch (e) {
      setMsg('voiceTtsTestMsg', '试听失败：' + (e.message || e), 'err');
    }
  }

  async function sendTestVoice() {
    var text = ($('voiceTtsTestText') && $('voiceTtsTestText').value || '').trim();
    var target = ($('voiceTtsTestTarget') && $('voiceTtsTestTarget').value || '').trim();
    if (!text) { setMsg('voiceTtsTestMsg', '请先输入测试台词', 'err'); return; }
    if (!target) { setMsg('voiceTtsTestMsg', '请填写发送目标（如 private:QQ号）', 'err'); return; }
    setMsg('voiceTtsTestMsg', '正在合成并发送到 QQ…');
    try {
      var r = await api('/api/voice/send', 'POST', {
        target: target,
        text: text,
        route: $('voiceTtsRoute').value,
        verify: true
      });
      setMsg('voiceTtsTestMsg', '✓ 已发送到 ' + target + (r.verified ? '（已回读确认落地）' : '（已发出）'), 'ok');
    } catch (e) {
      setMsg('voiceTtsTestMsg', '发送失败：' + (e.message || e), 'err');
    }
  }

  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    if ($('voiceTtsRefresh')) $('voiceTtsRefresh').addEventListener('click', loadVoiceStatus);
    if ($('voiceTtsSave')) $('voiceTtsSave').addEventListener('click', saveVoiceConfig);
    if ($('voiceTtsStartCloud')) $('voiceTtsStartCloud').addEventListener('click', startCloudTts);
    if ($('voiceTtsPreviewBtn')) $('voiceTtsPreviewBtn').addEventListener('click', previewTts);
    if ($('voiceTtsSendTestBtn')) $('voiceTtsSendTestBtn').addEventListener('click', sendTestVoice);
  }

  if (window.qqbConsoleShell && typeof window.qqbConsoleShell.registerPage === 'function') {
    window.qqbConsoleShell.registerPage('voice', {
      getView: function () {
        return {
          title: '语音',
          subtitle: '云端实时语音与发声设置。',
          description: '管理语音总开关、AI 发语音工具、云端/本地 TTS 地址与限流，并支持一键试听与试发到 QQ。'
        };
      },
      mount: mount,
      enter: function () { loadVoiceStatus(); }
    });
  }
})();

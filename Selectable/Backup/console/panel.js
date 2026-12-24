(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }

  function setMsg(id, text, kind) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'meta' + (kind ? ' ' + kind : '');
  }

  function levelBadge(level) {
    if (level === 'ok') return '<b style="color:#16a34a">正常</b>';
    if (level === 'warn') return '<b style="color:#d97706">提醒</b>';
    return '<b style="color:#dc2626">异常</b>';
  }

  function render(data) {
    var hBox = $('backupHealthTable');
    var checks = (data && data.health && data.health.checks) || [];
    if (hBox) {
      hBox.innerHTML = '<table><tr><th>检查项</th><th>状态</th><th>详情</th></tr>'
        + checks.map(function (c) {
          return '<tr><td>' + esc(c.name) + '</td><td>' + levelBadge(c.level) + '</td><td>' + esc(c.detail) + '</td></tr>';
        }).join('')
        + '</table>';
    }

    var cfg = (data && data.config) || {};
    if ($('backupAutoDaily')) $('backupAutoDaily').checked = cfg.autoDaily !== false;
    if ($('backupKeep')) $('backupKeep').value = String(cfg.keep ?? 7);

    var lBox = $('backupListTable');
    var list = (data && data.backups) || [];
    if (lBox) {
      if (!list.length) {
        lBox.innerHTML = '<div class="meta">尚未生成备份，可点击上方「立即执行一键备份」。</div>';
      } else {
        lBox.innerHTML = '<table><tr><th>备份目录</th><th>文件数</th><th>总大小</th></tr>'
          + list.map(function (b) {
            return '<tr><td><code>' + esc(b.id) + '</code></td><td>' + esc(b.files) + '</td><td>' + esc((b.bytes / 1024).toFixed(1) + ' KB') + '</td></tr>';
          }).join('')
          + '</table>';
      }
    }
  }

  async function loadStatus() {
    setMsg('backupHealthMsg', '体检中…');
    try {
      var r = await api('/api/backup/status');
      render(r);
      setMsg('backupHealthMsg', '✓ 已更新', 'ok');
    } catch (e) {
      setMsg('backupHealthMsg', '读取失败：' + (e.message || e), 'err');
    }
  }

  async function saveConfig() {
    setMsg('backupMsg', '保存中…');
    try {
      await api('/api/backup/config', 'POST', {
        autoDaily: !!$('backupAutoDaily').checked,
        keep: Number($('backupKeep').value) || 7
      });
      setMsg('backupMsg', '✓ 备份策略已保存', 'ok');
      await loadStatus();
    } catch (e) {
      setMsg('backupMsg', '保存失败：' + (e.message || e), 'err');
    }
  }

  async function runBackupNow() {
    setMsg('backupMsg', '正在备份核心数据…');
    try {
      var r = await api('/api/backup/run', 'POST', {});
      setMsg('backupMsg', '✓ 备份完成：' + r.id + '（' + r.files + ' 个文件，' + (r.bytes / 1024).toFixed(1) + ' KB）', 'ok');
      await loadStatus();
    } catch (e) {
      setMsg('backupMsg', '备份失败：' + (e.message || e), 'err');
    }
  }

  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    if ($('backupRefreshBtn')) $('backupRefreshBtn').addEventListener('click', loadStatus);
    if ($('backupSaveBtn')) $('backupSaveBtn').addEventListener('click', saveConfig);
    if ($('backupRunNowBtn')) $('backupRunNowBtn').addEventListener('click', runBackupNow);
  }

  if (window.qqbConsoleShell && typeof window.qqbConsoleShell.registerPage === 'function') {
    window.qqbConsoleShell.registerPage('backup', {
      getView: function () {
        return {
          title: '备份与体检',
          subtitle: '核心记忆一键备份与系统健康体检。',
          description: '检查 DSH、SnowLuma、FFmpeg、云端语音与记忆文件健康状态，支持一键及每日自动备份核心数据。'
        };
      },
      mount: mount,
      enter: function () { loadStatus(); }
    });
  }
})();

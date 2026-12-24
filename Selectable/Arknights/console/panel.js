(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }

  function setMsg(id, text, kind) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'meta' + (kind ? ' ' + kind : '');
  }

  async function loadStatus() {
    try {
      var r = await api('/api/arknights/status');
      if ($('akEnabled')) $('akEnabled').checked = r.enabled !== false;
      setMsg('akSaveMsg', '');
    } catch (e) {
      setMsg('akSaveMsg', '读取失败：' + (e.message || e), 'err');
    }
  }

  async function saveConfig() {
    setMsg('akSaveMsg', '保存中…');
    try {
      await api('/api/arknights/config', 'POST', { enabled: !!$('akEnabled').checked });
      setMsg('akSaveMsg', '✓ 已保存并立即生效', 'ok');
    } catch (e) {
      setMsg('akSaveMsg', '保存失败：' + (e.message || e), 'err');
    }
  }

  async function runTest(action) {
    var query = ($('akQuery') && $('akQuery').value || '').trim();
    var section = ($('akSection') && $('akSection').value || '').trim();
    if (!query) { setMsg('akTestMsg', '请先输入关键词或词条名', 'err'); return; }
    setMsg('akTestMsg', '正在查询 PRTS Wiki…');
    var pre = $('akResult');
    if (pre) pre.style.display = 'none';
    try {
      var r = await api('/api/arknights/test', 'POST', { action: action, query: query, section: section });
      if (action === 'search') {
        var lines = (r.items || []).map(function (it, idx) {
          return (idx + 1) + '. ' + it.title + '\n   ' + it.snippet + '\n   ' + it.url;
        });
        if (pre) {
          pre.textContent = lines.length ? lines.join('\n\n') : '未搜到相关词条';
          pre.style.display = 'block';
        }
        setMsg('akTestMsg', '✓ 找到 ' + (r.count || 0) + ' 条词条' + (r.cached ? '（缓存）' : ''), 'ok');
      } else {
        if (pre) {
          pre.textContent = (r.title ? ('【' + r.title + '】 ' + r.url + '\n\n') : '') + (r.content || r.error || '');
          pre.style.display = 'block';
        }
        setMsg('akTestMsg', r.ok ? ('✓ 读取成功：' + r.title + (r.cached ? '（缓存）' : '')) : ('未找到：' + r.error), r.ok ? 'ok' : 'err');
      }
    } catch (e) {
      setMsg('akTestMsg', '查询失败：' + (e.message || e), 'err');
    }
  }

  async function runLoreSync(apply) {
    setMsg('akLoreMsg', apply ? '正在拉取 PRTS 最新剧情并更新角色卡…' : '正在从 PRTS Wiki 检查最新主线与 SideStory…');
    var pre = $('akLoreResult');
    if (pre) pre.style.display = 'none';
    try {
      var endpoint = apply ? '/api/arknights/lore/sync' : '/api/arknights/lore/check';
      var r = await api(endpoint, 'POST', { initFromTemplate: !!apply });
      if (!r || r.ok === false) {
        throw new Error((r && r.error) || '接口返回异常');
      }
      var fileLines = (r.files || []).map(function (f) { return '- ' + f.path + ' : ' + f.status; });
      var preview = (r.renderedBlock || '') + (fileLines.length ? ('\n\n文件状态：\n' + fileLines.join('\n')) : '');
      if (pre) {
        pre.textContent = preview;
        pre.style.display = 'block';
      }
      var mainTitle = (r.latestMain && r.latestMain.title) ? ('《' + r.latestMain.title + '》') : '未知';
      setMsg(
        'akLoreMsg',
        apply
          ? ('✓ 已同步至最新剧情（主线 ' + mainTitle + '，下一条消息即生效）')
          : ('✓ PRTS 最新主线：' + mainTitle + '（点击「一键更新」写入角色卡）'),
        'ok'
      );
    } catch (e) {
      setMsg('akLoreMsg', '同步失败：' + (e.message || e), 'err');
    }
  }

  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    if ($('akSaveBtn')) $('akSaveBtn').addEventListener('click', saveConfig);
    if ($('akSearchBtn')) $('akSearchBtn').addEventListener('click', function () { runTest('search'); });
    if ($('akReadBtn')) $('akReadBtn').addEventListener('click', function () { runTest('wiki'); });
    if ($('akLoreCheckBtn')) $('akLoreCheckBtn').addEventListener('click', function () { runLoreSync(false); });
    if ($('akLoreSyncBtn')) $('akLoreSyncBtn').addEventListener('click', function () { runLoreSync(true); });
  }

  if (window.qqbConsoleShell && typeof window.qqbConsoleShell.registerPage === 'function') {
    window.qqbConsoleShell.registerPage('arknights', {
      getView: function () {
        return {
          title: '方舟资料',
          subtitle: '明日方舟 PRTS Wiki 只读资料速查。',
          description: '接入 PRTS MediaWiki API，供 AI 查干员精二材料、技能、关卡与最新剧情，支持在控制台直接试查。'
        };
      },
      mount: mount,
      enter: function () { loadStatus(); }
    });
  }
})();

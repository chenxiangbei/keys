'use strict';

(function () {
  const CLIP_CLEAR_MS = 30000;

  // ---------- DOM ----------
  const bootEl = document.getElementById('boot');
  const appEl = document.getElementById('app');
  const fileChip = document.getElementById('fileChip');
  const saveState = document.getElementById('saveState');
  const searchInput = document.getElementById('searchInput');
  const btnNew = document.getElementById('btnNew');
  const btnEmptyNew = document.getElementById('btnEmptyNew');
  const btnFolder = document.getElementById('btnFolder');
  const btnImport = document.getElementById('btnImport');
  const btnExport = document.getElementById('btnExport');
  const loadError = document.getElementById('loadError');
  const countText = document.getElementById('countText');
  const entryList = document.getElementById('entryList');
  const emptyBox = document.getElementById('emptyBox');
  const emptyText = document.getElementById('emptyText');
  const entryTpl = document.getElementById('entryTpl');

  const modalOverlay = document.getElementById('modalOverlay');
  const formHeading = document.getElementById('formHeading');
  const entryForm = document.getElementById('entryForm');
  const fTitle = document.getElementById('fTitle');
  const fUsername = document.getElementById('fUsername');
  const fPassword = document.getElementById('fPassword');
  const fUrl = document.getElementById('fUrl');
  const fNotes = document.getElementById('fNotes');
  const formError = document.getElementById('formError');
  const btnEye = document.getElementById('btnEye');
  const btnCancel = document.getElementById('btnCancel');

  const confirmOverlay = document.getElementById('confirmOverlay');
  const confirmTitle = document.getElementById('confirmTitle');
  const confirmText = document.getElementById('confirmText');
  const btnConfirmCancel = document.getElementById('btnConfirmCancel');
  const btnConfirmOk = document.getElementById('btnConfirmOk');

  const toastEl = document.getElementById('toast');

  // ---------- 状态 ----------
  let vault = null;
  let revealed = new Set();
  let searchTerm = '';
  let editingId = null;
  let confirmAction = null;
  let saveChain = Promise.resolve();
  let clipTimer = null;
  let toastTimer = null;
  let searchTimer = null;
  let loadFailed = false;

  // ---------- 工具 ----------
  function toStr(v) { return v == null ? '' : String(v); }

  function genId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function hrefOf(url) {
    if (!url) return '';
    return /^https?:\/\//i.test(url) ? url : 'https://' + url;
  }

  function hostOf(url) {
    try { return new URL(hrefOf(url)).host; } catch (e) { return url; }
  }

  function baseName(p) {
    if (!p) return 'keys-data.json';
    return p.split(/[\\/]/).pop() || p;
  }

  function normalizeEntry(raw) {
    const now = new Date().toISOString();
    return {
      id: toStr(raw.id) || genId(),
      title: toStr(raw.title),
      username: toStr(raw.username),
      password: toStr(raw.password),
      url: toStr(raw.url),
      notes: toStr(raw.notes),
      createdAt: toStr(raw.createdAt) || now,
      updatedAt: toStr(raw.updatedAt) || now
    };
  }

  function normalizeVault(raw) {
    if (Array.isArray(raw)) raw = { entries: raw };
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) {
      throw new Error('不是有效的 Keys 数据文件（缺少 entries 数组）');
    }
    const seen = new Set();
    const entries = [];
    raw.entries.forEach(function (e) {
      if (!e || typeof e !== 'object') return;
      const entry = normalizeEntry(e);
      while (seen.has(entry.id)) entry.id = genId();
      seen.add(entry.id);
      entries.push(entry);
    });
    return {
      app: 'keys-desktop',
      version: 1,
      updatedAt: toStr(raw.updatedAt) || new Date().toISOString(),
      entries: entries
    };
  }

  function parseContent(text) {
    if (!text || !text.trim()) return normalizeVault({ entries: [] });
    let raw;
    try { raw = JSON.parse(text); } catch (e) { throw new Error('文件不是合法 JSON'); }
    return normalizeVault(raw);
  }

  function serializeVault() {
    return JSON.stringify({
      app: 'keys-desktop',
      version: 1,
      updatedAt: vault.updatedAt,
      entries: vault.entries
    }, null, 2) + '\n';
  }

  // ---------- 提示 ----------
  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  function setSaveState(text, isError) {
    saveState.textContent = text || '';
    saveState.classList.toggle('error', Boolean(isError));
  }

  function showLoadError(msg) {
    loadError.textContent = msg;
    loadError.hidden = false;
  }

  function disableEditing() {
    btnNew.disabled = true;
    btnEmptyNew.disabled = true;
    btnExport.disabled = true;
    emptyBox.hidden = false;
    emptyText.textContent = '数据文件读取失败，请修复文件或导入备份';
    btnEmptyNew.hidden = true;
    countText.textContent = '—';
  }

  function enableEditing() {
    btnNew.disabled = false;
    btnEmptyNew.disabled = false;
    btnExport.disabled = false;
    btnEmptyNew.hidden = false;
    loadError.hidden = true;
  }

  // ---------- 保存 ----------
  function save() {
    if (!vault || loadFailed) return saveChain;
    saveChain = saveChain.then(async function () {
      setSaveState('保存中…');
      vault.updatedAt = new Date().toISOString();
      try {
        const res = await window.keys.save(vault);
        if (!res || res.ok === false) {
          throw new Error(res && res.error ? res.error : '保存失败');
        }
        setSaveState('已保存');
      } catch (err) {
        setSaveState('保存失败', true);
        toast('保存失败：' + (err && err.message ? err.message : '未知错误'));
      }
    });
    return saveChain;
  }

  // ---------- 渲染 ----------
  function sortedEntries() {
    return vault.entries.slice().sort(function (a, b) {
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    });
  }

  function visibleEntries() {
    const q = searchTerm.trim().toLowerCase();
    const list = sortedEntries();
    if (!q) return list;
    return list.filter(function (e) {
      return e.title.toLowerCase().indexOf(q) !== -1 ||
             e.username.toLowerCase().indexOf(q) !== -1 ||
             e.url.toLowerCase().indexOf(q) !== -1;
    });
  }

  function render() {
    if (!vault) return;
    const list = visibleEntries();
    entryList.textContent = '';

    list.forEach(function (entry) {
      const node = entryTpl.content.firstElementChild.cloneNode(true);
      node.dataset.id = entry.id;

      const link = node.querySelector('.entry-link');
      const name = node.querySelector('.entry-name');
      if (entry.url) {
        link.hidden = false;
        link.href = hrefOf(entry.url);
        link.textContent = entry.title || entry.url;
      } else {
        name.textContent = entry.title || '（未命名）';
      }

      node.querySelector('.entry-user').textContent = entry.username || '未填写账号';
      if (entry.url) {
        node.querySelector('.dot').hidden = false;
        node.querySelector('.entry-host').textContent = hostOf(entry.url);
      }

      const isRevealed = revealed.has(entry.id);
      node.querySelector('.pass-text').textContent = isRevealed ? entry.password : '••••••••';
      node.querySelector('.act-reveal').textContent = isRevealed ? '隐藏' : '显示';

      node.querySelector('.act-reveal').addEventListener('click', function () {
        if (revealed.has(entry.id)) revealed.delete(entry.id);
        else revealed.add(entry.id);
        render();
      });
      node.querySelector('.act-copy-user').addEventListener('click', function () {
        copyValue(entry.username, '账号');
      });
      node.querySelector('.act-copy-pass').addEventListener('click', function () {
        copyValue(entry.password, '密码');
      });
      node.querySelector('.act-edit').addEventListener('click', function () {
        openForm(entry);
      });
      node.querySelector('.act-del').addEventListener('click', function () {
        askDelete(entry);
      });

      entryList.appendChild(node);
    });

    emptyBox.hidden = list.length > 0;
    if (!list.length) {
      const searching = Boolean(searchTerm.trim());
      emptyText.textContent = searching ? '没有匹配的记录' : '还没有任何记录';
      btnEmptyNew.hidden = searching;
    }

    const total = vault.entries.length;
    countText.textContent = searchTerm.trim()
      ? list.length + ' / ' + total + ' 条记录'
      : total + ' 条记录';
  }

  // ---------- 复制 ----------
  function copyToClipboard(text) {
    return new Promise(function (resolve, reject) {
      function fallback() {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.top = '-1000px';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand('copy');
          ta.remove();
          if (ok) resolve();
          else reject(new Error('copy failed'));
        } catch (e) { reject(e); }
      }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(resolve, fallback);
      } else {
        fallback();
      }
    });
  }

  function copyValue(text, label) {
    if (!text) { toast(label + '为空'); return; }
    copyToClipboard(text).then(function () {
      toast('已复制' + label + '，30 秒后自动清除剪贴板');
      clearTimeout(clipTimer);
      clipTimer = setTimeout(function () {
        copyToClipboard('').then(function () {
          toast('剪贴板已自动清除');
        }).catch(function () {});
      }, CLIP_CLEAR_MS);
    }).catch(function () {
      toast('复制失败，请手动选中复制');
    });
  }

  // ---------- 表单 ----------
  function openForm(entry) {
    if (loadFailed) return;
    editingId = entry ? entry.id : null;
    formHeading.textContent = entry ? '编辑记录' : '新增记录';
    fTitle.value = entry ? entry.title : '';
    fUsername.value = entry ? entry.username : '';
    fPassword.value = entry ? entry.password : '';
    fUrl.value = entry ? entry.url : '';
    fNotes.value = entry ? entry.notes : '';
    formError.hidden = true;
    fPassword.type = 'password';
    btnEye.textContent = '显示';
    modalOverlay.hidden = false;
    fTitle.focus();
  }

  function closeForm() {
    modalOverlay.hidden = true;
    editingId = null;
  }

  function showFormError(text) {
    formError.textContent = text;
    formError.hidden = false;
  }

  entryForm.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!vault) return;
    const title = fTitle.value.trim();
    const password = fPassword.value;
    if (!title) { showFormError('请填写名称'); return; }
    if (!password) { showFormError('请填写密码'); return; }

    const wasEdit = Boolean(editingId);
    const now = new Date().toISOString();

    if (wasEdit) {
      const entry = vault.entries.find(function (e) { return e.id === editingId; });
      if (entry) {
        entry.title = title;
        entry.username = fUsername.value.trim();
        entry.password = password;
        entry.url = fUrl.value.trim();
        entry.notes = fNotes.value.trim();
        entry.updatedAt = now;
      }
    } else {
      vault.entries.push({
        id: genId(),
        title: title,
        username: fUsername.value.trim(),
        password: password,
        url: fUrl.value.trim(),
        notes: fNotes.value.trim(),
        createdAt: now,
        updatedAt: now
      });
    }

    closeForm();
    render();
    save();
    toast(wasEdit ? '修改已保存' : '已新增记录');
  });

  btnCancel.addEventListener('click', closeForm);

  btnEye.addEventListener('click', function () {
    if (fPassword.type === 'password') {
      fPassword.type = 'text';
      btnEye.textContent = '隐藏';
    } else {
      fPassword.type = 'password';
      btnEye.textContent = '显示';
    }
  });

  modalOverlay.addEventListener('click', function (event) {
    if (event.target === modalOverlay) closeForm();
  });

  // ---------- 删除 / 确认 ----------
  function askDelete(entry) {
    askConfirm(
      '删除记录',
      '确定删除「' + (entry.title || '（未命名）') + '」吗？此操作不可撤销。',
      function () {
        vault.entries = vault.entries.filter(function (e) { return e.id !== entry.id; });
        revealed.delete(entry.id);
        render();
        save();
        toast('已删除');
      }
    );
  }

  function askConfirm(title, message, onOk) {
    confirmTitle.textContent = title;
    confirmText.textContent = message;
    confirmAction = onOk;
    confirmOverlay.hidden = false;
  }

  function closeConfirm() {
    confirmOverlay.hidden = true;
    confirmAction = null;
  }

  btnConfirmCancel.addEventListener('click', closeConfirm);
  btnConfirmOk.addEventListener('click', function () {
    const action = confirmAction;
    closeConfirm();
    if (action) action();
  });
  confirmOverlay.addEventListener('click', function (event) {
    if (event.target === confirmOverlay) closeConfirm();
  });

  // ---------- 导入 / 导出 / 打开文件夹 ----------
  async function importVault() {
    if (!window.keys || !window.keys.importVault) return;
    const res = await window.keys.importVault();
    if (!res || res.canceled) return;
    if (!res.ok) { toast('导入失败：' + (res.error || '未知错误')); return; }
    let parsed;
    try {
      parsed = parseContent(res.text);
    } catch (err) {
      toast('导入失败：' + (err && err.message ? err.message : '文件格式不正确'));
      return;
    }
    const current = vault ? vault.entries.length : 0;
    askConfirm(
      '导入数据文件',
      '用「' + res.name + '」替换当前数据（当前 ' + current + ' 条，导入后 ' + parsed.entries.length + ' 条），继续吗？',
      function () {
        vault = parsed;
        loadFailed = false;
        enableEditing();
        render();
        save();
        toast('导入成功');
      }
    );
  }

  async function exportVault() {
    if (!vault || !window.keys || !window.keys.exportVault) return;
    const res = await window.keys.exportVault(serializeVault());
    if (!res || res.canceled) return;
    if (!res.ok) {
      toast('导出失败：' + (res.error || '未知错误'));
    } else {
      toast('已导出到 ' + res.filePath);
    }
  }

  function openFolder() {
    if (window.keys && window.keys.showFile) window.keys.showFile();
  }

  // ---------- 启动 ----------
  async function boot() {
    if (!window.keys) {
      loadFailed = true;
      showLoadError('请通过桌面应用（Keys.exe）打开，直接打开 HTML 文件不受支持。');
    } else {
      try {
        const res = await window.keys.load();
        if (res && res.filePath) {
          fileChip.textContent = baseName(res.filePath);
          fileChip.title = res.filePath;
        }
        if (res && res.error) {
          loadFailed = true;
          showLoadError('数据文件读取失败：' + res.error + '。可点击「打开数据文件夹」查看，或导入备份恢复。');
        } else {
          try {
            vault = normalizeVault(res && res.data);
          } catch (err) {
            loadFailed = true;
            showLoadError('数据文件格式不正确：' + (err && err.message ? err.message : '未知错误') + '。可导入备份恢复。');
          }
        }
      } catch (err) {
        loadFailed = true;
        showLoadError('启动失败：' + (err && err.message ? err.message : '未知错误'));
      }
    }

    bootEl.hidden = true;
    appEl.hidden = false;
    if (loadFailed) {
      disableEditing();
    } else {
      render();
      setSaveState('已保存');
    }
  }

  // ---------- 事件接线 ----------
  btnNew.addEventListener('click', function () { openForm(null); });
  btnEmptyNew.addEventListener('click', function () { openForm(null); });
  btnFolder.addEventListener('click', openFolder);
  fileChip.addEventListener('click', openFolder);
  btnImport.addEventListener('click', importVault);
  btnExport.addEventListener('click', exportVault);

  searchInput.addEventListener('input', function () {
    searchTerm = searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120);
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (!confirmOverlay.hidden) closeConfirm();
    else if (!modalOverlay.hidden) closeForm();
  });

  boot();
})();

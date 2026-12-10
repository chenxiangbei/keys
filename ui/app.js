'use strict';

(function () {
  const CLIP_CLEAR_MS = 30000;
  const PIN_LENGTH = 6;
  const PIN_RE = /^\d{6}$/;

  // ---------- DOM ----------
  const bootEl = document.getElementById('boot');
  const appEl = document.getElementById('app');

  const lockScreen = document.getElementById('lockScreen');
  const lockInner = document.getElementById('lockInner');
  const lockError = document.getElementById('lockError');
  const lockoutText = document.getElementById('lockoutText');
  const keypad = document.getElementById('keypad');
  const pinDots = Array.prototype.slice.call(document.querySelectorAll('#pinDots .pin-dot'));

  const saveState = document.getElementById('saveState');
  const searchInput = document.getElementById('searchInput');
  const btnNew = document.getElementById('btnNew');
  const btnEmptyNew = document.getElementById('btnEmptyNew');
  const loadError = document.getElementById('loadError');
  const countText = document.getElementById('countText');
  const entryList = document.getElementById('entryList');
  const emptyBox = document.getElementById('emptyBox');
  const emptyText = document.getElementById('emptyText');
  const entryTpl = document.getElementById('entryTpl');

  const btnSettings = document.getElementById('btnSettings');
  const settingsOverlay = document.getElementById('settingsOverlay');
  const btnCloseSettings = document.getElementById('btnCloseSettings');
  const settingsStatus = document.getElementById('settingsStatus');
  const modeCards = Array.prototype.slice.call(document.querySelectorAll('.mode-card'));
  const enableBox = document.getElementById('enableBox');
  const pinNew1 = document.getElementById('pinNew1');
  const pinNew2 = document.getElementById('pinNew2');
  const enableError = document.getElementById('enableError');
  const btnEnable = document.getElementById('btnEnable');
  const disableBox = document.getElementById('disableBox');
  const pinDisable = document.getElementById('pinDisable');
  const disableError = document.getElementById('disableError');
  const btnDisable = document.getElementById('btnDisable');
  const changePinBox = document.getElementById('changePinBox');
  const pinOld = document.getElementById('pinOld');
  const pinChange1 = document.getElementById('pinChange1');
  const pinChange2 = document.getElementById('pinChange2');
  const changePinError = document.getElementById('changePinError');
  const btnChangePin = document.getElementById('btnChangePin');
  const securityNote = document.getElementById('securityNote');
  const autoExitSelect = document.getElementById('autoExitSelect');
  const captureSwitch = document.getElementById('captureSwitch');
  const dataPath = document.getElementById('dataPath');
  const btnFolder = document.getElementById('btnFolder');
  const btnImport = document.getElementById('btnImport');
  const btnExport = document.getElementById('btnExport');

  const onboardOverlay = document.getElementById('onboardOverlay');
  const onboardModes = Array.prototype.slice.call(document.querySelectorAll('.onboard-mode'));
  const onboardPinBox = document.getElementById('onboardPinBox');
  const onboardPin1 = document.getElementById('onboardPin1');
  const onboardPin2 = document.getElementById('onboardPin2');
  const onboardError = document.getElementById('onboardError');
  const btnOnboardStart = document.getElementById('btnOnboardStart');

  const importPinOverlay = document.getElementById('importPinOverlay');
  const importPinText = document.getElementById('importPinText');
  const importPinInput = document.getElementById('importPinInput');
  const importPinError = document.getElementById('importPinError');
  const btnImportPinCancel = document.getElementById('btnImportPinCancel');
  const btnImportPinOk = document.getElementById('btnImportPinOk');

  const importOverlay = document.getElementById('importOverlay');
  const importText = document.getElementById('importText');
  const btnImportCancel = document.getElementById('btnImportCancel');
  const btnImportReplace = document.getElementById('btnImportReplace');
  const btnImportMerge = document.getElementById('btnImportMerge');

  const modalOverlay = document.getElementById('modalOverlay');
  const formHeading = document.getElementById('formHeading');
  const btnDeleteEntry = document.getElementById('btnDeleteEntry');
  const entryForm = document.getElementById('entryForm');
  const fTitle = document.getElementById('fTitle');
  const fGroup = document.getElementById('fGroup');
  const groupList = document.getElementById('groupList');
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
  let vaultMode = 'convenience';
  let filePath = '';
  let revealed = new Set();
  let collapsedGroups = new Set();
  let searchTerm = '';
  let editingId = null;
  let confirmAction = null;
  let saveChain = Promise.resolve();
  let clipTimer = null;
  let toastTimer = null;
  let searchTimer = null;
  let loadFailed = false;

  let pinValue = '';
  let pinBusy = false;
  let lockTimer = null;
  let lockUntil = 0;

  let settingsTarget = 'convenience';

  let appConfig = { autoExitMinutes: 5, onboarded: false, allowCapture: false };
  let onboardMode = '';

  let pendingImportText = null;
  let pendingImportName = '';
  let pendingImport = null;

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

  function baseName(p) {
    if (!p) return 'keys-data.json';
    return p.split(/[\\/]/).pop() || p;
  }

  function normalizeEntry(raw) {
    const now = new Date().toISOString();
    return {
      id: toStr(raw.id) || genId(),
      title: toStr(raw.title),
      group: toStr(raw.group),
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
      version: 2,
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

  function setFilePath(p) {
    filePath = p || '';
    dataPath.textContent = filePath || 'keys-data.json';
    dataPath.title = filePath || '';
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

  // ---------- 设置 ----------
  function applyConfig(config) {
    appConfig = {
      autoExitMinutes: config ? Number(config.autoExitMinutes) : 5,
      onboarded: Boolean(config && config.onboarded),
      allowCapture: Boolean(config && config.allowCapture)
    };
    if (autoExitSelect) autoExitSelect.value = String(appConfig.autoExitMinutes);
    updateCaptureSwitch();
  }

  function updateCaptureSwitch() {
    if (captureSwitch) {
      captureSwitch.setAttribute('aria-checked', appConfig.allowCapture ? 'true' : 'false');
    }
  }

  // ---------- 保存 ----------
  function save() {
    if (!vault || loadFailed) return saveChain;
    saveChain = saveChain.then(async function () {
      vault.updatedAt = new Date().toISOString();
      try {
        const res = await window.keys.save(vault);
        if (!res || res.ok === false) {
          throw new Error(res && res.error ? res.error : '保存失败');
        }
        setSaveState('');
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
             e.group.toLowerCase().indexOf(q) !== -1 ||
             e.username.toLowerCase().indexOf(q) !== -1 ||
             e.url.toLowerCase().indexOf(q) !== -1;
    });
  }

  function updateGroupDatalist() {
    if (!vault || !groupList) return;
    const names = Array.from(new Set(vault.entries.map(function (e) { return e.group; }).filter(Boolean)))
      .sort(function (a, b) { return a.localeCompare(b, 'zh-Hans-CN'); });
    groupList.textContent = '';
    names.forEach(function (name) {
      const opt = document.createElement('option');
      opt.value = name;
      groupList.appendChild(opt);
    });
  }

  function buildEntryNode(entry) {
    const node = entryTpl.content.firstElementChild.cloneNode(true);
    node.dataset.id = entry.id;

    const link = node.querySelector('.entry-link');
    const name = node.querySelector('.entry-name');
    if (entry.url) {
      link.hidden = false;
      link.href = hrefOf(entry.url);
      link.textContent = entry.title || entry.url;
      link.title = entry.url;
    } else {
      name.textContent = entry.title || '（未命名）';
    }

    node.querySelector('.entry-user').textContent = entry.username || '未填写账号';

    const isRevealed = revealed.has(entry.id);
    const passBtn = node.querySelector('.pass-text');
    passBtn.textContent = isRevealed ? entry.password : '••••••••';
    passBtn.classList.toggle('revealed', isRevealed);
    passBtn.title = isRevealed ? '点击隐藏密码' : '点击显示密码';
    passBtn.setAttribute('aria-label', isRevealed ? '隐藏密码' : '显示密码');

    passBtn.addEventListener('click', function () {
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

    return node;
  }

  function render() {
    if (!vault) return;
    const list = visibleEntries();
    entryList.textContent = '';
    updateGroupDatalist();

    const searching = Boolean(searchTerm.trim());
    const groups = new Map();
    const ungrouped = [];

    list.forEach(function (entry) {
      if (entry.group) {
        if (!groups.has(entry.group)) groups.set(entry.group, []);
        groups.get(entry.group).push(entry);
      } else {
        ungrouped.push(entry);
      }
    });

    Array.from(groups.keys())
      .sort(function (a, b) { return a.localeCompare(b, 'zh-Hans-CN'); })
      .forEach(function (name) {
        const items = groups.get(name);
        const collapsed = !searching && collapsedGroups.has(name);
        const groupLi = document.createElement('li');
        groupLi.className = 'entry-group' + (collapsed ? ' collapsed' : '');

        const head = document.createElement('button');
        head.type = 'button';
        head.className = 'group-head' + (collapsed ? ' collapsed' : '');
        const label = document.createElement('span');
        label.className = 'group-name';
        label.textContent = name;
        const count = document.createElement('span');
        count.className = 'group-count';
        count.textContent = String(items.length);
        const chevron = document.createElement('span');
        chevron.className = 'group-chevron';
        chevron.textContent = '▾';
        head.appendChild(label);
        head.appendChild(count);
        head.appendChild(chevron);
        head.addEventListener('click', function () {
          if (collapsedGroups.has(name)) collapsedGroups.delete(name);
          else collapsedGroups.add(name);
          render();
        });
        groupLi.appendChild(head);

        if (!collapsed) {
          const ul = document.createElement('ul');
          ul.className = 'group-entries';
          items.forEach(function (entry) {
            ul.appendChild(buildEntryNode(entry));
          });
          groupLi.appendChild(ul);
        }
        entryList.appendChild(groupLi);
      });

    ungrouped.forEach(function (entry) {
      entryList.appendChild(buildEntryNode(entry));
    });

    emptyBox.hidden = list.length > 0;
    if (!list.length) {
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
    fGroup.value = entry ? entry.group : '';
    fUsername.value = entry ? entry.username : '';
    fPassword.value = entry ? entry.password : '';
    fUrl.value = entry ? entry.url : '';
    fNotes.value = entry ? entry.notes : '';
    formError.hidden = true;
    fPassword.type = 'password';
    btnEye.textContent = '显示';
    btnDeleteEntry.hidden = !entry;
    modalOverlay.hidden = false;
    fTitle.focus();
  }

  function closeForm() {
    modalOverlay.hidden = true;
    btnDeleteEntry.hidden = true;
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
        entry.group = fGroup.value.trim();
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
        group: fGroup.value.trim(),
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
  function deleteEntry(entry) {
    askConfirm(
      '删除记录',
      '确定删除「' + (entry.title || '（未命名）') + '」吗？此操作不可撤销。',
      function () {
        vault.entries = vault.entries.filter(function (e) { return e.id !== entry.id; });
        revealed.delete(entry.id);
        closeForm();
        render();
        save();
        toast('已删除');
      }
    );
  }

  btnDeleteEntry.addEventListener('click', function () {
    if (!vault || !editingId) return;
    const entry = vault.entries.find(function (e) { return e.id === editingId; });
    if (entry) deleteEntry(entry);
  });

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

  // ---------- 锁定页 ----------
  function renderPinDots() {
    pinDots.forEach(function (dot, i) {
      dot.classList.toggle('filled', i < pinValue.length);
    });
  }

  function showLockError(text) {
    lockError.textContent = text;
    lockError.hidden = false;
  }

  function clearLockError() {
    lockError.hidden = true;
  }

  function shakeLock() {
    lockInner.classList.remove('shake');
    void lockInner.offsetWidth;
    lockInner.classList.add('shake');
  }

  function startLockout(ms) {
    lockUntil = Date.now() + ms;
    keypad.classList.add('locked');
    clearInterval(lockTimer);
    function tick() {
      const left = Math.ceil((lockUntil - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(lockTimer);
        lockTimer = null;
        lockUntil = 0;
        keypad.classList.remove('locked');
        lockoutText.hidden = true;
        lockoutText.textContent = '';
        return;
      }
      lockoutText.hidden = false;
      lockoutText.textContent = left + ' 秒后可重试';
    }
    tick();
    lockTimer = setInterval(tick, 500);
  }

  function handlePinKey(key) {
    if (pinBusy) return;
    if (lockUntil > Date.now()) return;
    if (key === 'enter') {
      if (pinValue.length === PIN_LENGTH) submitPin();
      return;
    }
    if (key === 'back') {
      if (!pinValue) return;
      pinValue = pinValue.slice(0, -1);
    } else if (/^\d$/.test(key)) {
      if (pinValue.length >= PIN_LENGTH) return;
      pinValue += key;
    } else {
      return;
    }
    clearLockError();
    renderPinDots();
    if (pinValue.length === PIN_LENGTH) setTimeout(submitPin, 140);
  }

  async function submitPin() {
    if (pinBusy || pinValue.length !== PIN_LENGTH) return;
    if (lockUntil > Date.now()) return;
    pinBusy = true;
    const attempt = pinValue;
    pinValue = '';
    renderPinDots();
    try {
      const res = await window.keys.unlock(attempt);
      if (res && res.ok) {
        enterApp(res.data);
        toast('已解锁');
        return;
      }
      shakeLock();
      showLockError((res && res.error) || '密码错误');
      if (res && res.lockForMs) startLockout(res.lockForMs);
    } catch (err) {
      shakeLock();
      showLockError('解锁失败：' + (err && err.message ? err.message : '未知错误'));
    } finally {
      pinBusy = false;
    }
  }

  function enterApp(data) {
    vault = normalizeVault({
      entries: (data && data.entries) || [],
      updatedAt: data && data.updatedAt
    });
    loadFailed = false;
    enableEditing();
    render();
    lockScreen.hidden = true;
    appEl.hidden = false;
    if (!appConfig.onboarded) {
      appConfig.onboarded = true;
      if (window.keys && window.keys.setConfig) window.keys.setConfig({ onboarded: true });
    }
    renderSettings();
  }

  // ---------- 首次引导 ----------
  function showOnboardError(text) {
    onboardError.textContent = text;
    onboardError.hidden = false;
  }

  function showOnboarding() {
    onboardMode = '';
    onboardModes.forEach(function (card) { card.classList.remove('selected'); });
    onboardPinBox.hidden = true;
    onboardError.hidden = true;
    onboardPin1.value = '';
    onboardPin2.value = '';
    btnOnboardStart.disabled = true;
    appEl.hidden = true;
    onboardOverlay.hidden = false;
  }

  async function finishOnboarding() {
    if (!onboardMode) return;
    if (onboardMode === 'encrypted') {
      const p1 = onboardPin1.value;
      const p2 = onboardPin2.value;
      if (!PIN_RE.test(p1)) { showOnboardError('请输入 6 位数字密码'); return; }
      if (p1 !== p2) { showOnboardError('两次输入的密码不一致'); return; }
      if (!vault) { showOnboardError('数据尚未加载，无法启用加密'); return; }
      btnOnboardStart.disabled = true;
      try {
        await save();
        const res = await window.keys.enableEncryption(p1);
        if (!res || !res.ok) {
          showOnboardError((res && res.error) || '启用加密失败');
          return;
        }
        vaultMode = 'encrypted';
      } catch (err) {
        showOnboardError('启用加密失败：' + (err && err.message ? err.message : '未知错误'));
        return;
      } finally {
        btnOnboardStart.disabled = false;
      }
    }

    try {
      await window.keys.setConfig({ onboarded: true });
    } catch (e) {}
    appConfig.onboarded = true;
    onboardOverlay.hidden = true;
    appEl.hidden = false;
    renderSettings();
    toast(onboardMode === 'encrypted' ? '已启用加密模式' : '已进入便捷模式');
  }

  onboardModes.forEach(function (card) {
    card.addEventListener('click', function () {
      onboardMode = card.dataset.mode;
      onboardModes.forEach(function (c) {
        c.classList.toggle('selected', c === card);
      });
      onboardPinBox.hidden = onboardMode !== 'encrypted';
      onboardError.hidden = true;
      btnOnboardStart.disabled = false;
    });
  });
  btnOnboardStart.addEventListener('click', finishOnboarding);

  // ---------- 设置 ----------
  function clearSettingsErrors() {
    enableError.hidden = true;
    disableError.hidden = true;
    changePinError.hidden = true;
  }

  function showSettingsError(el, text) {
    el.textContent = text;
    el.hidden = false;
  }

  function renderSettings() {
    const encrypted = vaultMode === 'encrypted';
    modeCards.forEach(function (card) {
      const mode = card.dataset.mode;
      card.classList.toggle('selected', mode === settingsTarget);
      card.classList.toggle('current', mode === vaultMode);
      card.querySelector('.mode-badge').textContent = mode === vaultMode ? '使用中' : '';
    });
    settingsStatus.textContent = encrypted ? '当前：加密模式' : '当前：便捷模式';
    enableBox.hidden = !(settingsTarget === 'encrypted' && !encrypted);
    disableBox.hidden = !(settingsTarget === 'convenience' && encrypted);
    changePinBox.hidden = !encrypted;
    securityNote.textContent = encrypted
      ? '请牢记密码：6 位密码用于加密数据文件，忘记后无法恢复。'
      : '便捷模式不加密数据，任何能打开电脑的人都能查看密码。';
    securityNote.classList.toggle('warn', !encrypted);
  }

  function openSettings() {
    settingsTarget = vaultMode;
    [pinNew1, pinNew2, pinDisable, pinOld, pinChange1, pinChange2].forEach(function (input) {
      input.value = '';
    });
    if (autoExitSelect) autoExitSelect.value = String(appConfig.autoExitMinutes);
    updateCaptureSwitch();
    clearSettingsErrors();
    renderSettings();
    settingsOverlay.hidden = false;
  }

  function closeSettings() {
    settingsOverlay.hidden = true;
  }

  async function enableEncryption() {
    const p1 = pinNew1.value;
    const p2 = pinNew2.value;
    if (!PIN_RE.test(p1)) { showSettingsError(enableError, '请输入 6 位数字密码'); return; }
    if (p1 !== p2) { showSettingsError(enableError, '两次输入的密码不一致'); return; }
    if (loadFailed || !vault) {
      showSettingsError(enableError, '数据文件未成功加载，请先导入备份');
      return;
    }
    btnEnable.disabled = true;
    try {
      await save();
      const res = await window.keys.enableEncryption(p1);
      if (!res || !res.ok) {
        showSettingsError(enableError, (res && res.error) || '启用加密失败');
        return;
      }
      vaultMode = 'encrypted';
      settingsTarget = 'encrypted';
      pinNew1.value = '';
      pinNew2.value = '';
      clearSettingsErrors();
      renderSettings();
      toast('加密模式已开启，下次启动需输入密码');
    } catch (err) {
      showSettingsError(enableError, '启用加密失败：' + (err && err.message ? err.message : '未知错误'));
    } finally {
      btnEnable.disabled = false;
    }
  }

  async function disableEncryption() {
    const pin = pinDisable.value;
    if (!PIN_RE.test(pin)) { showSettingsError(disableError, '请输入 6 位数字密码'); return; }
    btnDisable.disabled = true;
    try {
      await save();
      const res = await window.keys.disableEncryption(pin);
      if (!res || !res.ok) {
        showSettingsError(disableError, (res && res.error) || '关闭加密失败');
        return;
      }
      vaultMode = 'convenience';
      settingsTarget = 'convenience';
      pinDisable.value = '';
      clearSettingsErrors();
      renderSettings();
      toast('已切换为便捷模式，数据将以明文保存');
    } catch (err) {
      showSettingsError(disableError, '关闭加密失败：' + (err && err.message ? err.message : '未知错误'));
    } finally {
      btnDisable.disabled = false;
    }
  }

  async function changePin() {
    const oldVal = pinOld.value;
    const n1 = pinChange1.value;
    const n2 = pinChange2.value;
    if (!PIN_RE.test(oldVal)) { showSettingsError(changePinError, '请输入当前 6 位密码'); return; }
    if (!PIN_RE.test(n1)) { showSettingsError(changePinError, '新密码必须是 6 位数字'); return; }
    if (n1 !== n2) { showSettingsError(changePinError, '两次输入的新密码不一致'); return; }
    btnChangePin.disabled = true;
    try {
      await save();
      const res = await window.keys.changePin(oldVal, n1);
      if (!res || !res.ok) {
        showSettingsError(changePinError, (res && res.error) || '修改密码失败');
        return;
      }
      pinOld.value = '';
      pinChange1.value = '';
      pinChange2.value = '';
      clearSettingsErrors();
      toast('密码已修改');
    } catch (err) {
      showSettingsError(changePinError, '修改密码失败：' + (err && err.message ? err.message : '未知错误'));
    } finally {
      btnChangePin.disabled = false;
    }
  }

  // ---------- 导入 / 导出 / 打开文件夹 ----------
  function openImportPin(text, name) {
    pendingImportText = text;
    pendingImportName = name;
    importPinText.textContent = '「' + name + '」是加密备份，请输入它的 6 位密码。';
    importPinInput.value = '';
    importPinError.hidden = true;
    importPinOverlay.hidden = false;
    importPinInput.focus();
  }

  function closeImportPin() {
    importPinOverlay.hidden = true;
    pendingImportText = null;
  }

  async function submitImportPin() {
    const pin = importPinInput.value;
    if (!PIN_RE.test(pin)) {
      importPinError.textContent = '请输入 6 位数字密码';
      importPinError.hidden = false;
      return;
    }
    if (!pendingImportText) return;
    btnImportPinOk.disabled = true;
    try {
      const res = await window.keys.decryptBackup(pendingImportText, pin);
      if (!res || !res.ok) {
        importPinError.textContent = (res && res.error) || '密码错误';
        importPinError.hidden = false;
        return;
      }
      const parsed = normalizeVault({
        entries: res.data.entries,
        updatedAt: res.data.updatedAt
      });
      const name = pendingImportName;
      importPinOverlay.hidden = true;
      pendingImportText = null;
      openImportChoice(name, parsed);
    } catch (err) {
      importPinError.textContent = '导入失败：' + (err && err.message ? err.message : '未知错误');
      importPinError.hidden = false;
    } finally {
      btnImportPinOk.disabled = false;
    }
  }

  function openImportChoice(name, parsed) {
    pendingImport = parsed;
    pendingImportName = name;
    const current = vault ? vault.entries.length : 0;
    importText.textContent = '「' + name + '」包含 ' + parsed.entries.length +
      ' 条记录，当前已有 ' + current +
      ' 条。合并会更新同 ID 记录并跳过同名记录；替换会清空现有数据。';
    importOverlay.hidden = false;
  }

  function closeImportChoice() {
    importOverlay.hidden = true;
    pendingImport = null;
  }

  function titleKey(title) {
    return String(title || '').trim().toLowerCase();
  }

  function importReplace() {
    if (!pendingImport) return;
    const parsed = pendingImport;
    closeImportChoice();
    vault = parsed;
    loadFailed = false;
    enableEditing();
    render();
    save();
    toast('已替换导入 ' + parsed.entries.length + ' 条记录');
  }

  function importMerge() {
    if (!pendingImport) return;
    const parsed = pendingImport;
    closeImportChoice();
    if (!vault) {
      vault = parsed;
      loadFailed = false;
      enableEditing();
      render();
      save();
      toast('已导入 ' + parsed.entries.length + ' 条记录');
      return;
    }

    const titles = new Set(vault.entries.map(function (e) { return titleKey(e.title); }));
    let added = 0;
    let updated = 0;
    let skipped = 0;

    parsed.entries.forEach(function (imp) {
      const existing = vault.entries.find(function (e) { return e.id === imp.id; });
      if (existing) {
        Object.assign(existing, imp);
        updated += 1;
        return;
      }
      const key = titleKey(imp.title);
      if (titles.has(key)) {
        skipped += 1;
        return;
      }
      vault.entries.push(imp);
      titles.add(key);
      added += 1;
    });

    loadFailed = false;
    enableEditing();
    render();
    save();
    toast('合并完成：新增 ' + added + ' 条，更新 ' + updated + ' 条，跳过 ' + skipped + ' 条');
  }

  async function importVault() {
    if (!window.keys || !window.keys.importVault) return;
    const res = await window.keys.importVault();
    if (!res || res.canceled) return;
    if (!res.ok) { toast('导入失败：' + (res.error || '未知错误')); return; }

    let raw;
    try {
      raw = JSON.parse(res.text);
    } catch (e) {
      toast('导入失败：文件不是合法 JSON');
      return;
    }
    if (raw && raw.mode === 'encrypted') {
      openImportPin(res.text, res.name);
      return;
    }

    let parsed;
    try {
      parsed = parseContent(res.text);
    } catch (err) {
      toast('导入失败：' + (err && err.message ? err.message : '文件格式不正确'));
      return;
    }
    openImportChoice(res.name, parsed);
  }

  async function exportVault() {
    if (!window.keys || !window.keys.exportVault) return;
    if (vault && !loadFailed) await save();
    const res = await window.keys.exportVault();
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
  async function loadVault() {
    try {
      const res = await window.keys.load();
      if (res && res.filePath) setFilePath(res.filePath);
      if (res && res.error) {
        loadFailed = true;
        showLoadError('数据文件读取失败：' + res.error + '。可在设置中导入备份恢复。');
        disableEditing();
        return;
      }
      vault = normalizeVault(res && res.data);
      loadFailed = false;
      enableEditing();
      render();
    } catch (err) {
      loadFailed = true;
      showLoadError('启动失败：' + (err && err.message ? err.message : '未知错误'));
      disableEditing();
    }
  }

  async function boot() {
    if (!window.keys) {
      loadFailed = true;
      bootEl.hidden = true;
      appEl.hidden = false;
      showLoadError('请通过桌面应用（Keys.exe）打开，直接打开 HTML 文件不受支持。');
      disableEditing();
      return;
    }

    let configRes = null;
    try { configRes = await window.keys.getConfig(); } catch (err) { configRes = null; }
    applyConfig(configRes && configRes.ok ? configRes.config : { autoExitMinutes: 5, onboarded: false });

    let status = null;
    try { status = await window.keys.status(); } catch (err) { status = null; }

    if (status && status.filePath) setFilePath(status.filePath);

    if (!status) {
      loadFailed = true;
      bootEl.hidden = true;
      appEl.hidden = false;
      showLoadError('启动失败：无法读取数据状态。');
      disableEditing();
      return;
    }

    if (status.ok === false) {
      loadFailed = true;
      bootEl.hidden = true;
      appEl.hidden = false;
      showLoadError('数据文件读取失败：' + (status.error || '未知错误') + '。可在设置中导入备份恢复。');
      disableEditing();
      return;
    }

    vaultMode = status.mode === 'encrypted' ? 'encrypted' : 'convenience';
    if (vaultMode === 'encrypted') {
      bootEl.hidden = true;
      lockScreen.hidden = false;
      renderPinDots();
      return;
    }

    await loadVault();
    bootEl.hidden = true;

    if (!loadFailed && !appConfig.onboarded && vault && vault.entries.length === 0) {
      showOnboarding();
      return;
    }

    appEl.hidden = false;
    if (!appConfig.onboarded) {
      appConfig.onboarded = true;
      if (window.keys && window.keys.setConfig) {
        window.keys.setConfig({ onboarded: true });
      }
    }
  }

  // ---------- 事件接线 ----------
  btnNew.addEventListener('click', function () { openForm(null); });
  btnEmptyNew.addEventListener('click', function () { openForm(null); });
  btnFolder.addEventListener('click', openFolder);
  btnImport.addEventListener('click', importVault);
  btnExport.addEventListener('click', exportVault);

  btnSettings.addEventListener('click', openSettings);
  btnCloseSettings.addEventListener('click', closeSettings);
  settingsOverlay.addEventListener('click', function (event) {
    if (event.target === settingsOverlay) closeSettings();
  });
  modeCards.forEach(function (card) {
    card.addEventListener('click', function () {
      settingsTarget = card.dataset.mode;
      clearSettingsErrors();
      renderSettings();
    });
  });
  btnEnable.addEventListener('click', enableEncryption);
  btnDisable.addEventListener('click', disableEncryption);
  btnChangePin.addEventListener('click', changePin);

  autoExitSelect.addEventListener('change', async function () {
    const minutes = Number(autoExitSelect.value);
    try {
      const res = await window.keys.setConfig({ autoExitMinutes: minutes });
      if (!res || !res.ok) throw new Error(res && res.error ? res.error : '保存失败');
      appConfig.autoExitMinutes = res.config ? res.config.autoExitMinutes : minutes;
      autoExitSelect.value = String(appConfig.autoExitMinutes);
      toast(appConfig.autoExitMinutes
        ? '已设置：闲置 ' + appConfig.autoExitMinutes + ' 分钟后自动退出'
        : '已关闭自动退出');
    } catch (err) {
      autoExitSelect.value = String(appConfig.autoExitMinutes);
      toast('设置保存失败：' + (err && err.message ? err.message : '未知错误'));
    }
  });

  captureSwitch.addEventListener('click', async function () {
    const next = !appConfig.allowCapture;
    captureSwitch.disabled = true;
    try {
      const res = await window.keys.setConfig({ allowCapture: next });
      if (!res || !res.ok) throw new Error(res && res.error ? res.error : '保存失败');
      appConfig.allowCapture = Boolean(res.config && res.config.allowCapture);
      updateCaptureSwitch();
      toast(appConfig.allowCapture ? '已允许截屏和录屏' : '已禁止截屏和录屏');
    } catch (err) {
      toast('设置保存失败：' + (err && err.message ? err.message : '未知错误'));
    } finally {
      captureSwitch.disabled = false;
    }
  });

  btnImportPinCancel.addEventListener('click', closeImportPin);
  btnImportPinOk.addEventListener('click', submitImportPin);
  importPinOverlay.addEventListener('click', function (event) {
    if (event.target === importPinOverlay) closeImportPin();
  });
  importPinInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') submitImportPin();
  });

  btnImportCancel.addEventListener('click', closeImportChoice);
  btnImportReplace.addEventListener('click', importReplace);
  btnImportMerge.addEventListener('click', importMerge);
  importOverlay.addEventListener('click', function (event) {
    if (event.target === importOverlay) closeImportChoice();
  });

  keypad.addEventListener('click', function (event) {
    const btn = event.target.closest('button[data-key]');
    if (!btn) return;
    handlePinKey(btn.dataset.key);
  });

  searchInput.addEventListener('input', function () {
    searchTerm = searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120);
  });

  Array.prototype.forEach.call(document.querySelectorAll('input[data-pin]'), function (input) {
    input.addEventListener('input', function () {
      input.value = input.value.replace(/\D+/g, '').slice(0, PIN_LENGTH);
    });
  });

  document.addEventListener('keydown', function (event) {
    if (!lockScreen.hidden) {
      if (/^[0-9]$/.test(event.key)) handlePinKey(event.key);
      else if (event.key === 'Backspace') { event.preventDefault(); handlePinKey('back'); }
      else if (event.key === 'Enter') handlePinKey('enter');
      return;
    }
    if (event.key !== 'Escape') return;
    if (!confirmOverlay.hidden) closeConfirm();
    else if (!importOverlay.hidden) closeImportChoice();
    else if (!importPinOverlay.hidden) closeImportPin();
    else if (!modalOverlay.hidden) closeForm();
    else if (!settingsOverlay.hidden) closeSettings();
  });

  boot();
})();

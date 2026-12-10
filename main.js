'use strict'

const { app, BrowserWindow, ipcMain, dialog, shell, powerMonitor } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const vaultCrypto = require('./vault-crypto')

const DATA_FILE_NAME = 'keys-data.json'
const CONFIG_FILE_NAME = 'keys-config.json'
const PIN_RE = /^\d{6}$/
const MAX_ATTEMPTS = 5
const LOCK_MS = 30 * 1000
const AUTO_EXIT_OPTIONS = [0, 1, 5, 10, 30]
const DEFAULT_CONFIG = { autoExitMinutes: 5, onboarded: false, allowCapture: false }

let dataDir = ''
let dataFile = ''
let configFile = ''
let session = null
let failedAttempts = 0
let lockedUntil = 0
let autoExitMinutes = DEFAULT_CONFIG.autoExitMinutes
let allowCapture = DEFAULT_CONFIG.allowCapture
let idleWatcher = null

function isWritable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true })
    const probe = path.join(dir, '.keys-write-test')
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

function resolveDataDir() {
  const candidates = []
  if (process.env.PORTABLE_EXECUTABLE_DIR) candidates.push(process.env.PORTABLE_EXECUTABLE_DIR)
  if (app.isPackaged) candidates.push(path.dirname(app.getPath('exe')))
  else candidates.push(__dirname)
  candidates.push(app.getPath('userData'))

  for (const dir of candidates) {
    if (isWritable(dir)) return dir
  }
  return app.getPath('userData')
}

function emptyVault() {
  return {
    app: 'keys-desktop',
    version: 2,
    mode: 'convenience',
    updatedAt: new Date().toISOString(),
    entries: []
  }
}

function ensureDataFile() {
  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, JSON.stringify(emptyVault(), null, 2) + '\n', 'utf8')
  }
}

function applyProtection(win) {
  try {
    win.setContentProtection(!allowCapture)
  } catch (err) {
    console.error('[keys] setContentProtection 失败:', err.message)
  }
}

function readVaultFile() {
  ensureDataFile()
  const text = fs.readFileSync(dataFile, 'utf8')
  if (!text.trim()) return emptyVault()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('数据文件不是合法 JSON')
  }
}

function isEncrypted(data) {
  return Boolean(data) && data.mode === 'encrypted'
}

function normalizeAutoExit(value) {
  const n = Number(value)
  return AUTO_EXIT_OPTIONS.indexOf(n) !== -1 ? n : DEFAULT_CONFIG.autoExitMinutes
}

function ensureConfigFile() {
  if (!fs.existsSync(configFile)) {
    fs.writeFileSync(configFile, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf8')
  }
}

function readConfig() {
  ensureConfigFile()
  try {
    const raw = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    return {
      autoExitMinutes: normalizeAutoExit(raw.autoExitMinutes),
      onboarded: Boolean(raw.onboarded),
      allowCapture: Boolean(raw.allowCapture)
    }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

function writeConfig(config) {
  const next = {
    autoExitMinutes: normalizeAutoExit(config.autoExitMinutes),
    onboarded: Boolean(config.onboarded),
    allowCapture: Boolean(config.allowCapture)
  }
  fs.writeFileSync(configFile, JSON.stringify(next, null, 2) + '\n', 'utf8')
  return next
}

function rotateBackups() {
  if (!fs.existsSync(dataFile)) return
  try {
    fs.rmSync(dataFile + '.bak3', { force: true })
    if (fs.existsSync(dataFile + '.bak2')) fs.renameSync(dataFile + '.bak2', dataFile + '.bak3')
    if (fs.existsSync(dataFile + '.bak1')) fs.renameSync(dataFile + '.bak1', dataFile + '.bak2')
    fs.copyFileSync(dataFile, dataFile + '.bak1')
  } catch (err) {
    console.error('[keys] backup rotation failed:', err && err.message)
  }
}

function clearBackups() {
  for (let i = 1; i <= 3; i++) {
    try { fs.rmSync(dataFile + '.bak' + i, { force: true }) } catch {}
  }
}

function writeVaultFile(data) {
  rotateBackups()
  const tmp = dataFile + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, dataFile)
}

function startIdleWatcher() {
  if (idleWatcher) return
  idleWatcher = setInterval(() => {
    if (!autoExitMinutes) return
    if (powerMonitor.getSystemIdleTime() >= autoExitMinutes * 60) {
      app.quit()
    }
  }, 15000)
}

function registerFailedAttempt() {
  failedAttempts += 1
  if (failedAttempts >= MAX_ATTEMPTS) {
    failedAttempts = 0
    lockedUntil = Date.now() + LOCK_MS
    return true
  }
  return false
}

function pinError() {
  if (registerFailedAttempt()) {
    return { ok: false, error: '密码错误次数过多，请 30 秒后再试', lockForMs: LOCK_MS }
  }
  return { ok: false, error: '密码错误，还可尝试 ' + (MAX_ATTEMPTS - failedAttempts) + ' 次' }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 400,
    height: 720,
    minWidth: 360,
    minHeight: 540,
    backgroundColor: '#f5f2ea',
    title: 'Keys · 本地密码库',
    autoHideMenuBar: true,
    show: false,
    center: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })

  try {
    win.setContentProtection(!allowCapture)
  } catch {}

  win.webContents.on('before-input-event', (event, input) => {
    if (!app.isPackaged || input.type !== 'keyDown') return
    const key = String(input.key || '').toLowerCase()
    const blocked = key === 'f12' ||
      (input.control && input.shift && (key === 'i' || key === 'j' || key === 'c'))
    if (blocked) event.preventDefault()
  })

  win.once('ready-to-show', () => {
    win.show()
  })
  applyProtection(win)
  win.webContents.on('render-process-gone', (event, details) => {
    console.error('[keys] renderer gone:', JSON.stringify(details))
  })
  win.loadFile(path.join(__dirname, 'ui', 'index.html'))

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    let protocol = ''
    try { protocol = new URL(url).protocol } catch {}
    if (protocol !== 'file:') event.preventDefault()
  })
}

function registerIpc() {
  ipcMain.handle('vault:status', () => {
    try {
      const data = readVaultFile()
      return {
        ok: true,
        mode: isEncrypted(data) ? 'encrypted' : 'convenience',
        filePath: dataFile,
        dataDir
      }
    } catch (err) {
      return {
        ok: false,
        mode: 'convenience',
        filePath: dataFile,
        dataDir,
        error: (err && err.message) || '读取数据文件失败'
      }
    }
  })

  ipcMain.handle('vault:load', () => {
    try {
      const data = readVaultFile()
      if (isEncrypted(data)) {
        return { mode: 'encrypted', filePath: dataFile, error: '数据已加密，需要输入密码解锁' }
      }
      if (!Array.isArray(data.entries)) {
        return { mode: 'convenience', filePath: dataFile, error: '数据文件格式不正确（缺少 entries 数组）' }
      }
      return { mode: 'convenience', data, filePath: dataFile }
    } catch (err) {
      return { mode: 'convenience', filePath: dataFile, error: (err && err.message) || '读取数据文件失败' }
    }
  })

  ipcMain.handle('vault:unlock', (event, pin) => {
    const now = Date.now()
    if (now < lockedUntil) {
      return { ok: false, error: '尝试次数过多，请稍后再试', lockForMs: lockedUntil - now }
    }
    const value = String(pin || '')
    if (!PIN_RE.test(value)) return { ok: false, error: '请输入 6 位数字密码' }

    let data
    try {
      data = readVaultFile()
    } catch (err) {
      return { ok: false, error: (err && err.message) || '读取数据文件失败' }
    }
    if (!isEncrypted(data)) return { ok: false, error: '当前不是加密模式' }

    try {
      const opened = vaultCrypto.open(data, value)
      session = { key: opened.key, salt: opened.salt, iterations: opened.iterations }
      failedAttempts = 0
      lockedUntil = 0
      return {
        ok: true,
        mode: 'encrypted',
        filePath: dataFile,
        data: { entries: opened.entries, updatedAt: opened.updatedAt }
      }
    } catch {
      return pinError()
    }
  })

  ipcMain.handle('vault:save', (event, payload) => {
    try {
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.entries)) {
        throw new Error('无效的数据')
      }
      const updatedAt = typeof payload.updatedAt === 'string' ? payload.updatedAt : new Date().toISOString()
      const data = readVaultFile()
      if (isEncrypted(data)) {
        if (!session) throw new Error('已锁定，无法保存')
        const wrapper = vaultCrypto.sealWithKey(
          payload.entries,
          updatedAt,
          session.key,
          session.salt,
          session.iterations
        )
        writeVaultFile(wrapper)
        return { ok: true, mode: 'encrypted' }
      }
      writeVaultFile({
        app: 'keys-desktop',
        version: 2,
        mode: 'convenience',
        updatedAt,
        entries: payload.entries
      })
      return { ok: true, mode: 'convenience' }
    } catch (err) {
      return { ok: false, error: (err && err.message) || '保存失败' }
    }
  })

  ipcMain.handle('vault:enable-encryption', (event, pin) => {
    const value = String(pin || '')
    if (!PIN_RE.test(value)) return { ok: false, error: '请输入 6 位数字密码' }
    try {
      const data = readVaultFile()
      if (isEncrypted(data)) return { ok: false, error: '已经处于加密模式' }
      const entries = Array.isArray(data.entries) ? data.entries : []
      const created = vaultCrypto.createEncrypted(entries, value)
      writeVaultFile(created.wrapper)
      clearBackups()
      session = { key: created.key, salt: created.salt, iterations: created.iterations }
      failedAttempts = 0
      lockedUntil = 0
      return { ok: true, mode: 'encrypted' }
    } catch (err) {
      return { ok: false, error: (err && err.message) || '启用加密失败' }
    }
  })

  ipcMain.handle('vault:disable-encryption', (event, pin) => {
    const now = Date.now()
    if (now < lockedUntil) {
      return { ok: false, error: '尝试次数过多，请稍后再试', lockForMs: lockedUntil - now }
    }
    const value = String(pin || '')
    if (!PIN_RE.test(value)) return { ok: false, error: '请输入 6 位数字密码' }
    try {
      const data = readVaultFile()
      if (!isEncrypted(data)) return { ok: false, error: '当前不是加密模式' }
      let opened
      try {
        opened = vaultCrypto.open(data, value)
      } catch {
        return pinError()
      }
      writeVaultFile({
        app: 'keys-desktop',
        version: 2,
        mode: 'convenience',
        updatedAt: new Date().toISOString(),
        entries: opened.entries
      })
      session = null
      failedAttempts = 0
      lockedUntil = 0
      return { ok: true, mode: 'convenience' }
    } catch (err) {
      return { ok: false, error: (err && err.message) || '关闭加密失败' }
    }
  })

  ipcMain.handle('vault:change-pin', (event, oldPin, newPin) => {
    const now = Date.now()
    if (now < lockedUntil) {
      return { ok: false, error: '尝试次数过多，请稍后再试', lockForMs: lockedUntil - now }
    }
    const oldValue = String(oldPin || '')
    const newValue = String(newPin || '')
    if (!PIN_RE.test(oldValue)) return { ok: false, error: '请输入当前 6 位密码' }
    if (!PIN_RE.test(newValue)) return { ok: false, error: '新密码必须是 6 位数字' }
    if (oldValue === newValue) return { ok: false, error: '新密码不能与当前密码相同' }
    try {
      const data = readVaultFile()
      if (!isEncrypted(data)) return { ok: false, error: '当前不是加密模式' }
      let opened
      try {
        opened = vaultCrypto.open(data, oldValue)
      } catch {
        return pinError()
      }
      const created = vaultCrypto.createEncrypted(opened.entries, newValue)
      writeVaultFile(created.wrapper)
      session = { key: created.key, salt: created.salt, iterations: created.iterations }
      failedAttempts = 0
      lockedUntil = 0
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err && err.message) || '修改密码失败' }
    }
  })

  ipcMain.handle('vault:decrypt-backup', (event, text, pin) => {
    const value = String(pin || '')
    if (!PIN_RE.test(value)) return { ok: false, error: '请输入 6 位数字密码' }
    let data
    try {
      data = JSON.parse(String(text || ''))
    } catch {
      return { ok: false, error: '备份文件不是合法 JSON' }
    }
    if (!isEncrypted(data)) return { ok: false, error: '这不是加密备份文件' }
    try {
      const opened = vaultCrypto.open(data, value)
      return { ok: true, data: { entries: opened.entries, updatedAt: opened.updatedAt } }
    } catch {
      return { ok: false, error: '密码错误或备份文件已损坏' }
    }
  })

  ipcMain.handle('config:get', () => {
    try {
      return { ok: true, config: readConfig() }
    } catch (err) {
      return { ok: false, error: (err && err.message) || '读取设置失败' }
    }
  })

  ipcMain.handle('config:set', (event, patch) => {
    try {
      const current = readConfig()
      const input = patch && typeof patch === 'object' ? patch : {}
      const next = {
        autoExitMinutes: 'autoExitMinutes' in input
          ? normalizeAutoExit(input.autoExitMinutes)
          : current.autoExitMinutes,
        onboarded: 'onboarded' in input ? Boolean(input.onboarded) : current.onboarded,
        allowCapture: 'allowCapture' in input ? Boolean(input.allowCapture) : current.allowCapture
      }
      const config = writeConfig(next)
      autoExitMinutes = config.autoExitMinutes
      const captureChanged = config.allowCapture !== allowCapture
      allowCapture = config.allowCapture
      if (captureChanged) {
        BrowserWindow.getAllWindows().forEach(applyProtection)
      }
      return { ok: true, config }
    } catch (err) {
      return { ok: false, error: (err && err.message) || '保存设置失败' }
    }
  })

  ipcMain.handle('vault:export', async () => {
    ensureDataFile()
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    const res = await dialog.showSaveDialog({
      title: '导出备份',
      defaultPath: path.join(dataDir, `keys-backup-${dateStr}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (res.canceled || !res.filePath) return { canceled: true }
    try {
      const text = fs.readFileSync(dataFile, 'utf8')
      fs.writeFileSync(res.filePath, text, 'utf8')
      return { ok: true, filePath: res.filePath }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('vault:import', async () => {
    const res = await dialog.showOpenDialog({
      title: '导入数据文件',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths.length) return { canceled: true }
    try {
      const text = fs.readFileSync(res.filePaths[0], 'utf8')
      return { ok: true, name: path.basename(res.filePaths[0]), text }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('vault:show', () => {
    try {
      ensureDataFile()
      shell.showItemInFolder(dataFile)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })
}

const singleLock = app.requestSingleInstanceLock()
if (!singleLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const windows = BrowserWindow.getAllWindows()
    if (windows.length) {
      const win = windows[0]
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    dataDir = resolveDataDir()
    dataFile = path.join(dataDir, DATA_FILE_NAME)
    configFile = path.join(dataDir, CONFIG_FILE_NAME)
    ensureDataFile()
    ensureConfigFile()
    const startupConfig = readConfig()
    autoExitMinutes = startupConfig.autoExitMinutes
    allowCapture = startupConfig.allowCapture
    startIdleWatcher()
    registerIpc()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    app.quit()
  })
}

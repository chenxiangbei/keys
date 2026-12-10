'use strict'

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const DATA_FILE_NAME = 'keys-data.json'
const MAX_BACKUP_DAYS = 0

let dataDir = ''
let dataFile = ''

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
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: []
  }
}

function ensureDataFile() {
  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, JSON.stringify(emptyVault(), null, 2) + '\n', 'utf8')
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 980,
    height: 700,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#f5f2ea',
    title: 'Keys · 本地密码库',
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })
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
  ipcMain.handle('vault:load', () => {
    try {
      ensureDataFile()
      const text = fs.readFileSync(dataFile, 'utf8')
      const data = JSON.parse(text)
      if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) {
        return { error: '数据文件格式不正确（缺少 entries 数组）', filePath: dataFile }
      }
      return { data, filePath: dataFile }
    } catch (err) {
      return { error: (err && err.message) || '读取数据文件失败', filePath: dataFile }
    }
  })

  ipcMain.handle('vault:save', (event, payload) => {
    try {
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.entries)) {
        throw new Error('无效的数据')
      }
      const tmp = dataFile + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8')
      fs.renameSync(tmp, dataFile)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err && err.message) || '保存失败' }
    }
  })

  ipcMain.handle('vault:export', async (event, text) => {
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
      fs.writeFileSync(res.filePath, String(text), 'utf8')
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
    ensureDataFile()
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

import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDb } from './db.js'
import {
  loadOrCreateKey,
  encrypt,
  decrypt,
  hashPassword,
  verifyPassword,
  newToken,
} from './crypto.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA_DIR = process.env.KEYS_DATA_DIR || path.join(ROOT, 'data')
const PORT = Number(process.env.PORT || 5320)
const HOST = process.env.HOST || '127.0.0.1'
const SESSION_TTL = 7 * 24 * 3600 * 1000
const COOKIE = 'keys_session'

const db = openDb(DATA_DIR)
const secretKey = loadOrCreateKey(DATA_DIR)

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '1mb' }))

function parseCookies(header = '') {
  const out = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (k) out[k] = decodeURIComponent(v)
  }
  return out
}

function setSessionCookie(res, token, maxAgeMs) {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  )
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`)
}

function authUser(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE]
  if (!token) return null
  const row = db
    .prepare(
      'SELECT u.id, u.username, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?',
    )
    .get(token)
  if (!row) return null
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  return { id: row.id, username: row.username }
}

function requireAuth(req, res, next) {
  const user = authUser(req)
  if (!user) return res.status(401).json({ error: '未登录或登录已过期' })
  req.user = user
  next()
}

function createSession(res, userId) {
  const token = newToken()
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    Date.now() + SESSION_TTL,
  )
  setSessionCookie(res, token, SESSION_TTL)
}

function userCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM users').get().n
}

function toClient(row) {
  return {
    id: row.id,
    title: row.title,
    username: row.username,
    password: decrypt(secretKey, row.password),
    url: row.url,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function cleanEntryBody(body = {}) {
  const title = String(body.title ?? '').trim()
  const username = String(body.username ?? '').trim()
  const password = String(body.password ?? '')
  const url = String(body.url ?? '').trim()
  const notes = String(body.notes ?? '').trim()
  if (!title) return { error: '名称为必填项' }
  if (!password) return { error: '密码为必填项' }
  if (title.length > 120) return { error: '名称过长（最多 120 字符）' }
  if (password.length > 512) return { error: '密码过长（最多 512 字符）' }
  return { value: { title, username, password, url, notes } }
}

// ---------- Auth ----------

app.get('/api/auth/status', (req, res) => {
  const user = authUser(req)
  res.json({
    initialized: userCount() > 0,
    loggedIn: Boolean(user),
    username: user ? user.username : null,
  })
})

app.post('/api/auth/setup', (req, res) => {
  if (userCount() > 0) return res.status(409).json({ error: '本机账户已初始化，请直接登录' })
  const username = String(req.body?.username ?? '').trim()
  const password = String(req.body?.password ?? '')
  if (!username) return res.status(400).json({ error: '请填写用户名' })
  if (username.length > 40) return res.status(400).json({ error: '用户名过长（最多 40 字符）' })
  if (password.length < 6) return res.status(400).json({ error: '密码至少 6 位' })

  const info = db
    .prepare('INSERT INTO users (username, pass_hash, created_at) VALUES (?, ?, ?)')
    .run(username, hashPassword(password), new Date().toISOString())
  createSession(res, Number(info.lastInsertRowid))
  res.json({ initialized: true, loggedIn: true, username })
})

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body?.username ?? '').trim()
  const password = String(req.body?.password ?? '')
  const row = db.prepare('SELECT id, username, pass_hash FROM users WHERE username = ?').get(username)
  if (!row || !verifyPassword(password, row.pass_hash)) {
    return res.status(401).json({ error: '用户名或密码不正确' })
  }
  createSession(res, row.id)
  res.json({ initialized: true, loggedIn: true, username: row.username })
})

app.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req.headers.cookie)[COOKIE]
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
  clearSessionCookie(res)
  res.json({ ok: true })
})

// ---------- Entries ----------

app.get('/api/entries', requireAuth, (req, res) => {
  const q = String(req.query.q ?? '').trim()
  let rows
  if (q) {
    const like = `%${q}%`
    rows = db
      .prepare(
        `SELECT * FROM entries
         WHERE user_id = ? AND (title LIKE ? OR username LIKE ? OR url LIKE ?)
         ORDER BY updated_at DESC`,
      )
      .all(req.user.id, like, like, like)
  } else {
    rows = db
      .prepare('SELECT * FROM entries WHERE user_id = ? ORDER BY updated_at DESC')
      .all(req.user.id)
  }
  res.json(rows.map(toClient))
})

app.post('/api/entries', requireAuth, (req, res) => {
  const { value, error } = cleanEntryBody(req.body)
  if (error) return res.status(400).json({ error })
  const now = new Date().toISOString()
  const info = db
    .prepare(
      `INSERT INTO entries (user_id, title, username, password, url, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      req.user.id,
      value.title,
      value.username,
      encrypt(secretKey, value.password),
      value.url,
      value.notes,
      now,
      now,
    )
  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(Number(info.lastInsertRowid))
  res.status(201).json(toClient(row))
})

app.put('/api/entries/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?').get(id, req.user.id)
  if (!existing) return res.status(404).json({ error: '条目不存在' })
  const { value, error } = cleanEntryBody(req.body)
  if (error) return res.status(400).json({ error })
  db.prepare(
    `UPDATE entries SET title = ?, username = ?, password = ?, url = ?, notes = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).run(
    value.title,
    value.username,
    encrypt(secretKey, value.password),
    value.url,
    value.notes,
    new Date().toISOString(),
    id,
    req.user.id,
  )
  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(id)
  res.json(toClient(row))
})

app.delete('/api/entries/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id)
  const info = db.prepare('DELETE FROM entries WHERE id = ? AND user_id = ?').run(id, req.user.id)
  if (info.changes === 0) return res.status(404).json({ error: '条目不存在' })
  res.json({ ok: true })
})

app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }))

// ---------- Static frontend ----------

const dist = path.join(ROOT, 'web', 'dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next()
    res.sendFile(path.join(dist, 'index.html'))
  })
}

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: '请求体不是合法 JSON' })
  console.error(err)
  res.status(500).json({ error: '服务器内部错误' })
})

app.listen(PORT, HOST, () => {
  console.log(`Keys 本地密码库已启动: http://${HOST}:${PORT}`)
  if (!fs.existsSync(dist)) {
    console.log('提示: 未找到前端构建产物，请先运行 npm run build')
  }
})

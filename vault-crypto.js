'use strict'

const crypto = require('node:crypto')

const KDF_NAME = 'pbkdf2-sha256'
const KDF_ITERATIONS = 310000
const KEY_BYTES = 32
const SALT_BYTES = 16
const IV_BYTES = 12

function createSalt() {
  return crypto.randomBytes(SALT_BYTES).toString('base64')
}

function deriveKey(pin, salt, iterations) {
  return crypto.pbkdf2Sync(String(pin), Buffer.from(salt, 'base64'), iterations, KEY_BYTES, 'sha256')
}

function sealWithKey(entries, updatedAt, key, salt, iterations) {
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const plaintext = JSON.stringify({ updatedAt, entries })
  const payload = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])

  return {
    app: 'keys-desktop',
    version: 2,
    mode: 'encrypted',
    updatedAt,
    kdf: { name: KDF_NAME, iterations, salt },
    cipher: {
      name: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64')
    },
    payload: payload.toString('base64')
  }
}

function createEncrypted(entries, pin) {
  const salt = createSalt()
  const iterations = KDF_ITERATIONS
  const key = deriveKey(pin, salt, iterations)
  const updatedAt = new Date().toISOString()
  return {
    wrapper: sealWithKey(entries, updatedAt, key, salt, iterations),
    key,
    salt,
    iterations,
    updatedAt
  }
}

function openWithKey(wrapper, key) {
  const info = wrapper && wrapper.cipher
  if (!info || !info.iv || !info.tag || typeof wrapper.payload !== 'string') {
    throw new Error('数据文件缺少加密参数')
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(info.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(info.tag, 'base64'))
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(wrapper.payload, 'base64')),
    decipher.final()
  ]).toString('utf8')
  const parsed = JSON.parse(plaintext)
  if (!parsed || !Array.isArray(parsed.entries)) throw new Error('解密后数据结构不正确')
  return { entries: parsed.entries, updatedAt: parsed.updatedAt }
}

function open(wrapper, pin) {
  const kdf = wrapper && wrapper.kdf
  if (!kdf || !kdf.salt) throw new Error('数据文件缺少加密参数')
  const iterations = Number(kdf.iterations) || KDF_ITERATIONS
  const key = deriveKey(pin, kdf.salt, iterations)
  const data = openWithKey(wrapper, key)
  return {
    entries: data.entries,
    updatedAt: data.updatedAt,
    key,
    salt: kdf.salt,
    iterations
  }
}

module.exports = {
  KDF_ITERATIONS,
  createEncrypted,
  sealWithKey,
  open
}

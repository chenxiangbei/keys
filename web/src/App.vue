<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { api } from './api'
import AuthView from './components/AuthView.vue'
import EntryForm from './components/EntryForm.vue'

const booting = ref(true)
const bootError = ref('')
const phase = ref('auth')
const status = ref({ initialized: false, loggedIn: false, username: null })

const entries = ref([])
const loading = ref(false)
const query = ref('')

const editing = ref(null)
const deleting = ref(null)
const revealed = ref(new Set())
const toast = ref('')

let toastTimer = null
let searchTimer = null
let clipboardTimer = null

async function boot() {
  booting.value = true
  bootError.value = ''
  try {
    status.value = await api.status()
    if (status.value.loggedIn) {
      phase.value = 'app'
      await loadEntries()
    } else {
      phase.value = 'auth'
    }
  } catch (e) {
    bootError.value = `无法连接本地服务：${e.message}`
  } finally {
    booting.value = false
  }
}

async function loadEntries() {
  loading.value = true
  try {
    entries.value = await api.listEntries(query.value.trim())
  } catch (e) {
    if (e.message.includes('未登录')) {
      phase.value = 'auth'
    } else {
      showToast(e.message)
    }
  } finally {
    loading.value = false
  }
}

watch(query, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(loadEntries, 180)
})

function onAuthDone(s) {
  status.value = s
  phase.value = 'app'
  loadEntries()
}

async function logout() {
  try {
    await api.logout()
  } finally {
    status.value = { ...status.value, loggedIn: false, username: null }
    phase.value = 'auth'
    entries.value = []
    query.value = ''
  }
}

function openCreate() {
  editing.value = { title: '', username: '', password: '', url: '', notes: '' }
}

function openEdit(entry) {
  editing.value = { ...entry }
}

function onSaved() {
  const isEdit = Boolean(editing.value?.id)
  editing.value = null
  showToast(isEdit ? '修改已保存' : '已新增记录')
  loadEntries()
}

function askDelete(entry) {
  deleting.value = entry
}

async function confirmDelete() {
  const target = deleting.value
  deleting.value = null
  try {
    await api.deleteEntry(target.id)
    revealed.value.delete(target.id)
    showToast('已删除')
    loadEntries()
  } catch (e) {
    showToast(e.message)
  }
}

function toggleReveal(id) {
  if (revealed.value.has(id)) revealed.value.delete(id)
  else revealed.value.add(id)
}

async function copyText(text, label) {
  if (!text) {
    showToast(`${label}为空`)
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    showToast(`已复制${label}，30 秒后自动清除剪贴板`)
    clearTimeout(clipboardTimer)
    clipboardTimer = setTimeout(async () => {
      try {
        await navigator.clipboard.writeText('')
        showToast('剪贴板已自动清除')
      } catch {
        /* 页面失焦时浏览器会拒绝写入剪贴板 */
      }
    }, 30000)
  } catch {
    showToast('复制失败，请检查浏览器剪贴板权限')
  }
}

function showToast(text) {
  toast.value = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = ''
  }, 2600)
}

function siteHref(url) {
  if (!url) return ''
  return /^https?:\/\//i.test(url) ? url : `https://${url}`
}

function siteHost(url) {
  try {
    return new URL(siteHref(url)).host
  } catch {
    return url
  }
}

function onKey(e) {
  if (e.key === 'Escape') deleting.value = null
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  boot()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  clearTimeout(toastTimer)
  clearTimeout(searchTimer)
  clearTimeout(clipboardTimer)
})
</script>

<template>
  <div v-if="booting" class="boot"><p>正在连接本地服务…</p></div>

  <div v-else-if="bootError" class="boot">
    <p>{{ bootError }}</p>
    <button class="mini-btn primary" @click="boot">重试</button>
  </div>

  <AuthView v-else-if="phase === 'auth'" :initialized="status.initialized" @done="onAuthDone" />

  <div v-else class="app">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">
          <svg viewBox="0 0 24 24" fill="none" stroke="#2f5d4a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="7.5" cy="12" r="4.5" />
            <path d="M12 12h9.5" />
            <path d="M17.5 12v3.2" />
            <path d="M20.5 12v2.4" />
          </svg>
        </span>
        <div>
          <h1>Keys</h1>
          <p>本地密码库</p>
        </div>
      </div>
      <div class="userbox">
        <span class="user-chip">{{ status.username }}</span>
        <button class="mini-btn" @click="logout">退出</button>
      </div>
    </header>

    <div class="toolbar">
      <label class="search">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input v-model="query" placeholder="搜索名称 / 账号 / 网址" spellcheck="false" />
      </label>
      <button class="btn-primary" @click="openCreate">＋ 新增</button>
    </div>

    <p v-if="!loading && entries.length" class="count">{{ entries.length }} 条记录</p>

    <div v-if="loading" class="hint">加载中…</div>

    <div v-else-if="!entries.length" class="empty">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="10" width="16" height="10" rx="2.5" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </svg>
      <p>{{ query ? '没有匹配的记录' : '还没有任何记录' }}</p>
      <button v-if="!query" class="mini-btn primary" @click="openCreate">创建第一条记录</button>
    </div>

    <ul v-else class="entry-list">
      <li v-for="e in entries" :key="e.id" class="entry">
        <div class="entry-main">
          <div class="entry-title">
            <a v-if="e.url" :href="siteHref(e.url)" target="_blank" rel="noreferrer">{{ e.title }}</a>
            <span v-else>{{ e.title }}</span>
          </div>
          <div class="entry-sub">
            <span>{{ e.username || '未填写账号' }}</span>
            <template v-if="e.url">
              <span class="dot">·</span>
              <span>{{ siteHost(e.url) }}</span>
            </template>
          </div>
          <div class="entry-pass">
            <code>{{ revealed.has(e.id) ? e.password : '••••••••' }}</code>
            <button class="link-btn" @click="toggleReveal(e.id)">
              {{ revealed.has(e.id) ? '隐藏' : '显示' }}
            </button>
            <button class="link-btn" @click="copyText(e.username, '账号')">复制账号</button>
            <button class="link-btn" @click="copyText(e.password, '密码')">复制密码</button>
          </div>
        </div>
        <div class="entry-actions">
          <button class="mini-btn" @click="openEdit(e)">编辑</button>
          <button class="mini-btn danger" @click="askDelete(e)">删除</button>
        </div>
      </li>
    </ul>
  </div>

  <Transition name="fade">
    <EntryForm v-if="editing" :entry="editing" @close="editing = null" @saved="onSaved" />
  </Transition>

  <Transition name="fade">
    <div v-if="deleting" class="overlay" @click.self="deleting = null">
      <div class="modal confirm">
        <h3>删除记录</h3>
        <p>确定删除「{{ deleting.title }}」吗？此操作不可撤销。</p>
        <div class="modal-actions">
          <button class="mini-btn" @click="deleting = null">取消</button>
          <button class="mini-btn danger-solid" @click="confirmDelete">确认删除</button>
        </div>
      </div>
    </div>
  </Transition>

  <Transition name="toast">
    <div v-if="toast" class="toast">{{ toast }}</div>
  </Transition>
</template>

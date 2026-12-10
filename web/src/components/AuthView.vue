<script setup>
import { ref, computed } from 'vue'
import { api } from '../api'

const props = defineProps({
  initialized: { type: Boolean, default: false },
})
const emit = defineEmits(['done'])

const mode = computed(() => (props.initialized ? 'login' : 'setup'))
const username = ref('')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)

async function submit() {
  error.value = ''
  if (!username.value.trim()) {
    error.value = '请填写用户名'
    return
  }
  if (!password.value) {
    error.value = '请填写密码'
    return
  }
  if (mode.value === 'setup') {
    if (password.value.length < 6) {
      error.value = '密码至少 6 位'
      return
    }
    if (password.value !== confirm.value) {
      error.value = '两次输入的密码不一致'
      return
    }
  }
  busy.value = true
  try {
    const result =
      mode.value === 'setup'
        ? await api.setup(username.value.trim(), password.value)
        : await api.login(username.value.trim(), password.value)
    emit('done', result)
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="auth-wrap">
    <div class="auth-card">
      <div class="brand-mark large">
        <svg viewBox="0 0 24 24" fill="none" stroke="#2f5d4a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="7.5" cy="12" r="4.5" />
          <path d="M12 12h9.5" />
          <path d="M17.5 12v3.2" />
          <path d="M20.5 12v2.4" />
        </svg>
      </div>
      <h1>Keys</h1>
      <p class="auth-sub">本地账号密码库 · 数据只保存在本机</p>

      <form class="auth-form" @submit.prevent="submit">
        <label class="field">
          <span>用户名</span>
          <input v-model="username" autocomplete="username" placeholder="例如 cll" />
        </label>
        <label class="field">
          <span>密码</span>
          <input
            v-model="password"
            type="password"
            :autocomplete="mode === 'setup' ? 'new-password' : 'current-password'"
            placeholder="至少 6 位"
          />
        </label>
        <label v-if="mode === 'setup'" class="field">
          <span>确认密码</span>
          <input v-model="confirm" type="password" autocomplete="new-password" placeholder="再次输入密码" />
        </label>

        <p v-if="error" class="form-error">{{ error }}</p>

        <button class="btn-primary block" :disabled="busy">
          {{ busy ? '处理中…' : mode === 'setup' ? '创建并进入' : '登录' }}
        </button>
      </form>

      <p class="auth-note">
        {{ mode === 'setup' ? '首次使用：创建本机账户后即可开始记录。' : '使用本机账户登录。' }}
      </p>
    </div>
  </div>
</template>

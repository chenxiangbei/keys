<script setup>
import { reactive, ref, onMounted, onBeforeUnmount } from 'vue'
import { api } from '../api'

const props = defineProps({
  entry: { type: Object, required: true },
})
const emit = defineEmits(['close', 'saved'])

const isEdit = Boolean(props.entry.id)
const form = reactive({
  title: props.entry.title || '',
  username: props.entry.username || '',
  password: props.entry.password || '',
  url: props.entry.url || '',
  notes: props.entry.notes || '',
})
const showPass = ref(false)
const error = ref('')
const saving = ref(false)
const titleInput = ref(null)

function onKey(e) {
  if (e.key === 'Escape') emit('close')
}

onMounted(() => {
  titleInput.value?.focus()
  window.addEventListener('keydown', onKey)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
})

async function submit() {
  error.value = ''
  if (!form.title.trim()) {
    error.value = '请填写名称'
    return
  }
  if (!form.password) {
    error.value = '请填写密码'
    return
  }
  saving.value = true
  try {
    const payload = {
      title: form.title.trim(),
      username: form.username.trim(),
      password: form.password,
      url: form.url.trim(),
      notes: form.notes.trim(),
    }
    if (isEdit) await api.updateEntry(props.entry.id, payload)
    else await api.createEntry(payload)
    emit('saved')
  } catch (e) {
    error.value = e.message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal">
      <h3>{{ isEdit ? '编辑记录' : '新增记录' }}</h3>

      <form @submit.prevent="submit">
        <label class="field">
          <span>名称 *</span>
          <input ref="titleInput" v-model="form.title" maxlength="120" placeholder="例如 GitHub、公司邮箱" />
        </label>

        <label class="field">
          <span>账号</span>
          <input v-model="form.username" autocomplete="off" placeholder="用户名 / 邮箱 / 手机号" />
        </label>

        <label class="field">
          <span>密码 *</span>
          <div class="pass-wrap">
            <input
              v-model="form.password"
              :type="showPass ? 'text' : 'password'"
              autocomplete="off"
              spellcheck="false"
              placeholder="要保存的密码"
            />
            <button type="button" class="pass-toggle" @click="showPass = !showPass">
              {{ showPass ? '隐藏' : '显示' }}
            </button>
          </div>
        </label>

        <label class="field">
          <span>网址</span>
          <input v-model="form.url" autocomplete="off" spellcheck="false" placeholder="例如 https://github.com（可省略 https://）" />
        </label>

        <label class="field">
          <span>备注</span>
          <textarea v-model="form.notes" rows="2" placeholder="安全问题、备用码等（选填）"></textarea>
        </label>

        <p v-if="error" class="form-error">{{ error }}</p>

        <div class="modal-actions">
          <button type="button" class="mini-btn" @click="emit('close')">取消</button>
          <button type="submit" class="btn-primary" :disabled="saving">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

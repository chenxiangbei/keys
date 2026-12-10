async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  let data = null
  try {
    data = await res.json()
  } catch {
    /* 非 JSON 响应 */
  }
  if (!res.ok) {
    throw new Error(data?.error || `请求失败（${res.status}）`)
  }
  return data
}

export const api = {
  status: () => request('/api/auth/status'),
  setup: (username, password) =>
    request('/api/auth/setup', { method: 'POST', body: JSON.stringify({ username, password }) }),
  login: (username, password) =>
    request('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  listEntries: (q = '') => request(`/api/entries${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createEntry: (entry) => request('/api/entries', { method: 'POST', body: JSON.stringify(entry) }),
  updateEntry: (id, entry) =>
    request(`/api/entries/${id}`, { method: 'PUT', body: JSON.stringify(entry) }),
  deleteEntry: (id) => request(`/api/entries/${id}`, { method: 'DELETE' }),
}

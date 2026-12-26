import { computed, ref, shallowReactive, toRaw, watch } from 'vue'
import { historyCache } from './historyCache.js'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
export const native = Capacitor.isNativePlatform()
export const desktop = location.protocol === 'jianxin:' && !!window.jianxin
export const address = ref(
  localStorage.getItem('jx-address') || (native || desktop ? '' : location.origin),
)
export const token = ref(localStorage.getItem('jx-key') || '')
const hash = new URLSearchParams(location.hash.slice(1))
if (hash.has('key')) {
  token.value = hash.get('key')
  history.replaceState(null, '', location.pathname + location.search)
}
export const status = ref('idle'),
  authError = ref(''),
  model = ref({ bots: [], rooms: [], guideId: 10000, userId: 10001 })
export const entered = ref(false)
let socket,
  timer,
  seq = 0,
  generation = 0,
  cache
let roomIndex = new Map()
const logs = shallowReactive(new Map())
const empty = Object.freeze([])
export const recent = shallowReactive(new Map())
export const messagesFor = (room) => logs.get(room) || empty
// Only materialize a workspace-wide timeline if explicitly requested.
export const messages = computed(() => [...logs.values()].flat().sort((a, b) => a.id - b.id))

function position(list, id) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid].id < id) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function messageIndex(room, id) {
  const list = messagesFor(room)
  const index = position(toRaw(list), id)
  // Read only the target slot through the proxy to observe recalls and later inserts.
  return list[index]?.id === id ? index : -1
}
export function findMessage(room, id) {
  const index = messageIndex(room, id)
  return index < 0 ? undefined : messagesFor(room)[index]
}
const pending = new Map()
export const endpoint = () => address.value.replace(/\/$/, '')
export const profile = computed(() => model.value.profile ?? { nickname: '我', avatar: null })
export const agentAvatars = computed(
  () =>
    new Map(
      model.value.rooms
        .filter((r) => r.kind === 'private' && r.avatar)
        .map((r) => [r.members[0], r.avatar]),
    ),
)
export async function uploadMedia(file) {
  const res = await fetch(endpoint() + '/api/media/upload', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token.value,
      'X-Filename': encodeURIComponent(file.name),
    },
    body: file,
  })
  const media = await res.json()
  if (!res.ok) throw Error(media.error || '上传失败')
  return media
}
export function request(type, fields = {}) {
  if (socket?.readyState !== WebSocket.OPEN) return Promise.reject(Error('尚未连接onebot服务器'))
  const rid = crypto.randomUUID?.() || String(Math.random())
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(rid)
      reject(Error('请求超时，请检查连接'))
    }, 15000)
    pending.set(rid, { resolve, reject, timeout })
    socket.send(JSON.stringify({ type, rid, ...fields }))
  })
}
function settlePending() {
  for (const p of pending.values()) {
    clearTimeout(p.timeout)
    p.reject(Error('连接已断开'))
  }
  pending.clear()
}
function resetHistory() {
  seq = 0
  logs.clear()
  recent.clear()
  roomIndex.clear()
  cache?.reset()
}
function updateModel(value) {
  const { bots, rooms, guideId, userId, workspaceId } = value
  const next = new Map(rooms.map((r) => [r.id, r]))
  // Presence/profile updates don't change history. Drop only removed or reused rooms.
  for (const [id, old] of roomIndex) {
    const room = next.get(id)
    if (!room || room.instance !== old.instance || room.floor !== old.floor) {
      logs.delete(id)
      recent.delete(id)
      cache?.drop(id)
    }
  }
  roomIndex = next
  model.value = {
    bots,
    rooms,
    guideId,
    userId,
    workspaceId,
    profile: value.profile,
    retiredBots: value.retiredBots || [],
  }
}
function visibleMessage(m) {
  const r = roomIndex.get(m.room)
  return r && m.id > (r.floor || 0)
}
function apply(changes) {
  // Populate newly discovered rooms on plain arrays before exposing them to Vue.
  const touched = new Map()
  for (const c of changes) {
    if (c.seq <= seq) continue
    seq = c.seq
    const m = c.message
    if (!visibleMessage(m)) continue
    let list = touched.get(m.room)
    if (!list) {
      list = logs.get(m.room) || []
      touched.set(m.room, list)
    }
    const raw = toRaw(list)
    const index = !raw.length || raw[raw.length - 1].id < m.id ? raw.length : position(raw, m.id)
    let end = index
    if (index === raw.length) list.push(m)
    else if (raw[index].id === m.id) list[index] = m
    else {
      list.splice(index, 0, m)
      end = list.length - 1
    }
    cache?.mark(m.room, index, end)
  }
  for (const [room, list] of touched) {
    if (!logs.has(room)) logs.set(room, shallowReactive(list))
    recent.set(room, list.at(-1))
  }
  cache?.schedule()
}
async function restore(current) {
  if (!crypto.subtle || !globalThis.indexedDB) return
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(address.value + '\n' + token.value),
  )
  if (current !== generation) return
  const key =
    'jx-' + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  cache = historyCache(key, () => ({ model: model.value, logs, seq }))
  const saved = await cache.read()
  if (!saved || current !== generation) return
  updateModel(saved.model)
  const grouped = new Map()
  for (const block of saved.blocks) {
    for (const m of block) {
      if (!visibleMessage(m)) continue
      let list = grouped.get(m.room)
      if (!list) grouped.set(m.room, (list = []))
      list.push(m)
    }
  }
  for (const [room, list] of grouped) {
    logs.set(room, shallowReactive(list))
    recent.set(room, list.at(-1))
  }
  seq = saved.seq
  entered.value = true
}
export async function openLocal() {
  status.value = 'connecting'
  authError.value = ''
  try {
    const result = await window.jianxin.openLocal()
    if (result.error) {
      authError.value = result.error
      status.value = 'idle'
      return
    }
    await login(result.address, result.key, true)
  } catch {
    status.value = 'idle'
    authError.value = '无法启动本机工作区，请重启间信'
  }
}
let localSession = false
export async function login(server, key, local = false) {
  authError.value = ''
  try {
    const u = new URL(server)
    if (
      !['http:', 'https:'].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.pathname !== '/' ||
      u.search ||
      u.hash
    )
      throw Error()
    if (
      desktop &&
      u.protocol === 'http:' &&
      !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    ) {
      authError.value = '远程工作区请使用 HTTPS 地址'
      return
    }
    address.value = u.origin
  } catch {
    authError.value = '请输入完整的服务器地址，例如 https://chat.example.com'
    return
  }
  if (!key.trim()) {
    authError.value = '请填写工作区令牌'
    return
  }
  localSession = local
  const current = ++generation
  clearTimeout(timer)
  cache?.close()
  socket?.close()
  settlePending()
  entered.value = false
  cache = null
  resetHistory()
  token.value = key.trim()
  status.value = 'connecting'
  // Establish the socket concurrently with IndexedDB, then process events in order.
  const restoring = restore(current).catch(() => {
    if (current !== generation) return
    cache?.close()
    resetHistory()
  })
  connect(current, restoring)
  await restoring
}
function connect(current, restoring) {
  if (current !== generation) return
  clearTimeout(timer)
  let ws
  try {
    ws = new WebSocket(endpoint().replace(/^http/, 'ws') + '/client/ws')
    socket = ws
  } catch {
    status.value = 'offline'
    authError.value = '连接地址不可用，请检查服务器地址和 HTTPS 配置'
    return
  }
  status.value = 'connecting'
  let syncing = true,
    buffer = []
  const timeout = setTimeout(() => {
    if (ws.readyState === 0) ws.close()
  }, 8000)
  ws.onopen = () => {
    if (current === generation && ws === socket)
      ws.send(JSON.stringify({ type: 'auth', token: token.value }))
  }
  ws.onmessage = async (event) => {
    if (restoring) {
      await restoring
      restoring = null
    }
    if (current !== generation || ws !== socket) return
    const d = JSON.parse(event.data)
    if (d.type === 'result') {
      const p = pending.get(d.rid)
      if (p) {
        pending.delete(d.rid)
        clearTimeout(p.timeout)
        if (d.error) p.reject(Error(d.error))
        else p.resolve(d.data)
      }
      return
    }
    if (d.type === 'ready') {
      if (d.workspaceId !== model.value.workspaceId || seq > d.latestSeq) {
        resetHistory()
      }
      updateModel(d)
      entered.value = true
      authError.value = ''
      if (localSession) {
        localStorage.setItem('jx-local', '1')
        localStorage.removeItem('jx-address')
        localStorage.removeItem('jx-key')
      } else {
        localStorage.removeItem('jx-local')
        localStorage.setItem('jx-address', address.value)
        localStorage.setItem('jx-key', token.value)
      }
      try {
        let after = seq,
          batch = [],
          lastPaint = performance.now()
        // Live events are buffered, so don't keep chasing a moving server tail.
        while (!after || after < (d.latestSeq ?? Infinity)) {
          const { changes, hasMore } = await request('sync', { after, limit: 500 })
          if (current !== generation || ws !== socket) return
          batch.push(...changes)
          // Older servers infer EOF from a short 100-change page.
          if (!(hasMore ?? changes.length >= 100)) break
          after = changes.at(-1).seq
          if (performance.now() - lastPaint > 120) {
            apply(batch)
            batch = []
            lastPaint = performance.now()
          }
        }
        apply(batch)
        if (buffer.length) apply(buffer)
        buffer = []
        syncing = false
        status.value = 'online'
      } catch {
        ws.close()
      }
    } else if (d.type === 'change') {
      if (syncing) buffer.push(d)
      else apply([d])
    } else if (d.type === 'state') {
      updateModel(d)
      cache?.schedule()
    }
  }
  ws.onclose = async (e) => {
    if (restoring) await restoring
    clearTimeout(timeout)
    if (current !== generation || ws !== socket) return
    settlePending()
    status.value = 'offline'
    if (e.code === 1008) {
      authError.value = '工作区令牌无效，请重新输入'
      logout(false)
      return
    }
    if (!entered.value) {
      authError.value = '无法连接服务器，请检查地址和服务状态'
      return
    }
    timer = setTimeout(() => connect(current), 2200)
  }
}
// Android can return a selected file before authentication and history sync finish.
export function waitForOnline() {
  const connected = () => status.value === 'online' && socket?.readyState === WebSocket.OPEN
  if (connected()) return Promise.resolve()
  if (!entered.value) return Promise.reject(Error('请先登录工作区'))
  const session = generation
  reconnect()
  return new Promise((resolve, reject) => {
    const stop = watch([status, entered], () => {
      if (generation !== session || !entered.value) finish(Error('工作区已切换，请重新选择图片'))
      else if (connected()) finish()
    })
    const timer = setTimeout(() => finish(Error('未能连接服务器，请检查连接后重试')), 15000)
    function finish(error) {
      clearTimeout(timer)
      stop()
      if (error) reject(error)
      else resolve()
    }
  })
}
export function reconnect() {
  if (
    !entered.value ||
    socket?.readyState === WebSocket.CONNECTING ||
    socket?.readyState === WebSocket.OPEN
  )
    return
  socket?.close()
  settlePending()
  connect(generation)
}
export function logout(clearError = true) {
  generation++
  clearTimeout(timer)
  cache?.close()
  socket?.close()
  settlePending()
  cache?.forget().catch(() => {})
  cache = null
  resetHistory()
  entered.value = false
  status.value = 'idle'
  localStorage.removeItem('jx-key')
  localStorage.removeItem('jx-local')
  if (localSession) address.value = ''
  localSession = false
  token.value = ''
  if (clearError) authError.value = ''
}
document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'visible' &&
    entered.value &&
    socket?.readyState !== WebSocket.OPEN
  )
    reconnect()
})
if (native)
  App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) reconnect()
  })

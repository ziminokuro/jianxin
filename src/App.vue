<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import {
  MessageSquare,
  MessagesSquare,
  ContactRound,
  Settings2,
  Plus,
  Search,
  PanelRight,
  ChevronLeft,
  ChevronRight,
  Activity,
  Server,
  Radio,
  ArrowUpRight,
  PlugZap,
  Users,
  Paperclip,
  AtSign,
  SendHorizontal,
  Braces,
  Reply,
  CheckCheck,
  Info,
  X,
  FileText,
  Download,
  Link2,
} from 'lucide-vue-next'
import { Capacitor } from '@capacitor/core'
import { App as NativeApp } from '@capacitor/app'
import { Keyboard } from '@capacitor/keyboard'
import {
  address,
  desktop,
  openLocal,
  token,
  entered,
  login,
  status,
  model,
  profile,
  messagesFor,
  findMessage,
  messageIndex,
  recent,
  request,
  endpoint,
  uploadMedia,
} from './useRelay'
import Login from './Login.vue'
import Manage from './Manage.vue'
import RoomActions from './RoomActions.vue'
import Topology from './Topology.vue'
import Avatar from './Avatar.vue'
import ImageViewer from './ImageViewer.vue'
import AvatarEditor from './AvatarEditor.vue'
import RichText from './RichText.vue'
import ChatHistory from './ChatHistory.vue'
const narrowScreen = window.matchMedia('(max-width: 767px)')
const narrow = ref(narrowScreen.matches)
function onResize() {
  narrow.value = narrowScreen.matches
}
const preview = ref('')
const mobileInput =
  Capacitor.isNativePlatform() ||
  (!desktop &&
    (navigator.userAgentData?.mobile ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      window.matchMedia('(pointer: coarse)').matches))
const selected = ref('p10000'),
  search = ref(''),
  filter = ref('全部'),
  mobileChat = ref(false)
const details = ref(window.innerWidth >= 1280),
  menu = ref(''),
  dialog = ref(''),
  edit = ref(null),
  raw = ref(null)
const replyId = ref(null)
const draft = ref(''),
  mentions = ref([]),
  attachment = ref(null),
  busy = ref(false),
  slowSend = ref(false),
  uploading = ref(false)
const historyView = ref(null),
  input = ref(null),
  uploader = ref(null),
  toast = ref('')
watch([selected, entered], () => {
  preview.value = ''
})
const drafts = new Map()
let toastTimer, pressTimer, cleanupKeyboard, backListener
const current = computed(() => model.value.rooms.find((r) => r.id === selected.value))
const agents = computed(() => new Map(model.value.bots.map((b) => [b.id, b])))
const agent = (id) => agents.value.get(id)
const currentBot = computed(() =>
  current.value?.kind === 'private' ? agent(current.value.members[0]) : null,
)
const chat = computed(() => messagesFor(selected.value))
const quoted = computed(() =>
  replyId.value ? findMessage(selected.value, replyId.value) : undefined,
)
const actionMessage = computed(() =>
  dialog.value === 'message' ? findMessage(selected.value, edit.value.id) : undefined,
)
const roomList = computed(() => {
  const query = search.value.toLowerCase()
  return model.value.rooms
    .filter(
      (r) =>
        (!query || r.name.toLowerCase().includes(query)) &&
        (filter.value === '全部' || r.kind === (filter.value === '私聊' ? 'private' : 'group')),
    )
    .sort((a, b) => (recent.get(b.id)?.id || 0) - (recent.get(a.id)?.id || 0))
})
const disabled = computed(
  () =>
    busy.value ||
    uploading.value ||
    status.value !== 'online' ||
    (currentBot.value && !currentBot.value.online),
)
const clockFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  weekday: 'long',
})
const time = (t) => clockFormat.format(t * 1000)
const date = (t) => dateFormat.format(t * 1000)
const localDay = (t) => new Date(t * 1000).toDateString()
function retiredOwner(id, messageId) {
  return model.value.retiredBots?.find((b) => b.id === id && messageId <= b.through)
}
function senderAvatar(m) {
  const retired = retiredOwner(m.sender, m.id)
  return retired ? retired.avatar || '' : undefined
}
function historicalName(id, messageId) {
  if (id === model.value.userId) return profile.value.nickname
  return retiredOwner(id, messageId)?.name || agent(id)?.name || String(id)
}
function messagePreview(m) {
  if (!m) return '还没有消息'
  if (m.recalled) return '消息已撤回'
  return m.segments
    .filter((s) => s.type !== 'reply')
    .map((s) =>
      s.type === 'text'
        ? s.data.text.slice(0, 256).replace(/[*`#]/g, '')
        : s.type === 'x_welcome'
          ? '欢迎来到你的私人 Agent 工作区'
          : s.type === 'at'
            ? '@' + historicalName(Number(s.data.qq), m.id)
            : '[' +
              ({ image: '图片', file: '文件', x_approval: '审批', forward: '合并转发' }[s.type] ||
                s.type) +
              ']',
    )
    .join(' ')
    .slice(0, 160)
}
function quoteText(id) {
  const m = findMessage(selected.value, Number(id))
  if (!m) return '原消息不可用'
  if (m.recalled) return '原消息已撤回'
  return historicalName(m.sender, m.id) + ' · ' + (messagePreview(m) || '消息')
}
function jumpTo(id) {
  const index = messageIndex(selected.value, Number(id))
  if (index < 0) return notice('原消息不可用')
  historyView.value?.jumpTo(index)
}
function actions(m) {
  clearTimeout(pressTimer)
  if (dialog.value || preview.value) return
  window.getSelection()?.removeAllRanges()
  openDialog('message', m)
}
function cancelPress() {
  clearTimeout(pressTimer)
}
function endPress(event) {
  cancelPress()
  // Suppress the synthetic tap on the newly opened menu when the finger lifts.
  if (dialog.value === 'message' && event.cancelable) event.preventDefault()
}
function startPress(event, m) {
  clearTimeout(pressTimer)
  if (event.touches.length === 1) pressTimer = setTimeout(() => actions(m), 500)
}
function quote(m) {
  if (!m || m.recalled) return
  replyId.value = m.id
  dialog.value = ''
  input.value?.focus()
}
watch(quoted, (m) => {
  if (replyId.value && (!m || m.recalled)) {
    replyId.value = null
    notice('原消息已撤回或不可用，引用已取消')
  }
})
function notice(s, duration = 3500) {
  toast.value = s
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.value = ''), duration)
}
function openDialog(k, b = null) {
  menu.value = ''
  edit.value = b
  dialog.value = k
}
function select(id) {
  if (id !== selected.value) {
    if (current.value)
      drafts.set(selected.value, {
        instance: current.value.instance,
        draft: draft.value,
        replyId: replyId.value,
        mentions: mentions.value,
        attachment: attachment.value,
      })
    const d = drafts.get(id)
    replyId.value = d?.replyId || null
    draft.value = d?.draft || ''
    mentions.value = d?.mentions || []
    attachment.value = d?.attachment || null
  }
  selected.value = id
  mobileChat.value = true
  menu.value = ''
  scrollEnd()
}
async function scrollEnd() {
  await nextTick()
  historyView.value?.latest()
}
watch(entered, (v) => {
  if (!v) {
    drafts.clear()
    replyId.value = null
    menu.value = ''
    details.value = false
    draft.value = ''
    mentions.value = []
    attachment.value = null
    selected.value = 'p10000'
    mobileChat.value = false
    dialog.value = ''
  }
})
watch(
  () => model.value.rooms,
  (rooms, previous) => {
    const live = new Map(rooms.map((r) => [r.id, r]))
    for (const [id, saved] of drafts) {
      const r = live.get(id)
      if (!r || r.instance !== saved.instance) drafts.delete(id)
      else saved.mentions = saved.mentions?.filter((member) => r.members.includes(member))
    }
    const old = previous?.find((r) => r.id === selected.value)
    const r = live.get(selected.value)
    if (old && (!r || old.instance !== r.instance)) {
      replyId.value = null
      draft.value = ''
      mentions.value = []
      attachment.value = null
      selected.value = 'p' + model.value.guideId
      details.value = false
      menu.value = ''
      if (!['delete', 'members'].includes(dialog.value)) dialog.value = ''
    } else if (r) mentions.value = mentions.value.filter((id) => r.members.includes(id))
  },
)
function showJson(m) {
  raw.value = m
  openDialog('json')
}
function href(s) {
  try {
    const v = new URL(s, endpoint())
    return ['https:', 'http:'].includes(v.protocol) && s ? v.href : ''
  } catch {
    return ''
  }
}
function addMention(id) {
  if (!mentions.value.includes(id)) mentions.value = [...mentions.value, id]
  menu.value = ''
  input.value?.focus()
}
let retry = null
async function submit(quick) {
  if (disabled.value) return
  const text = typeof quick === 'string' ? quick : draft.value.trim()
  const r = selected.value
  const segments =
    typeof quick === 'string'
      ? []
      : mentions.value.map((id) => ({ type: 'at', data: { qq: String(id) } }))
  if (text) segments.push({ type: 'text', data: { text } })
  if (attachment.value && typeof quick !== 'string') segments.push(attachment.value)
  if (!segments.length) return
  if (replyId.value && typeof quick !== 'string') {
    if (!quoted.value || quoted.value.recalled) return notice('引用的消息已失效')
    segments.unshift({ type: 'reply', data: { id: String(replyId.value) } })
  }
  const payload = JSON.stringify([r, segments])
  if (retry?.payload !== payload)
    retry = { payload, nonce: crypto.randomUUID?.() || Date.now() + '-' + Math.random() }
  busy.value = true
  const instance = current.value.instance
  const originalDraft = draft.value
  const sentAttachment = attachment.value
  const sentReply = replyId.value
  const sentMentions = [...mentions.value]
  const sending = setTimeout(() => (slowSend.value = true), 200)
  const active = () => entered.value && selected.value === r && current.value?.instance === instance
  const fromComposer = typeof quick !== 'string'
  if (fromComposer) draft.value = ''
  try {
    await request('send', {
      room: r,
      instance,
      segments,
      nonce: retry.nonce,
    })
    retry = null
    if (fromComposer) {
      // Only clear what was sent. A slow acknowledgement may arrive in another room.
      const removeSent = (ids) => ids.filter((id) => !sentMentions.includes(id))
      if (active()) {
        if (replyId.value === sentReply) replyId.value = null
        if (attachment.value === sentAttachment) attachment.value = null
        mentions.value = removeSent(mentions.value)
      } else {
        const saved = drafts.get(r)
        if (saved?.instance === instance) {
          if (saved.replyId === sentReply) saved.replyId = null
          if (saved.attachment === sentAttachment) saved.attachment = null
          saved.mentions = removeSent(saved.mentions || [])
        }
      }
    }
    if (active()) await scrollEnd()
  } catch (e) {
    if (fromComposer && originalDraft) {
      const restore = (next) => (next ? originalDraft + '\n' + next : originalDraft)
      const saved = drafts.get(r)
      if (active()) draft.value = restore(draft.value)
      else if (saved?.instance === instance) saved.draft = restore(saved.draft)
    }
    notice(e.message)
  } finally {
    clearTimeout(sending)
    slowSend.value = false
    busy.value = false
    if (
      active() &&
      !dialog.value &&
      !preview.value &&
      (document.activeElement === document.body ||
        document.activeElement?.classList.contains('send'))
    )
      input.value?.focus()
  }
}
async function upload(e) {
  const file = e.target.files[0],
    r = selected.value,
    instance = current.value?.instance
  e.target.value = ''
  if (!file) return
  if (file.size > 8 * 1024 * 1024) return notice('文件不能超过 8 MB')
  uploading.value = true
  try {
    const v = await uploadMedia(file)
    if (!model.value.rooms.some((room) => room.id === r && room.instance === instance)) return
    if (r === selected.value) attachment.value = v
    else drafts.set(r, { ...drafts.get(r), instance, attachment: v })
  } catch (e) {
    notice(e.message)
  } finally {
    uploading.value = false
  }
}
async function decide(m, index, decision) {
  try {
    await request('approval', { messageId: m.id, index, decision })
  } catch (e) {
    notice(e.message)
  }
}
function keydown(e) {
  if (mobileInput) return
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    submit()
  }
}
function showRooms() {
  dialog.value = ''
  mobileChat.value = false
}
function closeOverlays(e) {
  if (!e.target.closest('.menu-wrap')) menu.value = ''
}
function dismissLayer() {
  if (preview.value) preview.value = ''
  else if (dialog.value) dialog.value = ''
  else if (menu.value) menu.value = ''
  else if (details.value && entered.value) details.value = false
  else return false
  return true
}
const exitPrompt = '再按一次返回键退出间信'
let exitUntil = 0
function cancelExit() {
  exitUntil = 0
  if (toast.value === exitPrompt) toast.value = ''
}
watch([entered, mobileChat, dialog, preview, menu, details, selected, search, filter], cancelExit)
function androidBack() {
  clearTimeout(pressTimer)
  if (dismissLayer()) return
  if (entered.value && mobileChat.value && narrow.value) {
    showRooms()
    return
  }
  if (entered.value && search.value) {
    search.value = ''
    return
  }
  const now = performance.now()
  if (now < exitUntil) {
    cancelExit()
    NativeApp.exitApp()
    return
  }
  exitUntil = now + 2000
  notice(exitPrompt, 2000)
}
function esc(e) {
  if (e.key !== 'Escape' || preview.value || e.defaultPrevented) return
  dismissLayer()
}
onMounted(async () => {
  if (desktop && localStorage.getItem('jx-local')) openLocal()
  else if (token.value && address.value) login(address.value, token.value)
  narrowScreen.addEventListener('change', onResize)
  document.addEventListener('click', closeOverlays)
  if (Capacitor.getPlatform() === 'android') {
    backListener = NativeApp.addListener('backButton', androidBack)
    document.addEventListener('visibilitychange', cancelExit)
    document.addEventListener('pointerdown', cancelExit)
  }
  document.addEventListener('keydown', esc)
  if (Capacitor.isNativePlatform())
    cleanupKeyboard = await Keyboard.addListener('keyboardDidShow', () => scrollEnd())
})
onBeforeUnmount(() => {
  narrowScreen.removeEventListener('change', onResize)
  document.removeEventListener('click', closeOverlays)
  document.removeEventListener('keydown', esc)
  clearTimeout(pressTimer)
  clearTimeout(toastTimer)
  backListener?.then((handle) => handle.remove())
  document.removeEventListener('visibilitychange', cancelExit)
  document.removeEventListener('pointerdown', cancelExit)
  cleanupKeyboard?.remove()
})
</script>
<template>
  <Login v-if="!entered" />
  <main v-else class="workspace" :class="{ 'show-chat': mobileChat }">
    <nav class="rail" aria-label="工作区导航">
      <img class="rail-logo" src="/mark.svg" alt="间信" />
      <div class="rail-rule" />
      <button class="rail-btn active" title="消息" aria-label="消息" @click="showRooms">
        <MessagesSquare />
      </button>
      <button
        class="rail-btn"
        aria-label="Agent 通讯录"
        title="Agent 通讯录"
        @click="openDialog('agents')"
      >
        <ContactRound />
      </button>
      <div class="grow" />
      <button
        class="rail-btn"
        title="工作区设置"
        aria-label="工作区设置"
        @click="openDialog('settings')"
      >
        <Settings2 />
      </button>
      <button
        class="user-mark"
        :title="profile.nickname + ' · 个人资料'"
        aria-label="个人资料"
        @click="openDialog('settings')"
      >
        <Avatar :id="model.userId" small />
      </button>
    </nav>
    <aside class="sidebar">
      <div class="side-heading">
        <div>
          <span class="wordmark">
            间信
            <span class="brand-dot"></span>
          </span>
          <small>私人工作区</small>
        </div>
        <div class="menu-wrap">
          <button
            class="icon add"
            aria-label="添加会话"
            title="添加会话"
            @click="menu = menu === 'add' ? '' : 'add'"
          >
            <Plus :size="18" />
          </button>
          <div v-if="menu === 'add'" class="popover add-menu">
            <button @click="openDialog('agent')">
              <PlugZap :size="16" />
              接入 Agent
            </button>
            <button @click="openDialog('group')">
              <Users :size="16" />
              新建群聊
            </button>
          </div>
        </div>
      </div>
      <label class="search">
        <Search :size="16" />
        <input v-model="search" placeholder="搜索会话" aria-label="搜索会话" />
      </label>
      <div class="filters">
        <button
          v-for="f in ['全部', '私聊', '群聊']"
          :class="{ chosen: filter === f }"
          @click="filter = f"
        >
          {{ f }}
        </button>
      </div>
      <div class="section-label">
        会话列表
        <span>{{ String(roomList.length).padStart(2, '0') }}</span>
      </div>
      <div class="room-list">
        <button
          v-for="r in roomList"
          :key="r.id"
          v-memo="[r, model, selected === r.id, recent.get(r.id)]"
          class="room-item"
          :class="{ selected: r.id === selected }"
          @click="select(r.id)"
        >
          <Avatar
            :id="r.members[0]"
            :avatar="r.avatar"
            :group="r.kind === 'group'"
            :online="r.kind === 'group' ? undefined : agent(r.members[0])?.online"
          />
          <span class="room-data">
            <span>
              <b>{{ r.name }}</b>
              <time v-if="recent.get(r.id)">{{ time(recent.get(r.id).time) }}</time>
            </span>
            <small>{{ messagePreview(recent.get(r.id)) }}</small>
          </span>
        </button>
        <p v-if="!roomList.length" class="empty-list">
          {{ search ? '没有匹配的会话' : '此分类暂无会话' }}
        </p>
      </div>
      <div class="side-bottom">
        <span class="server-icon"><Server :size="19" /></span>
        <div>
          <strong>onebot服务器</strong>
          <small>
            <i class="dot" :class="{ on: status === 'online' }" />
            {{ status === 'online' ? '已连接' : '正在连接' }}
          </small>
        </div>
        <button class="icon" aria-label="服务器设置" @click="openDialog('settings')">
          <ChevronRight :size="15" />
        </button>
      </div>
    </aside>
    <section class="conversation" v-if="current && (!narrow || mobileChat)">
      <header class="chat-head">
        <button class="icon back" aria-label="返回会话列表" @click="mobileChat = false">
          <ChevronLeft />
        </button>
        <Avatar
          :id="current.members[0]"
          :avatar="current.avatar"
          :group="current.kind === 'group'"
          small
        />
        <div>
          <h1>{{ current.name }}</h1>
          <small>
            <i class="dot" :class="{ on: current.kind === 'group' || currentBot?.online }" />
            {{
              status !== 'online'
                ? '正在连接onebot服务器'
                : currentBot
                  ? currentBot.online
                    ? '在线'
                    : '离线'
                  : current.members.length + 1 + ' 位成员'
            }}
            <i class="sep" />
            {{ current.kind === 'group' ? '群聊' : '私聊' }}
          </small>
        </div>
        <div class="grow" />
        <button
          class="icon"
          :class="{ toggled: details }"
          title="会话信息"
          aria-label="会话信息"
          @click="details = !details"
        >
          <PanelRight :size="19" />
        </button>
      </header>
      <ChatHistory ref="historyView" :key="current.instance" :messages="chat">
        <template #empty>
          <p class="empty-log">
            <MessageSquare :size="23" />
            {{ current.kind === 'group' ? '选择 @ 成员，开始群聊' : '发送第一条消息，开始对话' }}
          </p>
        </template>
        <template #default="{ message: m, previous }">
          <div v-if="!previous || localDay(previous.time) !== localDay(m.time)" class="date-line">
            <span />
            {{ date(m.time) }}
            <span />
          </div>
          <article :id="'msg-' + m.id" class="message" :class="{ mine: m.sender === model.userId }">
            <Avatar :id="m.sender" :avatar="senderAvatar(m)" small />
            <div class="msg-stack">
              <div class="msg-meta">
                <b>{{ historicalName(m.sender, m.id) }}</b>
                <time>{{ time(m.time) }}</time>
                <CheckCheck v-if="m.sender === model.userId" :size="12" />
              </div>
              <div
                class="bubble"
                :class="{
                  welcome: m.sender === model.guideId && m.segments[0]?.type === 'x_welcome',
                }"
                @contextmenu.prevent="actions(m)"
                @touchstart.passive="startPress($event, m)"
                @touchcancel="cancelPress"
                @touchend="endPress"
                @touchmove.passive="cancelPress"
              >
                <em v-if="m.recalled">消息已撤回</em>
                <template v-for="(s, j) in m.segments" :key="j">
                  <template v-if="s.type === 'x_welcome' && m.sender === model.guideId">
                    <div class="welcome-cover">
                      <div class="cover-label">
                        <Radio :size="13" />
                        ONEBOT v11
                      </div>
                      <h2>
                        欢迎来到间信
                        <span>。</span>
                      </h2>
                      <p>你的私人 Agent 工作区</p>
                      <Topology />
                    </div>
                    <div class="welcome-body">
                      <p>我是onebot助手。你可以先检查连接，再接入支持 OneBot v11 的 AI Agent。</p>
                      <div class="quick-actions">
                        <button @click="submit('检查服务器状态')" :disabled="disabled">
                          <Activity :size="15" />
                          检查连接
                        </button>
                        <button @click="openDialog('agent')">
                          <PlugZap :size="15" />
                          接入 Agent
                          <ArrowUpRight :size="13" />
                        </button>
                      </div>
                    </div>
                  </template>
                  <button
                    v-else-if="s.type === 'reply'"
                    class="quote-strip"
                    title="定位原消息"
                    @click="jumpTo(s.data.id)"
                  >
                    <Reply :size="15" />
                    <span>{{ quoteText(s.data.id) }}</span>
                  </button>
                  <RichText v-else-if="s.type === 'text'" :text="s.data.text" @notice="notice" />
                  <span v-else-if="s.type === 'at'" class="mention">
                    @{{ historicalName(Number(s.data.qq), m.id) }}
                  </span>
                  <button
                    v-else-if="s.type === 'image' && href(s.data.url || s.data.file)"
                    class="thumbnail"
                    aria-label="查看大图"
                    @click="preview = href(s.data.url || s.data.file)"
                  >
                    <img
                      class="chat-image"
                      loading="lazy"
                      :src="href(s.data.url || s.data.file)"
                      alt="聊天图片"
                      decoding="async"
                    />
                  </button>
                  <a
                    v-else-if="
                      ['file', 'video', 'record'].includes(s.type) &&
                      href(s.data.url || s.data.file)
                    "
                    class="file-link"
                    :href="href(s.data.url || s.data.file)"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <FileText :size="17" />
                    {{ s.data.name || '打开附件' }}
                    <Download :size="14" />
                  </a>
                  <div v-else-if="s.type === 'x_approval'" class="approval">
                    <strong>{{ s.data.title || '审批请求' }}</strong>
                    <p>{{ s.data.description || s.data.prompt }}</p>
                    <small v-if="s.data.decision">
                      {{ s.data.decision === 'allow' ? '已允许' : '已拒绝' }}
                    </small>
                    <small
                      v-else-if="
                        retiredOwner(m.sender, m.id) || !current.members.includes(m.sender)
                      "
                    >
                      发起方已离开会话
                    </small>
                    <div v-else class="quick-actions">
                      <button @click="decide(m, j, 'allow')">允许</button>
                      <button @click="decide(m, j, 'deny')">拒绝</button>
                    </div>
                  </div>
                  <details v-else-if="s.type === 'forward'">
                    <summary>合并转发 · {{ s.data.nodes?.length || 0 }} 条</summary>
                    <div v-for="node in s.data.nodes" class="forward-node">
                      <strong>{{ node.data?.name || node.data?.nickname || '转发消息' }}</strong>
                      <p>
                        {{
                          Array.isArray(node.data?.content)
                            ? node.data.content
                                .map((x) => x.data?.text || '[' + x.type + ']')
                                .join('')
                            : node.data?.content || node.data?.id
                        }}
                      </p>
                    </div>
                  </details>
                  <button v-else class="text-btn" @click="showJson(m)">
                    {{
                      s.type === 'reply' ? '引用消息 #' + s.data.id : '查看 ' + s.type + ' 消息段'
                    }}
                  </button>
                </template>
              </div>
            </div>
            <button
              class="msg-more icon"
              title="查看原始 JSON"
              aria-label="查看原始 JSON"
              @click="showJson(m)"
            >
              <Braces :size="14" />
            </button>
          </article>
        </template>
      </ChatHistory>
      <div class="compose-area">
        <div class="composer">
          <div v-if="quoted" class="draft-quote">
            <button class="quote-strip" @click="jumpTo(replyId)">
              <Reply :size="15" />
              <span>{{ quoteText(replyId) }}</span>
            </button>
            <button class="icon" aria-label="取消引用" @click="replyId = null">
              <X :size="16" />
            </button>
          </div>
          <div v-if="mentions.length || attachment" class="chips">
            <button v-for="id in mentions" @click="mentions = mentions.filter((v) => v !== id)">
              @{{ agent(id)?.name }}
              <X :size="12" />
            </button>
            <button v-if="attachment" @click="attachment = null">
              <Paperclip :size="12" />
              {{ attachment.data.name }}
              <X :size="12" />
            </button>
          </div>
          <textarea
            ref="input"
            v-model="draft"
            :placeholder="
              current.kind === 'group'
                ? '写消息，使用 @ 选择 Agent…'
                : '发消息给' + current.name + '…'
            "
            aria-label="消息内容"
            :enterkeyhint="mobileInput ? 'enter' : undefined"
            @keydown="keydown"
          />
          <div class="compose-tools">
            <input ref="uploader" hidden type="file" @change="upload" />
            <button
              class="icon"
              :disabled="uploading"
              title="上传附件（最多 8 MB）"
              aria-label="上传附件"
              @click="uploader.click()"
            >
              <Paperclip :size="18" />
            </button>
            <div v-if="current.kind === 'group'" class="menu-wrap">
              <button
                class="icon"
                title="提及成员"
                aria-label="提及成员"
                @click="menu = menu === 'mention' ? '' : 'mention'"
              >
                <AtSign :size="18" />
              </button>
              <div v-if="menu === 'mention'" class="popover mention-menu">
                <button v-for="id in current.members" @click="addMention(id)">
                  @{{ agent(id)?.name }}
                </button>
              </div>
            </div>
            <small v-if="uploading">正在上传…</small>
            <div class="grow" />
            <span v-if="!mobileInput" class="enter-hint">Enter 发送</span>
            <button
              class="send"
              aria-label="发送消息"
              :disabled="disabled || (!draft.trim() && !attachment && !mentions.length)"
              @click="submit()"
            >
              <SendHorizontal :size="16" />
              {{ slowSend ? '发送中' : '发送' }}
            </button>
          </div>
        </div>
      </div>
    </section>
    <aside v-if="details && current" class="inspector">
      <header>
        <h3>会话信息</h3>
        <button class="icon" aria-label="收起会话信息" @click="details = false">
          <X :size="16" />
        </button>
      </header>
      <div class="profile">
        <AvatarEditor :key="current.instance" :room="current" @notice="notice" />
        <h2>{{ current.name }}</h2>
        <small>
          {{
            currentBot?.mode === 'builtin'
              ? '内置连接助手'
              : currentBot
                ? 'OneBot Agent'
                : 'Agent 群聊'
          }}
        </small>
      </div>
      <div class="detail-section">
        <h4>
          <Info :size="15" />
          基本信息
        </h4>
        <p>
          会话类型
          <b>{{ currentBot ? '私聊' : '群聊' }}</b>
        </p>
        <p>
          {{ currentBot ? 'Agent ID' : '群号' }}
          <code>{{ current.id.slice(1) }}</code>
        </p>
        <p>
          {{ currentBot ? '连接状态' : '成员数量' }}
          <b>
            {{ currentBot ? (currentBot.online ? '在线' : '离线') : current.members.length + 1 }}
          </b>
        </p>
      </div>
      <div class="detail-section">
        <h4>
          <Link2 :size="15" />
          {{ currentBot ? '连接信息' : '群聊成员' }}
        </h4>
        <template v-if="currentBot">
          <p>
            协议
            <b>OneBot v11</b>
          </p>
          <p>
            连接方式
            <b>
              {{
                currentBot.mode === 'builtin'
                  ? '内置 WebSocket'
                  : currentBot.mode === 'ws'
                    ? '正向 WebSocket'
                    : '反向 WebSocket'
              }}
            </b>
          </p>
          <button
            v-if="currentBot.mode !== 'builtin'"
            class="secondary"
            @click="openDialog('agent', currentBot)"
          >
            编辑接入设置
          </button>
        </template>
        <template v-else>
          <p class="member-name">
            <Avatar :id="model.userId" small />
            <span>{{ profile.nickname }}</span>
            <b>群主</b>
          </p>
          <p v-for="id in current.members" :key="id" class="member-name">
            <Avatar :id="id" small />
            <span>{{ agent(id)?.name }}</span>
            <i class="dot" :class="{ on: agent(id)?.online }" />
          </p>
          <button
            class="secondary"
            :disabled="status !== 'online'"
            @click="openDialog('members', current)"
          >
            管理群成员
          </button>
        </template>
      </div>
      <div v-if="currentBot?.mode !== 'builtin'" class="detail-section">
        <button
          class="secondary danger"
          :disabled="status !== 'online' || currentBot?.online"
          @click="openDialog('delete', current)"
        >
          {{ currentBot ? '删除 Agent' : '删除群聊' }}
        </button>
        <p v-if="currentBot?.online">Agent 离线后可以删除。</p>
      </div>
    </aside>
  </main>
  <ImageViewer v-if="preview && entered" :src="preview" @close="preview = ''" />
  <div v-if="dialog === 'message'" class="veil" @click.self="dialog = ''">
    <section class="modal message-actions" role="dialog" aria-modal="true" aria-label="消息操作">
      <p>{{ quoteText(edit.id) }}</p>
      <button v-if="actionMessage && !actionMessage.recalled" @click="quote(actionMessage)">
        <Reply :size="18" />
        引用
      </button>
      <button v-if="actionMessage" @click="showJson(actionMessage)">
        <Braces :size="18" />
        查看原始 JSON
      </button>
      <button @click="dialog = ''">取消</button>
    </section>
  </div>
  <RoomActions
    v-else-if="dialog === 'members' || dialog === 'delete'"
    :key="dialog + edit.instance"
    :target="edit"
    :intent="dialog"
    @close="dialog = ''"
    @notice="notice"
  />
  <Manage
    v-else-if="dialog"
    :key="dialog + String(edit?.id || '')"
    :kind="dialog"
    :agent="edit"
    :json="raw"
    @close="dialog = ''"
    @select="select"
    @edit="(b) => openDialog('agent', b)"
    @add="openDialog('agent')"
    @remove="(r) => openDialog('delete', r)"
    @notice="notice"
  />
  <div v-if="toast" class="toast" role="status">{{ toast }}</div>
</template>

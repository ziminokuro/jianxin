<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import {
  X,
  PlugZap,
  Users,
  SlidersHorizontal,
  Copy,
  ArrowUpRight,
  Radio,
  LogOut,
  Plus,
} from 'lucide-vue-next'
import { model, profile, request, endpoint, status, logout } from './useRelay'
import Avatar from './Avatar.vue'
import AvatarEditor from './AvatarEditor.vue'
const props = defineProps({ kind: String, agent: Object, json: Object })
const emit = defineEmits(['close', 'select', 'edit', 'notice', 'add', 'remove'])
const usedIds = new Set(model.value.bots.map((b) => b.id))
let nextId = 10010
while (usedIds.has(nextId)) nextId++
const editRoom = model.value.rooms.find((r) => r.id === 'p' + props.agent?.id)
const editInstance = editRoom?.instance
const liveAgent = computed(() => model.value.bots.find((b) => b.id === props.agent?.id))
const form = ref({
  id: props.agent?.id || nextId,
  name: props.agent?.name || '',
  mode: props.agent?.mode || 'ws',
  endpoint: props.agent?.endpoint || '',
  token: '',
  members: [],
})
const saved = ref(false),
  secret = ref(''),
  busy = ref(false),
  err = ref('')
const nickname = ref(profile.value.nickname)
watch(
  () => profile.value.nickname,
  (next, previous) => {
    if (nickname.value === previous) nickname.value = next
  },
)
async function saveNickname() {
  if (busy.value) return
  busy.value = true
  err.value = ''
  try {
    await request('profile_save', {
      workspaceId: model.value.workspaceId,
      nickname: nickname.value.trim(),
    })
    nickname.value = profile.value.nickname
    emit('notice', '昵称已保存')
  } catch (e) {
    err.value = e.message
  } finally {
    busy.value = false
  }
}
const wsUrl = computed(() => endpoint().replace(/^http/, 'ws') + '/onebot/v11/ws')
onMounted(async () => {
  if (props.agent) {
    try {
      const v = await request('bot_credentials', { id: props.agent.id })
      secret.value = v.token
    } catch (e) {
      err.value = e.message
    }
  }
})
async function save() {
  if (busy.value) return
  busy.value = true
  err.value = ''
  try {
    if (props.kind === 'group') {
      const r = await request('group_add', { name: form.value.name, members: form.value.members })
      emit('select', r.id)
      emit('close')
    } else {
      const f = form.value
      const r = await request('bot_save', {
        id: f.id,
        name: f.name,
        mode: f.mode,
        endpoint: f.endpoint,
        token: f.token,
        edit: !!props.agent,
        instance: editInstance,
      })
      if (f.mode === 'ws') secret.value = (await request('bot_credentials', { id: r.id })).token
      emit('select', 'p' + r.id)
      saved.value = true
    }
  } catch (e) {
    err.value = e.message
  } finally {
    busy.value = false
  }
}
async function copy(s) {
  try {
    await navigator.clipboard.writeText(s)
    emit('notice', '已复制到剪贴板')
  } catch {
    emit('notice', '请手动选择并复制')
  }
}
function leaveWorkspace() {
  logout()
  emit('close')
}
function openContact(id) {
  emit('select', 'p' + id)
  emit('close')
}
</script>
<template>
  <div class="veil" @click.self="$emit('close')">
    <section
      class="modal"
      role="dialog"
      aria-modal="true"
      :aria-label="
        {
          agent: '接入设置',
          group: '新建群聊',
          settings: '工作区设置',
          agents: 'Agent 通讯录',
          json: '消息详情',
        }[kind]
      "
      @keydown.esc.stop="$emit('close')"
    >
      <button class="icon modal-x" aria-label="关闭" @click="$emit('close')">
        <X :size="19" />
      </button>
      <template v-if="kind === 'agent' || kind === 'group'">
        <div class="modal-badge"><component :is="kind === 'group' ? Users : PlugZap" /></div>
        <h2>
          {{
            kind === 'group'
              ? '新建群聊'
              : saved
                ? '接入配置已保存'
                : agent
                  ? 'Agent 接入设置'
                  : '接入 Agent'
          }}
        </h2>
        <form v-if="!saved" @submit.prevent="save">
          <label>
            {{ kind === 'group' ? '群聊名称' : 'Agent 名称' }}
            <input
              v-model.trim="form.name"
              required
              maxlength="60"
              autofocus
              :placeholder="kind === 'group' ? '例如：项目讨论' : '例如：我的研究助手'"
            />
          </label>
          <template v-if="kind === 'agent'">
            <p class="adapter-help">Agent 需要支持 OneBot v11 WebSocket，或已配置对应适配器。</p>
            <label>
              OneBot Self ID
              <input type="number" v-model.number="form.id" :disabled="!!agent" min="1" required />
            </label>
            <label>
              连接方式
              <select v-model="form.mode">
                <option value="ws">Agent 连入服务器（正向 WS）</option>
                <option value="ws-reverse">服务器连接 Agent（反向 WS）</option>
              </select>
            </label>
            <label v-if="form.mode === 'ws-reverse'">
              Agent 的 WebSocket 地址
              <input v-model="form.endpoint" placeholder="ws://127.0.0.1:6199/ws" required />
            </label>
            <label>
              接入令牌
              <input
                type="password"
                v-model="form.token"
                :placeholder="
                  agent
                    ? '留空沿用当前模式的令牌'
                    : form.mode === 'ws'
                      ? '留空自动生成'
                      : '按 Agent 配置填写，可留空'
                "
                autocomplete="off"
              />
            </label>
            <div v-if="agent && agent.mode === 'ws'" class="connection-box">
              <small>当前接入地址</small>
              <code>{{ wsUrl }}</code>
              <button type="button" class="text-btn" @click="copy(secret)">
                复制当前令牌
                <Copy :size="13" />
              </button>
            </div>
          </template>
          <template v-else>
            <label>群聊成员</label>
            <label v-for="b in model.bots" class="check-row">
              <input type="checkbox" v-model="form.members" :value="b.id" />
              <Avatar :id="b.id" small />
              {{ b.name }}
            </label>
          </template>
          <p class="error" v-if="err" role="alert">{{ err }}</p>
          <button class="primary" :disabled="busy">
            {{ busy ? '正在保存…' : kind === 'group' ? '创建群聊' : '保存接入配置' }}
          </button>
          <button
            v-if="agent && liveAgent"
            type="button"
            class="text-btn danger remove-agent"
            :disabled="liveAgent.online || busy || status !== 'online'"
            @click="$emit('remove', editRoom)"
          >
            {{ liveAgent.online ? 'Agent 离线后可以删除' : '删除 Agent' }}
          </button>
        </form>
        <template v-else>
          <p>
            {{
              form.mode === 'ws'
                ? '将地址和令牌填入 Agent 的 OneBot v11 客户端配置。'
                : 'onebot服务器将自动连接这个地址，连接成功后会显示在线。'
            }}
          </p>
          <div v-if="form.mode === 'ws'" class="connection-box">
            <small>WebSocket 地址</small>
            <code>{{ wsUrl }}</code>
            <button class="text-btn" @click="copy(wsUrl)">
              复制地址
              <Copy :size="13" />
            </button>
            <small>Authorization: Bearer</small>
            <code>{{ secret }}</code>
            <button class="text-btn" @click="copy(secret)">
              复制令牌
              <Copy :size="13" />
            </button>
          </div>
          <button class="primary" @click="$emit('close')">
            进入会话
            <ArrowUpRight :size="16" />
          </button>
        </template>
      </template>
      <template v-if="kind === 'settings'">
        <div class="modal-badge"><SlidersHorizontal /></div>
        <h2>工作区设置</h2>
        <section class="personal-settings" aria-label="个人资料">
          <AvatarEditor @notice="emit('notice', $event)" />
          <form @submit.prevent="saveNickname">
            <label for="my-nickname">我的昵称</label>
            <div class="nickname-entry">
              <input
                id="my-nickname"
                v-model="nickname"
                maxlength="60"
                required
                autocomplete="nickname"
                :disabled="busy"
              />
              <button
                class="secondary"
                :disabled="
                  busy ||
                  status !== 'online' ||
                  !nickname.trim() ||
                  nickname.trim() === profile.nickname
                "
              >
                保存
              </button>
            </div>
            <p v-if="err" role="alert" class="error">{{ err }}</p>
          </form>
        </section>
        <div class="facts">
          <p>
            onebot服务器
            <strong>{{ endpoint() }}</strong>
          </p>
          <p>
            客户端连接
            <strong>{{ status === 'online' ? '在线' : '重新连接中' }}</strong>
          </p>
          <p>
            协议
            <strong>OneBot v11</strong>
          </p>
          <p>
            我的用户 ID
            <strong>{{ model.userId }}</strong>
          </p>
        </div>
        <button class="secondary" @click="leaveWorkspace">
          <LogOut :size="16" />
          退出工作区
        </button>
      </template>
      <template v-if="kind === 'agents'">
        <div class="modal-badge"><Radio /></div>
        <h2>Agent 通讯录</h2>
        <div v-for="b in model.bots" class="directory-row">
          <Avatar :id="b.id" :online="b.online" />
          <button class="contact-name" @click="openContact(b.id)">
            <strong>{{ b.name }}</strong>
            <small>
              {{ b.mode === 'builtin' ? '内置助手' : 'ID ' + b.id }} ·
              {{ b.online ? '在线' : '离线' }}
            </small>
          </button>
          <button v-if="b.mode !== 'builtin'" class="text-btn" @click="$emit('edit', b)">
            设置
          </button>
        </div>
        <button class="primary" @click="$emit('add')">
          <Plus :size="16" />
          接入 Agent
        </button>
      </template>
      <template v-if="kind === 'json'">
        <h2>原始消息</h2>
        <pre class="json">{{ JSON.stringify(json, null, 2) }}</pre>
        <button class="secondary" @click="copy(JSON.stringify(json, null, 2))">
          <Copy :size="15" />
          复制 JSON
        </button>
      </template>
    </section>
  </div>
</template>

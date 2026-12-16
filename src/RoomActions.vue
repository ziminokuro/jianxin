<script setup>
import { computed, ref, watch } from 'vue'
import { Users, Trash2, X } from 'lucide-vue-next'
import Avatar from './Avatar.vue'
import { model, profile, request, status } from './useRelay'

const props = defineProps({ target: Object, intent: String })
const emit = defineEmits(['close', 'notice'])
const room = computed(() =>
  model.value.rooms.find((r) => r.id === props.target.id && r.instance === props.target.instance),
)
const privateChat = props.target.kind === 'private'
const deleting = props.intent === 'delete'
const title = deleting ? (privateChat ? '删除 Agent' : '删除群聊') : '管理群成员'
const agent = computed(() => model.value.bots.find((b) => b.id === props.target.members[0]))
const members = computed(() => model.value.bots.filter((b) => room.value?.members.includes(b.id)))
const candidates = computed(() =>
  model.value.bots.filter((b) => !room.value?.members.includes(b.id)),
)
const busy = ref(false),
  error = ref('')
watch(room, (value) => {
  if (!value && !busy.value) emit('close')
})

async function change(operation, member) {
  if (!room.value || busy.value) return
  const target = { room: room.value.id, instance: room.value.instance }
  busy.value = true
  error.value = ''
  try {
    if (deleting) {
      await request(privateChat ? 'bot_delete' : 'group_delete', target)
      emit('notice', privateChat ? 'Agent 已删除，ID 已释放' : '群聊已删除')
      emit('close')
    } else {
      const contact = model.value.rooms.find((r) => r.id === 'p' + member.id)
      await request('group_member', {
        ...target,
        operation,
        member: member.id,
        memberInstance: contact?.instance,
      })
      emit('notice', member.name + (operation === 'invite' ? ' 已加入群聊' : ' 已移出群聊'))
    }
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
    if (!room.value) emit('close')
  }
}
</script>
<template>
  <div class="veil" @click.self="$emit('close')">
    <section
      class="modal"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      @keydown.esc.stop="$emit('close')"
    >
      <button class="icon modal-x" aria-label="关闭" @click="$emit('close')">
        <X :size="19" />
      </button>
      <div class="modal-badge"><component :is="deleting ? Trash2 : Users" /></div>
      <h2>{{ title }}</h2>
      <template v-if="deleting">
        <p v-if="privateChat">
          删除「{{ target.name }}」会清除私聊记录、移除所有群成员关系，并释放 ID
          {{ target.members[0] }}。已有群消息会保留。
        </p>
        <p v-else>删除「{{ target.name }}」会同时清除这个群的聊天记录，此操作无法撤销。</p>
        <p v-if="privateChat && agent?.online" class="error">Agent 在线，请先断开连接。</p>
        <div class="confirm-actions">
          <button class="secondary" @click="$emit('close')">取消</button>
          <button
            class="danger-solid"
            :disabled="busy || status !== 'online' || (privateChat && agent?.online)"
            @click="change()"
          >
            确认删除
          </button>
        </div>
      </template>
      <template v-else>
        <h4>当前成员 · {{ members.length + 1 }}</h4>
        <div class="directory-row">
          <Avatar :id="model.userId" small />
          <strong class="grow">{{ profile.nickname }}</strong>
          <small>群主</small>
        </div>
        <div v-for="b in members" :key="b.id" class="directory-row">
          <Avatar :id="b.id" small />
          <strong class="grow">{{ b.name }}</strong>
          <button
            class="text-btn danger"
            :disabled="busy || status !== 'online'"
            :aria-label="'移出 ' + b.name"
            @click="change('kick', b)"
          >
            移出
          </button>
        </div>
        <h4 class="invite-heading">可邀请的 Agent</h4>
        <p v-if="!candidates.length">通讯录中的 Agent 都已在群内。</p>
        <div v-for="b in candidates" :key="b.id" class="directory-row">
          <Avatar :id="b.id" small />
          <strong class="grow">{{ b.name }}</strong>
          <button
            class="secondary"
            :disabled="busy || status !== 'online'"
            :aria-label="'邀请 ' + b.name"
            @click="change('invite', b)"
          >
            邀请
          </button>
        </div>
      </template>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </section>
  </div>
</template>

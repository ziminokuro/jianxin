<script setup>
import { ref } from 'vue'
import { Camera } from 'lucide-vue-next'
import Avatar from './Avatar.vue'
import { model, profile, request, status, uploadMedia, waitForOnline } from './useRelay'

const props = defineProps({ room: Object })
const emit = defineEmits(['notice'])
const picker = ref(null),
  busy = ref(false),
  error = ref(''),
  retryFile = ref(null)

// Store a small square thumbnail regardless of the original camera resolution.
async function thumbnail(file) {
  // Photo providers can return an empty or generic MIME type. Decode the selected
  // image itself; the upload limit applies to the resulting 256px PNG.
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = () => reject(Error('无法读取这张图片，请重新选择'))
      image.src = url
    })
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = Math.min(side, 256)
    canvas
      .getContext('2d')
      .drawImage(
        image,
        (image.naturalWidth - side) / 2,
        (image.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        canvas.width,
        canvas.height,
      )
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error('无法生成头像，请重试'))), 'image/png'),
    )
    return new File([blob], 'avatar.png', { type: 'image/png' })
  } finally {
    URL.revokeObjectURL(url)
  }
}
async function save(file) {
  if (busy.value) return
  error.value = ''
  retryFile.value = null
  const room = props.room
  const workspaceId = model.value.workspaceId
  async function waitForTarget() {
    await waitForOnline()
    if (workspaceId !== model.value.workspaceId) throw Error('工作区已切换，请重新选择图片')
    if (room && !model.value.rooms.some((r) => r.id === room.id && r.instance === room.instance))
      throw Error('会话已变更，请重新选择图片')
  }
  busy.value = true
  try {
    let avatar = null
    if (file) {
      const picture = await thumbnail(file)
      await waitForTarget()
      const result = await uploadMedia(picture)
      avatar = new URL(result.data.url).pathname.split('/').pop()
    }
    await waitForTarget()
    if (room) await request('room_avatar', { room: room.id, instance: room.instance, avatar })
    else await request('profile_save', { workspaceId, avatar })
    emit('notice', file ? '头像已更新' : '已恢复默认头像')
  } catch (e) {
    error.value = e.message || '头像更新失败，请重新选择图片'
    retryFile.value = file
  } finally {
    busy.value = false
  }
}
function choose(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (file) save(file)
}
</script>
<template>
  <div class="avatar-editor">
    <button
      class="avatar-picker"
      :disabled="busy || status !== 'online'"
      title="更换头像"
      aria-label="更换头像"
      @click="picker.click()"
    >
      <Avatar
        v-if="room"
        :id="room.members[0]"
        :group="room.kind === 'group'"
        :avatar="room.avatar"
      />
      <Avatar v-else :id="model.userId" />
      <span class="camera-mark"><Camera :size="13" /></span>
    </button>
    <input
      ref="picker"
      type="file"
      hidden
      aria-label="选择头像图片"
      accept="image/*"
      @change="choose"
    />
    <small v-if="busy" role="status">
      {{ status === 'online' ? '正在更新…' : '正在等待服务器连接…' }}
    </small>
    <p v-else-if="error" class="error" role="alert">
      {{ error }}
      <button class="text-btn" @click="save(retryFile)">重试</button>
    </p>
    <button
      v-else-if="room ? room.avatar : profile.avatar"
      class="text-btn"
      :disabled="status !== 'online'"
      @click="save(null)"
    >
      恢复默认头像
    </button>
  </div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { X, Minus, Plus } from 'lucide-vue-next'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
defineProps({ src: String })
const emit = defineEmits(['close'])
const viewer = ref(null),
  photo = ref(null),
  failed = ref(false)
const scale = ref(1),
  x = ref(0),
  y = ref(0)
const pointers = new Map()
let backListener

function zoom(value, dx = 0, dy = 0) {
  scale.value = Math.max(1, Math.min(value, 6))
  const limit = (size, viewport) => Math.max(0, (size * scale.value - viewport) / 2)
  const maxX = limit(photo.value.offsetWidth, viewer.value.clientWidth)
  const maxY = limit(photo.value.offsetHeight, viewer.value.clientHeight)
  x.value = Math.max(-maxX, Math.min(maxX, x.value + dx))
  y.value = Math.max(-maxY, Math.min(maxY, y.value + dy))
}
function reset() {
  zoom(1)
}
function down(e) {
  if (pointers.size >= 2) return
  e.currentTarget.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, e)
}
function move(e) {
  const prev = pointers.get(e.pointerId)
  if (!prev) return
  pointers.set(e.pointerId, e)
  const other = [...pointers.values()].find((p) => p.pointerId !== e.pointerId)
  if (other) {
    const distance = (p) => Math.hypot(other.clientX - p.clientX, other.clientY - p.clientY)
    if (distance(prev)) zoom((scale.value * distance(e)) / distance(prev))
  } else zoom(scale.value, e.clientX - prev.clientX, e.clientY - prev.clientY)
}
onMounted(() => {
  viewer.value.showModal()
  window.addEventListener('resize', reset)
  if (Capacitor.getPlatform() === 'android')
    backListener = App.addListener('backButton', () => emit('close'))
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', reset)
  backListener?.then((handle) => handle.remove())
  viewer.value.close()
})
</script>

<template>
  <dialog ref="viewer" aria-label="图片预览" @cancel.prevent="emit('close')">
    <div
      class="stage"
      @pointerdown="down"
      @pointermove="move"
      @lostpointercapture="pointers.delete($event.pointerId)"
      @wheel.prevent="zoom(scale - $event.deltaY * 0.003)"
      @dblclick="zoom(scale === 1 ? 2 : 1)"
    >
      <img
        ref="photo"
        :src="src"
        alt="聊天图片大图"
        draggable="false"
        v-show="!failed"
        :style="{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' }"
        @error="failed = true"
      />
      <span v-if="failed">图片加载失败</span>
    </div>
    <button class="close" aria-label="关闭预览" @click="emit('close')"><X /></button>
    <div class="toolbar" v-if="!failed">
      <button aria-label="缩小" :disabled="scale <= 1" @click="zoom(scale - 0.5)"><Minus /></button>
      <button aria-label="重置缩放" @click="reset">{{ Math.round(scale * 100) }}%</button>
      <button aria-label="放大" :disabled="scale >= 6" @click="zoom(scale + 0.5)"><Plus /></button>
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  border: 0;
  padding: 0;
  overflow: hidden;
  color: white;
  background: #0b100ff5;
}
.stage {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  touch-action: none;
  user-select: none;
  grid-template-columns: 100%;
  grid-template-rows: 100%;
}
img {
  max-width: 100%;
  max-height: 100%;
  pointer-events: none;
}
.toolbar,
.close {
  position: absolute;
  background: #252c2cdb;
  border-radius: 28px;
  display: flex;
}
.close {
  top: calc(14px + env(safe-area-inset-top));
  right: 16px;
}
.toolbar {
  bottom: calc(18px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
}
button {
  min-width: 46px;
  height: 46px;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}
button:disabled {
  opacity: 0.4;
}
</style>

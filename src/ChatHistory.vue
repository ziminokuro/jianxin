<script setup>
import { computed, onBeforeUnmount, onMounted, ref, toRaw } from 'vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import { ArrowDown } from 'lucide-vue-next'

const props = defineProps({ messages: { type: Array, required: true } })
const pane = ref(null)
// The parent keys this component by room instance. Never reuse heights across chats.
const keyAt = (i) => toRaw(props.messages)[i]?.id ?? -1 - i
const list = useVirtualizer(
  computed(() => ({
    count: props.messages.length,
    getScrollElement: () => pane.value,
    getItemKey: keyAt,
    estimateSize: () => 112,
    initialOffset: (v) => v.getTotalSize(),
    overscan: 6,
    paddingEnd: 20,
    anchorTo: 'end',
    followOnAppend: true,
    scrollEndThreshold: 80,
  })),
)
const rows = computed(() => list.value.getVirtualItems())
const showLatest = computed(() => {
  const range = list.value.range
  return range && range.endIndex < props.messages.length - 2
})
function measure(el) {
  list.value.measureElement(el)
}
// Keep the bottom visible when an image decodes, math renders or the keyboard
// changes the viewport. Leave the reading position alone after scrolling up.
const content = ref(null)
let pinned = true
let end = 0
let frame
let observer
function onScroll() {
  const el = pane.value
  pinned = el.scrollTop >= Math.min(end, el.scrollHeight - el.clientHeight) - 80
}
function latest() {
  pinned = true
  list.value.scrollToEnd()
}
function jumpTo(index) {
  pinned = false
  const id = props.messages[index].id
  list.value.scrollToIndex(index, {
    align: 'center',
    onSettled() {
      document
        .getElementById('msg-' + id)
        ?.animate?.([{ backgroundColor: '#accf99aa' }, { backgroundColor: 'transparent' }], 1300)
    },
  })
}
onMounted(() => {
  latest()
  observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const el = pane.value
      if (!el) return
      end = el.scrollHeight - el.clientHeight
      if (pinned && end - el.scrollTop > 1) list.value.scrollToEnd()
    })
  })
  observer.observe(pane.value)
  observer.observe(content.value)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
})
defineExpose({ latest, jumpTo })
</script>
<template>
  <div class="history">
    <div class="chat-log" ref="pane" @scroll.passive="onScroll">
      <div class="log-inner" ref="content">
        <slot v-if="!messages.length" name="empty" />
        <div v-else class="log-space" :style="{ height: list.getTotalSize() + 'px' }">
          <div
            v-for="row in rows"
            :key="row.key"
            :data-index="row.index"
            :ref="measure"
            class="log-row"
            :style="{ transform: 'translateY(' + row.start + 'px)' }"
          >
            <slot :message="messages[row.index]" :previous="messages[row.index - 1]" />
          </div>
        </div>
      </div>
    </div>
    <button
      v-if="showLatest"
      class="latest"
      aria-label="回到最新消息"
      title="回到最新消息"
      @click="latest"
    >
      <ArrowDown :size="18" />
    </button>
  </div>
</template>
<style scoped>
.history {
  position: relative;
  flex: 1;
  min-height: 0;
}
.chat-log {
  height: 100%;
  overflow-anchor: none;
}
.log-space {
  position: relative;
}
.log-row {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  display: flow-root;
}
.latest {
  position: absolute;
  right: 18px;
  bottom: 14px;
  border-radius: 50%;
  width: 38px;
  height: 38px;
  color: #305c43;
  background: #fff;
  border: 1px solid var(--line);
  box-shadow: 0 2px 10px #29473522;
}
</style>

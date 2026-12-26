<script>
import { shallowRef } from 'vue'

// Share one import and one parser per format across all visible messages.
function lazyRenderer(load) {
  const render = shallowRef()
  let pending
  return {
    render,
    ensure() {
      pending ??= load()
        .then((fn) => {
          render.value = fn
        })
        .catch(() => {
          pending = undefined
        }) // Keep escaped text available offline.
    },
  }
}
const markdown = lazyRenderer(() => import('./markdown').then((m) => m.createMarkdown()))
const math = lazyRenderer(() => import('./mathMarkdown').then((m) => m.default))

function format(text) {
  const first = text.indexOf('$')
  if (first !== -1 && text.lastIndexOf('$') > first + 1) return math
  // Only skip Markdown for single lines without block markers, entities or inline markup.
  if (/^[\s#+-]|^\d{1,9}[.)]|[\u0000\r\n\\`*_~&<>\[]/.test(text)) return markdown
  return null
}
</script>
<script setup>
import { computed, watch } from 'vue'
import { Copy } from 'lucide-vue-next'
const props = defineProps({ text: { type: String, default: '' } })
const renderer = computed(() => format(props.text))
watch(renderer, (engine) => engine?.ensure(), { immediate: true })
const parts = computed(() =>
  props.text
    .split(/(<think>[\s\S]*?<\/think>)/g)
    .filter(Boolean)
    .map((s) => {
      const body = s.replace(/^<think>([\s\S]*)<\/think>$/, '$1')
      return {
        think: s.startsWith('<think>') && s.endsWith('</think>'),
        body,
        html: renderer.value?.render.value?.(body),
      }
    }),
)
const emit = defineEmits(['notice'])
async function copyCode(e) {
  const pre = e.currentTarget.parentNode.querySelectorAll('pre code')
  try {
    await navigator.clipboard.writeText(Array.from(pre, (c) => c.textContent).join('\n\n'))
    emit('notice', '代码已复制')
  } catch {
    emit('notice', '浏览器未允许访问剪贴板')
  }
}
</script>
<template>
  <div class="rich">
    <div v-if="!renderer">
      <p>{{ text }}</p>
    </div>
    <template v-else v-for="(p, i) in parts" :key="i">
      <details v-if="p.think">
        <summary>思考过程</summary>
        <div v-if="p.html != null" v-html="p.html" />
        <p v-else>{{ p.body }}</p>
      </details>
      <div v-else-if="p.html != null" v-html="p.html" />
      <p v-else>{{ p.body }}</p>
    </template>
    <button
      v-if="text.includes('```') && renderer?.render.value"
      class="copycode"
      @click="copyCode"
    >
      <Copy :size="13" />
      复制代码
    </button>
  </div>
</template>

<script>
import MarkdownIt from 'markdown-it'
import texmath from 'markdown-it-texmath'
import katex from 'katex'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import DOMPurify from 'dompurify'
import 'katex/dist/katex.min.css'
import 'highlight.js/styles/github.css'
for (const [name, lang] of Object.entries({ javascript, python, json, bash }))
  hljs.registerLanguage(name, lang)
const md = new MarkdownIt({
  linkify: false,
  breaks: true,
  highlight: (str, lang) =>
    hljs.getLanguage(lang) ? hljs.highlight(str, { language: lang }).value : '',
}).use(texmath, {
  engine: katex,
  delimiters: 'dollars',
  katexOptions: { throwOnError: false, trust: false, maxExpand: 500 },
})
md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
  tokens[i].attrSet('target', '_blank')
  tokens[i].attrSet('rel', 'noopener noreferrer')
  return self.renderToken(tokens, i, opts)
}
const render = (text) =>
  DOMPurify.sanitize(md.render(text), {
    ADD_ATTR: ['target'],
    FORBID_TAGS: ['img', 'style', 'iframe'],
  })
</script>
<script setup>
import { computed } from 'vue'
import { Copy } from 'lucide-vue-next'
const props = defineProps({ text: { type: String, default: '' } })
const parts = computed(() =>
  props.text
    .split(/(<think>[\s\S]*?<\/think>)/g)
    .filter(Boolean)
    .map((s) => ({
      think: s.startsWith('<think>') && s.endsWith('</think>'),
      html: render(s.replace(/^<think>([\s\S]*)<\/think>$/, '$1')),
    })),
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
    <template v-for="(p, i) in parts" :key="i">
      <details v-if="p.think">
        <summary>思考过程</summary>
        <div v-html="p.html" />
      </details>
      <div v-else v-html="p.html" />
    </template>
    <button v-if="text.includes('```')" class="copycode" @click="copyCode">
      <Copy :size="13" />
      复制代码
    </button>
  </div>
</template>

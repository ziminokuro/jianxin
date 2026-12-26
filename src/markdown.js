import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import DOMPurify from 'dompurify'
import 'highlight.js/styles/github.css'

for (const [name, lang] of Object.entries({ javascript, python, json, bash }))
  hljs.registerLanguage(name, lang)

export function createMarkdown(extend) {
  const md = new MarkdownIt({
    linkify: false,
    breaks: true,
    highlight: (str, lang) =>
      hljs.getLanguage(lang) ? hljs.highlight(str, { language: lang }).value : '',
  })
  extend?.(md)
  md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
    tokens[i].attrSet('target', '_blank')
    tokens[i].attrSet('rel', 'noopener noreferrer')
    return self.renderToken(tokens, i, opts)
  }
  return (text) =>
    DOMPurify.sanitize(md.render(text), {
      ADD_ATTR: ['target'],
      FORBID_TAGS: ['img', 'style', 'iframe'],
    })
}

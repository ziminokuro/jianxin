import texmath from 'markdown-it-texmath'
// Use the same KaTeX build as markdown-it-texmath to avoid bundling it twice.
import katex from 'katex/dist/katex.js'
import 'katex/dist/katex.min.css'
import { createMarkdown } from './markdown'

export default createMarkdown((md) =>
  md.use(texmath, {
    engine: katex,
    delimiters: 'dollars',
    katexOptions: { throwOnError: false, trust: false, maxExpand: 500 },
  }),
)

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
const base = new URL(process.env.PUBLIC_URL || 'http://127.0.0.1:' + (process.env.PORT || 8787))
const ready = await fetch(new URL('/api/health', base), { signal: AbortSignal.timeout(3000) }).then(
  (r) => r.ok,
  () => false,
)
if (!ready) {
  console.error('请先运行 npm start')
  process.exit(1)
}
const token =
  process.env.OWNER_TOKEN ||
  readFileSync(join(process.env.DATA_DIR || 'data', 'owner.key'), 'utf8').trim()
base.hash = new URLSearchParams({ key: token }).toString()
const cmd =
  process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'rundll32' : 'xdg-open'
const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', base.href] : [base.href]
const proc = spawn(cmd, args, { detached: true, stdio: 'ignore' })
proc.on('error', () => {
  console.error('无法调用系统浏览器，请手动打开 ' + base.origin)
  process.exitCode = 1
})
proc.unref()

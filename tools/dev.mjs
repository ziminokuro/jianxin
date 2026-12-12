import { spawn } from 'node:child_process'
import { createServer } from 'vite'
const vite = await createServer()
await vite.listen()
const origin = vite.resolvedUrls.local[0].replace(/\/$/, '')
const proc = spawn(process.execPath, ['--watch', 'server/main.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, ALLOWED_ORIGINS: origin, PUBLIC_URL: process.env.PUBLIC_URL || origin },
})
vite.printUrls()
const close = async () => {
  proc.kill()
  await vite.close()
}
process.on('SIGINT', close)
process.on('SIGTERM', close)
proc.on('exit', () => vite.close())

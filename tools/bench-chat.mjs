// Run against a production build and an isolated local relay, with no model or external services.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const size = Number(process.argv[2] || 2000)
assert(
  Number.isSafeInteger(size) && size > 0 && size <= 100000,
  '每个会话请指定 1 到 100000 条消息',
)
const dir = await mkdtemp(join(tmpdir(), 'jx-bench-'))
let browser, proc
try {
  const net = createServer().listen(0, '127.0.0.1')
  await once(net, 'listening')
  const port = net.address().port
  await new Promise((resolve) => net.close(resolve))
  const base = 'http://127.0.0.1:' + port
  const key = randomUUID()
  Object.assign(process.env, {
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_URL: base,
    OWNER_TOKEN: key,
    DATA_DIR: dir,
    BARK_URL: '',
    NTFY_URL: '',
    BOT_MEDIA_DIR: '',
  })
  // store.mjs opens the database on import, so set DATA_DIR first.
  const { db, addRoom, transaction } = await import('../server/store.mjs')
  try {
    transaction(() => {
      const insert = db.prepare('INSERT INTO messages (room,sender,time,segments) VALUES (?,?,?,?)')
      const record = db.prepare('INSERT INTO changes (msg) VALUES (?)')
      addRoom('g1234', '读书小组', [10000], 'group')
      for (const room of ['p10000', 'g1234']) {
        for (let n = 1; n <= size; n++) {
          const text =
            '记录 ' +
            n +
            (n % 6 === 0 ? '\n\n**要点**\n- 星光\n- 山川\n- 大海' : ' 早上好，今天的任务完成了吗？')
          const message = JSON.stringify([{ type: 'text', data: { text } }])
          record.run(
            insert.run(room, n % 2 === 1 ? 10001 : 10000, 1756000000 + n * 90, message)
              .lastInsertRowid,
          )
        }
      }
    })
  } finally {
    db.close()
  }
  proc = spawn(process.execPath, ['server/main.mjs'], { stdio: ['ignore', 'pipe', 'inherit'] })
  await once(proc.stdout, 'data', { signal: AbortSignal.timeout(8000) })
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({
    viewport: { width: 1230, height: 820 },
    serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    window.stats = { syncs: 0, send: 0 }
    const orig = WebSocket.prototype.send
    WebSocket.prototype.send = function (s) {
      const o = JSON.parse(s)
      if (o.type === 'sync') window.stats.syncs++
      if (o.type === 'send') window.stats.send = performance.now()
      return orig.call(this, s)
    }
  })
  await page.goto(base + '/#key=' + key)
  const samples = await page.evaluate(async (size) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const now = () => performance.now()
    const afterPaint = async () => {
      await frame()
      await frame()
    }
    async function until(check) {
      const start = now()
      while (!check()) {
        if (now() - start > 60000) throw Error('页面未就绪 ' + check)
        await frame()
      }
    }
    const $ = (sel) => document.querySelector(sel)
    const shown = (id) => $('#msg-' + id + ' .bubble')?.textContent.includes('记录 ' + size)
    await until(() => $('.side-bottom small')?.textContent.includes('已连接') && shown(size + 1))
    await afterPaint()
    const coldMs = Math.round(now())
    const mounted = document.querySelectorAll('.message').length
    const switchMs = []
    for (let i = 0; i < 4; i++) {
      const start = now()
      $('.room-item:not(.selected)').click()
      await until(() => shown(i % 2 ? size + 1 : size * 2 + 1))
      await afterPaint()
      switchMs.push(Math.round(now() - start))
    }
    const input = $('.composer textarea')
    const times = []
    for (let i = 0; i < 15; i++) {
      await frame()
      const start = now()
      input.value += '好'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
      void input.offsetHeight // Include the Vue flush and synchronous layout.
      times.push(now() - start)
    }
    times.sort((a, b) => a - b)
    $('.send').click()
    await until(() =>
      $('#msg-' + (size * 2 + 3) + ' .bubble')?.textContent.includes('内置的连接助手'),
    )
    await afterPaint()
    return {
      coldMs,
      mounted,
      switchMs,
      inputMedianMs: Number(times[7].toFixed(2)),
      replyMs: Math.round(now() - window.stats.send),
      syncs: window.stats.syncs,
    }
  }, size)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ messagesPerRoom: size, ...samples }))
} finally {
  await browser?.close()
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const closed = once(proc, 'exit')
    proc.kill()
    await closed
  }
  await rm(dir, { recursive: true, force: true })
}

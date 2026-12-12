import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { nextTick } from 'vue'

test('从系统选图器返回时复用在线连接，等待重连完成后再保存', { timeout: 8000 }, async (t) => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  // Exercise the client without its optional IndexedDB history cache.
  Object.defineProperty(globalThis, 'crypto', {configurable: true, value: {randomUUID}})
  globalThis.location = new URL(origin)
  globalThis.document = new EventTarget()
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  const relay = await import('../src/useRelay.js')
  t.after(() => {
    relay.logout()
    for (const client of server.clients) client.terminate()
    server.close()
  })
  const state = {
    type: 'ready',
    workspaceId: 'test',
    guideId: 10000,
    userId: 10001,
    bots: [],
    rooms: [],
    latestSeq: 0,
  }
  let count = 0
  server.on('connection', () => count++)
  async function syncRequest(connection) {
    const [peer] = await connection
    const [auth] = await once(peer, 'message')
    assert.equal(JSON.parse(auth).type, 'auth')
    peer.send(JSON.stringify(state))
    const [sync] = await once(peer, 'message')
    return {
      peer,
      reply: () =>
        peer.send(
          JSON.stringify({ type: 'result', rid: JSON.parse(sync).rid, data: { changes: [] } }),
        ),
    }
  }
  const first = syncRequest(once(server, 'connection'))
  await relay.login(origin, 'test-owner')
  const original = await first
  assert.equal(relay.status.value, 'connecting')
  const ready = relay.waitForOnline()
  original.reply()
  await ready
  relay.reconnect()
  assert.equal(relay.status.value, 'online')
  assert.equal(count, 1)
  const offline = new Promise((resolve) => {
    const poll = setInterval(() => {
      if (relay.status.value === 'offline') {
        clearInterval(poll)
        resolve()
      }
    }, 5)
  })
  original.peer.close()
  await offline
  const second = syncRequest(once(server, 'connection'))
  let saved = false
  const saving = relay.waitForOnline().then(() => {
    saved = true
  })
  const resumed = await second
  await nextTick()
  assert.equal(saved, false)
  resumed.reply()
  await saving
  assert.equal(saved, true)
  assert.equal(count, 2)
})

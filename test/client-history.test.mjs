import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computed } from 'vue'

test('历史批量同步和实时消息按会话合并，撤回与会话重新创建后引用正确', async (t) => {
  const origin = 'http://127.0.0.1:8787'
  globalThis.location = new URL(origin)
  globalThis.document = new EventTarget()
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  let peer
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    sent = []
    constructor() {
      peer = this
    }
    send(packet) {
      this.sent.push(JSON.parse(packet))
    }
    close() {
      if (this.readyState === 3) return
      this.readyState = 3
      this.onclose({})
    }
    receive(data) {
      return this.onmessage({ data: JSON.stringify(data) })
    }
    result(data) {
      return this.receive({ type: 'result', rid: this.sent.at(-1).rid, data })
    }
  }
  const relay = await import('../src/useRelay.js')
  t.after(() => relay.logout())
  const a = { id: 'p1', instance: 'a', floor: 0 }
  const b = { id: 'p2', instance: 'b', floor: 0 }
  const state = { type: 'ready', rooms: [a, b], workspaceId: 'w', bots: [], latestSeq: 4 }
  const change = (seq, id, room = a.id, recalled = false) => ({
    type: 'change',
    seq,
    message: { room, id, recalled },
  })
  await relay.login(origin, 'test')
  peer.onopen()
  const ready = peer.receive(state)
  await Promise.resolve()
  assert.equal(peer.sent.at(-1).limit, 500)
  await peer.result({ changes: [change(1, 1), change(2, 2, b.id)], hasMore: true })
  assert.equal(peer.sent.at(-1).after, 2)
  // The same change can arrive in the live stream and on a history page.
  await peer.receive(change(4, 4))
  await peer.receive(change(5, 5))
  await peer.result({ changes: [change(3, 3), change(4, 4)], hasMore: false })
  await ready
  assert.deepEqual(
    relay.messagesFor(a.id).map((m) => m.id),
    [1, 3, 4, 5],
  )
  assert.equal(relay.messageIndex(a.id, 4), 2)
  assert.equal(relay.messageIndex(a.id, 2), -1)
  assert.equal(relay.findMessage(b.id, 1), undefined)
  const source = computed(() => relay.findMessage(a.id, 3))
  assert.equal(source.value.recalled, false)
  const list = relay.messagesFor(a.id)
  await peer.receive(change(6, 3, a.id, true))
  assert.equal(source.value.recalled, true)
  assert.equal(relay.recent.get(a.id).id, 5)
  assert.equal(relay.recent.get(b.id).id, 2)
  await peer.receive(change(7, 5, a.id, true))
  assert.equal(relay.recent.get(a.id).recalled, true)
  await peer.receive({ ...state, type: 'state' })
  assert.equal(relay.messagesFor(a.id), list)
  await peer.receive({ ...state, type: 'state', rooms: [{ ...a, instance: 'aa', floor: 5 }] })
  assert.equal(relay.recent.size, 0)
  assert.equal(source.value, undefined)
  await peer.receive(change(8, 5))
  await peer.receive(change(9, 6))
  assert.deepEqual(
    relay.messagesFor(a.id).map((m) => m.id),
    [6],
  )
  assert.equal(relay.messagesFor(b.id).length, 0)
  // Resume with a server that still pages at 100 and omits hasMore.
  peer.close()
  relay.reconnect()
  peer.onopen()
  const resumed = peer.receive({
    ...state,
    rooms: [{ ...a, instance: 'aa', floor: 5 }],
    latestSeq: 110,
  })
  assert.equal(peer.sent.at(-1).after, 9)
  await peer.result({ changes: Array.from({ length: 100 }, (_, i) => change(10 + i, 7 + i)) })
  assert.equal(peer.sent.at(-1).after, 109)
  await peer.result({ changes: [change(110, 107)] })
  await resumed
  assert.equal(relay.messagesFor(a.id).length, 102)
  assert.equal(relay.recent.get(a.id).id, 107)
  assert.equal(relay.status.value, 'online')
})

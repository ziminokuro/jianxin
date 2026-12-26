import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('按条数和 UTF-8 体积分页同步，保留旧客户端分页与撤回语义', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'jianxin-sync-'))
  const env = process.env
  process.env = { ...env, DATA_DIR: dir, OWNER_TOKEN: 'test-only-sync-token' }
  t.after(() => {
    process.env = env
  })
  const { db, insert, recordChange, transaction, GUIDE } = await import('../server/store.mjs')
  t.after(async () => {
    db.close()
    await rm(dir, { recursive: true, force: true })
  })
  const { createRelay } = await import('../server/relay.mjs')
  const relay = createRelay('http://127.0.0.1')
  const page = (after, limit) => relay.clientAction({ type: 'sync', after, limit })
  const start = relay.state().latestSeq
  const room = 'p' + GUIDE
  const text = (value) => [{ type: 'text', data: { text: value } }]
  transaction(() => {
    const write = db.prepare('INSERT INTO messages(room,sender,segments,time) VALUES (?,?,?,?)')
    const change = db.prepare('INSERT INTO changes(msg) VALUES (?)')
    for (let i = 0; i < 501; i++) {
      const { lastInsertRowid } = write.run(room, GUIDE, JSON.stringify(text(String(i))), i)
      change.run(lastInsertRowid)
    }
  })
  const legacy = page(start)
  assert.equal(legacy.changes.length, 100)
  assert.equal(legacy.hasMore, undefined)
  assert.deepEqual(page(start, -1), legacy)
  const first = page(start, 9999)
  assert.equal(first.changes.length, 500)
  assert.equal(first.hasMore, true)
  assert.deepEqual(first.changes.slice(0, 100), legacy.changes)
  const last = page(first.changes.at(-1).seq, 1)
  assert.equal(last.changes.length, 1)
  assert.equal(last.hasMore, false)
  assert.deepEqual(last.changes[0].message.segments, text('500'))

  const after = last.changes[0].seq
  assert.throws(() => insert(room, GUIDE, text('x'.repeat(512000))), /消息内容过长/)
  const large = text('长'.repeat(400000))
  const a = insert(room, GUIDE, large)
  const b = insert(room, GUIDE, large)
  assert.deepEqual(page(after, 500), { changes: [a], hasMore: true })
  assert.deepEqual(page(a.seq, 500), { changes: [b], hasMore: false })
  assert.deepEqual(page(b.seq, 500), { changes: [], hasMore: false })
  const recalled = transaction(() => {
    db.prepare('UPDATE messages SET recalled=1 WHERE id=?').run(a.message.id)
    return recordChange(a.message.id)
  })
  assert.deepEqual(recalled.message.segments, [])
  assert.deepEqual(page(after, 500).changes, [
    { seq: a.seq, message: recalled.message },
    b,
    recalled,
  ])
})

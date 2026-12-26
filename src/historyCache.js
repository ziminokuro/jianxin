import { createStore, promisifyRequest } from 'idb-keyval'
import { toRaw } from 'vue'

// Keep the previous idb-keyval namespace and login key. Block keys are tuples
// [login, room, block number], so logout or a room deletion can use a single range.
const store = createStore('keyval-store', 'keyval')
const range = (...prefix) => IDBKeyRange.bound(prefix, [...prefix, []])
const blockSize = 128

export function historyCache(key, snapshot) {
  // Keep metadata separate: older builds expect a complete array under key.
  const metadata = key + ':blocks'
  const dirty = new Map()
  const deleted = new Set()
  let timer,
    closed = false,
    reset = false

  async function read() {
    const [legacy, meta, blocks] = await store('readonly', (db) =>
      Promise.all([
        promisifyRequest(db.get(key)),
        promisifyRequest(db.get(metadata)),
        promisifyRequest(db.getAll(range(key))),
      ]),
    )
    if (Array.isArray(legacy?.messages)) {
      reset = true
      return { ...legacy, blocks: [legacy.messages] }
    }
    // Don't reuse an incomplete cursor, e.g. after another tab cleared the cache.
    if (meta && meta.count === blocks.reduce((n, block) => n + block.length, 0))
      return { ...meta, blocks }
    reset = true
  }

  function mark(room, start, end = start) {
    if (closed || reset) return
    let pages = dirty.get(room)
    if (!pages) dirty.set(room, (pages = new Set()))
    for (let i = Math.floor(start / blockSize); i <= Math.floor(end / blockSize); i++) pages.add(i)
  }

  function drop(room) {
    deleted.add(room)
    dirty.delete(room)
  }

  function flush() {
    timer = null
    // A cursor must never advance in storage without its corresponding changes.
    store('readwrite', (db) => {
      if (closed) return
      const { model, logs, seq } = snapshot()
      if (reset) {
        db.delete(key)
        db.delete(range(key))
      } else {
        for (const room of deleted) db.delete(range(key, room))
      }
      function write(room, list, index) {
        const start = index * blockSize
        db.put(list.slice(start, start + blockSize), [key, room, index])
      }
      if (reset) {
        for (const [room, list] of toRaw(logs)) {
          for (let i = 0; i * blockSize < list.length; i++) write(room, toRaw(list), i)
        }
      } else {
        for (const [room, pages] of dirty) {
          const list = toRaw(logs.get(room))
          for (const i of pages) write(room, list, i)
        }
      }
      let count = 0
      for (const list of toRaw(logs).values()) count += list.length
      db.put({ model: toRaw(model), seq, count }, metadata)
      dirty.clear()
      deleted.clear()
      reset = false
      return promisifyRequest(db.transaction)
    }).catch(() => {
      // Storage is optional. Preserve the last committed cursor on quota errors.
      closed = true
      dirty.clear()
      deleted.clear()
    })
  }

  return {
    read,
    mark,
    drop,
    reset() {
      reset = true
    },
    schedule() {
      if (!closed && !timer) timer = setTimeout(flush, 180)
    },
    close() {
      closed = true
      clearTimeout(timer)
    },
    async forget() {
      await store('readwrite', (db) => {
        db.delete(key)
        db.delete(metadata)
        db.delete(range(key))
        return promisifyRequest(db.transaction)
      })
    },
  }
}

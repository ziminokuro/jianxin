import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

export const dataDir = process.env.DATA_DIR || 'data'
mkdirSync(join(dataDir, 'media'), { recursive: true, mode: 0o700 })
const secretPath = join(dataDir, 'owner.key')
if (!process.env.OWNER_TOKEN) {
  try {
    writeFileSync(secretPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
}
export const ownerToken = process.env.OWNER_TOKEN || readFileSync(secretPath, 'utf8').trim()
if (ownerToken.length < 16) throw Error('OWNER_TOKEN 至少需要 16 个字符')
export const db = new DatabaseSync(join(dataDir, 'relay.sqlite'))
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS bots (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL,
    endpoint TEXT NOT NULL DEFAULT '', token TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, members TEXT NOT NULL, kind TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK(id <= 2147483647),
    room TEXT NOT NULL REFERENCES rooms(id), sender INTEGER NOT NULL,
    segments TEXT NOT NULL, time INTEGER NOT NULL, recalled INTEGER NOT NULL DEFAULT 0,
    nonce TEXT UNIQUE
  );
  CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, msg INTEGER NOT NULL REFERENCES messages(id));
  CREATE TABLE IF NOT EXISTS retired_bots (
    id INTEGER NOT NULL, through INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY (id, through)
  );
  CREATE TABLE IF NOT EXISTS assets (key TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS owner_profile (
    id INTEGER PRIMARY KEY CHECK(id=1), nickname TEXT NOT NULL, avatar TEXT REFERENCES assets(key)
  );
  INSERT OR IGNORE INTO owner_profile(id,nickname) VALUES (1, '我');
`)
db.prepare("INSERT OR IGNORE INTO metadata VALUES ('workspace_id',?)").run(
  randomBytes(16).toString('hex'),
)
export const workspaceId = db
  .prepare("SELECT value FROM metadata WHERE key='workspace_id'")
  .get().value
export const USER = 10001
export const GUIDE = 10000
export const now = () => Math.floor(Date.now() / 1000)
export const profile = () =>
  db.prepare('SELECT nickname,avatar FROM owner_profile WHERE id=1').get()
export const bots = () => db.prepare('SELECT * FROM bots ORDER BY id').all()
export const bot = (id) => db.prepare('SELECT * FROM bots WHERE id=?').get(id)
const unpackRoom = (r) => r && { ...r, members: JSON.parse(r.members) }
export const rooms = () => db.prepare('SELECT * FROM rooms ORDER BY rowid').all().map(unpackRoom)
export const room = (id) => unpackRoom(db.prepare('SELECT * FROM rooms WHERE id=?').get(id))
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = fn()
    db.exec('COMMIT')
    return value
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
// Existing rooms begin at message zero. New rooms get an incarnation and a history
// boundary so a reused numeric ID cannot inherit a previous owner's cached chat.
if (
  !db
    .prepare('PRAGMA table_info(rooms)')
    .all()
    .some((c) => c.name === 'instance')
) {
  transaction(() => {
    db.exec(
      "ALTER TABLE rooms ADD COLUMN instance TEXT NOT NULL DEFAULT ''; ALTER TABLE rooms ADD COLUMN floor INTEGER NOT NULL DEFAULT 0",
    )
    db.exec('UPDATE rooms SET instance=lower(hex(randomblob(16)))')
  })
}
transaction(() => {
  for (const table of ['rooms', 'retired_bots']) {
    if (
      !db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .some((column) => column.name === 'avatar')
    ) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN avatar TEXT REFERENCES assets(key)`)
    }
  }
})
function lastMessageId() {
  return db.prepare("SELECT seq FROM sqlite_sequence WHERE name='messages'").get()?.seq || 0
}
export function addRoom(id, name, members, kind) {
  db.prepare('INSERT INTO rooms(id,name,members,kind,instance,floor) VALUES (?,?,?,?,?,?)').run(
    id,
    name,
    JSON.stringify(members),
    kind,
    randomBytes(16).toString('hex'),
    lastMessageId(),
  )
}
export function setMembers(id, members) {
  db.prepare('UPDATE rooms SET members=? WHERE id=?').run(JSON.stringify(members), id)
}
// Called in the same transaction as membership and credential changes.
export function deleteRoom(id) {
  db.prepare('DELETE FROM changes WHERE msg IN (SELECT id FROM messages WHERE room=?)').run(id)
  db.prepare('DELETE FROM messages WHERE room=?').run(id)
  db.prepare('DELETE FROM rooms WHERE id=?').run(id)
}
export const retiredBots = () => db.prepare('SELECT * FROM retired_bots ORDER BY through').all()
export const previousOwner = (id, messageId) =>
  db
    .prepare('SELECT name FROM retired_bots WHERE id=? AND through>=? ORDER BY through LIMIT 1')
    .get(id, messageId)
export function retireBot(b, groups) {
  transaction(() => {
    db.prepare(
      'INSERT OR IGNORE INTO retired_bots(id, through, name, avatar) VALUES (?,?,?,?)',
    ).run(b.id, lastMessageId(), b.name, room('p' + b.id).avatar)
    for (const g of groups)
      setMembers(
        g.id,
        g.members.filter((id) => id !== b.id),
      )
    deleteRoom('p' + b.id)
    db.prepare('DELETE FROM bots WHERE id=?').run(b.id)
  })
}
export function addBot(id, name, mode, endpoint, token) {
  transaction(() => {
    db.prepare('INSERT INTO bots VALUES (?,?,?,?,?)').run(id, name, mode, endpoint, token)
    addRoom('p' + id, name, [id], 'private')
  })
}
export function message(id) {
  const row = db
    .prepare('SELECT id,room,sender,segments,time,recalled FROM messages WHERE id=?')
    .get(id)
  return row && { ...row, segments: row.recalled ? [] : JSON.parse(row.segments) }
}
export function recordChange(id) {
  const seq = Number(db.prepare('INSERT INTO changes(msg) VALUES (?)').run(id).lastInsertRowid)
  return { seq, message: message(id) }
}
export function insert(roomId, sender, segments, nonce = null) {
  return transaction(() => {
    const id = Number(
      db
        .prepare('INSERT INTO messages(room,sender,segments,time,nonce) VALUES (?,?,?,?,?)')
        .run(roomId, sender, JSON.stringify(segments), now(), nonce).lastInsertRowid,
    )
    return recordChange(id)
  })
}
export function sync(after) {
  return db
    .prepare('SELECT seq,msg FROM changes WHERE seq>? ORDER BY seq LIMIT 100')
    .all(after)
    .map((c) => ({ seq: c.seq, message: message(c.msg) }))
}
if (!bot(GUIDE)) addBot(GUIDE, 'onebot助手', 'builtin', '', randomBytes(32).toString('hex'))
else if (bot(GUIDE).name === '中转助手')
  transaction(() => {
    db.prepare('UPDATE bots SET name=? WHERE id=?').run('onebot助手', GUIDE)
    db.prepare('UPDATE rooms SET name=? WHERE id=?').run('onebot助手', 'p' + GUIDE)
  })
if (!db.prepare('SELECT id FROM messages LIMIT 1').get()) {
  insert('p' + GUIDE, GUIDE, [{ type: 'x_welcome', data: {} }])
}

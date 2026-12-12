import { createHmac } from 'node:crypto'
import { writeFileSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, sep, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { db, dataDir, ownerToken } from './store.mjs'

export const MAX_FILE = 8 * 1024 * 1024
export const asset = (key) => db.prepare('SELECT * FROM assets WHERE key=?').get(key)
export const assetPath = (key) => join(dataDir, 'media', key)
export function saveAsset(bytes, name, base) {
  if (!bytes.length || bytes.length > MAX_FILE) throw Error('文件需在 1 B 至 8 MB 之间')
  const key = createHmac('sha256', ownerToken).update(bytes).digest('hex')
  const head = bytes.subarray(0, 12)
  let mime = 'application/octet-stream'
  if (head.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') mime = 'image/png'
  else if (head.subarray(0, 3).toString('hex') === 'ffd8ff') mime = 'image/jpeg'
  else if (/^GIF8[79]a/.test(head.toString('ascii'))) mime = 'image/gif'
  else if (head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8) === 'WEBP')
    mime = 'image/webp'
  const filename =
    basename(String(name || 'attachment'))
      .replace(/[\x00-\x1f]/g, '')
      .slice(0, 180) || 'attachment'
  writeFileSync(assetPath(key), bytes, { mode: 0o600 })
  db.prepare('INSERT OR IGNORE INTO assets VALUES (?,?,?)').run(key, filename, mime)
  const url = base + '/media/' + key
  return {
    type: mime.startsWith('image/') ? 'image' : 'file',
    data: { file: url, url, name: filename },
  }
}
export function normalizeMedia(segments, base) {
  return segments.map((s) => {
    if (!['image', 'file', 'record', 'video'].includes(s.type)) return s
    const file = String(s.data.url || s.data.file || '')
    if (file.startsWith('base64://'))
      return saveAsset(Buffer.from(file.slice(9), 'base64'), s.data.name, base)
    if (file.startsWith('file://')) {
      if (!process.env.BOT_MEDIA_DIR) throw Error('请上传文件或配置 BOT_MEDIA_DIR')
      const root = realpathSync(process.env.BOT_MEDIA_DIR)
      const path = realpathSync(fileURLToPath(file))
      if (
        !path.startsWith(root + sep) ||
        !statSync(path).isFile() ||
        statSync(path).size > MAX_FILE
      )
        throw Error('文件超出共享目录或大小限制')
      return saveAsset(readFileSync(path), s.data.name || basename(path), base)
    }
    return s
  })
}

import http from 'node:http'
import { timingSafeEqual, createHash } from 'node:crypto'
import { statSync, createReadStream } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import WebSocket, { WebSocketServer } from 'ws'
import { ownerToken, bot, bots, GUIDE } from './store.mjs'
import { createRelay } from './relay.mjs'
import { asset, assetPath, MAX_FILE, saveAsset } from './media.mjs'
const host = process.env.HOST || '127.0.0.1',
  port = Number(process.env.PORT || 8787)
const base = new URL(process.env.PUBLIC_URL || 'http://127.0.0.1:' + port).origin
const relay = createRelay(base)
const wsServer = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 })
const hash = (s) => createHash('sha256').update(s).digest()
const equal = (a, b) =>
  typeof a === 'string' && typeof b === 'string' && timingSafeEqual(hash(a), hash(b))
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer /i, '')
const sendJSON = (res, status, obj) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(obj))
}
const origins = new Set([
  base,
  'capacitor://localhost',
  'jianxin://localhost',
  'https://localhost',
  ...(process.env.ALLOWED_ORIGINS || '').split(',').filter(Boolean),
])
const originOK = (req) => !req.headers.origin || origins.has(req.headers.origin)
const dist = resolve(import.meta.dirname, '../dist')
const mime = {
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (originOK(req) && req.headers.origin) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Filename')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(originOK(req) ? 204 : 403)
      return res.end()
    }
    if (url.pathname === '/api/health') return sendJSON(res, 200, { ok: true })
    if (url.pathname === '/api/media/upload' && req.method === 'POST') {
      if (!originOK(req) || !equal(bearer(req), ownerToken))
        return sendJSON(res, 401, { error: '鉴权失败' })
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > MAX_FILE) return sendJSON(res, 413, { error: '文件不能超过 8 MB' })
        chunks.push(chunk)
      }
      return sendJSON(
        res,
        201,
        saveAsset(
          Buffer.concat(chunks),
          decodeURIComponent(req.headers['x-filename'] || 'attachment'),
          base,
        ),
      )
    }
    if (!['GET', 'HEAD'].includes(req.method)) return sendJSON(res, 405, { error: '请求方法无效' })
    if (/^\/media\/[a-f0-9]{64}$/.test(url.pathname)) {
      const a = asset(url.pathname.slice(7))
      if (!a) return sendJSON(res, 404, { error: '文件不存在' })
      res.writeHead(200, {
        'Content-Type': a.mime,
        'Content-Disposition':
          (a.mime.startsWith('image/') ? 'inline' : 'attachment') +
          "; filename*=UTF-8''" +
          encodeURIComponent(a.name),
        'Content-Security-Policy': "default-src 'none'; sandbox",
      })
      return createReadStream(assetPath(a.key))
        .on('error', () => res.destroy())
        .pipe(res)
    }
    const file = resolve(
      dist,
      '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname),
    )
    const stat = file.startsWith(dist + sep) && statSync(file, { throwIfNoEntry: false })
    if (!stat || !stat.isFile())
      return sendJSON(res, 404, { error: '资源不存在，首次运行请先执行 npm run build' })
    // Vite changes the URL when a chunk changes. Never pin the HTML or service worker.
    const hashed = /^\/assets\/[^/]+-[\w-]{8}\.(?:js|css|woff2?|ttf|svg|png)$/.test(url.pathname)
    res.writeHead(200, {
      'Content-Type': mime[extname(file)] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    if (req.method === 'HEAD') return res.end()
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  } catch {
    if (!res.headersSent) sendJSON(res, 400, { error: '请求无效' })
    else res.end()
  }
})
server.on('upgrade', (req, socket, head) => {
  const path = req.url.split('?')[0]
  const reject = () => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
  if (!originOK(req)) return reject()
  if (path === '/onebot/v11/ws') {
    const token = bearer(req),
      selfId = req.headers['x-self-id']
    const b = bots().find(
      (b) =>
        b.mode !== 'ws-reverse' && (!selfId || Number(selfId) === b.id) && equal(token, b.token),
    )
    if (!b) return reject()
    return wsServer.handleUpgrade(req, socket, head, (ws) => relay.attach(ws, b))
  }
  if (path !== '/client/ws') return reject()
  wsServer.handleUpgrade(req, socket, head, (ws) => {
    let authenticated = false
    const deadline = setTimeout(() => ws.close(1008, 'auth required'), 5000)
    ws.on('error', () => {})
    ws.on('close', () => {
      clearTimeout(deadline)
      relay.clients.delete(ws)
    })
    ws.on('message', (bytes) => {
      if (bytes.length > (authenticated ? 1024 * 1024 : 4096)) return ws.close(1009)
      let req
      try {
        req = JSON.parse(bytes)
      } catch {
        return ws.close(1007)
      }
      if (!authenticated) {
        if (req?.type !== 'auth' || !equal(req.token, ownerToken))
          return ws.close(1008, 'invalid token')
        authenticated = true
        clearTimeout(deadline)
        relay.clients.add(ws)
        return ws.send(JSON.stringify({ type: 'ready', ...relay.state() }))
      }
      try {
        ws.send(JSON.stringify({ type: 'result', rid: req.rid, data: relay.clientAction(req) }))
      } catch (err) {
        ws.send(JSON.stringify({ type: 'result', rid: req?.rid, error: err.message }))
      }
    })
  })
})
let shutting = false
function connectGuide() {
  const localHost =
    host === '0.0.0.0'
      ? '127.0.0.1'
      : host === '::'
        ? '[::1]'
        : host.includes(':')
          ? '[' + host + ']'
          : host
  const ws = new WebSocket('ws://' + localHost + ':' + port + '/onebot/v11/ws', {
    headers: { Authorization: 'Bearer ' + bot(GUIDE).token },
  })
  ws.on('error', () => {})
  ws.on('close', () => {
    if (!shutting) setTimeout(connectGuide, 1500).unref()
  })
  ws.on('message', (bytes) => {
    const e = JSON.parse(bytes)
    if (e.post_type !== 'message') return
    const q = e.raw_message
    let text
    if (/状态|在线|测试|ping|检查/i.test(q)) {
      const state = relay.state()
      const live = state.bots.filter((b) => b.online && b.id !== GUIDE)
      text =
        '**onebot服务器运行正常。**\n\n这条回复已通过 OneBot v11 返回。当前有 ' +
        live.length +
        ' 个外部 Agent 在线，工作区共有 ' +
        state.rooms.length +
        ' 个会话。'
    } else if (/群|协作/.test(q))
      text =
        '在会话列表点击 **＋ → 新建群聊**，选择成员。建群后可以在 **会话信息 → 管理群成员** 邀请或移出 Agent。发送前点击输入框的 **@** 选择 Agent，只有被点名的成员会收到这条消息。'
    else if (/接入|连接|配置/.test(q))
      text =
        '点击 **＋ → 接入 Agent**，填写名称和数字 ID。\n\n- **Agent 连入服务器**：复制接入地址和令牌到你的 OneBot 应用。\n- **服务器连接 Agent**：填写应用提供的 WebSocket 地址，例如 AstrBot 的反向 WebSocket 监听地址。\n\n状态变成「在线」后就可以发第一条消息了。'
    else
      text =
        '已收到你的消息。我是内置的连接助手，可以帮你**检查服务器状态**、**接入 Agent** 或**建立群聊**。要与 AI 自由对话，请先接入你的 Agent。'
    const group = e.message_type === 'group'
    ws.send(
      JSON.stringify({
        action: group ? 'send_group_msg' : 'send_private_msg',
        params: {
          ...(group ? { group_id: e.group_id } : { user_id: e.user_id }),
          message: [{ type: 'text', data: { text } }],
        },
        echo: e.message_id,
      }),
    )
  })
}
// Importing the embedded relay must wait until this process owns the port.
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, host, () => {
    server.off('error', reject)
    resolve()
  })
})
console.log('间信已启动：' + base)
if (process.stdout.isTTY && !process.versions.electron)
  console.log('私人登录链接：' + base + '/#key=' + encodeURIComponent(ownerToken))
connectGuide()
relay.start()
const ping = setInterval(() => {
  for (const ws of wsServer.clients) {
    if (ws.isAlive === false) {
      ws.terminate()
      continue
    }
    ws.isAlive = false
    ws.once('pong', () => {
      ws.isAlive = true
    })
    ws.ping()
  }
}, 30000)
function close() {
  shutting = true
  clearInterval(ping)
  relay.close()
  wsServer.close()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 500).unref()
}
process.on('SIGTERM', close)
process.on('SIGINT', close)

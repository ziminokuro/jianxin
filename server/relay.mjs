import WebSocket from 'ws'
import { randomBytes, randomInt } from 'node:crypto'
import {
  db,
  profile,
  bots,
  bot,
  rooms,
  room,
  message,
  sync,
  recordChange,
  insert,
  addBot,
  addRoom,
  setMembers,
  deleteRoom,
  retiredBots,
  previousOwner,
  retireBot,
  transaction,
  USER,
  GUIDE,
  now,
  workspaceId,
} from './store.mjs'
import { raw, member, eventFor, meta, segmentsOf } from './protocol.mjs'
import { normalizeMedia, asset } from './media.mjs'

const send = (ws, payload) => {
  if (ws.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > 16 * 1024 * 1024) return ws.terminate()
  ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload))
}
const nameFor = (id) => (id === USER ? profile().nickname : bot(id)?.name || String(id))
const validId = (id) => Number.isSafeInteger(id) && id > 0 && id !== USER && id !== GUIDE
const trimName = (value) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60)
    throw Error('名称需在 1 至 60 个字符之间')
  return value.trim()
}
function checkedAvatar(key) {
  if (
    key !== null &&
    (typeof key !== 'string' ||
      !/^[a-f0-9]{64}$/.test(key) ||
      !asset(key)?.mime.startsWith('image/'))
  )
    throw Error('请选择已上传的图片')
  return key
}
const allowedUrl = (endpoint) => {
  if (typeof endpoint !== 'string' || !['ws:', 'wss:'].includes(new URL(endpoint).protocol))
    throw Error('请输入 ws:// 或 wss:// 地址')
  const url = new URL(endpoint)
  if (url.hash || url.username || url.password)
    throw Error('请使用不含片段和登录凭据的 WebSocket 地址')
  return endpoint
}

export function createRelay(base) {
  const readNonce = db.prepare('SELECT id FROM messages WHERE nonce=?')
  const connections = new Map(),
    clients = new Set(),
    dialers = new Map()
  let closed = false
  const state = () => ({
    workspaceId,
    latestSeq: db.prepare('SELECT coalesce(max(seq),0) AS seq FROM changes').get().seq,
    userId: USER,
    profile: profile(),
    guideId: GUIDE,
    rooms: rooms(),
    retiredBots: retiredBots(),
    bots: bots().map(({ id, name, mode, endpoint }) => ({
      id,
      name,
      mode,
      endpoint,
      online: connections.has(id),
    })),
  })
  const broadcast = (payload) => {
    if (!clients.size) return
    const encoded = JSON.stringify(payload)
    for (const ws of clients) send(ws, encoded)
  }
  const announce = () => {
    if (clients.size) broadcast({ type: 'state', ...state() })
  }
  function publish(change) {
    broadcast({ type: 'change', ...change })
    if (
      !clients.size &&
      (process.env.NTFY_URL || process.env.BARK_URL) &&
      change.message.sender !== USER &&
      change.message.sender !== GUIDE &&
      !change.message.recalled
    ) {
      const title = nameFor(change.message.sender)
      const body = change.message.segments
        .map((s) => (s.type === 'text' ? s.data.text : '[' + s.type + ']'))
        .join('')
        .slice(0, 160)
      const options = { method: 'POST', signal: AbortSignal.timeout(5000) }
      if (process.env.NTFY_URL)
        fetch(process.env.NTFY_URL, { ...options, body: title + '\n' + body }).catch(() =>
          console.warn('ntfy 投递失败'),
        )
      if (process.env.BARK_URL)
        fetch(process.env.BARK_URL, {
          ...options,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, body, url: base }),
        }).catch(() => console.warn('Bark 投递失败'))
    }
    return change.message
  }
  function requireRoom(r, id) {
    if (!r?.members.includes(id)) throw Error('会话不存在或无权访问')
    return r
  }
  const groupFor = (id, p) => requireRoom(room('g' + p.group_id), id)
  const groupsFor = (id) => rooms().filter((r) => r.kind === 'group' && r.members.includes(id))
  function action(id, action, p) {
    const info = (r) => ({
      group_id: Number(r.id.slice(1)),
      group_name: r.name,
      member_count: r.members.length + 1,
      max_member_count: r.members.length + 1,
    })
    const groupMember = (r, uid) => ({
      ...member(uid, nameFor(uid)),
      group_id: Number(r.id.slice(1)),
    })
    switch (action) {
      case 'get_login_info':
        return { user_id: id, nickname: nameFor(id) }
      case 'get_status':
        return { online: true, good: true }
      case 'get_version_info':
        return { app_name: 'jianxin', app_version: '1.3.3', protocol_version: 'v11' }
      case 'get_friend_list': {
        const nickname = nameFor(USER)
        return [{ user_id: USER, nickname, remark: nickname }]
      }
      case 'get_stranger_info': {
        const uid = Number(p.user_id)
        if (uid !== USER && uid !== id && !groupsFor(id).some((g) => g.members.includes(uid)))
          throw Error('联系人不存在')
        return member(uid, nameFor(uid))
      }
      case 'get_group_list':
        return groupsFor(id).map(info)
      case 'get_group_info':
        return info(groupFor(id, p))
      case 'get_group_member_list': {
        const r = groupFor(id, p)
        return [USER, ...r.members].map((uid) => groupMember(r, uid))
      }
      case 'get_group_member_info': {
        const r = groupFor(id, p)
        const uid = Number(p.user_id)
        if (uid !== USER && !r.members.includes(uid)) throw Error('成员不存在')
        return groupMember(r, uid)
      }
      case 'can_send_image':
      case 'can_send_record':
        return { yes: action === 'can_send_image' }
      case 'send_msg':
      case 'send_private_msg':
      case 'send_group_msg':
      case 'send_group_forward_msg': {
        const group =
          action.startsWith('send_group') ||
          (action === 'send_msg' &&
            (p.message_type === 'group' || (p.message_type == null && p.group_id != null)))
        const r = group ? groupFor(id, p) : room('p' + id)
        if (!group && Number(p.user_id) !== USER) throw Error('私聊目标必须是工作区用户')
        const forward = action === 'send_group_forward_msg'
        if (forward && !Array.isArray(p.messages)) throw Error('合并转发内容无效')
        const segments = forward
          ? [{ type: 'forward', data: { nodes: p.messages } }]
          : normalizeMedia(
              segmentsOf(p.message, p.auto_escape === true || p.auto_escape === 'true'),
              base,
            )
        const m = publish(insert(r.id, id, segments))
        return { message_id: m.id, ...(forward ? { forward_id: String(m.id) } : {}) }
      }
      case 'get_msg':
      case 'delete_msg':
      case 'get_forward_msg': {
        const m = message(Number(p.message_id || p.id))
        if (!m || m.recalled) throw Error('消息不存在或已撤回')
        const r = requireRoom(room(m.room), id)
        if (action === 'delete_msg') {
          if (m.sender !== id || previousOwner(id, m.id)) throw Error('只能撤回自己的消息')
          publish(
            transaction(() => {
              db.prepare('UPDATE messages SET recalled=1 WHERE id=?').run(m.id)
              return recordChange(m.id)
            }),
          )
          return null
        }
        if (action === 'get_forward_msg') {
          const f = m.segments.find((s) => s.type === 'forward')
          if (!f) throw Error('消息不是合并转发')
          return { message: f.data.nodes }
        }
        return {
          ...eventFor(m, r, id, previousOwner(m.sender, m.id)?.name || nameFor(m.sender)),
          real_id: m.id,
        }
      }
      case 'get_image':
      case 'get_file': {
        const key = String(p.file || p.file_id)
          .split('/')
          .pop()
        const a = asset(key)
        if (!a) throw Error('媒体不存在')
        return { file: base + '/media/' + key, url: base + '/media/' + key, file_name: a.name }
      }
      default:
        throw Object.assign(Error('不支持此 Action'), { retcode: 1404 })
    }
  }
  function attach(ws, b) {
    const old = connections.get(b.id)
    connections.set(b.id, ws)
    old?.close(1000, 'replaced')
    send(ws, meta(b.id, 'lifecycle', { sub_type: 'connect' }))
    const beat = setInterval(
      () =>
        send(
          ws,
          meta(b.id, 'heartbeat', { status: { online: true, good: true }, interval: 30000 }),
        ),
      30000,
    )
    ws.on('message', (data) => {
      let request
      try {
        request = JSON.parse(data)
      } catch {
        return ws.close(1007, 'invalid JSON')
      }
      if (!request || typeof request.action !== 'string' || connections.get(b.id) !== ws) return
      try {
        send(ws, {
          status: 'ok',
          retcode: 0,
          data: action(b.id, request.action, request.params || {}),
          echo: request.echo,
        })
      } catch (err) {
        send(ws, {
          status: 'failed',
          retcode: err.retcode || 1400,
          data: null,
          message: err.message,
          wording: err.message,
          echo: request.echo,
        })
      }
    })
    ws.on('error', () => {})
    ws.on('close', () => {
      clearInterval(beat)
      if (connections.get(b.id) === ws) {
        connections.delete(b.id)
        announce()
      }
    })
    announce()
  }
  function dial(b) {
    if (closed) return
    const ws = new WebSocket(b.endpoint, {
      headers: {
        'X-Self-ID': String(b.id),
        'X-Client-Role': 'Universal',
        ...(b.token ? { Authorization: 'Bearer ' + b.token } : {}),
      },
      handshakeTimeout: 10000,
      maxPayload: 12 * 1024 * 1024,
    })
    dialers.set(b.id, ws)
    ws.on('open', () => {
      if (dialers.get(b.id) === ws && !closed) attach(ws, b)
      else ws.terminate()
    })
    ws.on('error', () => {})
    ws.on('close', () => {
      if (!closed && dialers.get(b.id) === ws)
        setTimeout(() => {
          if (dialers.get(b.id) === ws) dial(b)
        }, 3000).unref()
    })
  }
  function stopDial(id) {
    const ws = dialers.get(id)
    dialers.delete(id)
    ws?.terminate()
  }
  function changeNotice(group, memberId, joined) {
    for (const id of new Set([...group.members, memberId])) {
      const ws = connections.get(id)
      if (ws)
        send(ws, {
          post_type: 'notice',
          notice_type: joined ? 'group_increase' : 'group_decrease',
          sub_type: joined ? 'invite' : id === memberId ? 'kick_me' : 'kick',
          time: now(),
          self_id: id,
          operator_id: USER,
          user_id: memberId,
          group_id: Number(group.id.slice(1)),
        })
    }
  }
  function managedRoom(req, kind) {
    const target = room(req.room)
    if (!target || (kind && target.kind !== kind) || target.instance !== req.instance)
      throw Error('会话已变更，请重新打开会话信息')
    return target
  }
  function clientAction(req) {
    switch (req.type) {
      case 'sync':
        return sync(Number.isSafeInteger(req.after) ? req.after : 0, req.limit)
      case 'profile_save': {
        if (req.workspaceId !== workspaceId) throw Error('工作区已切换，请重新打开设置')
        if (req.nickname === undefined && req.avatar === undefined)
          throw Error('请填写昵称或选择头像')
        const current = profile()
        const nickname = req.nickname === undefined ? current.nickname : trimName(req.nickname)
        if (/[\r\n]/.test(nickname)) throw Error('昵称不能包含换行')
        const avatar = req.avatar === undefined ? current.avatar : checkedAvatar(req.avatar)
        db.prepare('UPDATE owner_profile SET nickname=?, avatar=? WHERE id=1').run(nickname, avatar)
        announce()
        return {}
      }
      case 'bot_save': {
        const id = Number(req.id),
          name = trimName(req.name)
        if (!validId(id) || !['ws', 'ws-reverse'].includes(req.mode))
          throw Error('请输入有效的 Agent ID 和连接方式')
        const endpoint = req.mode === 'ws-reverse' ? allowedUrl(req.endpoint) : ''
        const existing = bot(id)
        if (existing && !req.edit) throw Error('Agent ID 已存在')
        if (!existing && req.edit) throw Error('Agent 不存在')
        if (req.edit && req.instance && room('p' + id)?.instance !== req.instance)
          throw Error('Agent 已变更，请重新打开设置')
        const token =
          req.token ||
          (existing && existing.mode === req.mode ? existing.token : '') ||
          (req.mode === 'ws' ? randomBytes(24).toString('hex') : '')
        if (typeof token !== 'string' || !/^[\x21-\x7e]*$/.test(token) || token.length > 1024)
          throw Error('接入令牌需使用可打印 ASCII 字符，最多 1024 位')
        if (req.mode === 'ws' && token.length < 16) throw Error('Agent 令牌至少需要 16 个字符')
        if (req.mode === 'ws' && bots().some((b) => b.id !== id && b.token === token))
          throw Error('每个 Agent 需要独立令牌')
        if (!existing) addBot(id, name, req.mode, endpoint, token)
        else {
          transaction(() => {
            db.prepare('UPDATE bots SET name=?,mode=?,endpoint=?,token=? WHERE id=?').run(
              name,
              req.mode,
              endpoint,
              token,
              id,
            )
            db.prepare('UPDATE rooms SET name=? WHERE id=?').run(name, 'p' + id)
          })
          stopDial(id)
          connections.get(id)?.close()
        }
        if (req.mode === 'ws-reverse') dial(bot(id))
        announce()
        return { id }
      }
      case 'bot_credentials': {
        const b = bot(Number(req.id))
        if (!b || b.id === GUIDE) throw Error('Agent 不存在')
        return { token: b.token }
      }
      case 'group_add': {
        const name = trimName(req.name)
        if (!Array.isArray(req.members)) throw Error('请选择成员')
        const ids = [...new Set(req.members.map(Number))]
        if (!ids.length || ids.some((id) => !bot(id))) throw Error('请选择有效成员')
        let id
        do {
          id = 'g' + randomInt(1000000, 2000000000)
        } while (room(id))
        addRoom(id, name, ids, 'group')
        announce()
        return { id }
      }
      case 'room_avatar': {
        const r = managedRoom(req)
        const key = checkedAvatar(req.avatar)
        db.prepare('UPDATE rooms SET avatar=? WHERE id=?').run(key, r.id)
        announce()
        return {}
      }
      case 'group_member': {
        const g = managedRoom(req, 'group')
        const id = Number(req.member)
        const contact = room('p' + id)
        if (
          !contact ||
          contact.instance !== req.memberInstance ||
          !['invite', 'kick'].includes(req.operation)
        )
          throw Error('请选择有效的 Agent')
        const joined = req.operation === 'invite'
        if (g.members.includes(id) !== joined) {
          setMembers(g.id, joined ? [...g.members, id] : g.members.filter((uid) => uid !== id))
          changeNotice(g, id, joined)
          announce()
        }
        return {}
      }
      case 'group_delete': {
        const g = managedRoom(req, 'group')
        transaction(() => deleteRoom(g.id))
        for (const id of g.members) changeNotice({ ...g, members: [] }, id, false)
        announce()
        return {}
      }
      case 'bot_delete': {
        const r = managedRoom(req, 'private')
        const b = bot(r.members[0])
        if (!b || b.mode === 'builtin') throw Error('内置助手不能删除')
        if (connections.has(b.id)) throw Error('只能删除离线 Agent，请先断开连接')
        const groups = groupsFor(b.id)
        retireBot(b, groups)
        stopDial(b.id)
        for (const g of groups) changeNotice(g, b.id, false)
        announce()
        return {}
      }
      case 'send': {
        if (typeof req.nonce !== 'string' || req.nonce.length > 100 || !req.nonce.length)
          throw Error('缺少消息标识')
        const prior = readNonce.get(req.nonce)
        if (prior) return { message_id: prior.id }
        const r = room(req.room)
        if (!r || (req.instance && req.instance !== r.instance)) throw Error('会话不存在或已变更')
        const segments = segmentsOf(req.segments)
        for (const segment of segments) {
          if (segment.type !== 'reply') continue
          const id = Number(segment.data.id)
          const source = Number.isSafeInteger(id) && message(id)
          if (!source || source.room !== r.id || source.id <= r.floor || source.recalled)
            throw Error('引用的消息不存在或已撤回')
        }
        const ids =
          r.kind === 'private'
            ? r.members
            : r.members.filter((id) =>
                segments.some((s) => s.type === 'at' && Number(s.data.qq) === id),
              )
        if (ids.some((id) => !connections.has(id))) throw Error('目标 Agent 离线，消息尚未发送')
        const m = publish(insert(r.id, USER, segments, req.nonce))
        for (const id of ids) send(connections.get(id), eventFor(m, r, id, nameFor(USER)))
        return { message_id: m.id }
      }
      case 'approval': {
        const m = message(Number(req.messageId)),
          s = m?.segments?.[req.index]
        if (
          m?.sender === USER ||
          s?.type !== 'x_approval' ||
          s.data.decision ||
          !['allow', 'deny'].includes(req.decision)
        )
          throw Error('审批无效或已处理')
        if (previousOwner(m.sender, m.id) || !room(m.room)?.members.includes(m.sender))
          throw Error('发起审批的 Agent 已离开会话')
        const ws = connections.get(m.sender)
        if (!ws) throw Error('Agent 离线，请稍后重试')
        s.data.decision = req.decision
        publish(
          transaction(() => {
            db.prepare('UPDATE messages SET segments=? WHERE id=?').run(
              JSON.stringify(m.segments),
              m.id,
            )
            return recordChange(m.id)
          }),
        )
        send(ws, {
          time: now(),
          self_id: m.sender,
          post_type: 'notice',
          notice_type: 'x_approval',
          message_id: m.id,
          user_id: USER,
          id: s.data.id,
          decision: req.decision,
        })
        return {}
      }
      default:
        throw Error('未知请求')
    }
  }
  return {
    state,
    clients,
    attach,
    announce,
    clientAction,
    start() {
      bots()
        .filter((b) => b.mode === 'ws-reverse')
        .forEach(dial)
    },
    close() {
      closed = true
      for (const ws of [...clients, ...connections.values(), ...dialers.values()]) ws.terminate()
    },
  }
}

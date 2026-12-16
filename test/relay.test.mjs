import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket, { WebSocketServer } from 'ws'

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
function peer(ws) {
  const messages = [],
    waiters = []
  ws.on('message', (bytes) => {
    const m = JSON.parse(bytes)
    const i = waiters.findIndex((w) => w.predicate(m))
    if (i < 0) messages.push(m)
    else waiters.splice(i, 1)[0].resolve(m)
  })
  return {
    ws,
    messages,
    send: (m) => ws.send(JSON.stringify(m)),
    next(predicate) {
      const i = messages.findIndex(predicate)
      if (i >= 0) return Promise.resolve(messages.splice(i, 1)[0])
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error('等待 WebSocket 消息超时：' + predicate)),
          3000,
        )
        waiters.push({
          predicate,
          resolve: (m) => {
            clearTimeout(timeout)
            resolve(m)
          },
        })
      })
    },
  }
}

test('真实 WebSocket 端到端，包括进程重启后的增量同步', { timeout: 30000 }, async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'jianxin-test-'))
  // A database created by the first Android release, including the built-in contact.
  const legacy = new DatabaseSync(join(tmp, 'relay.sqlite'))
  legacy.exec(`
    CREATE TABLE rooms(id TEXT PRIMARY KEY,name TEXT NOT NULL,members TEXT NOT NULL,kind TEXT NOT NULL);
    CREATE TABLE bots(id INTEGER PRIMARY KEY,name TEXT NOT NULL,mode TEXT NOT NULL,endpoint TEXT NOT NULL DEFAULT '',token TEXT NOT NULL);
    INSERT INTO bots VALUES (10000,'中转助手','builtin','','legacy-test-key');
    INSERT INTO rooms VALUES ('p10000','中转助手','[10000]','private');
  `)
  legacy.close()
  const key = randomUUID(),
    sockets = []
  const portPicker = createServer().listen(0, '127.0.0.1')
  await once(portPicker, 'listening')
  const port = portPicker.address().port
  await new Promise((resolve) => portPicker.close(resolve))
  const http = 'http://127.0.0.1:' + port,
    wsUrl = http.replace('http:', 'ws:')
  let proc, receiver
  t.after(async () => {
    sockets.forEach((s) => s.terminate())
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      const exit = once(proc, 'exit')
      proc.kill()
      await exit
    }
    receiver?.close()
    await rm(tmp, { recursive: true, force: true })
  })
  async function start() {
    proc = spawn(process.execPath, ['server/main.mjs'], {
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        OWNER_TOKEN: key,
        DATA_DIR: tmp,
        PUBLIC_URL: http,
      },
      stdio: 'ignore',
    })
    for (let i = 0; i < 70; i++) {
      if (
        await fetch(http + '/api/health').then(
          (r) => r.ok,
          () => false,
        )
      )
        return
      if (proc.exitCode !== null) throw Error('服务启动失败')
      await delay(40)
    }
    throw Error('服务启动超时')
  }
  async function open(path, headers) {
    const ws = new WebSocket(wsUrl + path, { headers })
    sockets.push(ws)
    const p = peer(ws)
    await once(ws, 'open')
    return p
  }
  async function owner(headers) {
    const p = await open('/client/ws', headers)
    p.send({ type: 'auth', token: key })
    p.initial = await p.next((m) => m.type === 'ready')
    p.call = async (type, fields = {}) => {
      const rid = randomUUID()
      p.send({ type, rid, ...fields })
      const m = await p.next((m) => m.rid === rid)
      if (m.error) throw Error(m.error)
      return m.data
    }
    return p
  }
  const action = async (p, action, params = {}) => {
    const echo = { value: randomUUID() }
    p.send({ action, params, echo })
    const response = await p.next((m) => m.echo?.value === echo.value)
    assert.deepEqual(response.echo, echo)
    return response
  }
  await start()
  const desktop = { Origin: 'jianxin://localhost' }
  const cors = await fetch(http + '/api/media/upload', { method: 'OPTIONS', headers: desktop })
  assert.equal(cors.headers.get('access-control-allow-origin'), desktop.Origin)
  const blocked = await fetch(http + '/api/media/upload', {
    method: 'OPTIONS',
    headers: { Origin: 'jianxin://untrusted' },
  })
  assert.equal(blocked.status, 403)
  const user = await owner(desktop)
  assert.equal(user.initial.bots.find((b) => b.id === 10000).name, 'onebot助手')
  const guideRoom = user.initial.rooms.find((r) => r.id === 'p10000')
  assert.equal(guideRoom.name, 'onebot助手')
  assert.ok(guideRoom.instance)
  await assert.rejects(
    user.call('bot_delete', { room: guideRoom.id, instance: guideRoom.instance }),
    /内置/,
  )
  const unauthorized = await open('/client/ws')
  unauthorized.send({ type: 'auth', token: 'wrong' })
  assert.equal((await once(unauthorized.ws, 'close'))[0], 1008)
  const denied = new WebSocket(wsUrl + '/onebot/v11/ws', {
    headers: { Authorization: 'Bearer wrong' },
  })
  assert.match((await once(denied, 'error'))[0].message, /403/)

  await user.call('bot_save', { id: 20001, name: '测试 Agent', mode: 'ws' })
  const { token } = await user.call('bot_credentials', { id: 20001 })
  const p = await open('/onebot/v11/ws', { Authorization: 'Bearer ' + token })
  assert.equal((await p.next((m) => m.meta_event_type === 'lifecycle')).self_id, 20001)
  assert.equal((await action(p, 'get_login_info')).data.nickname, '测试 Agent')
  assert.deepEqual(user.initial.profile, { nickname: '我', avatar: null })
  const workspaceId = user.initial.workspaceId
  const editProfile = (fields) => user.call('profile_save', { workspaceId, ...fields })
  await assert.rejects(editProfile({ nickname: '  ' }), /名称/)
  await assert.rejects(editProfile({ nickname: 'x'.repeat(61) }), /名称/)
  await assert.rejects(editProfile({ nickname: '未保存', avatar: 'invalid' }), /图片/)
  await assert.rejects(editProfile({ workspaceId: 'different', nickname: '未保存' }), /工作区/)
  assert.equal((await action(p, 'get_friend_list')).data[0].nickname, '我')
  await editProfile({ nickname: '  远山  ' })
  assert.equal((await action(p, 'get_friend_list')).data[0].nickname, '远山')
  assert.equal((await action(p, 'get_stranger_info', { user_id: 10001 })).data.nickname, '远山')
  const nonce = randomUUID(),
    send = { room: 'p20001', segments: [{ type: 'text', data: { text: '你好 [OneBot]' } }], nonce }
  const first = await user.call('send', send)
  assert.deepEqual(await user.call('send', send), first)
  const event = await p.next((m) => m.post_type === 'message')
  assert.equal(event.raw_message, '你好 &#91;OneBot&#93;')
  assert.equal(event.user_id, 10001)
  assert.equal(event.sender.nickname, '远山')
  const reply = await action(p, 'send_private_msg', {
    user_id: 10001,
    message: '收到 [CQ:at,qq=10001]',
  })
  assert.equal(reply.status, 'ok')
  const changed = await user.next(
    (m) => m.type === 'change' && m.message.id === reply.data.message_id,
  )
  assert.equal(changed.message.segments[1].type, 'at')
  assert.equal(
    (await action(p, 'get_msg', { message_id: first.message_id })).data.raw_message,
    event.raw_message,
  )

  const quoted = [
    { type: 'reply', data: { id: String(reply.data.message_id) } },
    { type: 'text', data: { text: '请解释这句话' } },
  ]
  const quote = () => user.call('send', { room: 'p20001', nonce: randomUUID(), segments: quoted })
  const sent = await quote()
  const quotedEvent = await p.next((m) => m.message_id === sent.message_id)
  assert.deepEqual(quotedEvent.message, quoted)
  assert.equal(quotedEvent.raw_message, '[CQ:reply,id=' + reply.data.message_id + ']请解释这句话')

  receiver = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(receiver, 'listening')
  const incoming = new Promise((resolve) =>
    receiver.once('connection', (ws, req) => {
      sockets.push(ws)
      resolve({ p: peer(ws), headers: req.headers })
    }),
  )
  await user.call('bot_save', {
    id: 20002,
    name: '反向 Agent',
    mode: 'ws-reverse',
    endpoint: 'ws://127.0.0.1:' + receiver.address().port,
    token: 'reverse-key',
  })
  const { p: q, headers } = await incoming
  assert.equal(headers['x-client-role'], 'Universal')
  assert.equal(headers['x-self-id'], '20002')
  assert.equal(headers.authorization, 'Bearer reverse-key')
  await q.next((m) => m.meta_event_type === 'lifecycle')
  const { id: group } = await user.call('group_add', { name: '群聊', members: [20001, 20002] })
  const gid = Number(group.slice(1))
  const groupSend = (segments) => user.call('send', { nonce: randomUUID(), room: group, segments })
  await assert.rejects(groupSend(quoted), /引用的消息/)
  await groupSend([{ type: 'text', data: { text: '群里留言' } }])
  await groupSend([
    { type: 'at', data: { qq: '20002' } },
    { type: 'text', data: { text: '问题' } },
  ])
  const ge = await q.next((m) => m.message_type === 'group')
  assert.equal(ge.group_id, gid)
  assert.equal(ge.sender.role, 'owner')
  assert.equal(ge.sender.nickname, '远山')
  assert.equal(
    (await action(q, 'get_group_member_info', { group_id: gid, user_id: 10001 })).data.nickname,
    '远山',
  )
  const groupReply = await action(q, 'send_group_msg', {
    group_id: gid,
    message: '[CQ:at,qq=20001] 回复',
  })
  assert.equal(groupReply.status, 'ok')
  assert.equal(p.messages.filter((m) => m.post_type === 'message').length, 0)
  assert.equal((await action(p, 'get_group_member_list', { group_id: gid })).data.length, 3)
  assert.equal((await action(q, 'get_msg', { message_id: first.message_id })).status, 'failed')

  const approval = await action(q, 'send_private_msg', {
    user_id: 10001,
    message: [{ type: 'x_approval', data: { title: '继续处理？', id: 'a1' } }],
  })
  await user.call('approval', { messageId: approval.data.message_id, index: 0, decision: 'allow' })
  assert.equal((await q.next((m) => m.notice_type === 'x_approval')).decision, 'allow')
  await assert.rejects(
    user.call('approval', { messageId: approval.data.message_id, index: 0, decision: 'deny' }),
  )
  assert.equal((await action(p, 'delete_msg', { message_id: reply.data.message_id })).status, 'ok')
  await assert.rejects(quote(), /引用的消息/)
  const forward = await action(q, 'send_group_forward_msg', {
    group_id: gid,
    messages: [{ type: 'node', data: { name: 'A', content: 'B' } }],
  })
  assert.equal(
    (await action(q, 'get_forward_msg', { id: forward.data.forward_id })).data.message[0].data
      .content,
    'B',
  )
  assert.equal(
    (await fetch(http + '/api/media/upload', { method: 'POST', body: 'bytes' })).status,
    401,
  )
  const resp = await fetch(http + '/api/media/upload', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'X-Filename': encodeURIComponent('试.txt') },
    body: 'bytes',
  })
  const file = await resp.json()
  assert.equal(resp.status, 201)
  assert.equal(await (await fetch(file.data.url)).text(), 'bytes')
  const mediaReply = await action(p, 'send_private_msg', {
    user_id: 10001,
    message: [{ type: 'file', data: { file: 'base64://aGVsbG8=', name: 'test.txt' } }],
  })
  assert.equal(mediaReply.status, 'ok')
  const observer = await owner()
  const identity = (r) => ({ room: r.id, instance: r.instance })
  const target = identity(observer.initial.rooms.find((r) => r.id === group))
  const oldAgent = identity(observer.initial.rooms.find((r) => r.id === 'p20001'))
  const image = await fetch(http + '/api/media/upload', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'X-Filename': 'avatar.png' },
    body: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lN8AAAAASUVORK5CYII=',
      'base64',
    ),
  }).then((r) => r.json())
  const avatar = new URL(image.data.url).pathname.split('/').pop()
  await editProfile({ avatar })
  const profileUpdate = await observer.next(
    (m) => m.type === 'state' && m.profile?.avatar === avatar,
  )
  assert.equal(profileUpdate.profile.nickname, '远山')
  assert(profileUpdate.rooms.every((r) => !r.avatar))
  await editProfile({ nickname: '林间' })
  assert.equal(
    (await action(p, 'get_msg', { message_id: first.message_id })).data.sender.nickname,
    '林间',
  )
  const setAvatar = (scope, value) => user.call('room_avatar', { ...scope, avatar: value })
  await assert.rejects(setAvatar(target, new URL(file.data.url).pathname.split('/').pop()), /图片/)
  await assert.rejects(setAvatar({ ...target, instance: 'expired' }, avatar), /变更/)
  await setAvatar(oldAgent, avatar)
  const privateUpdate = await observer.next(
    (m) => m.type === 'state' && m.rooms.find((r) => r.id === oldAgent.room)?.avatar === avatar,
  )
  assert.equal(privateUpdate.rooms.find((r) => r.id === group).avatar, null)
  await setAvatar(target, avatar)
  await observer.next(
    (m) => m.type === 'state' && m.rooms.find((r) => r.id === group)?.avatar === avatar,
  )
  await setAvatar(target, null)
  await observer.next(
    (m) => m.type === 'state' && m.rooms.find((r) => r.id === group)?.avatar === null,
  )
  const changeMember = (operation) =>
    user.call('group_member', {
      ...target,
      operation,
      member: 20001,
      memberInstance: oldAgent.instance,
    })
  await assert.rejects(user.call('bot_delete', oldAgent), /离线/)
  await changeMember('kick')
  await p.next((m) => m.notice_type === 'group_decrease' && m.sub_type === 'kick_me')
  await observer.next(
    (m) => m.type === 'state' && !m.rooms.find((r) => r.id === group).members.includes(20001),
  )
  assert.equal(
    (await action(p, 'send_group_msg', { group_id: gid, message: '已退群' })).status,
    'failed',
  )
  assert.deepEqual((await action(p, 'get_group_list')).data, [])
  await changeMember('invite')
  await p.next((m) => m.notice_type === 'group_increase' && m.user_id === 20001)
  assert.equal((await action(p, 'get_group_member_list', { group_id: gid })).data.length, 3)
  const oldPost = (
    await action(p, 'send_group_msg', {
      group_id: gid,
      message: [{ type: 'x_approval', data: { title: '旧审批' } }],
    })
  ).data.message_id
  const pending = await user.call('sync', { after: changed.seq })
  assert(pending.changes.some((c) => c.message.id === reply.data.message_id && c.message.recalled))
  const cursor = pending.changes.at(-1).seq
  const exit = once(proc, 'exit')
  proc.kill()
  await exit
  await start()
  const restored = await owner()
  assert.deepEqual(restored.initial.profile, { nickname: '林间', avatar })
  await restored.call('profile_save', { workspaceId, avatar: null })
  const profileReset = await restored.next((m) => m.type === 'state' && m.profile.avatar === null)
  assert.equal(profileReset.profile.nickname, '林间')
  assert.equal(profileReset.rooms.find((r) => r.id === oldAgent.room).avatar, avatar)
  assert.deepEqual((await restored.call('sync', { after: cursor })).changes, [])
  assert(
    (await restored.call('sync', { after: 0 })).changes.some(
      (c) => c.message.id === first.message_id,
    ),
  )
  await assert.rejects(restored.call('send', { ...send, nonce: randomUUID() }), /离线/)
  assert.equal(restored.initial.rooms.find((r) => r.id === oldAgent.room).avatar, avatar)
  await restored.call('bot_delete', oldAgent)
  const cleared = await restored.next(
    (m) => m.type === 'state' && !m.bots.some((b) => b.id === 20001),
  )
  assert(!cleared.rooms.some((r) => r.id === 'p20001'))
  assert(!cleared.rooms.find((r) => r.id === group).members.includes(20001))
  await assert.rejects(restored.call('bot_credentials', { id: 20001 }))
  const revoked = new WebSocket(wsUrl + '/onebot/v11/ws', {
    headers: { Authorization: 'Bearer ' + token },
  })
  assert.match((await once(revoked, 'error'))[0].message, /403/)
  await restored.call('bot_save', { id: 20001, name: '新 Agent', mode: 'ws' })
  const replacement = await restored.next(
    (m) => m.type === 'state' && m.bots.some((b) => b.name === '新 Agent'),
  )
  const fresh = replacement.rooms.find((r) => r.id === 'p20001')
  assert.equal(fresh.avatar, null)
  assert.equal(replacement.retiredBots.find((b) => b.id === 20001).avatar, avatar)
  await assert.rejects(restored.call('room_avatar', { ...oldAgent, avatar }), /变更/)
  assert.notEqual(fresh.instance, oldAgent.instance)
  assert(fresh.floor >= first.message_id)
  await assert.rejects(restored.call('bot_delete', oldAgent), /变更/)
  const credentials = await restored.call('bot_credentials', { id: 20001 })
  assert.notEqual(credentials.token, token)
  const newPeer = await open('/onebot/v11/ws', { Authorization: 'Bearer ' + credentials.token })
  await newPeer.next((m) => m.meta_event_type === 'lifecycle')
  await restored.call('group_member', {
    ...target,
    operation: 'invite',
    member: 20001,
    memberInstance: fresh.instance,
  })
  assert.equal(
    (await action(newPeer, 'get_msg', { message_id: oldPost })).data.sender.nickname,
    '测试 Agent',
  )
  assert.equal((await action(newPeer, 'delete_msg', { message_id: oldPost })).status, 'failed')
  await assert.rejects(
    restored.call('approval', { messageId: oldPost, index: 0, decision: 'allow' }),
    /离开/,
  )
  assert.equal(
    (await action(newPeer, 'get_msg', { message_id: first.message_id })).status,
    'failed',
  )
  await restored.call('group_delete', target)
  assert.equal((await action(newPeer, 'get_group_info', { group_id: gid })).status, 'failed')
  const remaining = (await restored.call('sync', { after: 0 })).changes
  assert(
    remaining.length > 0 &&
      remaining.every((c) => c.message.room !== group && c.message.room !== 'p20001'),
  )
  const end = once(proc, 'exit')
  proc.kill()
  await end
  await start()
  const final = await owner()
  assert(!final.initial.rooms.some((r) => r.id === group))
  assert.equal(final.initial.bots.find((b) => b.id === 20001).name, '新 Agent')
})

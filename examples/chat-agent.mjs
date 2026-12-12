// A text-only OneBot application for a local or hosted Chat Completions endpoint.
import WebSocket from 'ws'
const { BOT_TOKEN, MODEL_NAME, MODEL_BASE_URL, MODEL_API_KEY } = process.env
if (!BOT_TOKEN || !MODEL_NAME || !MODEL_BASE_URL) {
  console.error('需要设置 BOT_TOKEN、MODEL_NAME、MODEL_BASE_URL')
  process.exit(1)
}
const api = new URL(MODEL_BASE_URL.replace(/\/$/, '') + '/chat/completions')
const chats = new Map(),
  queues = new Map()
async function answer(ws, event, room) {
  const text = event.message
    .filter((s) => s.type === 'text')
    .map((s) => s.data.text)
    .join('')
    .trim()
  const history = chats.get(room) || []
  let reply
  if (!text) reply = '请发送文字，这个示例 Agent 只处理文本消息。'
  else
    try {
      const messages = [...history, { role: 'user', content: text }]
      const res = await fetch(api, {
        method: 'POST',
        signal: AbortSignal.timeout(90000),
        headers: {
          'Content-Type': 'application/json',
          ...(MODEL_API_KEY ? { Authorization: 'Bearer ' + MODEL_API_KEY } : {}),
        },
        body: JSON.stringify({ model: MODEL_NAME, messages, stream: false }),
      })
      if (!res.ok) throw Error('模型服务 HTTP ' + res.status)
      reply = (await res.json()).choices?.[0]?.message?.content
      if (typeof reply !== 'string' || !reply.trim()) throw Error('模型未返回文本')
      chats.set(room, [...messages, { role: 'assistant', content: reply }].slice(-20))
    } catch (e) {
      console.error('模型调用失败：', e.message)
      reply = '模型调用失败，请检查 Agent 进程日志中的错误和模型服务配置。'
    }
  if (ws.readyState !== WebSocket.OPEN) return
  const group = event.message_type === 'group'
  ws.send(
    JSON.stringify({
      action: group ? 'send_group_msg' : 'send_private_msg',
      params: {
        ...(group ? { group_id: event.group_id } : { user_id: event.user_id }),
        message: [{ type: 'text', data: { text: reply } }],
      },
      echo: event.message_id,
    }),
  )
}
function connect() {
  const ws = new WebSocket(process.env.ONEBOT_URL || 'ws://127.0.0.1:8787/onebot/v11/ws', {
    headers: { Authorization: 'Bearer ' + BOT_TOKEN },
  })
  ws.on('open', () => console.log('已连接间信，模型：' + MODEL_NAME))
  ws.on('error', (err) => console.error('OneBot 连接失败：', err.message))
  ws.on('close', () => setTimeout(connect, 3000))
  ws.on('message', (bytes) => {
    const event = JSON.parse(bytes)
    if (event.status === 'failed') console.error('回复投递失败：', event.message)
    if (event.post_type !== 'message') return
    const room = event.message_type === 'group' ? 'g' + event.group_id : 'p' + event.user_id
    const task = (queues.get(room) || Promise.resolve())
      .then(() => answer(ws, event, room))
      .catch((err) => console.error(err.message))
    queues.set(room, task)
    task.finally(() => {
      if (queues.get(room) === task) queues.delete(room)
    })
  })
}
connect()

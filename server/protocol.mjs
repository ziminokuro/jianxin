import { USER, now } from './store.mjs'

const escapeText = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('[', '&#91;').replaceAll(']', '&#93;')
const unescapeCQ = (s) =>
  s.replaceAll('&#91;', '[').replaceAll('&#93;', ']').replaceAll('&amp;', '&')
export function raw(segments) {
  return segments
    .map((s) =>
      s.type === 'text'
        ? escapeText(s.data.text)
        : '[CQ:' +
          s.type +
          Object.entries(s.data)
            .map(([k, v]) => ',' + k + '=' + escapeText(v).replaceAll(',', '&#44;'))
            .join('') +
          ']',
    )
    .join('')
}
export function segmentsOf(input, autoEscape = false) {
  let segments = input
  if (typeof input === 'string') {
    segments = []
    let last = 0
    if (!autoEscape)
      for (const m of input.matchAll(/\[CQ:(\w+)((?:,[^\]]*)?)\]/g)) {
        if (m.index > last)
          segments.push({ type: 'text', data: { text: unescapeCQ(input.slice(last, m.index)) } })
        const entries = m[2]
          .split(',')
          .slice(1)
          .map((pair) => {
            const pos = pair.indexOf('=')
            if (pos < 1) throw Error('CQ 参数无效')
            return [pair.slice(0, pos), unescapeCQ(pair.slice(pos + 1).replaceAll('&#44;', ','))]
          })
        segments.push({ type: m[1], data: Object.fromEntries(entries) })
        last = m.index + m[0].length
      }
    if (last < input.length)
      segments.push({
        type: 'text',
        data: { text: autoEscape ? input : unescapeCQ(input.slice(last)) },
      })
  }
  if (
    !Array.isArray(segments) ||
    !segments.length ||
    segments.length > 256 ||
    segments.some(
      (s) =>
        !s ||
        typeof s.type !== 'string' ||
        !s.data ||
        Array.isArray(s.data) ||
        typeof s.data !== 'object' ||
        (s.type === 'text' && typeof s.data.text !== 'string'),
    )
  )
    throw Error('消息段无效')
  return segments
}
export function member(id, name) {
  return {
    user_id: id,
    nickname: name,
    card: '',
    sex: 'unknown',
    age: 0,
    role: id === USER ? 'owner' : 'member',
    area: '',
    level: '1',
    title: '',
  }
}
export function eventFor(m, r, selfId, name) {
  const group = r.kind === 'group'
  return {
    time: m.time,
    self_id: selfId,
    post_type: 'message',
    message_type: r.kind,
    sub_type: group ? 'normal' : 'friend',
    message_id: m.id,
    user_id: m.sender,
    ...(group ? { group_id: Number(r.id.slice(1)) } : {}),
    message: m.segments,
    raw_message: raw(m.segments),
    message_format: 'array',
    font: 0,
    sender: member(m.sender, name),
  }
}
export const meta = (self_id, meta_event_type, extra) => ({
  time: now(),
  self_id,
  post_type: 'meta_event',
  meta_event_type,
  ...extra,
})

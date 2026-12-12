import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const idle = '{"type":"idle_notification","from":"researcher","idleReason":"available","result":"done"}'
const wrapped = `Another Claude session sent a message:\n<teammate-message teammate_id="builder">\n${idle}\n</teammate-message>`
const quoting = 'FYI the plugin drops {"type":"idle_notification"} deliveries; this message is a real one'
const joined = `a real report from the teammate\n${idle}`
const reordered = '{"from":"writer","type":"idle_notification","idleReason":"available"}'
const reportThenIdle = `{"type":"report","x":1}\n${idle}`
const splitIdle = '{\n"type":"idle_notification",\n"from":"writer"\n}'
const splitAtColon = '{"type":\n"idle_notification","from":"writer"}'
const splitBeforeColon = '{"type"\n:"idle_notification","from":"writer"}'
const teammate = { kind: 'peer' as const, teammate: 'researcher', isVerified: false }

// A delivery from `origin`, as the engine hands it to `session.receive`. `as never`: the input type
// asks for fields of a live session (ids, timestamps) the plugin does not read.
const receive = ($: { session: { receive: (input: never) => Promise<unknown> } }, text: string, origin: object = teammate,
  extra: object = {}) => $.session.receive({ origin, text, ...extra } as never)

// Stands for the model's queue beneath the plugin: records what reaches it.
const queueOf = (on: On) => {
  const queued: string[] = []
  on('session.receive', (_$, e) => {
    queued.push(e.text)
    return { text: e.text }
  })
  return queued
}

// On the defaults: dropIdleNotifications is on.
test('a delivery that opens with a teammate idle notification is consumed, bare, wrapped or keys reordered; a real message — quoting one, joined before one, a JSON line before one — and an idle split over lines pass whole', async ($, on) => {
  const queued = queueOf(on)

  const bare = await receive($, idle)
  const framed = await receive($, wrapped)
  const shuffled = await receive($, reordered)
  await receive($, joined)
  await receive($, reportThenIdle)
  await receive($, splitIdle)
  await receive($, splitAtColon)
  await receive($, splitBeforeColon)
  await receive($, 'a real question from the teammate')
  await receive($, quoting)
  await receive($, idle, { kind: 'unclassified' })

  expect(bare).toHaveProperty('consumed')
  expect(framed).toHaveProperty('consumed')
  expect(shuffled).toHaveProperty('consumed')
  expect(queued).toEqual([joined, reportThenIdle, splitIdle, splitAtColon, splitBeforeColon,
    'a real question from the teammate', quoting, idle])
})

test("an idle notification for one of the session's agents is consumed as one for the main conversation", async ($, on) => {
  const queued = queueOf(on)
  const forAgent = { agentId: 'agent-1' }
  expect(await receive($, idle, teammate, forAgent)).toHaveProperty('consumed')
  await receive($, 'a real message', teammate, forAgent)
  expect(queued).toEqual(['a real message'])
})

test('with dropIdleNotifications off, an idle notification reaches the model whole', { options: { dropIdleNotifications: false } }, async ($, on) => {
  const queued = queueOf(on)
  expect(await receive($, idle)).not.toHaveProperty('consumed')
  await receive($, wrapped)
  expect(queued).toEqual([idle, wrapped])
})

test('an empty delivery and one whose first line is not JSON pass whole', async ($, on) => {
  const queued = queueOf(on)
  const notJson = `plain words ${idle}`
  await receive($, '')
  await receive($, notJson)
  expect(queued).toEqual(['', notJson])
})

test('a one-megabyte first line is answered within the test timeout', async ($, on) => {
  const queued = queueOf(on)
  const open = `{${'x'.repeat(1 << 20)}`
  const blank = `${' '.repeat(1 << 20)}{"type":"report"}`
  await receive($, open)
  await receive($, blank)
  expect(queued).toEqual([open, blank])
})

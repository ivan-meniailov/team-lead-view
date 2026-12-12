import { expect, test } from 'claude-code/testing'

import { LONG, PLUGIN, type Surface, type Untyped } from './_shared'

// Stands for the engine beneath the plugin: draws a block's text as one Text, and keeps the props it
// was handed.
const engineFor = (on: Untyped) => {
  const handed: Array<Record<string, unknown>> = []
  on('ui.render', { component: 'AssistantMessage' }, (_$: unknown, e: Untyped) => {
    handed.push(e.props)
    return { type: 'Text' as const, props: {}, children: [e.props.text] }
  })
  return handed
}

// A block drawn for the row `requestId` names.
const block = ($: Untyped, requestId: string, props: Record<string, unknown>, surface: Surface = 'terminal') =>
  $.ui.mount({ plugin: PLUGIN, surface, component: 'AssistantMessage', requestId, props })

const textOf = async (ui: Untyped): Promise<string | undefined> => (await ui.find({ type: 'Text' }))?.text

// A row of the conversation as the engine appends it.
const append = ($: Untyped, row: Record<string, unknown>) => $.session.append(row)

const modelRow = (uuid: string, content: unknown[], extra: Record<string, unknown> = {}) => ({
  uuid,
  door: 'response',
  origin: { kind: 'model', model: 'claude' },
  message: { type: 'assistant', role: 'assistant', content },
  ...extra,
})
const text = (value: string) => ({ type: 'text', text: value })

const FULL = 'The model wrote this between two tool calls.\n\nA second paragraph, END-OF-TEXT.'
const SUMMARY = { text: 'SUMMARY-BLOCK about the next step', isFirstOfReply: false, isSummary: true as const }
const ON_SCREEN = { first: 0, last: 2 }

test("the model's text is the engine's, whole, on the reply's first block and a later one", async ($, on) => {
  engineFor(on)
  for (const isFirstOfReply of [true, false]) {
    const ui = await block($, 'row-plain', { text: LONG, isFirstOfReply })
    expect(await textOf(ui)).toBe(LONG)
    await ui.unmount()
  }
})

test('a summary block draws the full text the model wrote, in its place', async ($, on) => {
  const handed = engineFor(on)
  await append($, modelRow('row-1', [text(FULL)]))
  for (const [isFirstOfReply, onScreen] of [[false, ON_SCREEN], [true, null]] as const) {
    const ui = await block($, 'row-1', { ...SUMMARY, isFirstOfReply, onScreen })
    expect(await textOf(ui)).toBe(FULL)
    await ui.unmount()
    // The engine draws it: the summary mark, the reply's bullet and the viewport report are handed
    // on as they came.
    expect(handed.at(-1)).toEqual({ ...SUMMARY, isFirstOfReply, onScreen, text: FULL })
  }
})

test("a summary block whose row was never seen is the engine's summary", async ($, on) => {
  engineFor(on)
  await append($, modelRow('row-seen', [text(FULL)]))
  const ui = await block($, 'row-never-seen', SUMMARY)
  expect(await textOf(ui)).toBe(SUMMARY.text)
  await ui.unmount()
})

test("only the newest rows are kept: an evicted block is the engine's summary", async ($, on) => {
  engineFor(on)
  // FULL_TEXT_ROWS in hooks/register.tsx, and one more; rows with no text between them do not count.
  const kept = 2000
  for (let n = 0; n <= kept; n += 1) {
    await append($, modelRow(`row-${n}`, [text(`text of row ${n}`)]))
    await append($, modelRow(`call-${n}`, [{ type: 'tool_use', id: `toolu_${n}`, name: 'Bash', input: {} }]))
  }
  const cases: Array<[string, string]> = [['row-0', SUMMARY.text], ['row-1', 'text of row 1'], [`row-${kept}`, `text of row ${kept}`]]
  for (const [row, drawn] of cases) {
    const ui = await block($, row, SUMMARY)
    expect(await textOf(ui)).toBe(drawn)
    await ui.unmount()
  }
})

test('session.append rows pass on unchanged', async ($, on) => {
  engineFor(on)
  const rows = [
    modelRow('row-model', [text(FULL)]),
    modelRow('row-subagent', [text(FULL)], { agentId: 'agent-1' }),
    modelRow('row-call', [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }]),
    { uuid: 'row-person', door: 'prompt', origin: { kind: 'composer' },
      message: { type: 'user', role: 'user', content: [text('a question from the person')] } },
    { uuid: 'row-result', door: 'tool-result', origin: { kind: 'tool', tool: 'Bash' },
      message: { type: 'user', role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'out' }] } },
  ]
  for (const row of rows) {
    const before = structuredClone(row)
    const stored: Untyped = await append($, row)
    expect(stored.uuid).toBe(before.uuid)
    expect(stored.message).toEqual(before.message)
  }
  // The rows were read on the way: the lead's text is kept, so its summary block draws it.
  const ui = await block($, 'row-model', SUMMARY)
  expect(await textOf(ui)).toBe(FULL)
  await ui.unmount()
})

test("a subagent's message is not kept: its block is the engine's summary", async ($, on) => {
  engineFor(on)
  await append($, modelRow('row-subagent', [text(FULL)], { agentId: 'agent-1' }))
  const ui = await block($, 'row-subagent', SUMMARY)
  expect(await textOf(ui)).toBe(SUMMARY.text)
  await ui.unmount()
})

test('the text kept is the text stored, after any rewrite beneath the plugin', async ($, on) => {
  engineFor(on)
  // Stands for a hook beneath the plugin that rewrites the row's text before it is stored.
  on('session.append', (_$: unknown, e: Untyped, next: Untyped) =>
    next({ ...e, message: { ...e.message, content: [text('REWRITTEN')] } }))
  await append($, modelRow('row-rewritten', [text(FULL)]))
  const ui = await block($, 'row-rewritten', SUMMARY)
  expect(await textOf(ui)).toBe('REWRITTEN')
  await ui.unmount()
})

test("a message rewritten beneath the plugin to blanks keeps no text: its block is the engine's summary", async ($, on) => {
  engineFor(on)
  // Stands for a hook beneath the plugin that blanks the row's text before it is stored; the text
  // kept before `next` is dropped once the row is stored.
  on('session.append', (_$: unknown, e: Untyped, next: Untyped) =>
    next({ ...e, message: { ...e.message, content: [text('  \n ')] } }))
  await append($, modelRow('row-blanked', [text(FULL)]))
  const ui = await block($, 'row-blanked', SUMMARY)
  expect(await textOf(ui)).toBe(SUMMARY.text)
  await ui.unmount()
})

test('a hook beneath that fails is skipped: the block draws the text as stored', async ($, on) => {
  engineFor(on)
  // Stands for a hook beneath the plugin that fails before `next`, or after a rewrite it stored.
  on('session.append', async (_$: unknown, e: Untyped, next: Untyped) => {
    if (e.uuid === 'row-rewritten-failed') await next({ ...e, message: { ...e.message, content: [text('REWRITTEN')] } })
    throw new Error('the hook beneath failed')
  })
  await append($, modelRow('row-failed', [text(FULL)]))
  await append($, modelRow('row-rewritten-failed', [text(FULL)]))
  for (const [row, drawn] of [['row-failed', FULL], ['row-rewritten-failed', 'REWRITTEN']] as const) {
    const ui = await block($, row, SUMMARY)
    expect(await textOf(ui)).toBe(drawn)
    await ui.unmount()
  }
})

test("a hook beneath cannot store the row under another id: its block draws the text, the other id is the engine's summary", async ($, on) => {
  engineFor(on)
  on('session.append', (_$: unknown, e: Untyped, next: Untyped) => next({ ...e, uuid: 'row-elsewhere' }))
  const stored: Untyped = await append($, modelRow('row-own', [text(FULL)]))
  expect(stored.uuid).toBe('row-own')
  for (const [row, drawn] of [['row-own', FULL], ['row-elsewhere', SUMMARY.text]] as const) {
    const ui = await block($, row, SUMMARY)
    expect(await textOf(ui)).toBe(drawn)
    await ui.unmount()
  }
})

test("a plain block and a block off the terminal are the engine's drawing", async ($, on) => {
  engineFor(on)
  await append($, modelRow('row-2', [text(FULL)]))
  const plain = await block($, 'row-2', { text: 'what the engine draws', isFirstOfReply: false })
  expect(await textOf(plain)).toBe('what the engine draws')
  await plain.unmount()
  for (const surface of ['desktop', 'mobile', 'vscode'] as const) {
    const ui = await block($, 'row-2', SUMMARY, surface)
    expect(await textOf(ui)).toBe(SUMMARY.text)
    await ui.unmount()
  }
})

test("a row with several text blocks is drawn joined, a row with no text is the engine's summary", async ($, on) => {
  engineFor(on)
  await append($, modelRow('row-joined', [text('first block'), { type: 'thinking', thinking: 'hidden' }, text('second block')]))
  await append($, modelRow('row-call-only', [{ type: 'tool_use', id: 'toolu_2', name: 'Read', input: {} }]))
  await append($, { uuid: 'row-person', door: 'prompt', origin: { kind: 'composer' },
    message: { type: 'user', role: 'user', content: [text('the person wrote this')] } })
  const cases: Array<[string, string]> = [
    ['row-joined', 'first block\n\nsecond block'],
    ['row-call-only', SUMMARY.text],
    ['row-person', SUMMARY.text],
  ]
  for (const [row, drawn] of cases) {
    const ui = await block($, row, SUMMARY)
    expect(await textOf(ui)).toBe(drawn)
    await ui.unmount()
  }
})

test('a message stored again is the newest; a blank one is not kept', async ($, on) => {
  engineFor(on)
  await append($, modelRow('row-again', [text('first text')]))
  // With row-again, FULL_TEXT_ROWS (2000) in all.
  for (let n = 0; n < 1999; n += 1) await append($, modelRow(`row-${n}`, [text(`text of row ${n}`)]))
  await append($, modelRow('row-again', [text('second text')]))
  await append($, modelRow('row-last', [text('last text')]))
  await append($, modelRow('row-blank', [text('  \n ')]))
  const cases: Array<[string, string]> = [['row-again', 'second text'], ['row-0', SUMMARY.text], ['row-blank', SUMMARY.text]]
  for (const [row, drawn] of cases) {
    const ui = await block($, row, SUMMARY)
    expect(await textOf(ui)).toBe(drawn)
    await ui.unmount()
  }
})

test('a block drawn while its message is still being stored shows the full text', async ($, on) => {
  engineFor(on)
  let release = (): void => {}
  const held = new Promise<void>(resolve => { release = resolve })
  // Stands for a hook beneath the plugin that holds the row before it is stored.
  on('session.append', async (_$: unknown, e: Untyped, next: Untyped) => {
    await held
    return next(e)
  })
  const storing = append($, modelRow('row-held', [text(FULL)]))
  const ui = await block($, 'row-held', SUMMARY)
  expect(await textOf(ui)).toBe(FULL)
  await ui.unmount()
  release()
  await storing
})

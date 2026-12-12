import { expect, test } from 'claude-code/testing'
import { register } from '../hooks/register'
import type { Untyped } from './_shared'

// `$` for the plugin's hooks that allows `$.ui.resolve` alone and throws on any other access: a check
// on the two events below per hook, not on every path. That the module calls nothing else of `$` is
// `claude plugin validate`'s `calls: $.ui.resolve`; it imports only types, and its environment has
// no Node (engine types).
const onlyResolve = (touched: string[]): Untyped => new Proxy({}, {
  get: (_t, noun) => {
    if (noun !== 'ui') throw new Error(`$.${String(noun)}`)
    return new Proxy({}, {
      get: (_u, verb) => {
        if (verb !== 'resolve') throw new Error(`$.ui.${String(verb)}`)
        touched.push('ui.resolve')
        return () => ({ Box: 'Box', Text: 'Text' })
      },
    })
  },
})

const idle = '{"type":"idle_notification","from":"researcher"}'
const call = { tool_use_id: 'toolu_1', tool: 'Bash', input: { description: 'Run' }, isRunning: false, isErrored: true, isInterrupted: false, output: 'Error: x' }

// One event per kind of hook the plugin registers, each one its hook folds or reads.
const events: Record<string, Untyped> = {
  'session.receive': { origin: { kind: 'peer', teammate: 'researcher' }, text: idle },
  'session.append': { uuid: 'u1', door: 'response', origin: { kind: 'model', model: 'm' },
    message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: 'hello' }] } },
  UserMessage: { surface: 'terminal', props: { text: 'a', origin: { kind: 'scheduled-trigger' }, isExpanded: false } },
  AssistantMessage: { surface: 'terminal', requestId: 'u1', props: { text: 's', isFirstOfReply: false, isSummary: true } },
  ToolUse: { surface: 'terminal', props: { ...call, isExpanded: false } },
  ToolGroup: { surface: 'terminal', props: { calls: [call], isActive: true, isExpanded: false, isCallsOnly: false } },
  ToolProgress: { surface: 'terminal', props: { tool_use_id: 'toolu_1', kind: 'background_hint', hint: 'h' } },
  ToolResult: { surface: 'terminal', props: { tool_use_id: 'toolu_1', tool: 'Bash', output: 'x', isErrored: false, isExpanded: false } },
}

// The same hooks on events each hands to the engine untouched (`return next(e)`).
const passed: Record<string, Untyped> = {
  'session.receive': { origin: { kind: 'bridge' }, text: idle },
  'session.append': { uuid: 'u2', door: 'prompt', origin: { kind: 'composer' },
    message: { type: 'user', role: 'user', content: [{ type: 'text', text: 'hi' }] } },
  UserMessage: { surface: 'terminal', props: { text: 'a', origin: { kind: 'scheduled-trigger' }, isExpanded: true } },
  AssistantMessage: { surface: 'terminal', requestId: 'unknown', props: { text: 's', isFirstOfReply: false, isSummary: true } },
  ToolUse: { surface: 'terminal', props: { ...call, tool: 'AskUserQuestion', isExpanded: false } },
  ToolGroup: { surface: 'terminal', props: { calls: [call], isActive: true, isExpanded: true, isCallsOnly: false } },
  ToolProgress: { surface: 'terminal', props: { tool_use_id: 'toolu_1', kind: 'another_kind', hint: 'h' } },
  ToolResult: { surface: 'terminal', props: { tool_use_id: 'toolu_1', tool: 'Bash', output: 'x', isErrored: false, isExpanded: true } },
}

// The plugin's hooks, each under the event or component it is registered for.
const hooksOf = (rows: string): Array<[string, Untyped]> => {
  const hooks: Array<[string, Untyped]> = []
  const on: Untyped = (event: string, filterOrHook: Untyped, hook?: Untyped) => {
    hooks.push([hook ? filterOrHook.component : event, hook ?? filterOrHook])
  }
  register(on, { dropIdleNotifications: true, userTools: 'AskUserQuestion, ExitPlanMode', rows })
  return hooks
}

// Stands for the engine beneath a hook: a row is stored as it arrives, anything else handed back.
const nextFor = (kind: string, seen: (x: Untyped) => void = () => {}) => async (x: Untyped) => {
  seen(x)
  return kind === 'session.append' ? { message: x.message, uuid: x.uuid } : x
}

test('on the events it passes to the engine, no hook touches `$` at all', async () => {
  const touched: string[] = []
  for (const [kind, hook] of hooksOf('dim')) {
    const e = passed[kind]
    let forwarded: Untyped
    await hook(onlyResolve(touched), e, nextFor(kind, x => { forwarded = x }))
    expect(forwarded).toBe(e)
  }
  expect(touched).toEqual([])
})

// The hooks that draw a row of their own; the others only read or pass on.
const DRAWING = new Set(['UserMessage', 'ToolUse', 'ToolGroup', 'ToolProgress', 'ToolResult'])

test('no hook touches anything of `$` but `ui.resolve`', async () => {
  for (const rows of ['dim', 'hidden']) {
    const hooks = hooksOf(rows)
    expect(hooks.map(([kind]) => kind).sort()).toEqual(Object.keys(events).sort())
    for (const [kind, hook] of hooks) {
      const touched: string[] = []
      await hook(onlyResolve(touched), events[kind], nextFor(kind))
      expect([kind, touched]).toEqual([kind, DRAWING.has(kind) ? ['ui.resolve'] : []])
    }
  }
})

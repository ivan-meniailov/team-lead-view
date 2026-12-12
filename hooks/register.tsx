import type { ApiContentBlock, PluginOptions, Register } from 'claude-code'

// Team Lead View, made for a team lead's terminal; it does not check which session it runs in. The
// person's conversation with the model is drawn whole; each tool call, and each scheduled, task and
// peer message, folds to one dim row, or to nothing (`rows`); a result is hidden. ctrl+o
// (`isExpanded`) brings the engine's rows back. Off the terminal the engine draws everything. What
// the model reads changes in one place: `dropIdleNotifications` (tests/register.test.ts passes the
// rest on unchanged). Known limits: README.md.

type Settings = {
  dropIdleNotifications: boolean
  // Tools the engine draws whole, call and result: by default the two whose rows carry the person's
  // own words — their answer, the plan they approve.
  userTools: ReadonlySet<string>
  // `rows: hidden`: a folded row is not drawn at all.
  hideRows: boolean
}

// Defaults live in plugin.json `userConfig`; the engine fills them in and treats a value outside a
// field's `options` as unset before `register` runs (`PluginOptions` in the engine's types).
const settingsOf = (options: PluginOptions): Settings => {
  const { dropIdleNotifications, userTools, rows } = options
  // A comma-separated list: names trimmed, empty items dropped, an empty value an empty list.
  const tools = typeof userTools === 'string' ? userTools.split(',') : []
  return {
    dropIdleNotifications: dropIdleNotifications === true,
    userTools: new Set(tools.map(name => name.trim()).filter(name => name.length > 0)),
    hideRows: rows === 'hidden',
  }
}

const MARK: Record<string, string> = {
  'scheduled-trigger': '⟳',
  'task-notification': '⚙',
  peer: '✉',
  'peer-send-message': '✉',
}

// The mark a row is folded under, or undefined for a row the engine draws whole: the person's own
// messages (`composer`, `bridge`) and a row of an origin the plugin cannot place. `unclassified` —
// the engine could not classify it, or a command was queued with no stamp (engine types) — folds
// under ✉ when it has a sender: a teammate's row (its drain stamps none) or a message stored before
// stamps. Without a sender it is the engine's.
const markOf = (kind: string, hasSender: boolean): string | undefined => {
  if (Object.hasOwn(MARK, kind)) return MARK[kind]
  if (kind === 'unclassified' && hasSender) return '✉'
  return undefined
}

const ENDED_BADLY = new Set(['failed', 'killed'])

// A row with a control character in it would be refused for the engine's (tests/rows.test.ts), so
// each becomes a space.
const printable = (text: string): string => text.replace(/\p{Cc}/gu, ' ')

const firstLine = (text: string): string => printable(text.trim().split(/\r\n?|\n/, 1)[0] ?? '').trim()

const cutToFirstLine = (text: string, limit = 100): string => {
  const chars = Array.from(firstLine(text))
  return chars.length > limit ? `${chars.slice(0, limit - 1).join('')}…` : chars.join('')
}

// The notification's JSON opens the delivery: bare, or after the engine's preamble and the
// <teammate-message> tag. A delivery that opens with anything else passes whole. A real message
// whose first line opens with `{` and names the idle type is taken for one (README: Known limits).
const IDLE = /^\s*(?:Another Claude session sent a message:\s*<teammate-message[^>]*>\s*)?\{[^\n]*?"type"[ \t]*:[ \t]*"idle_notification"/
const isIdleNotification = (text: string): boolean => IDLE.test(text)

// The text of the lead's messages by `uuid`, so a summary block can be drawn with the text it stands
// for: requestId equals the row's uuid for plain text blocks (observed, Claude Code 2.1.346); not
// observed for summary blocks. The newest FULL_TEXT_ROWS are kept.
const FULL_TEXT_ROWS = 2000

const textOf = (content: readonly ApiContentBlock[]): string =>
  content.flatMap(block => (block.type === 'text' ? [block.text] : [])).join('\n\n')

// A message with no text is not kept (a blank rewrite drops what was kept).
const keep = (texts: Map<string, string>, uuid: string, text: string): void => {
  texts.delete(uuid)
  if (!text.trim()) return
  texts.set(uuid, text)
  if (texts.size > FULL_TEXT_ROWS) {
    const oldest = texts.keys().next().value
    if (oldest !== undefined) texts.delete(oldest)
  }
}

// A field is used when its first line, as drawn, holds something.
const filled = (v: unknown): v is string => typeof v === 'string' && firstLine(v).length > 0

// A failed call's reason: the first line of its error. A hook's refusal opens with its whole command,
// named by its script so the 60 characters go to the reason; SCRIPT_SCAN bounds the scan (tests).
const REASON_LIMIT = 60
const HOOK_ERROR = /^\w+:\S+ hook error: \[(.*?)\]:\s*/s
const SCRIPT = /[\w.-]+\.(?:sh|py|js|mjs|ts)\b/g
const SCRIPT_SCAN = 1000
const reasonOf = (output: unknown): string => {
  if (typeof output !== 'string') return ''
  const text = output.replace(/<\/?tool_use_error>/g, '').trim().replace(/^Error:\s*/, '')
  const hook = HOOK_ERROR.exec(text)
  if (!hook) return cutToFirstLine(text, REASON_LIMIT)
  const command = hook[1] ?? ''
  // A word the bound cuts is dropped, so `x.json` is not read as `x.js`.
  const head = command.slice(0, SCRIPT_SCAN)
  const scan = /\S/.test(command.charAt(SCRIPT_SCAN)) ? head.replace(/\S*$/, '') : head
  const script = scan.match(SCRIPT)?.at(-1)
  const name = script ?? cutToFirstLine(command, REASON_LIMIT)
  const label = name ? `hook ${name}` : 'hook'
  const reason = cutToFirstLine(text.slice(hook[0].length), REASON_LIMIT)
  return reason ? `${label}: ${reason}` : label
}

// The mark a call's row opens with: ✗ failed, ⏹ interrupted (even when errored too: ⏹ says only that
// the call was cut), · otherwise.
type CallState = { isRunning: boolean; isInterrupted: boolean; isErrored: boolean; output?: unknown }
const callMarkOf = (call: CallState): string => (call.isInterrupted ? '⏹' : call.isErrored ? '✗' : '·')

const DESCRIBE_LIMIT = 80

// What a call does: its own description, else the tool and what it works on.
const describeTool = (tool: string, input: unknown): string => {
  const fields: Record<string, unknown> = typeof input === 'object' && input !== null ? { ...input } : {}
  if (filled(fields.description)) return cutToFirstLine(fields.description, DESCRIBE_LIMIT)
  const what = [fields.file_path, fields.pattern, fields.url, fields.command, fields.query,
    fields.path, fields.message, fields.prompt, fields.skill].find(filled)
  return what ? `${printable(tool)} — ${cutToFirstLine(what, DESCRIBE_LIMIT)}` : printable(tool)
}

// A call's row: mark, what it does, a failure's reason or ` …`. Folded rows are one terminal row
// (`truncate-middle`), so a row keeps its height as it changes; the mark opens the row.
const rowOf = (call: CallState & { tool: string; input: unknown }): string => {
  const mark = callMarkOf(call)
  const reason = mark === '✗' ? reasonOf(call.output) : ''
  const running = mark === '·' && call.isRunning ? ' …' : ''
  return `${mark} ${describeTool(call.tool, call.input)}${reason ? ` · ${reason}` : ''}${running}`
}

export const register: Register = (on, options) => {
  const settings = settingsOf(options)
  // Per load: the table starts afresh.
  const fullTexts = new Map<string, string>()

  // If the notification carries a summary of the teammate's final text, consuming it drops that too
  // (README: Known limits). `e.agentId` is not read (tests/receive.test.ts). No `.catch` here or on
  // `session.append`: a hook that fails is skipped (engine types), so a delivery reaches the model and
  // a row is stored as if the plugin were not there; failing open is meant.
  if (settings.dropIdleNotifications) {
    on('session.receive', ($, e, next) => {
      if ('teammate' in e.origin && isIdleNotification(e.text)) {
        return { consumed: 'teammate idle notification' }
      }
      return next(e)
    })
  }

  // Passes every message on unchanged. The lead's text is kept before `next` — a block drawn while
  // `next` runs finds it — then replaced by the text as stored, after any rewrite beneath.
  // `stored.uuid` is checked for the type: `{ deny }` refuses a plugin's own append (door `note`) and
  // no other row (engine types: SessionAppendResult).
  on('session.append', async ($, e, next) => {
    const lead = e.agentId === undefined && e.message.type === 'assistant'
    if (lead) keep(fullTexts, e.uuid, textOf(e.message.content))
    const stored = await next(e)
    if (lead && stored.uuid !== undefined) keep(fullTexts, stored.uuid, textOf(stored.message.content))
    return stored
  })

  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    const { origin, from, task } = e.props
    const mark = markOf(origin.kind, from !== undefined)

    if (e.surface !== 'terminal' || e.props.isExpanded || mark === undefined) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    if (settings.hideRows) return <Box />
    const name = from?.name ? printable(from.name).trim() : ''
    const sender = name ? `${name}: ` : ''
    const ended = task?.status && ENDED_BADLY.has(task.status) ? '✗ ' : ''
    return <Text dimColor wrap="truncate-middle">{`${mark} ${ended}${sender}${cutToFirstLine(e.props.text)}`}</Text>
  })

  // A summary block (`isSummary`) is drawn by the engine with its message's full text; one the plugin
  // has not kept stays the engine's summary.
  on('ui.render', { component: 'AssistantMessage', surface: 'terminal', props: { isSummary: true } }, ($, e, next) => {
    const text = fullTexts.get(e.requestId)
    return next(text === undefined ? e : { ...e, props: { ...e.props, text } })
  })

  on('ui.render', { component: 'ToolUse' }, ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isExpanded || settings.userTools.has(e.props.tool)) {
      return next(e)
    }
    const { Box, Text } = $.ui.resolve(e)
    if (settings.hideRows) return <Box />
    return <Text dimColor wrap="truncate-middle">{rowOf(e.props)}</Text>
  })

  // A run of calls: one row per call, as each call's own row reads (no height bound). `isCallsOnly`
  // is not read: when the group also holds other rows (recalled memory, hook timing), the column
  // omits them, as it does the live task summary (README: Known limits). It is false for an errored
  // call too.
  on('ui.render', { component: 'ToolGroup' }, ($, e, next) => {
    const { calls } = e.props
    if (e.surface !== 'terminal' || e.props.isExpanded || calls.length === 0
      || calls.some(c => settings.userTools.has(c.tool))) {
      return next(e)
    }
    const { Box, Text } = $.ui.resolve(e)
    if (settings.hideRows) return <Box />
    return (
      <Box flexDirection="column">
        {calls.map(c => <Text dimColor wrap="truncate-middle">{rowOf(c)}</Text>)}
      </Box>
    )
  })

  // The run-in-background hint is a key to press, not news. `ToolProgress` is raised on the terminal
  // only (engine types); other kinds of progress row are the engine's.
  on('ui.render', { component: 'ToolProgress' }, ($, e, next) => {
    if (e.props.kind !== 'background_hint') {
      return next(e)
    }
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  // A tool result is hidden; a failure's reason is on its call's row.
  on('ui.render', { component: 'ToolResult' }, ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isExpanded || settings.userTools.has(e.props.tool)) {
      return next(e)
    }
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
}

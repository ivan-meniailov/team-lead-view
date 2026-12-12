import { expect, test } from 'claude-code/testing'
import { LONG, PLUGIN, type Surface, type Untyped } from './_shared'

type Component = 'UserMessage' | 'ToolUse' | 'ToolResult' | 'ToolGroup' | 'ToolProgress'

// Stands for the engine beneath the plugin: draws the props it is handed as one Text. Registered
// once, before the test's first `$` call (the kit refuses a later `on`).
const engineFor = (on: Untyped, component: Component) =>
  on('ui.render', { component }, (_$: unknown, e: Untyped) => ({
    type: 'Text' as const,
    props: {},
    children: [component === 'ToolGroup' ? JSON.stringify(e.props.calls)
      : component === 'ToolProgress' ? e.props.hint
      : component === 'ToolUse' || component === 'ToolResult'
        ? `${e.props.tool} ${JSON.stringify(e.props.output)}`
        : e.props.text],
  }))

const mount = ($: Untyped, component: Component, props: Record<string, unknown>, surface: Surface = 'terminal') =>
  $.ui.mount({ plugin: PLUGIN, surface, component, props })

const drawnText = async (ui: Untyped) => JSON.stringify(await ui.drawn())

// Mounts a folded row and expects the plugin's dim drawing with `line` as one whole string; returns
// the drawing as text for the caller's other checks.
const expectDim = async ($: Untyped, component: Component, props: Record<string, unknown>, line: string) => {
  const ui = await mount($, component, props)
  const text = await drawnText(ui)
  expect(text).toContain(`"${line}"`)
  expect(text).toContain('"dimColor":true')
  await ui.unmount()
  return text
}


const userRow = (kind: string, extra: Record<string, unknown> = {}) => ({
  text: 'first line of the row\r\nsecond line that only ctrl+o shows',
  origin: { kind },
  isExpanded: false,
  ...extra,
})

test('typed by the person or from the phone: drawn by the engine, whole', async ($, on) => {
  engineFor(on, 'UserMessage')
  for (const kind of ['composer', 'bridge']) {
    const ui = await mount($, 'UserMessage', { ...userRow(kind), text: LONG })
    expect(await ui.find({ type: 'Text', text: /END-OF-REPLY/ })).toBeDefined()
    await ui.unmount()
  }
})

test('cron, task, peer and teammate rows: one dim line with its mark and sender; ctrl+o draws the whole row', async ($, on) => {
  engineFor(on, 'UserMessage')
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ['scheduled-trigger', {}, '⟳ first line of the row'],
    ['task-notification', {}, '⚙ first line of the row'],
    ['peer', { from: { name: 'coder' } }, '✉ coder: first line of the row'],
    ['peer-send-message', { from: { name: 'writer' } }, '✉ writer: first line of the row'],
    ['peer', {}, '✉ first line of the row'],
    ['peer', { from: { name: '' } }, '✉ first line of the row'],
    ['unclassified', { from: { name: 'coder' } }, '✉ coder: first line of the row'],
    ['task-notification', { task: { status: 'failed' } }, '⚙ ✗ first line of the row'],
    ['task-notification', { task: { status: 'killed' } }, '⚙ ✗ first line of the row'],
    ['task-notification', { task: { status: 'completed' } }, '⚙ first line of the row'],
    ['task-notification', { task: { status: 'timeout' } }, '⚙ first line of the row'],
  ]
  for (const [kind, extra, line] of cases) {
    expect(await expectDim($, 'UserMessage', userRow(kind, extra), line)).not.toContain('second line')

    const open = await mount($, 'UserMessage', userRow(kind, { ...extra, isExpanded: true }))
    expect(await open.find({ type: 'Text', text: /second line/ })).toBeDefined()
    await open.unmount()
  }
})

test('a long first line is cut by code points, never inside a surrogate pair', async ($, on) => {
  engineFor(on, 'UserMessage')
  const ui = await mount($, 'UserMessage', userRow('scheduled-trigger', { text: `${'a'.repeat(98)}😀${'b'.repeat(10)}` }))
  expect(await drawnText(ui)).toContain(`"⟳ ${'a'.repeat(98)}😀…"`)
  await ui.unmount()
})

// A hook's refusal as the model reads it: three lines of stderr; a second hook on
// another tool, the same form.
const SEND_REFUSAL = 'Error: PreToolUse:SendMessage hook error: [${CLAUDE_PROJECT_DIR}/hooks/with-env.sh ${CLAUDE_PROJECT_DIR}/hooks/recipient-guard.sh]: REFUSED: the recipient is not on the team.\nFirst: check the name …\nLINE-THREE\n'
const REFUSAL = "Error: PreToolUse:Edit hook error: [bash ${CLAUDE_PROJECT_DIR}/hooks/with-env.sh /repo/hooks/lint-guard.sh check]: BLOCKED: line 12 is 131 characters long; the limit for this file is 100.\nWrap it.\nLINE-THREE\n"
const BLOCKED_CUT = 'BLOCKED: line 12 is 131 characters long; the limit for this…'

const toolRow = (extra: Record<string, unknown> = {}) => ({
  tool_use_id: 'toolu_1',
  tool: 'Bash',
  input: { command: 'python -m pytest tests/x.py', description: 'Run the focused tests' },
  isRunning: false,
  isErrored: false,
  isInterrupted: false,
  isExpanded: false,
  output: { stdout: 'HIDDEN-OUTPUT', stderr: '' },
  ...extra,
})

test('a tool row: one dim line of what it does — its description, else the tool and its target — and its state; ctrl+o draws the engine row', async ($, on) => {
  engineFor(on, 'ToolUse')
  const cases: Array<[Record<string, unknown>, string]> = [
    [{}, '· Run the focused tests'],
    [{ isErrored: true }, '✗ Run the focused tests'],
    [{ isInterrupted: true }, '⏹ Run the focused tests'],
    [{ isRunning: true, output: undefined }, '· Run the focused tests …'],
    // A failure outranks ` …` (a state assumed, not seen from the engine).
    [{ isRunning: true, isErrored: true, output: 'Error: Exit code 3' }, '✗ Run the focused tests · Exit code 3'],
    [{ input: { command: 'git status --short\necho done', description: '   ' } }, '· Bash — git status --short'],
    [{ tool: 'WebSearch', input: { query: 'terminal fonts' } }, '· WebSearch — terminal fonts'],
    [{ tool: 'Mystery', input: 'not an object' }, '· Mystery'],
    // ⏹ outranks ✗ when both flags are set.
    [{ isErrored: true, isInterrupted: true, output: 'User rejected tool use' }, '⏹ Run the focused tests'],
    [{ tool: 'Read', input: { file_path: '/repo/app/main.py' } }, '· Read — /repo/app/main.py'],
    [{ tool: 'Grep', input: { pattern: 'def flush' } }, '· Grep — def flush'],
    [{ tool: 'WebFetch', input: { url: 'https://example.com/a' } }, '· WebFetch — https://example.com/a'],
    [{ tool: 'LS', input: { path: '/repo/scripts' } }, '· LS — /repo/scripts'],
    [{ tool: 'SendMessage', input: { to: 'writer', message: 'Take the next item' } }, '· SendMessage — Take the next item'],
    [{ tool: 'Agent', input: { prompt: 'Read the plan' } }, '· Agent — Read the plan'],
    [{ tool: 'Skill', input: { skill: 'plugin-authoring' } }, '· Skill — plugin-authoring'],
    [{ input: { description: `${'d'.repeat(85)}TAIL` } }, `· ${'d'.repeat(79)}…`],
    [{ tool: 'Read', input: { description: 'Read the plan', file_path: '/repo/plan.md' } }, '· Read the plan'],
    [{ tool: 'Read', input: { file_path: `/${'p'.repeat(95)}` } }, `· Read — /${'p'.repeat(78)}…`],
    [{ tool: 'Edit', input: { file_path: '/repo/app/main.py' }, isErrored: true, output: REFUSAL },
      `✗ Edit — /repo/app/main.py · hook lint-guard.sh: ${BLOCKED_CUT}`],
    [{ tool: 'Edit', input: { file_path: '/repo/a.py' }, isErrored: true,
      output: REFUSAL.replace(/\[.*?\]/, '[printf no >&2; exit 2]') },
      `✗ Edit — /repo/a.py · hook printf no >&2; exit 2: ${BLOCKED_CUT}`],
    [{ tool: 'Edit', input: { file_path: '/repo/e.py' }, isErrored: true,
      output: REFUSAL.replace(/\[.*?\]/, '[printf no >&2\nexit 2]') },
      `✗ Edit — /repo/e.py · hook printf no >&2: ${BLOCKED_CUT}`],
    [{ tool: 'Edit', input: { file_path: '/repo/b.py' }, isErrored: true,
      output: REFUSAL.replace('/repo/hooks/lint-guard.sh check', 'x') },
      `✗ Edit — /repo/b.py · hook with-env.sh: ${BLOCKED_CUT}`],
    // A hook command on two lines is still a hook's; a `]:` in the reason does not end the command.
    [{ tool: 'Edit', input: { file_path: '/repo/d.py' }, isErrored: true,
      output: REFUSAL.replace('with-env.sh /repo', 'with-env.sh \\\n  /repo') },
      `✗ Edit — /repo/d.py · hook lint-guard.sh: ${BLOCKED_CUT}`],
    [{ tool: 'Edit', input: { file_path: '/repo/c.py' }, isErrored: true,
      output: REFUSAL.replace('BLOCKED: line', 'BLOCKED at [::1]: line') },
      '✗ Edit — /repo/c.py · hook lint-guard.sh: BLOCKED at [::1]: line 12 is 131 characters long; the limit…'],
    // The hook's name sits outside the reason's 60-character budget.
    [{ tool: 'SendMessage', input: { to: 'writer', message: 'Draft ready' }, isErrored: true, output: SEND_REFUSAL },
      '✗ SendMessage — Draft ready · hook recipient-guard.sh: REFUSED: the recipient is not on the team.'],
    [{ tool: 'mcp__claude-in-chrome__navigate', input: { url: 'https://x.io' }, isErrored: true,
      output: SEND_REFUSAL.replace('PreToolUse:SendMessage', 'PreToolUse:mcp__claude-in-chrome__navigate') },
      '✗ mcp__claude-in-chrome__navigate — https://x.io · hook recipient-guard.sh: REFUSED: the recipient is not on the team.'],
    [{ isErrored: true, output: 'Error: Exit code 3\nHIDDEN-OUTPUT' }, '✗ Run the focused tests · Exit code 3'],
    [{ isErrored: true, output: 'Error: 10%\rHIDDEN-OUTPUT' }, '✗ Run the focused tests · 10%'],
    [{ tool: 'Edit', input: { file_path: '/repo/f.py' }, isErrored: true, output: 'Error: PreToolUse:Edit hook error: [bash /r/x.sh]:  \n' },
      '✗ Edit — /repo/f.py · hook x.sh'],
    [{ isErrored: true, output: '<tool_use_error>File has not been read yet.</tool_use_error>' },
      '✗ Run the focused tests · File has not been read yet.'],
    [{ output: 'HIDDEN-OUTPUT' }, '· Run the focused tests'],
    [{ isInterrupted: true, output: 'HIDDEN-OUTPUT' }, '⏹ Run the focused tests'],
  ]
  for (const [extra, line] of cases) {
    const text = await expectDim($, 'ToolUse', toolRow(extra), line)
    expect(text).not.toContain('HIDDEN-OUTPUT')
    expect(text).not.toContain('LINE-THREE')
  }

  // A surface that does not say whether the row is expanded gets the folded row.
  const { isExpanded: _, ...unsaid } = toolRow()
  const folded = await mount($, 'ToolUse', unsaid)
  expect(await drawnText(folded)).toContain('"· Run the focused tests"')
  await folded.unmount()

  const open = await mount($, 'ToolUse', toolRow({ isExpanded: true }))
  expect(await open.find({ type: 'Text', text: /HIDDEN-OUTPUT/ })).toBeDefined()
  await open.unmount()
})

// A failure's stderr is not drawn under the call: its first line is on the call's row.
test("a tool result is hidden, a failure's too (its reason is on the call's line); ctrl+o draws it", async ($, on) => {
  engineFor(on, 'ToolResult')
  const props = { tool_use_id: 'toolu_1', tool: 'Bash', output: { stdout: 'HIDDEN-OUTPUT' }, isErrored: false, isExpanded: false }
  for (const extra of [{}, { isErrored: true }, { tool: 'Edit', isErrored: true, output: `HIDDEN-OUTPUT ${REFUSAL}` },
    { tool: 'SendMessage', isErrored: true, output: `HIDDEN-OUTPUT ${SEND_REFUSAL}` }]) {
    const ui = await mount($, 'ToolResult', { ...props, ...extra })
    expect(await ui.find({ type: 'Text', text: /HIDDEN-OUTPUT/ })).toBeUndefined()
    await ui.unmount()
  }

  for (const extra of [{ isExpanded: true }, { isExpanded: true, isErrored: true }]) {
    const shown = await mount($, 'ToolResult', { ...props, ...extra })
    expect(await shown.find({ type: 'Text', text: /HIDDEN-OUTPUT/ })).toBeDefined()
    await shown.unmount()
  }
})

// The engine draws a call of this tool and its result as usual.
const expectWhole = async ($: Untyped, tool: string) => {
  for (const component of ['ToolUse', 'ToolResult'] as const) {
    const ui = await mount($, component, toolRow({ tool }))
    expect(await ui.find({ type: 'Text', text: /HIDDEN-OUTPUT/ })).toBeDefined()
    await ui.unmount()
  }
}

// The plugin folds a call of this tool into its dim row and hides its result.
const expectFolded = async ($: Untyped, tool: string) => {
  const use = await mount($, 'ToolUse', toolRow({ tool, input: { description: 'Folded' } }))
  expect(await drawnText(use)).toContain('"· Folded"')
  await use.unmount()
  const result = await mount($, 'ToolResult', toolRow({ tool }))
  expect(await result.find({ type: 'Text', text: /HIDDEN-OUTPUT/ })).toBeUndefined()
  await result.unmount()
}

test("user-facing tool rows — the person's answer, the plan they approve — are the engine's, call and result", async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolResult')
  for (const tool of ['AskUserQuestion', 'ExitPlanMode']) await expectWhole($, tool)
})

const call = (extra: Record<string, unknown> = {}) => ({
  tool_use_id: 'toolu_g',
  tool: 'Bash',
  input: { description: 'Slow two lines', command: "python3 - <<'EOF'\nprint('one')\nEOF" },
  isRunning: false,
  isErrored: false,
  isInterrupted: false,
  ...extra,
})
const group = (calls: unknown[], extra: Record<string, unknown> = {}) =>
  ({ calls, isActive: true, isExpanded: false, isCallsOnly: false, ...extra })

// The rows a run draws, in order: a column Box of dim Texts, nothing else in it.
const rowsOf = async (ui: Untyped): Promise<string[]> => {
  const drawn: Untyped = await ui.drawn()
  expect(drawn.type).toBe('Box')
  expect(drawn.props.flexDirection).toBe('column')
  const texts = await ui.findAll({ type: 'Text' })
  expect(texts).toHaveLength(drawn.children.length)
  for (const t of texts) {
    expect(t.props.dimColor).toBe(true)
    expect(t.props.wrap).toBe('truncate-middle')
  }
  return texts.map((t: Untyped) => t.text)
}

// Every call in a run has its own row, and each row carries its own state and reason.
test("a run of calls: a column, one dim row per call as its own row reads — never a command's body", async ($, on) => {
  engineFor(on, 'ToolGroup')
  const edit = call({ tool: 'Edit', input: { file_path: '/repo/app/main.py' }, isErrored: true, output: REFUSAL })
  const read = (name: string) => call({ tool: 'Read', input: { file_path: `/repo/${name}.py` } })
  const cases: Array<[unknown[], string[]]> = [
    [[call({ isRunning: true })], ['· Slow two lines …']],
    [[call({ tool: 'Write', input: { file_path: '/repo/design.md', content: 'x' } }),
      call({ input: { description: 'Committing', command: 'git commit -m x' } }),
      call({ input: { description: 'Pushing', command: 'git push' } })],
     ['· Write — /repo/design.md', '· Committing', '· Pushing']],
    // Five calls, five rows: none is left out under `…`.
    [['a', 'b', 'c', 'd', 'e'].map(ch => call({ input: { description: ch.repeat(40) } })),
     ['a', 'b', 'c', 'd', 'e'].map(ch => `· ${ch.repeat(40)}`)],
    // A failure in the middle carries its own ✗ and reason; the rows around it are bare.
    [[read('a'), edit, read('c')],
     ['· Read — /repo/a.py', `✗ Edit — /repo/app/main.py · hook lint-guard.sh: ${BLOCKED_CUT}`, '· Read — /repo/c.py']],
    [[edit, read('main')], [`✗ Edit — /repo/app/main.py · hook lint-guard.sh: ${BLOCKED_CUT}`, '· Read — /repo/main.py']],
    [[call(), call({ isErrored: true, output: 'Error: Exit code 3\nHIDDEN-OUTPUT' })],
     ['· Slow two lines', '✗ Slow two lines · Exit code 3']],
    // A running call keeps ` …` on its own row; the finished ones beside it have none.
    [[call({ isRunning: true }), call({ input: { description: 'Pushing' } })], ['· Slow two lines …', '· Pushing']],
    [[call({ isErrored: true }), call({ input: { description: 'Pushing' }, isInterrupted: true })],
     ['✗ Slow two lines', '⏹ Pushing']],
    [[call({ isErrored: true, isInterrupted: true, output: 'User rejected tool use' })], ['⏹ Slow two lines']],
    [[call({ input: { command: 'git status --short\nrm -rf build' } })], ['· Bash — git status --short']],
    // A long tool name is not cut: the row reads as the call's own row does.
    [[call({ tool: `mcp__${'x'.repeat(60)}`, input: { query: `a${'😀'.repeat(78)}` } })],
     [`· mcp__${'x'.repeat(60)} — a${'😀'.repeat(78)}`]],
    // Identical calls are each their own row, even rows that read the same.
    [[call(), call()], ['· Slow two lines', '· Slow two lines']],
    [[call({ isErrored: true, output: 'Error: Exit code 3' }), call({ isErrored: true, output: 'Error: Exit code 3' }),
      call({ isErrored: true, output: 'Error: Exit code 4' })],
     ['✗ Slow two lines · Exit code 3', '✗ Slow two lines · Exit code 3', '✗ Slow two lines · Exit code 4']],
    // Two files whose paths share the first 80 characters read alike when cut, and are two rows.
    [[call({ tool: 'Read', input: { file_path: `/${'p'.repeat(95)}a.py` } }),
      call({ tool: 'Read', input: { file_path: `/${'p'.repeat(95)}b.py` } })],
     [`· Read — /${'p'.repeat(78)}…`, `· Read — /${'p'.repeat(78)}…`]],
    [[call({ input: { description: 'Reading' } }), call({ input: { description: 'Testing' } }),
      call({ input: { description: 'Reading' } })], ['· Reading', '· Testing', '· Reading']],
  ]
  for (const [calls, rows] of cases) {
    const ui = await mount($, 'ToolGroup', group(calls))
    expect(await rowsOf(ui)).toEqual(rows)
    const text = await drawnText(ui)
    expect(text).not.toContain('print(')
    expect(text).not.toContain('HIDDEN-OUTPUT')
    expect(text).not.toContain('LINE-THREE')
    await ui.unmount()
  }
  // `isCallsOnly` is not read: a run of calls alone draws as any other run.
  const callsOnly = await mount($, 'ToolGroup', group([call(), call({ input: { description: 'Pushing' } })], { isCallsOnly: true }))
  expect(await rowsOf(callsOnly)).toEqual(['· Slow two lines', '· Pushing'])
  await callsOnly.unmount()
})

test("a run's row of one call is that call's own row", async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolGroup')
  for (const extra of [{}, { isRunning: true, output: undefined }, { isInterrupted: true },
    { tool: 'Edit', input: { file_path: '/repo/app/main.py' }, isErrored: true, output: REFUSAL },
    { isErrored: true, output: 'Error: Exit code 3\nHIDDEN-OUTPUT' }]) {
    const props = toolRow(extra)
    const alone = await mount($, 'ToolUse', props)
    const row = (await alone.find({ type: 'Text' }))?.text
    await alone.unmount()
    const { isExpanded: _, ...sameCall } = props
    const run = await mount($, 'ToolGroup', group([sameCall]))
    expect(await rowsOf(run)).toEqual([row])
    await run.unmount()
  }
})

test('a run with a user-facing call, an unfolded run and an empty one are the engine drawing', async ($, on) => {
  engineFor(on, 'ToolGroup')
  for (const props of [group([call(), call({ tool: 'AskUserQuestion' })]), group([call({ tool: 'ExitPlanMode' })]),
    group([call()], { isExpanded: true })]) {
    const ui = await mount($, 'ToolGroup', props)
    expect(await ui.find({ type: 'Text', text: /print\(/ })).toBeDefined()
    await ui.unmount()
  }
  const empty = await mount($, 'ToolGroup', group([]))
  expect(await drawnText(empty)).toContain('"[]"')
  await empty.unmount()
  const desktop = await mount($, 'ToolGroup', group([call()]), 'desktop')
  expect(await desktop.find({ type: 'Text', text: /print\(/ })).toBeDefined()
  await desktop.unmount()
})

test('the run-in-background pill is not drawn; a progress row of another kind is the engine drawing', async ($, on) => {
  engineFor(on, 'ToolProgress')
  const props = { tool_use_id: 'toolu_1', kind: 'background_hint', hint: '(ctrl+b to run in background)' }
  const ui = await mount($, 'ToolProgress', props)
  expect(await ui.find({ type: 'Text', text: /ctrl\+b/ })).toBeUndefined()
  await ui.unmount()
  const other = await mount($, 'ToolProgress', { ...props, kind: 'another_kind' })
  expect(await other.find({ type: 'Text', text: /ctrl\+b/ })).toBeDefined()
  await other.unmount()
})

test('off the terminal there is no ctrl+o, so a message, a call and its result are the engine drawing', async ($, on) => {
  engineFor(on, 'UserMessage')
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolResult')
  for (const surface of ['desktop', 'mobile', 'vscode'] as const) {
    const cron = await mount($, 'UserMessage', userRow('scheduled-trigger'), surface)
    expect(await cron.find({ type: 'Text', text: /second line/ })).toBeDefined()
    await cron.unmount()

    const teammate = await mount($, 'UserMessage', userRow('unclassified', { from: { name: 'writer' } }), surface)
    expect(await teammate.find({ type: 'Text', text: /second line/ })).toBeDefined()
    await teammate.unmount()

    for (const component of ['ToolUse', 'ToolResult'] as const) {
      const tool = await mount($, component, toolRow(), surface)
      expect(await tool.find({ type: 'Text', text: /HIDDEN-OUTPUT/ })).toBeDefined()
      await tool.unmount()
    }
  }
})

test('a row the plugin cannot place is the engine drawing, whole', async ($, on) => {
  engineFor(on, 'UserMessage')
  // A kind named like a property every object has is not one of the plugin's marks.
  for (const props of [userRow('observer'), userRow('unclassified'), userRow('constructor'), userRow('toString'),
    userRow('__proto__')]) {
    const ui = await mount($, 'UserMessage', props)
    expect(await ui.find({ type: 'Text', text: /second line/ })).toBeDefined()
    await ui.unmount()
  }
})

// Settings. Each is read when the plugin loads; a test without `options` runs on the defaults of
// `userConfig` in .claude-plugin/plugin.json.

test("with userTools set, a listed tool is the engine's row and AskUserQuestion is folded", { options: { userTools: 'Bash' } }, async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolResult')
  engineFor(on, 'ToolGroup')
  await expectWhole($, 'Bash')
  await expectFolded($, 'AskUserQuestion')
  const run = await mount($, 'ToolGroup', group([call({ tool: 'Read', input: { file_path: '/repo/a.py' } }), call()]))
  expect(await run.find({ type: 'Text', text: /print\(/ })).toBeDefined()
  await run.unmount()
  const askRun = await mount($, 'ToolGroup', group([call({ tool: 'AskUserQuestion', input: { description: 'Ask' } })]))
  expect(await rowsOf(askRun)).toEqual(['· Ask'])
  await askRun.unmount()
})

test('an empty userTools list folds every tool', { options: { userTools: '' } }, async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolResult')
  engineFor(on, 'ToolGroup')
  for (const tool of ['AskUserQuestion', 'ExitPlanMode']) {
    await expectFolded($, tool)
    const run = await mount($, 'ToolGroup', group([call({ tool, input: { description: 'Plan' } })]))
    expect(await rowsOf(run)).toEqual(['· Plan'])
    await run.unmount()
  }
})

test('userTools entries are trimmed and blank ones ignored', { options: { userTools: '  Bash  ,, ,   ' } }, async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolResult')
  await expectWhole($, 'Bash')
  // A blank entry names no tool: not even a call whose tool name is empty.
  for (const tool of ['Read', 'AskUserQuestion', '']) await expectFolded($, tool)
})

test('userTools is a comma-separated list: two names, each the engine draws', { options: { userTools: 'Read, Grep' } }, async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolResult')
  for (const tool of ['Read', 'Grep']) await expectWhole($, tool)
  await expectFolded($, 'AskUserQuestion')
})

test('a message with no text is its mark alone', async ($, on) => {
  engineFor(on, 'UserMessage')
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ['scheduled-trigger', {}, '⟳ '],
    ['peer', { from: { name: 'writer' } }, '✉ writer: '],
  ]
  for (const [kind, extra, line] of cases) {
    const ui = await mount($, 'UserMessage', userRow(kind, { ...extra, text: '' }))
    expect(await drawnText(ui)).toContain(`"${line}"`)
    await ui.unmount()
  }
})

const HIDDEN = { options: { rows: 'hidden' } }

test('with rows hidden, calls, runs and team traffic draw nothing; expanded, the engine draws them', HIDDEN, async ($, on) => {
  engineFor(on, 'UserMessage')
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolGroup')
  const folded: Array<[Component, Record<string, unknown>]> = [
    ['ToolUse', toolRow()],
    ['ToolUse', toolRow({ isErrored: true, output: REFUSAL })],
    ['ToolGroup', group([call(), call({ isRunning: true })])],
    ['UserMessage', userRow('scheduled-trigger')],
    ['UserMessage', userRow('task-notification', { task: { status: 'failed' } })],
    ['UserMessage', userRow('peer', { from: { name: 'coder' } })],
  ]
  for (const [component, props] of folded) {
    const ui = await mount($, component, props)
    expect(await ui.findAll({ type: 'Text' })).toHaveLength(0)
    await ui.unmount()
    const open = await mount($, component, { ...props, isExpanded: true })
    expect(await open.findAll({ type: 'Text' })).toHaveLength(1)
    expect(await drawnText(open)).not.toContain('"dimColor":true')
    await open.unmount()
  }
})

test("with rows hidden, the user's messages, the user's tools and unplaced rows are still the engine's", HIDDEN, async ($, on) => {
  engineFor(on, 'UserMessage')
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolGroup')
  const kept: Array<[Component, Record<string, unknown>, RegExp]> = [
    ['UserMessage', userRow('composer'), /second line/],
    ['UserMessage', userRow('bridge'), /second line/],
    ['UserMessage', userRow('observer'), /second line/],
    ['ToolUse', toolRow({ tool: 'AskUserQuestion' }), /HIDDEN-OUTPUT/],
    ['ToolGroup', group([call(), call({ tool: 'ExitPlanMode' })]), /print\(/],
  ]
  for (const [component, props, engineText] of kept) {
    const ui = await mount($, component, props)
    expect(await ui.find({ type: 'Text', text: engineText })).toBeDefined()
    await ui.unmount()
  }
})

// One terminal row per folded row is meant to avoid a redraw of what is around a row that changes. A
// row too wide is cut in the middle: the marks open the row, ahead of the cut.
test('a long row — a running call, a failed call with a long reason, a failed task, a message — is one dim Text cut in the middle, its marks first', async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'UserMessage')
  const long = { description: 'd'.repeat(80) }
  const cases: Array<[Component, Record<string, unknown>, string, string]> = [
    ['ToolUse', toolRow({ input: long, isRunning: true, output: undefined }), '· ', ' …'],
    ['ToolUse', toolRow({ input: long, isErrored: true, output: REFUSAL }), '✗ ', BLOCKED_CUT],
    ['UserMessage', userRow('task-notification', { task: { status: 'failed' }, text: 'w'.repeat(200) }), '⚙ ✗ ', '…'],
    ['UserMessage', userRow('peer', { from: { name: 'coder' }, text: 'w'.repeat(200) }), '✉ coder: ', '…'],
  ]
  // On the defaults: rows are dim.
  for (const [component, props, opens, ends] of cases) {
    const ui = await mount($, component, props)
    const texts = await ui.findAll({ type: 'Text' })
    expect(texts).toHaveLength(1)
    expect(texts[0].props.wrap).toBe('truncate-middle')
    expect(texts[0].props.dimColor).toBe(true)
    expect(texts[0].text.startsWith(opens)).toBe(true)
    expect(texts[0].text.endsWith(ends)).toBe(true)
    await ui.unmount()
  }
})

// Measured in the test kit (Claude Code 2.1.346), every code point to U+009F in a folded row: a Text
// whose string holds one of the C0 or C1 control characters is refused and the engine's row drawn
// instead; tab is taken (line feed and carriage return do not reach a row: the first line is cut).
test("a control character in a row becomes a space, so the row is still the plugin's, alone or in a run", async ($, on) => {
  engineFor(on, 'ToolUse')
  engineFor(on, 'ToolGroup')
  engineFor(on, 'UserMessage')
  const esc = '\u001b[31m'
  const cases: Array<[Component, Record<string, unknown>, string]> = [
    ['ToolUse', toolRow({ input: { description: `Run${esc}red\ttab` } }), '· Run [31mred tab'],
    ['ToolUse', toolRow({ tool: 'Odd\u0007Tool', input: { query: 'a\u000bb\u000cc' } }), '· Odd Tool — a b c'],
    ['ToolUse', toolRow({ isErrored: true, output: 'Error: Exit\u007f code\u009b 3' }), '✗ Run the focused tests · Exit  code  3'],
    ['UserMessage', userRow('peer', { from: { name: `co${esc}der` }, text: 'first\u0085line' }), '✉ co [31mder: first line'],
    ['ToolGroup', group([call({ input: { description: `a${esc}b` } }), call()]), '· a [31mb'],
    // Nothing but control characters reads as nothing: no reason, no sender, no description.
    ['ToolUse', toolRow({ isErrored: true, output: 'Error: \u0007\u001b\nHIDDEN-OUTPUT' }), '✗ Run the focused tests'],
    ['ToolUse', toolRow({ tool: 'Edit', input: { file_path: '/repo/h.py' }, isErrored: true,
      output: 'Error: PreToolUse:Edit hook error: [\u0007]: \u001b\n' }), '✗ Edit — /repo/h.py · hook'],
    ['ToolUse', toolRow({ input: { command: 'ls', description: '\u001b\u0007' } }), '· Bash — ls'],
    // A description is judged by its first line, the one drawn.
    ['ToolUse', toolRow({ input: { command: 'ls', description: '\u0007\nmore' } }), '· Bash — ls'],
    ['UserMessage', userRow('peer', { from: { name: '\u001b' } }), '✉ first line of the row'],
  ]
  for (const [component, props, line] of cases) await expectDim($, component, props, line)
})

// Only the command's first 1000 characters (SCRIPT_SCAN) are read for the script's name, and a word
// the bound cuts is dropped. Measured: under node SCRIPT takes 2.5 s on a run of 40000 word
// characters; in the kit's runtime it stays linear (400000: 0 ms), so here the time bound cannot
// fail and the late.sh case is the one that fails when the scan is not bounded.
test("a script past the scan limit, or cut by it, is not taken; the time bound guards other runtimes", async ($, on) => {
  engineFor(on, 'ToolUse')
  const refusal = (command: string) => toolRow({ tool: 'Edit', input: { file_path: '/repo/g.py' }, isErrored: true,
    output: `Error: PreToolUse:Edit hook error: [${command}]: BLOCKED` })
  const cases: Array<[string, string]> = [
    ['w'.repeat(100_000), `hook ${'w'.repeat(59)}…: BLOCKED`],
    [`bash /r/guard.sh ${'w'.repeat(100_000)}`, 'hook guard.sh: BLOCKED'],
    [`${'x '.repeat(600)}/r/late.sh`, `hook ${'x '.repeat(29)}x…: BLOCKED`],
    // The bound falls inside the last word: `x.json` cut to `x.js`, `build.tsx` to `build.ts`.
    [`bash /r/guard.sh ${'x'.repeat(975)} /r/x.json`, 'hook guard.sh: BLOCKED'],
    [`bash /r/guard.sh ${'x'.repeat(971)} /r/build.tsx`, 'hook guard.sh: BLOCKED'],
    // A word that ends at the bound is whole, and taken.
    [`bash /r/guard.sh ${'x'.repeat(973)} /r/end.sh --flag`, 'hook end.sh: BLOCKED'],
  ]
  for (const [command, reason] of cases) {
    const start = Date.now()
    await expectDim($, 'ToolUse', refusal(command), `✗ Edit — /repo/g.py · ${reason}`)
    expect(Date.now() - start).toBeLessThan(500)
  }
})

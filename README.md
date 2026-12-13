# Team Lead View

A Claude Code plugin made for the terminal of a team lead — the main session of
an agent team; it does not check which session it is enabled in. Your
conversation with Claude is drawn whole, including what Claude writes between
two tool calls when the engine shows it only as a summary block. Tool calls and
the messages around them fold: each tool call becomes one dim row — or nothing,
with `rows: hidden` — its result is hidden, and scheduled, background-task,
teammate and other-session messages fold the same way. The rest — the spinner,
notices, a slash command's output — is the engine's. `ctrl+o` brings the
engine's own rows back.

## Before and after

Before — the engine's own rows (illustrative, not captured from a terminal;
their exact form depends on the Claude Code version):

```
⏺ Bash(python -m pytest tests/x.py)
  ⎿  Error: Exit code 3
     … the test output, line after line …
⏺ Update(/repo/app/main.py)
  ⎿  PreToolUse:Edit hook error: [bash …/hooks/with-env.sh /repo/hooks/lint-guard.sh check]:
     BLOCKED: line 12 is 131 characters long; the limit for this file is 100.
     Wrap it.
```

After — the same two calls as the plugin draws them, as its tests check them
(the first row shows the description Claude gave the call, not its command):

```
✗ Run the focused tests · Exit code 3
✗ Edit — /repo/app/main.py · hook lint-guard.sh: BLOCKED: line 12 is 131 characters long; the limit for this…
```

Other rows the plugin draws, at other moments, as its tests check them:

```
· Read — /repo/app/main.py
· Slow two lines …
⏹ Pushing
⟳ first line of the row
⚙ ✗ first line of the row
✉ coder: first line of the row
```

## What it does

On the terminal:

- **A tool call** is one dim row: a mark, then the `description` field of the
  call's input when it has one (Bash, Agent, some MCP tools), with no tool name,
  so the command of such a Bash call shows only under `ctrl+o`; else the tool's
  name followed by what it works on (a file path, pattern, URL, command, query,
  …). The description, or what it works on, is cut to 80 characters. The mark is
  `·`, `✗` for a failed call or `⏹` for an interrupted one. A failed call's row
  ends in ` · ` and the first line of its error, cut to 60 characters, when the
  error is text; a running call's row ends in ` …`.
- **A call refused by a hook** names the hook: `✗ … · hook <name>: <reason>`.
  The name is the last word ending in `.sh`, `.py`, `.js`, `.mjs` or `.ts`
  among the whole words of the hook command's first 1000 characters, so
  `python check.py --rules rules.py` reads `rules.py`, and a `.rb`, `.cjs` or
  `.bash` script is not found. With no such word, it is the command's first
  line, cut to 60 characters.
- **A run of calls** the engine groups is a column, one row per call, in order.
- **A tool result** is hidden; a failure's reason is on its call's row.
- **The "run in background" hint** under a running call is hidden.
- **A scheduled trigger, a background-task notice, a teammate's message or a
  message from another Claude session** is one dim line: a mark (`⟳`, `⚙`,
  `✉`), `✗` after it for a task that failed or was killed, the sender's name and
  the first line of the text, cut to 100 characters.
- **A control character** (an escape sequence, a bell, a tab, …) in anything a
  folded row draws is drawn as a space, so the row stays the plugin's: the
  engine refuses a row with an escape or another such character in it (see
  `tests/rows.test.ts`).
- **A summary block** — the engine's ` · summary` of what Claude wrote between
  two tool calls — is drawn with the full text it stands for, in its place. The
  engine draws it: markdown, the reply's `⏺` and the ` · summary` mark as usual.
- **Your own messages** — typed, or sent over the Remote Control bridge — and
  **Claude's replies** are the engine's, whole.
- **The tools in `userTools`** are the engine's, call and result, and so is any
  run of calls that holds one.
- **A message row of an origin the plugin does not recognise** is the engine's,
  whole.

`ctrl+o` brings back the engine's rows for folded calls, runs of calls, results
and messages; summary blocks and the "run in background" hint carry no expanded
state (engine types).

## What it hides from the model

One thing, and only while `dropIdleNotifications` is on (the default): a
teammate's idle notification. A delivery from a teammate whose text opens with
the notification's JSON — bare, or after the engine's "Another Claude session
sent a message:" line and the `<teammate-message>` tag — is consumed: it is not
queued, not shown to you, not written to the transcript and not read by the
model, and the engine logs that the plugin took it (engine types). The event
has no surface field, so this is not limited to the terminal; and a delivery for
one of the session's own agents is consumed like one for the main conversation.

Everything else the model reads passes on unchanged, as the tests check; the
rest of the plugin changes what the terminal draws.

## What it reads

- **Each message the session stores** (`session.append`). Of Claude's messages
  in the main conversation — not a subagent's, and not yours — the plugin keeps
  the text, in memory, so that a summary block can be drawn with it. It keeps
  the 2000 most recent messages that have text: a count, not a size. The kept
  text lasts until it is pushed out, the message is rewritten to blanks, or the
  plugin reloads (a change of its settings reloads it); `/clear` does not reload
  it.
- **What a folded row draws**: a call's input, a failed call's error text, a
  folded message's text and sender, read when the row is drawn and not kept.
- **Each delivery's text**, to find an idle notification, while
  `dropIdleNotifications` is on.

Apart from consuming idle notifications, it does not change a message; it
writes nothing to disk and sends nothing over the network: `claude plugin
validate` lists `$.ui.resolve` as its one call on the engine.

## Install, update, remove

### Install

1. Open Claude Code.
2. In the box where you type to Claude, paste this line and press Enter:
   ```
   /plugin marketplace add ivan-meniailov/team-lead-view
   ```
3. Then paste this line and press Enter:
   ```
   /plugin install team-lead-view@team-lead-view
   ```
4. Close Claude Code and open it again.

To see that it works: ask Claude to read a file — the call shows as one dim row.

To change its settings: `/config`, search for `team-lead-view` — see
[Settings](#settings).

### Update

1. Open a terminal window — not Claude Code.
2. Run these two lines, one after the other:
   ```
   claude plugin marketplace update team-lead-view
   claude plugin update team-lead-view@team-lead-view
   ```
3. Close Claude Code and open it again: an update takes effect after a restart.

### Remove

1. In a terminal window, run:
   ```
   claude plugin uninstall team-lead-view@team-lead-view
   ```
2. If it answers that the plugin is installed in another scope, run the same
   line again with that scope added: `--scope project` or `--scope local`.
3. Close Claude Code and open it again.

## Requirements

- Claude Code with function hooks (a hooks module, `hooks/register.tsx`); the
  hooks API can change between Claude Code releases.
- `plugin.json` declares `engines["claude-code"]` as `>=2.1.346`, the release
  the tests pass on; later releases are not tested.

## Settings

Change them in the `/config` menu (search for `team-lead-view`); the values are
stored in `settings.json` under `pluginConfigs`.
`claude plugin configure team-lead-view@team-lead-view` shows the options and
which are unset. A change reloads the plugin, which then reads the new values;
the texts kept for summary blocks start afresh.

| Setting | `/config` title | Type | Default | What it does |
|---|---|---|---|---|
| `dropIdleNotifications` | Drop teammate idle notifications | boolean | `true` | Consume teammate idle notifications before the model reads them. |
| `userTools` | Tools drawn whole | comma-separated tool names | `AskUserQuestion, ExitPlanMode` | Tools the engine draws as usual, call and result (format below). |
| `rows` | Folded rows | `dim` or `hidden` | `dim` | How a folded row is drawn (below). |

`userTools` is one line of tool names separated by commas, for example
`AskUserQuestion, ExitPlanMode, WebFetch`. Names match exactly; spaces around a
name are trimmed and empty items dropped; an empty value folds every tool. The
two default tools are the ones whose rows carry your own words: your answer to
Claude's question, and the plan you approve.

`rows` covers tool calls, runs of calls, and scheduled, background-task,
teammate and other-session messages:

- `dim` — each call and each message is one dim line (a run of calls, one line
  per call), as in the "After" block above.
- `hidden` — they are not drawn at all, a failed call included. Your messages,
  Claude's text, the `userTools` and the rows the plugin does not recognise stay
  on screen. `ctrl+o` still brings the engine's rows back.

## Tested setup

- **This version** — observed by the author, Claude Code 2.1.346, 2026-12-12,
  inside tmux, screen captured as calls ran:
  - fullscreen layout (alternate screen, `"tui": "fullscreen"`): each folded
    row is one line, and only the row of the call still running changes — its
    ` …`, then its mark and reason; rows drawn above it stay as they were. Also
    the `✗` at the start of a failed call's row at 40 columns, and
    `rows: hidden` at 100 columns;
  - main screen (`CLAUDE_CODE_NO_FLICKER=0`, 70 columns): the same — one line per
    folded row, only the running call's row changes, the `✗` at the start, a
    long row cut in the middle.
- **This version, Apple Terminal** — checked by eye by the author, Claude Code
  2.1.346, 2026-12-12: profile "Clear Light", JetBrains Mono 15, Claude Code
  theme `light`, fullscreen layout (`"tui": "fullscreen"`), a session on Opus.
  Claude's text between two tool calls was on screen whole, with no
  ` · summary` mark (see Known limits); a call was a dim row with its
  description; a failed call's row opened with `✗` and ended in
  ` · Exit code 1`. No flicker was noticed.
- **A dark theme and other terminals**: not checked.

## Glyphs and fonts

The plugin draws these characters: `·` `…` `—` `✗` `⏹` `⟳` `⚙` `✉`. They are
ordinary Unicode characters, and the plugin bundles no font. When the font in
use has no glyph for one, the terminal draws it in a substitute font; `⏹`, `⚙`
and `✉` may render as colour emoji in some fonts. The plugin's rows are dim
(`dimColor`): their contrast depends on the terminal's theme. Under tmux, the
dimming and the width of the marks depend on tmux's own settings
(`default-terminal`, UTF-8).

The font of the tested setup is
[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) — © JetBrains,
SIL Open Font License 1.1. Not included; install it yourself if you want it.
It has `·` `…` `—` `✗`; `⏹` `⟳` `⚙` `✉` come from a substitute font.

## Known limits

- **A real message can be taken for an idle notification**: a teammate's message
  whose first line opens with `{` and names the `idle_notification` type is
  consumed too.
- **A teammate's final text is lost with its idle notification**, if the
  notification carries a summary of it. Have teammates report in a message.
- **A delivery that opens with an idle notification is consumed whole**, along
  with anything after the notification in the same delivery.
- **A notification whose JSON is split across lines is not recognised**, and
  reaches the model.
- **A summary block whose message the plugin has not kept** is the engine's
  summary: a message stored before the plugin loaded, or one dropped because the
  plugin keeps the text of the 2000 messages with text it stored most recently.
- **The summary path is checked by tests, not live.** Observed by the author,
  Claude Code 2.1.346, 2026-12-12: the engine drew no summary block in live
  runs; text between tool calls was drawn whole without the plugin's help. With
  the full text, a summary block keeps its ` · summary` mark, per the engine's
  API. If one message held several text blocks drawn as separate summary
  blocks, each would show the message's whole text; this was not seen.
- **One terminal row per folded row**: a row too wide for the terminal is cut in
  the middle (`…`) instead of wrapping, so it keeps its height as it changes.
  The mark opens the row; part of the description or of the reason can fall into
  the cut.
- **Redraws are the engine's**: Claude Code draws in one of two layouts,
  fullscreen (the alternate screen) or the main screen, which it uses when
  `CLAUDE_CODE_NO_FLICKER=0` and, by default, inside tmux. Flicker was not
  measured; the author's check by eye is in Tested setup.
- **Text the terminal hides from a reply** (such as a `<context>` block the
  engine strips) may show in a summary drawn with its full text: the plugin
  draws the message's text as stored.
- **A run of N calls is N rows**: there is no height limit.
- **A run of calls that holds other rows** — recalled memory, hook timing — is
  drawn as its calls alone, and the summary of the current task a running run
  can show in place of its counts is not drawn.
- **`⏹` rows carry no reason.**
- **Drawing is terminal only**: on desktop, mobile and VS Code the engine draws
  everything. Dropping idle notifications is not tied to a surface (above).
- **A tool name with a comma in it** cannot be listed in `userTools`.

## Running the tests

```
claude plugin test .
claude plugin validate .
```

`validate` notes that the `session.receive` and `session.append` hooks gate
without a `.catch`. That is meant: a hook that fails is skipped, so a delivery
reaches the model and a message is stored as if the plugin were not there.

`tsconfig.json` extends `.claude-plugin/types/tsconfig.json`, the API types
Claude Code writes beside the plugin when it loads it from this folder (for
example `claude --plugin-dir .`); the folder is not in the repository. Load the
plugin once before running `tsc`; `claude plugin test .` does not need it.

## License

MIT — see [LICENSE](LICENSE). Provided as is, without warranty or support.

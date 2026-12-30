# Team Lead View

**Follow what your AI agents are doing without reading every technical detail.**

Team Lead View is a plugin for [Claude Code](https://code.claude.com). It keeps your conversation with Claude on screen in full and folds each technical step into one short line.

![Before: commands, file contents and test output fill the screen. After: the conversation stays, and each step is one line.](docs/before-after.png)

<sub>An illustrative example. The exact form of the rows depends on your version of Claude Code.</sub>

## Why

When Claude works, the terminal fills with commands, file contents and test output. If you manage the work and do not write the code yourself, the answers meant for you get lost in it.

With the plugin:

- **You read the conversation.** Your messages and Claude's replies stay whole.
- **Each step is one line.** You see what was done, not how.
- **A failure stands out.** The line starts with `✗` and gives the reason in short.
- **The details stay one key away.** Press `ctrl+o` to see them again.

## Who it is for

- Product managers, founders and team leads who work with AI agents in the terminal.
- Anyone who runs a team of agents and wants to follow the main conversation.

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

## Settings

Open `/config` in Claude Code and search for `team-lead-view`.

| Setting | What it does | Default |
|---|---|---|
| Folded rows | Show each step as one line (`dim`), or do not show steps at all (`hidden`) | `dim` |
| Tools drawn whole | Tools that are always shown in full, such as Claude's questions to you | `AskUserQuestion, ExitPlanMode` |
| Drop teammate idle notifications | Keep "I am idle" notices from other agents away from Claude | on |

## Good to know

- It works in the terminal only. The desktop, mobile and VS Code versions look as usual.
- It changes what you see, not what Claude does, with one exception: idle notices from other agents do not reach Claude. You can switch this off in the settings. If such a notice carries an agent's final text, that text is lost too, so ask agents to report in a message.
- It writes nothing to disk and sends nothing over the network.
- It needs Claude Code 2.1.346 or later. Later releases are not tested yet.

How every row is drawn, what the plugin reads, the tested setup and all known limits are in [Technical details](docs/details.md).

## License

MIT, see [LICENSE](LICENSE). Provided as is, without warranty or support.

<p align="center">
  <img src="docs/images/icon.png" width="96" alt="Kiln icon">
</p>

<h1 align="center">Kiln</h1>

<p align="center">
  A desktop client for <a href="https://docs.anthropic.com/en/docs/claude-code/overview">Claude Code</a>:
  every project and session in one window, Bots you hand a turn to with <code>@</code>,
  and the files Claude touches right beside the conversation.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg" alt="macOS and Windows">
  <a href="https://github.com/promise96319/Kiln/actions/workflows/ci.yml"><img src="https://github.com/promise96319/Kiln/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

![A conversation in Kiln](docs/images/conversation.png)

> Kiln is an independent project. It is not made, endorsed or supported by Anthropic. It runs the
> Claude Code CLI you already have installed and signed in to.

## Why Kiln

Claude Code is at its best in the terminal, but long-running work across several repositories is
easier to follow with a window that keeps every session in view. Kiln keeps the Claude Code you
already use, with your login, settings, permission rules and hooks, and adds:

- **Sessions by project.** The sidebar groups sessions under their folders. You can pin, rename, fork
  or delete a session, and search all of them by title or content.
  Drag a session to another project and Claude keeps the context, or start one without a project.
- **Bots in the conversation.** You can define reviewers, testers or writers with their own persona,
  model, tools, skills and MCP servers. Type `@review check the error handling` to hand them a turn,
  one after another or in parallel.
- **Files and diffs beside the chat.** A file panel shows a project tree, name and content search,
  and changes against Git `HEAD`. The viewer is Monaco. A turn's edited files open as side-by-side
  diffs.
- **Steering a running turn.** Messages sent mid-turn reach Claude after its current step, and others
  can wait in a queue. Questions and permission requests appear as cards you can answer.
- **Rewind and fork.** You can go back to any prompt and restore the conversation, the files or both,
  or branch off a new session from any point.
- **Plan usage at a glance.** The five-hour and weekly limits show as a ring at the foot of the sidebar. It turns
  amber at 75% and red at 85%, and sending pauses at 95%.

## Requirements

- macOS 13+ (Apple silicon or Intel) or Windows 10+.
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code/setup), installed and signed in from a
  terminal. On macOS, install it to `~/.local/bin` with the official script, because apps opened from
  Finder do not see your shell's `PATH`.
- To build from source: Node.js 22.12 or later and npm.

## Getting started

Kiln does not publish signed installers yet. To use it, build it on your own machine:

```bash
git clone https://github.com/promise96319/Kiln.git
cd Kiln
npm ci
npm run package
```

This creates `release/Kiln-<arch>/Kiln.app` on macOS, or `release/Kiln-x64/Kiln.exe` on Windows.
The macOS build is signed ad hoc, so it runs on the Mac that built it. Drag it into Applications to
keep it.

Then:

1. Click **Open project** and choose a folder you trust. Claude Code's project settings, including
   hooks, apply as they do in the terminal.
2. Type a task and press Enter. Shift + Enter adds a new line.
3. Use the controls under the input to change the model, thinking effort and permission mode.

## Everyday use

| Action                                         | macOS     | Windows    |
| ---------------------------------------------- | --------- | ---------- |
| New session (choose its project above the box) | ⌘N        | Ctrl N     |
| Search sessions                                | ⌘K        | Ctrl K     |
| Show or hide the sidebar                       | ⌘B        | Ctrl B     |
| Open the file panel                            | ⌘P        | Ctrl P     |
| Find in the conversation                       | ⌘F        | Ctrl F     |
| Queue a message while Claude works             | ⌘Enter    | Ctrl Enter |
| Cycle the permission mode                      | Shift Tab | Shift Tab  |

- **Permission modes.** _Auto_ lets Claude Code's classifier approve low-risk actions. _Accept edits_
  approves file changes. _Plan_ explores and proposes before acting. _Manual_ asks every time.
  _Bypass permissions_ asks nothing. It is off until you allow it in Settings, and is only meant for
  disposable environments.
- **Bots** live under _Bot_ in the sidebar. Each Bot has a persona, run settings (model, effort,
  permission mode and built-in tools), skills from `~/.claude/skills` and the project's
  `.claude/skills`, and MCP servers from `~/.claude.json`, `.mcp.json` or pasted JSON.
- **Settings** (the gear at the top left) cover the interface language (English or 简体中文),
  notifications, the bypass mode and the detected Claude Code. Light or dark follows the system.

## Data and privacy

Kiln keeps everything on your computer. Sessions, tool output and Bot definitions are stored in a
SQLite database under the app's data folder (`~/Library/Application Support/Ember/workspace` on
macOS, which keeps the folder name from Kiln's earlier name). Bot-specific MCP configuration is
encrypted with Electron's `safeStorage`. The rest is stored in plain form. Claude Code keeps its own
session history as usual.

Kiln only reads files inside the project you open. What Claude may run is governed by Claude Code's
permission system, and the project folder is not a sandbox.

## Development

```bash
npm ci            # install dependencies (downloads the Electron runtime)
npm run dev       # type-check, build the interface and start Electron
npm test          # unit and integration tests with Node's test runner
npm run test:ui   # drive the built app end to end against a mock API
npm run i18n:check
npm run package   # build the app for the current platform into release/
```

`npm run test:ui` launches Electron with a temporary profile and points new sessions at a local
mock of the Anthropic API, so it never reaches the real service. Screenshots go to `test-results/`.

See [docs/architecture.md](docs/architecture.md) for how the code is organised, and
[CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Roadmap

- Signed and notarised releases for macOS and Windows.
- Git worktrees for sessions and Bots that work in parallel.
- Other coding agents next to Claude Code.

## License

[MIT](LICENSE) © promise96319

The file icons come from [File Icons](https://github.com/file-icons/vscode) under
[their own licenses](src/renderer/icons/LICENSE.md).

Claude and Claude Code are trademarks of Anthropic, PBC. Kiln depends on the
[Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk), which is
distributed under Anthropic's own terms.

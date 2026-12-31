<p align="center">
  <img src="docs/images/icon.png" width="96" alt="Kiln icon">
</p>

<h1 align="center">Kiln</h1>

<p align="center">
  A desktop client for <a href="https://docs.anthropic.com/en/docs/claude-code/overview">Claude Code</a>.<br>
  Every project and session in one window, with files and diffs beside the conversation.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg" alt="macOS and Windows">
  <a href="https://github.com/promise96319/Kiln/actions/workflows/ci.yml"><img src="https://github.com/promise96319/Kiln/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

![Kiln with sessions by project on the left, a conversation in the middle, and a diff and the file tree on the right](docs/images/overview.en.png)

Kiln runs the Claude Code already on your computer, with your login, settings, permission rules and
hooks. There is no API key to enter and nothing to set up twice.

> Kiln is an independent project. It is not made, endorsed or supported by Anthropic.

## Why Kiln

Claude Code in a terminal gets hard to manage once there are several sessions: to see which is working,
which has finished and which is waiting for me, I had to look at them one by one. Checking what it changed
meant going somewhere else for the diff, then coming back to carry on.

I tried Claude's own desktop app too, but parts of it did not suit the way I work, such as how it shows
diffs, and it was hard to adapt.

So I made Kiln: sessions, files and diffs in one window, and when something gets in my way, I change it.
Kiln is itself developed in Kiln. The code is open, so you can make it fit the way you work too.

## What it does

### Keep every session in view

Sessions are grouped by project, and a dot shows which are working, which have finished and which are
waiting for you. When Claude asks a question or needs permission, you answer on a card in the
conversation.

![A session waiting for an answer to a question from Claude](docs/images/question.en.png)

### Review changes where you asked for them

Browse the project tree, search files by name or content, and step through each change against Git
`HEAD`, in one column or side by side. Every turn also lists the files it changed.

![A side-by-side diff with the list of changed files](docs/images/changes.en.png)

### And more

- **Steer a running turn.** Send a message while Claude works, or queue it for afterwards.
- **Rewind and fork.** Go back to any prompt and restore the conversation, the files or both, or
  branch off a new session.
- **Reorganise freely.** Drag a session to another project and Claude keeps the context, or start one
  without a project.
- **Schedule tasks.** Have Kiln start a session by itself every weekday morning, every few hours or once.
- **See your plan usage.** A ring in the sidebar shows what is left of the five-hour and weekly limits.

## Install

You need [Claude Code](https://docs.anthropic.com/en/docs/claude-code/setup), installed and signed in. On
macOS, use the official install script: apps opened from Finder do not see your shell's `PATH`, so
Kiln looks for it in `~/.local/bin`.

### Download for Mac

For Macs with Apple silicon and macOS 13 or later:

1. Download the `.dmg` from the [latest release](https://github.com/promise96319/Kiln/releases/latest), open
   it and drag Kiln into Applications.
2. Open Kiln. macOS says it cannot verify the app, because Kiln is not notarised by Apple yet. Close the
   message.
3. Go to **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**. This is needed
   once per download.

### Build it yourself

On an Intel Mac or on Windows 10 or later, build Kiln on your own computer. You also need:

- Node.js 22.12 or later, with npm

```bash
git clone https://github.com/promise96319/Kiln.git
cd Kiln
npm ci
npm run package
```

| System  | Result                                                                |
| ------- | --------------------------------------------------------------------- |
| macOS   | `release/Kiln-<arch>/Kiln.app`. Drag it into Applications to keep it. |
| Windows | `release/Kiln-x64/Kiln.exe`. Keep it in its folder.                   |

Open Kiln, choose **Open folder**, pick a folder you trust and type a task. The
[user guide](docs/guide.md) covers shortcuts, permission modes and settings.

## Privacy

Kiln has no server of its own and stores its data on your computer. Claude Code talks to Anthropic as
it does in the terminal. Kiln's file panel only opens files inside the project, but the project folder
is not a sandbox: what Claude may do is decided by Claude Code's permissions.
[Where data is kept](docs/guide.md#where-data-is-kept)

## Development

```bash
npm ci
npm run dev       # type-check, build and start
npm test          # unit and integration tests
npm run test:ui   # drive the built app against a mock API
```

[Architecture](docs/architecture.md) explains how the code is organised. Please read
[CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Roadmap

- Signed and notarised installers for macOS and Windows
- A Git worktree for each session that works in parallel
- Other coding agents next to Claude Code

## License

[MIT](LICENSE) © promise96319. The file icons come from
[File Icons](https://github.com/file-icons/vscode) under
[their own licenses](src/renderer/icons/LICENSE.md). Kiln depends on the
[Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk), which is distributed
under Anthropic's own terms. Claude and Claude Code are trademarks of Anthropic, PBC.

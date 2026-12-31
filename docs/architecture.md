# Architecture

Kiln is an Electron app with two halves that talk only through a small IPC bridge. The interface does
not start a web server, and the renderer has no Node.js access.

```
src/
├── main/        Electron main process: windows, IPC, Claude runs, storage, files and Git
├── renderer/    The interface: React, Ant Design and Monaco, bundled by Vite
└── shared/      Code both halves import: interface language, Bot mentions, file names in terminal output, the search behind the `/` menu, the file filters, the light and dark page colours
scripts/         Packaging for macOS and Windows, and the README's screenshots
assets/icon/     The app icon (SVG source and the generated .icns)
tests/           Node test runner suites and the end-to-end UI test
docs/            Documentation and README images
```

## Main process (`src/main`)

| File                | Responsibility                                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.mjs`          | App start-up, the window, the IPC actions the interface calls, notifications and settings.                                                                                              |
| `preload.cjs`       | Exposes the `window.desktop` bridge: `call(action, …args)` plus event subscriptions.                                                                                                    |
| `agent.mjs`         | Runs Claude through the Claude Agent SDK and turns SDK events into conversation items. It also handles permission requests, questions, queued messages, background tasks and Bot turns. |
| `store.mjs`         | Persists sessions, projects, Bots and preferences in SQLite (`node:sqlite`).                                                                                                            |
| `files.mjs`         | Project tree, file reading, name and content search, Git branch and changes. Every path is kept inside the open project.                                                                |
| `pages.mjs`         | The project's HTML pages, live in the file panel: an address per project, cut off from Kiln's window, serving only what pages are made of.                                              |
| `terminals.mjs`     | The shells behind the terminal panel, one per tab, run with node-pty: where each is, what runs there, the files its output names; also reads Hyper's fonts and colours.                 |
| `instructions.mjs`  | The user's instructions, a Markdown file each, and which projects use them; puts together the text a turn adds to Claude Code's prompt.                                                 |
| `schedules.mjs`     | The scheduled tasks: when each is due, what to make up for. `main.mjs` starts a run as a session of its own.                                                                            |
| `undo.mjs`          | File snapshots used by rewind.                                                                                                                                                          |
| `bot-resources.mjs` | Finds skills and MCP servers for Bots and prepares what a Bot turn loads.                                                                                                               |

Every session runs the local Claude Code CLI through the SDK. The SDK picks up the user's login,
settings, permission rules and hooks exactly as the terminal does.

## Renderer (`src/renderer`)

| File                                  | Responsibility                                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `main.tsx`                            | The app shell: sidebar, header, conversation column, the Bot area and Settings.                                             |
| `Composer.tsx`                        | The input with its menus: model, effort, permission mode, slash commands, `@` mentions and attachments.                     |
| `Places.tsx`                          | Where a session belongs: its project or none, and the menu for moving it.                                                   |
| `Cards.tsx`                           | Conversation items: messages, question, permission and plan cards, notices, and the changed-files summary.                  |
| `Markdown.tsx`                        | Markdown in the conversation: links, file names that open, code blocks, tables, and long text that folds.                   |
| `Tools.tsx`                           | Tool calls: the line that says what was done, and the block with what went in and came out.                                 |
| `diagram.ts`                          | Mermaid diagrams as pictures in the palette's colours; loaded with the first one.                                           |
| `Files.tsx`                           | The file panel and the Monaco viewer and diff editor.                                                                       |
| `Instructions.tsx`                    | The instructions: the list and editor in Settings, and the picks of a project in the file panel.                            |
| `Terminal.tsx`                        | The terminal panel under the conversation, drawn with xterm.js: tabs, find, links to files.                                 |
| `FileIcon.tsx`, `icons/`              | A file's icon by its name or extension; the set is third-party (`icons/LICENSE.md`), rebuilt with `scripts/file-icons.mjs`. |
| `Bots.tsx`                            | The Bot list and editor.                                                                                                    |
| `Schedules.tsx`                       | The scheduled tasks: their list, and one with its settings and runs.                                                        |
| `Ask.tsx`                             | The box over the scheduled tasks and the instructions that has Claude set one up, in a session of its own.                  |
| `States.tsx`                          | What the dot beside a session says.                                                                                         |
| `Dialogs.tsx`                         | The Settings page and the rewind dialog.                                                                                    |
| `Usage.tsx`                           | Plan usage: the ring at the foot of the sidebar.                                                                            |
| `themes.ts`, `tokens.ts`, `theme.tsx` | The light and dark palettes, given to Ant Design as its theme and to CSS as `--e-…` variables.                              |
| `layout.css`, `antd.css`              | Layout and the few styles Ant Design tokens cannot express.                                                                 |
| `types.ts`                            | Shared types and the typed `call()` wrapper around the bridge.                                                              |

## Interface language

Interface text is written in Chinese in the source and wrapped in `t()`. `src/shared/i18n.mjs`
looks up the English for the chosen language in `src/shared/locales/`. `npm run i18n:check` makes sure
every `t()` has an English entry with matching placeholders, and that no Chinese text is left outside
`t()`, except where a comment marks it as meant for Claude. Replies from Claude are not translated.

## Tests

- `tests/agent.test.mjs` and `tests/i18n.test.mjs` run with `node --test`. They cover the store,
  files and Git, Bot routing, rewind and SDK resumption against temporary projects and a loopback
  mock API. Cases that need a local Claude Code are skipped when it is missing.
- `tests/frame.mjs` (`npm run test:ui`) launches the app with Playwright and a temporary profile, sets
  `KILN_TEST_GATEWAY` so sessions talk to `tests/gateway.mjs` instead of the real API, and walks the
  main flows. `tests/terminal.mjs`, part of the same command, does so for the terminal, and `tests/schedule.mjs` for
  scheduled tasks; each can run beside the others. The window stays unseen and never takes the focus, so you
  can go on working; `KILN_TEST_UNSEEN= node tests/frame.mjs` shows it. Screenshots land in `test-results/`.

## Packaging

`scripts/package.mjs` copies the Electron runtime, renames it to Kiln, places `src/main`,
`src/shared`, the built `dist/` and the production dependencies in the app, swaps in the icon and
signs the macOS bundle ad hoc. The SDK's own copy of Claude Code is left out, because Kiln runs the one the
user installed. node-pty is native code: only its build for the current system is copied. The new bundle is built next to the old one and swapped in, so a
running copy keeps working until it restarts.

`scripts/dmg.mjs` puts the macOS app in a disk image. `scripts/release.mjs` makes a release: it checks,
packages and tests a fresh clone of `main`, then tags and publishes it. To run the interface tests
against a packaged app, give its executable in `KILN_TEST_APP`; the tests lend it the SDK's Claude Code
through `KILN_TEST_CLI`.

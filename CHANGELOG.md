# Changelog

All notable changes to Kiln are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.6.0] - 2026-12-31

### Added

- **Scheduled** in the sidebar: tasks that Kiln runs by itself every day, on some days of the week, at an interval or
  once. Add them there, or ask in a session: "every weekday at 9, go through yesterday's commits". Each run is a new
  session, listed with its task, and you are told when it ends or needs you. Tasks run while Kiln is open; of the runs
  missed, the latest is made up for. Claude Code's own timers, `/loop` among them, never fired in Kiln and are turned off
  there.
- Instructions: write down once what Claude should know, such as how you use GitLab or which servers there are, and pick
  what each project needs. **Settings → Instructions** has them all; the **Instructions** tab of the file panel's list
  picks those of the open project. Claude gets what is picked with every message.
- Leave the writing to Claude. Over the list of scheduled tasks and that of instructions is a box: say in a few words
  what you want, and a session opens in which Claude sets it up, asking for what is missing. Any session can do it too.
  What Claude writes as an instruction opens in the file panel, so you see all of it.
- Comment on parts of a reply. Select some words and press **Comment**, say what is wrong with them, and go on reading.
  The comments are listed over the message box and go with your next message, each under the words it is about.

### Changed

- A Markdown file in the file panel reads as a document: on white in both the light and the dark look, with headings of
  clearly different sizes, and code and tables set off from the text.
- Its outline is a tree. Each level is a step further in, and the arrow beside a heading folds what is under it.
- Claude opens the changes in the file panel by itself once it has edited your files, and not only when asked.
- The sidebar no longer has **Bot** unless you have made one.
- The menu of a session in the sidebar stays open until you choose something or click elsewhere. It used to close when
  the mouse left it.
- A session forked while it works no longer takes the running turn along. The copy ends with the turn before, so two
  sessions do not go on with the same work in the same folder.

## [0.5.0] - 2026-12-31

### Added

- A bar for each message you sent runs down the left of the conversation. It shows how long the conversation is and
  which part you are looking at. Point at a bar to see the message and its reply, and click to go there.
- Claude can work in your Chrome from Kiln, with the Claude in Chrome extension. **Settings → Claude Code** has the
  switch. Until you use it, Kiln does as Claude Code is set with `/chrome`.
- Claude knows Kiln's own panels. Asked to show you a file, it opens it in the file panel, also one from outside the
  project, instead of looking for another app. It can run commands in the terminal under the conversation, read them,
  answer and stop them, without asking you first.

### Changed

- ⌘W no longer closes the window, which was easily done by mistake. It still closes an open file in the file panel and a
  tab in the terminal; the window has its red button.
- What Claude leaves running in the background no longer keeps the conversation busy. Once Claude has replied you can
  write, switch the model or fork as usual. The tasks are behind a button at the top right, with what each prints, and
  can be stopped one by one. Stopping a reply leaves them running, and a session with tasks is marked in the sidebar.

## [0.4.0] - 2026-12-28

### Added

- A Markdown file in the file panel has an outline: the button over its top right corner opens the headings, a click on
  one goes there, and the one being read is marked. It lies over the text, which keeps its width.
- Projects in the sidebar can be dragged into the order you want, or sent to the top with **Move to top** in their
  right-click menu.
- A session can be forked while it works. The fork has everything up to the last finished step, and the original
  goes on. Earlier replies and prompts can be forked from meanwhile too.

### Changed

- The `/` menu is one list, as in Claude Code in a terminal: each command with what it does on the same line. It no
  longer has parts, settings or a panel beside it; `/model` still opens the models. The skills you use most come first.
- The `@` menu shows each file's whole path, and leaves out files Git ignores unless nothing else fits.
- Sessions are named by what they are about instead of by their first sentence, with the name Claude Code gives them.
  Earlier sessions are renamed too. A name you gave stays.
- On a Mac, closing the window no longer quits Kiln: sessions and terminals go on, and the window comes back as it was
  from the Dock. ⌘Q quits, and asks first while something runs. In the file panel ⌘W closes the open file.

### Fixed

- `<br>` starts a new line, as in the cells of a table, instead of being shown as text.
- A session whose last turn took in a message sent while it ran can be forked.
- A fork of a fork that has no message of its own yet keeps the context.

## [0.3.0] - 2026-12-24

### Added

- Settings has **Appearance**: light, dark, or the same as the system.
- Commands Claude leaves running in the background keep running after its reply, and Claude goes on by itself when
  they end. A line under the conversation says what runs and for how long, opens to the command, and has a
  stop button. Until now they were killed seconds after the reply, without a word.

### Fixed

- A pipeline whose first program has ended, such as `true | sleep 20`, no longer breaks the terminal's tab name
  and the question asked before a tab or the window closes. The tab names what is still running.
- Changing the language no longer flashes a white window, and leaves you in Settings. When light and dark change,
  buttons and menus change together with the rest instead of fading after it.

## [0.2.0] - 2026-12-24

### Added

- Sessions without a project. Each gets a folder of its own, `Documents/Kiln/<date>/<name>`, with its
  first message.
- Drag a session onto another project in the sidebar to move it, or use **Move to project** in its menu.
- Double-click a session in the sidebar to rename it in place. Clicking elsewhere saves the name; Escape
  gives it up.
- HTML files open in the file panel as the live page, with scripts, styles and pictures. It loads again when
  one of its files changes. **Open in browser** is beside it and in the file's menu.
  A page that has to be built first says so instead of staying blank.
- Mermaid diagrams in replies and Markdown files are drawn, in the colours of the theme. Click one to enlarge it;
  its source is a button away.
- The changed files in the file panel can be filtered, and a button hides tests, lock files and generated files.
- The filters in the file panel take patterns such as `*.ts`, `src/**` and `{a,b}`, `!` to leave files out, and
  commas between alternatives. A search inside files can be kept to some of them the same way.
- The right arrow, as well as Tab, takes the suggested next prompt when the message box is empty.
- A disk image for Macs with Apple silicon, on the releases page. The app is some 300 MB smaller, because it no
  longer carries a copy of Claude Code that it did not use.

### Changed

- The `/` menu keeps skills and commands apart, lists the skills you use most first, and says what the highlighted
  one does. Typing searches names, not descriptions, and marks the letters found. It also opens in the middle of
  a message, with skills only.
- The `@` menu puts the file name first and its folder after it, with an icon for the file's type.
- Under a reply that asks yes or no, the buttons are larger and **Yes** is solid.
- Shortcuts in the composer and on permission cards read as the system writes them: ⌘↵ on macOS, Ctrl Enter on Windows.
- The conversation has one look throughout: the same corners, hairline borders, spacing and icon sizes, and one
  arrow for everything that folds. Only cards that wait for you are brighter.
- A tool call opens to one block: a command with its output, an edit as its changed lines, a file with line
  numbers. Failures are red and say their exit code. Long output, code and messages fold.
- Quotes and tables stand on a ground of their own, and a link no longer darkens under the pointer.
- File names in replies open in the file panel, and pictures from the project are shown.
- Notices, interruptions and errors no longer look the same, and errors from the service are put in plain words.
- The changed-files card shows folders and file types, and past seven files lists five.
- Light theme: links, secondary text and code colours are easier to read.
- Code blocks and tables in the conversation stand apart from the text: framed, on a ground of their own, with
  more room around them. A code block names its language and keeps its copy button in view.
- The plan's usage is one ring at the foot of the sidebar: the arc above is what is left of the five-hour
  limit, the one below of the weekly limit. Hover for each limit and when it resets. Settings moved down beside it.
  It turns yellow above 70% used, red above 80% and crimson above 90%.
- Terminals under the conversation: Ctrl + ` shows or hides them. They run your own shell in the project's
  folder, take the fonts and colours of your Hyper if you have it, and keep running while hidden. There are tabs, find, output that
  goes to your message, and file names in the output that open in the file panel.
- Option + \ (Alt + \ on Windows) shows or hides the file panel, in place of ⌘P, which only opened it.
- In the sidebar, the grey dot of a session at work is easier to see, and the dot of one that has finished
  is blue instead of orange.
- On macOS the window has no title bar: the sidebar and the conversation run up to the top edge.
- The button for the file panel is the sidebar's, mirrored, and says whether it shows or hides the panel.
- Files and folders in the file panel carry icons by type, from the File Icons set.
- The actions under a message are quieter: small grey icons that light up one at a time and name themselves,
  clear of the text that follows.
- Moving a session to another folder keeps its context: Claude remembers the conversation. Files changed
  before the move can no longer be restored from it.
- The sidebar lists pinned sessions, projects and, under **Recents**, sessions without a project. Projects
  start folded, show the state of the sessions inside, and past five wait behind **Show more**.
- New session starts without a project; choose one below the composer. The + on a project
  still starts a session in it.
- Pictures up to 20 MB open in the file panel, up from 2 MB. Text files stay at 2 MB.
- Changed files are listed by name with their line counts, and as new, deleted, renamed or in conflict,
  instead of with Git's status letters. A renamed file is one entry.
- Changes open in one column at the first difference, with more room around the text; the choice between
  one column and side by side is remembered. New and deleted files are shown whole.
- The scrollbar of a change marks every place the file differs. Click a mark to go there, or step through them
  with the arrows above, which also show how many there are.
- Files open in tabs that stay. A click in the list only previews a file, in a tab the next click reuses;
  double-click the file or its tab to keep it. Right-click a tab to close the others or all of them.
- The file panel follows changes to files by itself, while Claude works and when you return to the window.

### Removed

- Entries that did nothing: **More** in the sidebar with its library and plugins, and plugins, GitHub issues,
  fast mode and Ultracode in the composer's menus. Skills are found by typing `/`.
- The session settings panel, with its per-session instructions and always-loaded skills. Standing
  instructions go in the project's `CLAUDE.md`; skills still work through slash commands and Bots.

### Fixed

- Web and mail addresses in a reply look like links and open in the browser or mail app. They were plain text.
- Opening a file that is no longer there says **File not found** instead of showing a system error.
- Kiln's own Git queries no longer lock the index, which could make a commit running at the same moment fail.
- The copy button on a code block shows that it copied.
- A conversation opened while Claude works shows its Git branch right away, and the plan's usage no longer
  goes blank while it is checked again.
- Picking a file or a change no longer closes the list beside it in a narrow panel, and the open change is
  marked in the list.
- The file list button in the file panel now also hides the list when no file is open.
- The file panel runs the full height of the window, so the line on its left edge no longer stops short
  under the header.
- macOS no longer asks for access to Desktop, Documents and other folders again after every build: the
  app is now signed with a fixed identity.

## [0.1.0] - 2026-12-22

First public release.

### Added

- Sessions grouped by project, with pinning, renaming, forking, deleting and full-text search.
- Bots defined with a persona, model, effort, permission mode, built-in tools, skills and MCP servers,
  called with `@` one after another or in parallel.
- A file panel with a project tree, name and content search, Git changes and a Monaco viewer and
  diff editor.
- Question and permission cards, steering a running turn, and a message queue.
- Rewind to any prompt, restoring the conversation, the files or both, and forking from any point.
- Per-session instructions and always-loaded skills.
- Plan usage for the five-hour and weekly limits beside the model picker.
- English and Simplified Chinese interface, and light and dark appearance that follows the system.
- macOS and Windows packaging.

[Unreleased]: https://github.com/promise96319/Kiln/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/promise96319/Kiln/releases/tag/v0.6.0
[0.5.0]: https://github.com/promise96319/Kiln/releases/tag/v0.5.0
[0.4.0]: https://github.com/promise96319/Kiln/releases/tag/v0.4.0
[0.3.0]: https://github.com/promise96319/Kiln/releases/tag/v0.3.0
[0.2.0]: https://github.com/promise96319/Kiln/releases/tag/v0.2.0
[0.1.0]: https://github.com/promise96319/Kiln/releases/tag/v0.1.0

# Changelog

All notable changes to Kiln are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Sessions without a project. Each gets a folder of its own, `Documents/Kiln/<date>/<name>`, with its
  first message.
- Drag a session onto another project in the sidebar to move it, or use **Move to project** in its menu.

### Changed

- Moving a session to another folder keeps its context: Claude remembers the conversation. Files changed
  before the move can no longer be restored from it.
- The sidebar lists pinned sessions, projects and, under **Recents**, sessions without a project. Projects
  start folded, show the state of the sessions inside, and past five wait behind **Show more**.
- New session starts without a project; choose one on the strip above the composer. The + on a project
  still starts a session in it.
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

- The session settings panel, with its per-session instructions and always-loaded skills. Standing
  instructions go in the project's `CLAUDE.md`; skills still work through slash commands and Bots.

### Fixed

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

[Unreleased]: https://github.com/promise96319/Kiln/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/promise96319/Kiln/releases/tag/v0.1.0

# User guide

English · [简体中文](guide.zh-CN.md)

## Shortcuts

| Action                             | macOS       | Windows     |
| ---------------------------------- | ----------- | ----------- |
| New session                        | ⌘N          | Ctrl N      |
| Search sessions                    | ⌘K          | Ctrl K      |
| Show or hide the sidebar           | ⌘B          | Ctrl B      |
| Show or hide the file panel        | ⌥\          | Alt \       |
| Find in the conversation           | ⌘F          | Ctrl F      |
| Send                               | Enter       | Enter       |
| New line                           | Shift Enter | Shift Enter |
| Queue a message while Claude works | ⌘Enter      | Ctrl Enter  |
| Change the permission mode         | Shift Tab   | Shift Tab   |
| Stop Claude                        | Esc         | Esc         |

Type `/` for commands and skills, and `@` to reference a file. In the middle of a message, `/` lists skills only.
The skills you use most come first. In the file panel's search box, start with `?` to search inside files.

## Projects and sessions

A new session starts without a project. Choose one below the message box, or use the + beside a project
in the sidebar to start there. A session that stays without a project gets its own folder,
`Documents/Kiln/<date>/<name>`, with its first message.

To move a session, drag it onto a project or choose **Move to project** in its menu. Claude keeps the
context, but files changed before the move can no longer be restored from that session.

The dot beside a session shows its state: pulsing grey while Claude works, amber when it is waiting for
you, blue when it has finished and you have not looked yet, and red if it failed.

## Permission modes

Choose the mode at the bottom right of the message box.

| Mode               | What Claude may do                                                                      |
| ------------------ | --------------------------------------------------------------------------------------- |
| Auto               | Runs actions judged low-risk, blocks the rest and seldom asks. New sessions start here. |
| Manual             | Asks before editing files and running most commands.                                    |
| Accept edits       | Edits files in the project without asking.                                              |
| Plan               | Explores and proposes a plan before editing.                                            |
| Bypass permissions | Never asks. Use it only in an environment you can throw away.                           |

Bypass permissions is hidden until you allow it in Settings.

## Plan usage

The ring at the foot of the sidebar shows what is left of your Claude plan: the upper arc is the
five-hour limit and the lower one the weekly limit. Hover to see the numbers and when each resets. An
arc turns yellow above 70% used, red above 80%, and crimson above 90%, when the dot in the middle turns too.
Above 95%, Kiln stops sending until the limit resets.

## Settings

Settings is at the bottom left. It covers the interface language (English or 简体中文), notifications,
bypass permissions, and the Claude Code that Kiln found. Light and dark follow the system.

## Where data is kept

| What                                   | Where                                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Kiln's sessions, tool output, settings | macOS: `~/Library/Application Support/Ember/workspace`<br>Windows: `%APPDATA%\Ember\workspace` |
| Claude Code's own history              | Where Claude Code keeps it, as in the terminal                                                 |

The folder is called Ember because that was Kiln's earlier name. Its contents are not encrypted, so
anyone who can read your user folder can read them.

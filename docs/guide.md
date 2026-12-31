# User guide

English · [简体中文](guide.zh-CN.md)

## Shortcuts

| Action                             | macOS       | Windows     |
| ---------------------------------- | ----------- | ----------- |
| New session                        | ⌘N          | Ctrl N      |
| Search sessions                    | ⌘K          | Ctrl K      |
| Show or hide the sidebar           | ⌘B          | Ctrl B      |
| Show or hide the file panel        | ⌥\          | Alt \       |
| Show or hide the terminal          | ⌃`          | Ctrl `      |
| Find in the conversation           | ⌘F          | Ctrl F      |
| Send                               | Enter       | Enter       |
| New line                           | Shift Enter | Shift Enter |
| Queue a message while Claude works | ⌘Enter      | Ctrl Enter  |
| Change the permission mode         | Shift Tab   | Shift Tab   |
| Stop Claude                        | Esc         | Esc         |
| Close the open file                | ⌘W          |             |

On a Mac, ⌘W closes the open file when you were last in the file panel, and never the window. The window's red button
puts it away: Kiln goes on without it, sessions and terminals too; click its icon in the Dock to get the window back. ⌘Q quits. On Windows, closing
the window quits Kiln.

Type `/` for commands and skills, and `@` to reference a file. In the middle of a message, `/` lists skills only.
The skills you use most come first. In the file panel's search box, start with `?` to search inside files.

The filters over **Files** and **Changes** take the same signs:

| Type                  | To find                                                   |
| --------------------- | --------------------------------------------------------- |
| `main`                | Files with “main” in the path, or its letters in the name |
| `*.ts`, `src/**`      | Files that fit the pattern; `./src/**` only from the top  |
| `*.{ts,tsx}`, `a?.md` | A choice of endings; `?` is any one letter                |
| `!test`, `!*.md`      | Everything but these                                      |
| `src/** *.ts`         | Files that fit both                                       |
| `*.ts, docs`          | Files that fit either                                     |

While you search inside files, the box below takes the same signs to say in which. In **Changes**, the button beside
the filter hides tests, lock files and generated files. It stays on until you turn it off, and the list says how many are hidden.

A Markdown file in the file panel has an outline: open it with the button over the top right corner, and click a heading to go there. The arrow beside a heading folds what is under it. The document itself is always on white, also when Kiln is dark.

## Moving through a conversation

Down the left of a conversation is a bar for each message you sent; the darker ones are in view. Point at a bar to see
the message and its reply, and click to go there. In a very long conversation, messages next to each other share a bar.

## Commenting on a reply

Select part of a reply from Claude, press **Comment** beside it, write what is wrong and press Enter. The words are then highlighted and numbered; click the number to change or delete the comment.

The comments are listed over the message box, and a click on one takes you back to the words. They go with your next message, each under the words it is about. You can type something to go with them, or nothing at all. Until they are sent they are kept with the session.

## Projects and sessions

A new session starts without a project. Choose one below the message box, or use the + beside a project
in the sidebar to start there. A session that stays without a project gets its own folder,
`Documents/Kiln/<date>/<name>`, with its first message.

A session is first called by the start of your first message, and moments later by the short name Claude Code gives
it. A very short message may not get one. Double-click a session to name it yourself; that name stays.

To move a session, drag it onto a project or choose **Move to project** in its menu. Claude keeps the
context, but files changed before the move can no longer be restored from that session.

Drag a project up or down to put the ones you work in first, or right-click it and choose **Move to top**. The
first five are listed, and the rest wait behind **Show more**.

**Fork** in a session's menu continues it in a copy, even while Claude works: the copy has the turns
before, without the one still running, and the original goes on. Both work in the same folder, so avoid having them change the same
files. **Fork from here** beside a reply or a prompt starts from that point instead.

When Claude leaves a command running in the background, a button with the number of tasks appears at the top right.
Click it to see each task's command and latest output, and to stop one or all. The conversation goes on as usual
meanwhile, and stopping a reply leaves the tasks running. When a task ends, Claude goes on by itself. What needs a fresh
start, such as editing an earlier message or moving the session, would end the tasks, and so would quitting: Kiln asks
first. In the sidebar, a session with tasks has a small pulse sign.

The dot beside a session shows its state: pulsing grey while Claude works, amber when it is waiting for
you, blue when it has finished and you have not looked yet, and red if it failed.

## Scheduled tasks

**Scheduled** in the sidebar lists the tasks that Kiln runs by itself. Say in the box at the top what you want: "every
weekday at 9, go through yesterday's commits and tell me what looks wrong". Pick the project it is for below. A session
opens in which Claude sets the task up, and asks if something is missing, such as the time. You can ask for this in any
session, also to change, pause, run or delete a task. **New scheduled task** has a form instead.

A task runs every day, on weekdays, on the days of the week you pick, at an interval of at least 5 minutes, or once.
Each run is a new session in the task's project, with its own model, effort and permission mode. It knows nothing of
earlier sessions, so its instructions have to say everything it needs. In a mode that asks before it acts, a run stops
and waits for you; **Auto** seldom does.

Kiln has to be open, though its window may be closed on a Mac, and the computer awake. Of the runs missed meanwhile,
only the latest is made up for, once Kiln is open again. A run is left out while the one before it is still going.

The runs are listed below the task's settings and not in the sidebar, where a dot beside **Scheduled** tells you that
one has finished or needs you. Kiln also sends a notification, with the start of the reply, unless it is the app you are in. Write in a run and it
becomes a session like the others. Of the rest, the latest 50 of each task are kept and older ones deleted, except those
you pinned.

## Terminal

<kbd>Ctrl</kbd> <kbd>&#96;</kbd> opens a terminal under the conversation, in the project's folder. Sessions in the same project share
its terminals, and what runs in them goes on while they are hidden or another session is open. A terminal
ends when you type `exit`, close its tab or quit Kiln, which asks first if a command is still running.

A tab is named after the command running in it, or else the folder it is in. A new tab starts in the folder
of the one you are in.

While you are typing in the terminal:

| Action               | macOS      | Windows           |
| -------------------- | ---------- | ----------------- |
| New tab              | ⌘T         | Ctrl Shift T      |
| Close the tab        | ⌘W         | Ctrl Shift W      |
| Previous or next tab | ⇧⌘[ or ⇧⌘] | Ctrl Shift [ or ] |
| Find in the terminal | ⌘F         | Ctrl Shift F      |
| Clear                | ⌘K         | Ctrl Shift K      |

- Select some output and choose **Add to session** to put it in your message.
- Click a project file named in the output, such as `src/main.tsx:42`, to open it in the file panel at that line.

It runs your own shell with your own settings. If you use Hyper, it takes Hyper's fonts, and
Hyper's colours when they suit Kiln's light or dark look; otherwise Kiln's own. On Windows, tabs do not follow the command or folder, and closing one does not ask first.

Claude can use the file panel and the terminal too. When it has written a document or a page it opens it for you, and when it has
edited files it opens the changes. Asked to show you a file, it opens it in the file panel, also one from outside the
project. What you are to watch or keep, such as a development server, it runs in the terminal, where it can read the output, answer
questions and stop the program. It has tabs of its own and uses yours only when you name them.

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

Commands Claude runs in Kiln's terminal are never put to you, whatever the mode: in Plan it cannot run any, and in Auto those judged
risky are still blocked. Permission rules you have set for Bash in Claude Code do not apply to this terminal.

## Plan usage

The ring at the foot of the sidebar shows what is left of your Claude plan: the upper arc is the
five-hour limit and the lower one the weekly limit. Hover to see the numbers and when each resets. An
arc turns yellow above 70% used, red above 80%, and crimson above 90%, when the dot in the middle turns too.
Above 95%, Kiln stops sending until the limit resets.

## Instructions

Instructions are what you would otherwise explain in every new session: how your team uses GitLab, which servers there
are, how a deployment goes. Each is written once and kept in **Settings → Instructions**. Pick the ones a project needs
in the **Instructions** tab, beside **Files** and **Changes** in the file panel. The switch beside an instruction in
Settings gives it to every project.

You need not write them yourself. Say in the box at the top of the list what Claude should know, or ask in any session.
Claude writes it down, asks for what is missing, and has the project of that session use it unless you say otherwise.
The full text then opens in the file panel, so you can check it. Changing and deleting work the same way. A run of a
scheduled task cannot change instructions.

Claude gets the picked instructions with every message, and a change counts from your next one. They are sent to Claude,
so leave out passwords and tokens. Each is a Markdown file in `~/.claude/instructions`, which you can also edit
elsewhere. Kiln is what passes them on: Claude Code in a terminal does not read them. For what should count there too,
use the project's `CLAUDE.md`.

## Settings

Settings is at the bottom left. It covers the interface language (English or 简体中文), light or dark, notifications,
bypass permissions, and the Claude Code that Kiln found. Light or dark follows the system unless you choose one.

**Work in Chrome**, under Claude Code, lets Claude open and use web pages in your own Chrome, signed in as you are. It needs
the [Claude in Chrome](https://code.claude.com/docs/en/chrome) extension. Until you change it here, it is on if you have
Chrome enabled by default in Claude Code (`/chrome` in a terminal). In the Auto and Bypass permissions modes, Claude seldom asks
before it acts on a page; choose Manual for pages where a mistake would matter.

## Where data is kept

| What                                   | Where                                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Kiln's sessions, tool output, settings | macOS: `~/Library/Application Support/Ember/workspace`<br>Windows: `%APPDATA%\Ember\workspace` |
| Claude Code's own history              | Where Claude Code keeps it, as in the terminal                                                 |

The folder is called Ember because that was Kiln's earlier name. Its contents are not encrypted, so
anyone who can read your user folder can read them.

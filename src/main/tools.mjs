// What Claude can do in Kiln itself: show the user a file in the panel beside the conversation, and work
// in the terminals under it. The tools say what they are for; nothing else is told to Claude about Kiln.
// So each says when to use it and when not, what it does not tell, and what every parameter means, with
// what matters most first. After changing the words, see tests/tools-eval.mjs for what they lead to.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { t } from '../shared/i18n.mjs'

export const own = (name) => name.startsWith('mcp__kiln__')
// Those that change nothing. The others do what Bash can, and are not for planning.
export const harmless = ['mcp__kiln__open_file', 'mcp__kiln__terminal_read']
const keys = {
  enter: '\r',
  'ctrl+c': '\x03',
  'ctrl+d': '\x04',
  escape: '\x1b',
  tab: '\t',
  up: '\x1b[A',
  down: '\x1b[B',
  left: '\x1b[D',
  right: '\x1b[C',
}
const words = (...lines) => lines.join(' ')
const say = (text) => ({ content: [{ type: 'text', text }] })
// A failure is told to Claude, which can then go another way.
const tried = (fn) => async (input) => {
  try {
    return say(await fn(input))
  } catch (e) {
    return { ...say(e.message), isError: true }
  }
}
const about = (s) =>
  `Terminal ${s.id}${s.yours ? '' : " (the user's own)"}: ` +
  (s.command === undefined ? 'waiting for a command' : 'running ' + (s.command || 'a command'))
const told = (s, text) =>
  (s ? about(s) : 'The terminal has closed.') + '\n\n' + (text.trim() ? text : '(nothing printed)')

// show({ path, line, changes }): puts it on screen, or throws. shells: see Terminals in terminals.mjs,
// here for the folder of this conversation.
// schedules: { list, save, remove, run }, see schedules.mjs.
export function kilnTools({ show, shells, schedules }) {
  const wait = z.number().min(0).max(120).optional()
  return createSdkMcpServer({
    name: 'kiln',
    version: '1.0.0',
    alwaysLoad: true,
    tools: [
      tool(
        'open_file',
        words(
          'Opens a file for the user in the panel beside this conversation in Kiln, the desktop app they are reading it in.',
          'Use it without being asked, once your work is done and before your closing message, on what the user will want to look over:',
          'a document, page or image you made or rewrote, or, with view "changes", the files you edited, however small the edit.',
          'Use it also when the user asks to see a file, instead of opening another app.',
          'Do not use it to read a file yourself, in the middle of the work, when you only answered a question, or for changes that are already committed.',
          'It shows text, code, Markdown, images and HTML pages, from the project or from elsewhere on this computer, and fails for other formats.',
          'The panel holds one thing at a time, so open what matters most and name the rest in your reply.',
          'You are told only that it is on screen, not what is in it.',
        ),
        {
          path: z
            .string()
            .optional()
            .describe(
              'The file, absolute or relative to the project. Leave it out only with view "changes", for the list of all changed files: best when you edited several',
            ),
          line: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('The line to scroll to, counted from 1, when one place in the file matters'),
          view: z
            .enum(['file', 'changes'])
            .optional()
            .describe(
              '"file", the default, shows the file as it is now: for a new file, or one to be read as a whole. "changes" shows what differs from the last commit: for edits to files that were there before. It needs a project in Git, includes uncommitted edits from before this conversation, and shows a new file as all added',
            ),
        },
        tried(async ({ path, line, view }) => {
          await show({ path, line, changes: view === 'changes' })
          return 'It is on the user’s screen.'
        }),
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        'terminal_run',
        words(
          'Runs a command in a terminal tab under this conversation, where the user sees it and can type too.',
          'Use it for what the user is to watch, use or keep: a development server, a log, a program that asks them questions.',
          'Do not use it for work of your own, such as tests, builds, searches and Git: use Bash, which also gives you the exit code and is not in the user’s way.',
          'It returns the id of the terminal, whether the command is still running, and the last 8,000 characters it printed.',
          'A command that is still running is not stopped: it goes on after your turn, until it ends or is stopped with terminal_type.',
          'If a server may be running already, look with terminal_read before you start another.',
        ),
        {
          command: z.string().min(1).describe('One command line, as typed into the user’s own shell'),
          terminal: z
            .string()
            .optional()
            .describe(
              'The id of an open terminal, which keeps its folder and variables. Left out, a free one of yours is used, or a new one in the project folder. Name one of the user’s own only if they ask for it',
            ),
          wait: wait.describe(
            'Seconds to wait for the command to end before you are told what it printed, 10 if not given. For a server, only as long as it takes to start',
          ),
        },
        tried(async ({ command, terminal, wait = 10 }) => {
          const { shell, text } = await shells.run(command, terminal, wait * 1000)
          return told(shell, text)
        }),
      ),
      tool(
        'terminal_read',
        words(
          'Lists the terminals under this conversation, the user’s own and yours, with what is running in each, and returns the latest output of one of them.',
          'Use it when the user speaks of something in the terminal, such as an error they got there, to see how a command you started there is doing, or to find the id of a terminal.',
          'It knows only the terminals in Kiln: not what you ran with Bash, nor other terminal apps.',
          'It returns at once, with the last 8,000 characters as plain text, so a program that fills the whole screen may be hard to read.',
        ),
        {
          terminal: z
            .string()
            .optional()
            .describe(
              'The id of the terminal to read. Left out, the one you used last, or else the newest',
            ),
        },
        tried(async ({ terminal }) => {
          const { list, shell, text } = await shells.read(terminal)
          if (!list.length) return 'No terminal is open.'
          return [...list.map(about), ...(shell ? ['', `Output of ${shell.id}:`, text] : [])].join('\n')
        }),
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        'terminal_type',
        words(
          'Types into a terminal under this conversation, as if at its keyboard, and returns what was printed since.',
          'Use it to answer a program that is running there, or to stop it with the key "ctrl+c".',
          'Do not use it to start a command: that is terminal_run.',
          'Answer only what you know or were told: leave passwords, and choices that are the user’s, for them to type.',
          'What the user started in a terminal of their own is theirs: type there only if they ask.',
          'Nothing is entered until Enter is pressed, so give the key "enter" with an answer.',
        ),
        {
          terminal: z.string().describe('The id of the terminal, from terminal_run or terminal_read'),
          text: z
            .string()
            .optional()
            .describe('What to type, exactly. Leave it out to press only a key'),
          key: z.enum(Object.keys(keys)).optional().describe('Pressed after the text, or by itself'),
          wait: wait.describe(
            'Seconds to wait for the program to end before you are told what it printed, 2 if not given',
          ),
        },
        tried(async ({ terminal, text = '', key, wait = 2 }) => {
          const { shell, text: printed } = await shells.type(
            terminal,
            text + (key ? keys[key] : ''),
            wait * 1000,
          )
          return told(shell, printed)
        }),
      ),
      tool(
        'schedule',
        words(
          'Sets up and manages tasks that Kiln runs by itself at a set time: every day, on some days of the week, at an interval, or once.',
          'Use it whenever the user wants something done later, regularly, or to be reminded: it is the only timer that works here, as nothing of yours keeps running after your turn.',
          'Do not use it to wait for something within your turn, such as a build: use Bash for that.',
          'Each run is a new conversation in the folder of this one, with its model and permission mode, and it knows nothing of what was said here: write a prompt that says everything it needs, and what to report.',
          'Tasks run only while Kiln is open and the computer awake; of the runs missed, the last is made up for once Kiln is back. Tell the user so when it matters to them.',
          `The user sees all tasks, and what became of each run, under “${t('定时任务')}” in the sidebar, and gets a notification when a run ends or needs them.`,
          'If you are not sure whether a task exists already, list them first, and update it instead of adding another.',
        ),
        {
          action: z
            .enum(['create', 'update', 'delete', 'run', 'list'])
            .describe(
              '"run" starts a task at once, beside its set times. All but create and list need id',
            ),
          id: z.string().optional().describe('The id of the task, from create or list'),
          title: z.string().optional().describe('A few words the user knows it by, in their language'),
          prompt: z.string().optional().describe('What each run is asked to do, in full'),
          time: z
            .string()
            .optional()
            .describe('For a time of day: HH:MM, 24 hours, on the clock of this computer'),
          days: z
            .array(z.number().int().min(0).max(6))
            .optional()
            .describe('With time: the days it runs on, 0 being Sunday. Left out, every day'),
          every: z
            .number()
            .int()
            .optional()
            .describe('For an interval instead: the minutes between runs, at least 5'),
          once: z
            .string()
            .optional()
            .describe(
              'For a single run instead: its local date and time, as 2027-01-05T09:00. Look up the time now with Bash first if the user said something like "in an hour"',
            ),
          on: z.boolean().optional().describe('false pauses the task, true resumes it'),
        },
        tried(async ({ action, id, title, prompt, time, days, every, once, on }) => {
          const line = (task) =>
            [
              `Task ${task.id} "${task.title}"`,
              task.when.every
                ? `every ${task.when.every} minutes`
                : task.when.once
                  ? 'once'
                  : `at ${task.when.time} on days ${task.when.days.join(', ')} (0 is Sunday)`,
              task.on ? 'next run ' + new Date(task.next).toString() : 'not active',
              task.root || 'outside any project',
              ...(task.fault ? ['last run did not start: ' + task.fault.text] : []),
            ].join('; ')
          if (action === 'list') return schedules.list().map(line).join('\n') || 'There are no tasks.'
          if (action !== 'create' && !id) throw Error('Give the id of the task; list shows them.')
          if (action === 'delete') {
            schedules.remove(id)
            return 'Deleted. The conversations of its past runs are kept.'
          }
          if (action === 'run') {
            await schedules.run(id)
            return 'Started, in a conversation of its own. You are not told how it ends.'
          }
          const times = [time, every, once].filter((v) => v !== undefined)
          if (times.length > 1 || (action === 'create' && !times.length))
            throw Error('Give one of time, every and once.')
          if (days && time === undefined) throw Error('Give the time of day with the days.')
          const when =
            every !== undefined ? { every } : once ? { once: Date.parse(once) } : { time, days }
          const given = { title, prompt, on, ...(times.length ? { when } : {}) }
          for (const key of Object.keys(given)) if (given[key] === undefined) delete given[key]
          return line(schedules.save({ ...given, ...(action === 'update' ? { id } : {}) }))
        }),
      ),
    ],
  })
}

// What Claude can do in Kiln itself: show the user a file in the panel beside the conversation, and work
// in the terminals under it. The tools say what they are for; nothing else is told to Claude about Kiln.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'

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
export function kilnTools({ show, shells }) {
  const wait = z.number().min(0).max(120).optional()
  return createSdkMcpServer({
    name: 'kiln',
    version: '1.0.0',
    alwaysLoad: true,
    tools: [
      tool(
        'open_file',
        'Shows a file to the user in the panel beside this conversation, which the user reads in Kiln, a desktop app. It displays text and code, Markdown, images and HTML pages, from the project or from elsewhere on this computer. Use it whenever the user is to look at such a file, instead of opening another app. With view "changes" it shows what differs from the last commit: in that file, or without a path the list of all changed files.',
        {
          path: z.string().optional().describe('Absolute, or relative to the project'),
          line: z.number().int().positive().optional(),
          view: z.enum(['file', 'changes']).optional(),
        },
        tried(async ({ path, line, view }) => {
          await show({ path, line, changes: view === 'changes' })
          return 'It is on the user’s screen.'
        }),
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        'terminal_run',
        'Runs a command in a terminal tab under this conversation, where the user sees it and can type too, and returns what it printed. The command goes on after your turn, so this suits what the user is to watch, use or keep: a development server, a log, a program that asks questions. For work of your own use Bash.',
        {
          command: z.string().min(1),
          terminal: z
            .string()
            .optional()
            .describe('An open terminal to use. Otherwise a free one of yours, or a new one'),
          wait: wait.describe('Seconds to wait for it to end, 10 if not given'),
        },
        tried(async ({ command, terminal, wait = 10 }) => {
          const { shell, text } = await shells.run(command, terminal, wait * 1000)
          return told(shell, text)
        }),
      ),
      tool(
        'terminal_read',
        'Lists the terminals under this conversation and returns the latest output of one of them, the last you used if none is named.',
        { terminal: z.string().optional() },
        tried(async ({ terminal }) => {
          const { list, shell, text } = await shells.read(terminal)
          if (!list.length) return 'No terminal is open.'
          return [...list.map(about), ...(shell ? ['', `Output of ${shell.id}:`, text] : [])].join('\n')
        }),
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        'terminal_type',
        'Types into a terminal, to answer a program running there or to stop it with ctrl+c, and returns what was printed since.',
        {
          terminal: z.string(),
          text: z.string().optional(),
          key: z.enum(Object.keys(keys)).optional().describe('Pressed after the text'),
          wait: wait.describe('Seconds to wait for the program to end, 2 if not given'),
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
    ],
  })
}

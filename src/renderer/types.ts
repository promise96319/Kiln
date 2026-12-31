import type { When } from '../shared/schedule.mjs'

export type Question = {
  header: string
  question: string
  multiSelect?: boolean
  options: { label: string; description: string; preview?: string }[]
}
// A stored picture has an id; one that has not been sent yet carries its base64 data.
export type Picture = { id?: string; name: string; type: string; data?: string }
export type Item = {
  images?: Picture[]
  runs?: BotRun[]
  parallel?: boolean
  author?: Pick<BotProfile, 'name' | 'id' | 'avatar'>
  bot?: Pick<BotProfile, 'name' | 'id' | 'model'>
  checkpoint?: string
  tail?: string
  kind: 'user' | 'assistant' | 'notice' | 'tool' | 'request' | 'thinking'
  text?: string
  // When a prompt was sent. Prompts from before this was recorded have none.
  time?: number
  id?: string
  name?: string
  input?: { questions?: Question[]; plan?: string } & Record<string, unknown>
  reply?: string
  always?: string
  answers?: Record<string, string>
  state?: string
  // On a tool call: when it finished, or was cut off ('stopped'). time is when it started.
  ended?: number
  file?: string
  output?: string
  // Lines a file tool added and removed. Calls from before this was recorded have neither.
  added?: number
  removed?: number
  // On a prompt: the files its turn changed have been put back.
  reverted?: boolean
  // On a request to write or edit a file: the change as numbered rows, and whether the file exists.
  diff?: Row[]
  exists?: boolean
  // On a file tool call: copies of the file before and after it were kept ('created' had no before).
  kept?: 'created' | 'edited'
  // On a tool call: the user refused it.
  refused?: boolean
  // On a message sent while a turn ran: whether Claude has read it yet. It belongs to that turn.
  steer?: 'pending' | 'seen'
  // On a prompt: the task list as its turn left it.
  todos?: Todo[]
  // On a prompt or tool call: it ran before the conversation moved to its present folder.
  away?: boolean
  // On a prompt: its turn was stopped, refused or failed before it ran to its end.
  halted?: boolean
  // On a prompt: when Claude last went on with its turn after waiting for background tasks.
  woke?: number
  // On a notice: worth knowing, worth a look, or something that went wrong.
  tone?: 'info' | 'warn' | 'error'
}
export type Row = { gap?: boolean; sign?: string; a?: number; b?: number; text?: string }
export type Todo = { id: string; text: string; doing?: string; status: string }
export type Command = {
  name: string
  description: string
  argumentHint?: string
  builtin?: boolean
  aliasOf?: string
  terminal?: boolean
  skill?: boolean
}
export type Model = {
  value: string
  displayName: string
  resolvedModel?: string
  supportsEffort?: boolean
  supportedEffortLevels?: string[]
}
// agent: a subagent, which prints nothing.
export type Task = { id: string; text: string; time: number; command?: string; agent?: boolean }
export type Chat = {
  id: string
  // The folder Claude works in. A loose conversation belongs to no project and has a folder of its own.
  root: string
  loose?: boolean
  provider: 'local' | 'custom'
  session?: string
  branch?: { session: string; at: string }
  model: string
  actualModel?: string
  models?: Model[]
  commands?: Command[]
  terminalCommands?: string[]
  effort?: string
  context?: { total_tokens: number; raw_max_tokens?: number; model?: string }
  mode: string
  title: string
  status: string
  updated: number
  pinned?: boolean
  unread?: boolean
  events: Item[]
  undo?: { index: number; text: string; files: { path: string }[] }
  // After a rewind was undone: the prompt it went back to, so that it can be done again.
  redo?: { uuid: string; scope?: string }
  // Set while the account is near or at its usage limit.
  limit?: { status: string; resets?: number; used?: number; type?: string }
  // What Claude left running in the background, which outlasts the turn.
  background?: Task[]
  // What Claude Code guesses the user will ask next, after the last turn.
  suggestion?: string
  queue?: { id: string; text: string; parallel?: boolean; now?: boolean; images?: Picture[] }[]
  // For a run of a scheduled task: the task, when it started, and when it should have if that was missed.
  schedule?: string
  started?: number
  late?: number
  // It is listed with its task only, until the user writes in it.
  aside?: boolean
}
// A scheduled task (schedules.mjs). root is '' outside any project; fault is why its last run did not start.
export type Schedule = {
  id: string
  title: string
  prompt: string
  root: string
  model: string
  effort: string
  mode: string
  when: When
  on: boolean
  created: number
  next?: number
  fault?: { time: number; text: string }
}
export type BotRun = { id: string; name: string; avatar?: string; model: string; state: string }
export type BotProfile = {
  id: string
  name: string
  prompt: string
  model: string
  effort: string
  display?: string
  avatar?: string
  description?: string
  provider?: string
  mode?: string
  tools?: string[] | null
  skills?: string[]
  ownSkills?: { name: string; content: string }[]
  servers?: string[]
}
export type Settings = {
  cli?: string
  url: string
  model: string
  hasKey: boolean
  bypass?: boolean
  quiet?: boolean
  look?: 'system' | 'light' | 'dark'
  chrome?: boolean
}
// Something the user wrote for Claude to know (instructions.mjs). projects: the roots of those that picked
// it, '' being the conversations outside any project.
export type Instruction = { name: string; path: string; text: string; all: boolean; projects: string[] }
// normal: thinking and tools folded. thinking: thinking unfolded. verbose: tools unfolded as well.
export type View = 'normal' | 'thinking' | 'verbose'
export type Entry = {
  path: string
  dir?: boolean
  name?: string
  // For a changed file: how it differs from the last commit, its path before a rename, and the lines.
  kind?: 'modified' | 'added' | 'deleted' | 'renamed' | 'conflict'
  from?: string
  added?: number
  removed?: number
}
// A diff tab shows the working tree against git, or with `turn` one turn's change to the file, from
// the copies kept by its first and last file tool calls.
// turn: a turn's change to the file, from the copies its first and last calls kept, or when not every
// call kept them, pieced together from the arguments of calls.
export type Tab = {
  path: string
  diff: boolean
  line?: number
  turn?: { first: string; last: string; calls?: string[] }
}
// Tells open tabs apart: a file and its changes are two, and so are the changes of two turns.
export const tabId = (tab: Tab) => JSON.stringify([tab.path, tab.diff, tab.turn?.last])
// Where a shell is, the name of that folder, and the command running there.
export type ShellAbout = { cwd?: string; name?: string; command?: string }
// From a shell: what it printed and where that stands in all it has printed, that it has ended, or
// what is new about it.
export type Shell = { at: number; data: string } | { exit: number; early: boolean } | ShellAbout
// Where the page notes, until Kiln quits, that a folder's terminals are showing.
export const terminalKey = (root: string) => 'terminal:' + root
// And which of their tabs was last shown.
export const activeKey = (root: string) => 'terminalTab:' + root
// What Claude puts on screen (tools.mjs): a file or its changes, the list of changes, or a terminal.
export type Shown = { root: string } & ({ file: Tab } | { list: true } | { terminal: string })
declare global {
  interface Window {
    desktop: {
      call: (op: string, ...args: unknown[]) => Promise<any>
      pathFor: (file: File) => string
      subscribe: (cb: (chat: Chat) => void) => () => void
      opened: (cb: (id: string) => void) => () => void
      closeFile: (cb: () => void) => () => void
      shell: (cb: (key: string, event: Shell) => void) => () => void
      shown: (cb: (chat: string, what: Shown) => void) => () => void
      schedules: (cb: (tasks: Schedule[], gone: string[]) => void) => () => void
      instructions: (cb: () => void) => () => void
    }
  }
}
export const call = window.desktop.call
// A shortcut as the system writes it: ⌘N, ⌘↵ and ⇧⌘↵ on macOS; Ctrl N, Ctrl Enter and Ctrl Shift Enter
// elsewhere.
export const shortcut = (key: string) =>
  navigator.platform.startsWith('Mac')
    ? (key.startsWith('Shift ') ? '⇧⌘' : '⌘') + key.replace('Shift ', '').replace('Enter', '↵')
    : 'Ctrl ' + key
export const basename = (file: string) => file.split(/[\\/]/).pop() || file
// claude-opus-5-5 → Opus 5.5, claude-sonnet-4-5-20250929 → Sonnet 4.5, claude-opus-4-6[1m] → Opus 4.6 1M.
// Anything that is not a Claude model ID (a gateway's own name) reads as nothing, so the caller falls back.
export function pretty(id?: string) {
  const m = id
    ?.trim()
    .match(
      /^(?:anthropic\.|us\.anthropic\.)?claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:-v\d+(?::\d+)?)?(\[1m\])?$/i,
    )
  if (!m) return ''
  const family = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()
  return family + ' ' + m[2] + (m[3] ? '.' + m[3] : '') + (m[4] ? ' 1M' : '')
}
export const running = (c: Chat) => ['waiting', 'busy'].includes(c.status)
export function saved<T>(key: string, value: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? value
  } catch {
    return value
  }
}
export const save = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v))
// Whether a modal or an image preview is on screen; window-wide shortcuts stay quiet while one is.
// Closed Ant Design modals can stay in the page, hidden, so only visible ones count.
export const modalOpen = () =>
  [...document.querySelectorAll<HTMLElement>('.ant-modal-wrap, .ant-image-preview')].some(
    (e) => getComputedStyle(e).display !== 'none',
  )
export const report = (e: unknown) =>
  window.dispatchEvent(new CustomEvent('fault', { detail: e instanceof Error ? e.message : String(e) }))

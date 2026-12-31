import type React from 'react'
import { useContext, useState } from 'react'
import {
  Bot,
  ChevronRight,
  Eye,
  FilePlus2,
  FileText,
  Globe,
  Plug,
  Search,
  SquarePen,
  SquareTerminal,
} from 'lucide-react'
import { Typography } from 'antd'
import { basename, type Item, type Row, type View } from './types'
import { Code, Copied, Fold, Mark, Where, local, useColour } from './Markdown'
import { FileIcon } from './FileIcon'
import { t } from './i18n'

// Tool calls: one line that says what was done, and under it what went in and what came out.

// They read as what was done, not which tool did it: a verb, then what it acted on.
type Kind = 'show' | 'read' | 'write' | 'edit' | 'run' | 'search' | 'web' | 'agent' | 'other'
// doing: in progress; done: finished; tried: refused or failed; many: a finished group of them.
const kinds: Record<
  Kind,
  { icon: React.ReactNode; doing: string; done: string; tried: string; many: (count: number) => string }
> = {
  show: {
    icon: <Eye />,
    doing: t('正在打开'),
    done: t('已打开'),
    tried: t('尝试打开'),
    many: (count) => t('已打开 {count} 个文件', { count }),
  },
  read: {
    icon: <FileText />,
    doing: t('正在读取'),
    done: t('已读取'),
    tried: t('尝试读取'),
    many: (count) => t('已读取 {count} 个文件', { count }),
  },
  write: {
    icon: <FilePlus2 />,
    doing: t('正在写入'),
    done: t('已创建'),
    tried: t('尝试创建'),
    many: (count) => t('已创建 {count} 个文件', { count }),
  },
  edit: {
    icon: <SquarePen />,
    doing: t('正在编辑'),
    done: t('已编辑'),
    tried: t('尝试编辑'),
    many: (count) => t('已编辑 {count} 个文件', { count }),
  },
  run: {
    icon: <SquareTerminal />,
    doing: t('正在运行命令'),
    done: t('已运行'),
    tried: t('尝试运行'),
    many: (count) => t('已运行 {count} 个命令', { count }),
  },
  search: {
    icon: <Search />,
    doing: t('正在搜索'),
    done: t('已搜索'),
    tried: t('尝试搜索'),
    many: (count) => t('已搜索 {count} 次', { count }),
  },
  web: {
    icon: <Globe />,
    doing: t('正在查询网页'),
    done: t('已查询网页'),
    tried: t('尝试查询网页'),
    many: (count) => t('已查询网页 {count} 次', { count }),
  },
  agent: {
    icon: <Bot />,
    doing: t('正在执行子任务'),
    done: t('已派出'),
    tried: t('尝试派出'),
    many: (count) => t('已派出 {count} 个子任务', { count }),
  },
  other: {
    icon: <Plug />,
    doing: t('正在调用'),
    done: t('已调用'),
    tried: t('尝试调用'),
    many: (count) => t('已调用 {count} 个工具', { count }),
  },
}
const named: Record<string, Kind> = {
  Read: 'read',
  Write: 'write',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Bash: 'run',
  PowerShell: 'run',
  Grep: 'search',
  Glob: 'search',
  WebFetch: 'web',
  WebSearch: 'web',
  Task: 'agent',
  Agent: 'agent',
  mcp__kiln__open_file: 'show',
  mcp__kiln__terminal_run: 'run',
}
export const commands = ['Bash', 'PowerShell']
export const shellOf = (name?: string) => (name === 'PowerShell' ? 'powershell' : 'shell')
export const writes = (tool: Item) => ['write', 'edit'].includes(named[tool.name || ''])
export const created = (tool: Item) => tool.name === 'Write' && /created/i.test(tool.output || '')
// Writing over a file that was already there is an edit.
const kindOf = (tool: Item): Kind => {
  const kind = named[tool.name || ''] ?? 'other'
  return kind === 'write' && tool.state === 'done' && !created(tool) ? 'edit' : kind
}
// mcp__claude_ai_Google_Drive__search_files is the server Google Drive's "search files". The browser
// tools say the browser's name: mcp__claude-in-chrome__read_page is Chrome's "read page".
export function toolName(name = '') {
  const m = /^mcp__(.+?)__(.+)$/.exec(name)
  if (!m) return name
  if (name === 'mcp__kiln__terminal_read') return t('查看终端')
  if (name === 'mcp__kiln__terminal_type') return t('在终端中输入')
  if (name === 'mcp__kiln__schedule') return t('定时任务##tool')
  if (name === 'mcp__kiln__instruction') return t('指令##tool')
  const words = (s: string) => s.replace(/_+/g, ' ').trim()
  const server = m[1] === 'claude-in-chrome' ? 'Chrome' : words(m[1].replace(/^claude_ai_/, ''))
  return t('{server}：{tool}', { server, tool: words(m[2]) })
}
// The stored arguments are cut off when long, and then there is nothing to read from them.
export function args(tool: Item): Record<string, unknown> {
  try {
    return JSON.parse(tool.text || '{}')
  } catch {
    return {}
  }
}
const first = (value: unknown) =>
  typeof value === 'string' ? value.trim().split('\n')[0].slice(0, 200) : ''
// What a call says of itself: verb, subject, and whether the subject is code. A command's own
// description already says what it does and needs no verb.
function wording(tool: Item): { verb: string; subject: string; code?: boolean } {
  const kind = kindOf(tool)
  const { doing, done, tried } = kinds[kind]
  const input = args(tool)
  // A call that was refused or failed only tried.
  const verb = !tool.state ? doing : tool.refused || tool.state === 'error' ? tried : done
  if (kind === 'run') {
    const said = first(input.description)
    if (said) return { verb: tool.state ? '' : verb, subject: said }
    return { verb, subject: first(input.command), code: true }
  }
  if (kind === 'show') return { verb, subject: basename(first(input.path)) || t('变更') }
  if (kind === 'search') return { verb, subject: first(input.pattern), code: true }
  if (kind === 'web') return { verb, subject: first(input.query) || first(input.url) }
  if (kind === 'agent') return { verb, subject: first(input.description) }
  if (kind === 'other')
    return { verb, subject: [toolName(tool.name), first(input.skill)].filter(Boolean).join(' ') }
  return { verb, subject: tool.file ? basename(tool.file) : '' }
}
export function label(tool: Item) {
  const { verb, subject } = wording(tool)
  return [verb, subject].filter(Boolean).join(' ')
}
function Label({ tool }: { tool: Item }) {
  const { verb, subject, code } = wording(tool)
  return (
    <span className="said">
      {verb} {code ? <code>{subject}</code> : subject}
    </span>
  )
}
// How a call ended, when it did not simply finish.
type End = 'error' | 'refused' | 'stopped'
const endOf = (tool: Item): End | '' =>
  tool.refused
    ? 'refused'
    : tool.state === 'error'
      ? 'error'
      : tool.state && tool.state !== 'done'
        ? 'stopped'
        : ''
const ends: Record<End, { word: string; many: (count: number) => string }> = {
  error: { word: t('失败'), many: (count) => t('{count} 个失败', { count }) },
  refused: { word: t('已拒绝'), many: (count) => t('{count} 个已拒绝', { count }) },
  stopped: { word: t('已停止'), many: (count) => t('{count} 个已停止', { count }) },
}
// Failures are red wherever they are named, so that one is not missed in a folded line.
function Ends({ items }: { items: Item[] }) {
  return (['error', 'refused', 'stopped'] as End[]).map((end) => {
    const count = items.filter((x) => endOf(x) === end).length
    return (
      !!count && (
        <span key={end} className={'end ' + end}>
          {items.length === 1 ? ends[end].word : ends[end].many(count)}
        </span>
      )
    )
  })
}
function outline(items: Item[]) {
  const groups = new Map<Kind, Item[]>()
  for (const tool of items) groups.set(kindOf(tool), [...(groups.get(kindOf(tool)) ?? []), tool])
  return [...groups]
    .map(([kind, list]) => {
      const { done, many } = kinds[kind]
      const file = list.length === 1 && ['read', 'write', 'edit'].includes(kind) && list[0].file
      return file ? done + ' ' + basename(file) : many(list.length)
    })
    .join(t('，'))
}
export const total = (list: { added?: number; removed?: number; state?: string }[]) => ({
  added: list.reduce((sum, x) => sum + ((x.state ?? 'done') === 'done' ? (x.added ?? 0) : 0), 0),
  removed: list.reduce((sum, x) => sum + ((x.state ?? 'done') === 'done' ? (x.removed ?? 0) : 0), 0),
})
export function Lines({ added, removed }: { added?: number; removed?: number }) {
  if (!added && !removed) return null
  return (
    <span className="lines">
      {!!added && <span className="plus">+{added}</span>}
      {!!removed && <span className="minus">−{removed}</span>}
    </span>
  )
}

// Changed lines, numbered where the numbers are known and coloured as the file's language.
export function Diff({ rows, file = '' }: { rows: Row[]; file?: string }) {
  const text = rows.map((row) => row.text ?? '').join('\n')
  const html = useColour(text, /\.(\w+)$/.exec(file)?.[1])
  const coloured = html ? html.split('<br/>') : []
  const ready = coloured.length >= rows.length
  // Only one side has numbers in a new file and in one that was read.
  const sides = (['a', 'b'] as const).filter((side) => rows.some((row) => row[side] !== undefined))
  const signs = rows.some((row) => row.sign?.trim())
  return (
    <div className="diff">
      <div className="sheet">
        {rows.map((row, i) => (
          <div
            key={i}
            className={row.gap ? 'gap' : row.sign === '+' ? 'added' : row.sign === '-' ? 'removed' : ''}
          >
            {sides.map((side) => (
              <span key={side} className="no">
                {row.gap ? '' : row[side]}
              </span>
            ))}
            {signs && <span className="sign">{row.sign === '-' ? '−' : row.sign}</span>}
            {row.gap ? (
              <code>⋯</code>
            ) : ready ? (
              <code dangerouslySetInnerHTML={{ __html: coloured[i] }} />
            ) : (
              <code>{row.text}</code>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
// An edit's own arguments as changed lines; where in the file they are is not known from them.
function editRows(input: Record<string, unknown>): Row[] {
  const split = (v: unknown) => String(v ?? '').split(/\r?\n/)
  const list = Array.isArray(input.edits) ? input.edits : [input]
  return list.flatMap((edit, n) => {
    let before = split(edit?.old_string)
    let after = split(edit?.new_string)
    let head = 0
    while (head < Math.min(before.length, after.length) && before[head] === after[head]) head++
    let tail = 0
    while (
      tail < Math.min(before.length, after.length) - head &&
      before.at(-1 - tail) === after.at(-1 - tail)
    )
      tail++
    const same = (lines: string[]) => lines.map((text): Row => ({ sign: ' ', text }))
    const top = same(before.slice(Math.max(0, head - 3), head))
    const end = same(before.slice(before.length - tail, before.length - tail + 3))
    before = before.slice(head, before.length - tail)
    after = after.slice(head, after.length - tail)
    return [
      ...(n ? [{ gap: true }] : []),
      ...top,
      ...before.map((text): Row => ({ sign: '-', text })),
      ...after.map((text): Row => ({ sign: '+', text })),
      ...end,
    ]
  })
}
// What a tool gave back, as text. Some give a list of blocks, stored as JSON and cut off when long.
function outputOf(tool: Item) {
  const raw = (tool.output ?? '').replace(/\u001b\[[0-9;]*m/g, '')
  let text = raw
  if (/^\[\{"type":"/.test(raw))
    try {
      text = (JSON.parse(raw) as { text?: string }[]).map((b) => b.text ?? '').join('\n')
    } catch {
      const start = '[{"type":"text","text":"'
      const cut = raw.slice(start.length).replace(/\\(u[0-9a-f]{0,3})?$/i, '')
      try {
        text = raw.startsWith(start) ? JSON.parse('"' + cut + '"') : ''
      } catch {}
    }
  // Notes that Claude Code adds for Claude: reminders, how to reach a subagent again, "no output".
  text = text.replace(/\n*<system-reminder>[\s\S]*?(<\/system-reminder>|$)/g, '').trimEnd()
  if (kindOf(tool) === 'agent') {
    if (/^Async agent launched/.test(text)) return ''
    // A report comes framed: notes above it, every line of it indented, its id below.
    const report = text.replace(/^[\s\S]*?\[Subagent hand-back\].*\n/, '')
    return (report === text ? text : report.replace(/^ {2}/gm, ''))
      .replace(/\nagentId: \w+ \(use SendMessage[\s\S]*$/, '')
      .trimEnd()
  }
  return /^\(Bash completed with no output\)$/.test(text) ? '' : text
}
// About how many lines a text takes once it wraps; Chinese is twice as wide.
const height = (text: string) =>
  text
    .split('\n')
    .reduce(
      (sum, line) => sum + Math.max(1, Math.ceil(line.replace(/[^\x00-\xff]/g, '--').length / 90)),
      0,
    )
const tidy = (text: string) => {
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' ? JSON.stringify(value, null, 2) : ''
  } catch {
    return ''
  }
}
// Plain output: quieter than what was asked for, red when it says why the call failed.
function Output({ text, bad }: { text: string; bad?: boolean }) {
  const code = bad ? /^Exit code (\d+)\n?/.exec(text) : null
  const rest = code ? text.slice(code[0].length) : text
  const json = tidy(rest)
  const html = useColour(json, json ? 'json' : '')
  const shown = json || rest
  if (!shown && !code) return null
  return (
    <div className={'out ' + (bad ? 'bad' : '')}>
      {code && <div className="exit">{t('退出码 {code}', { code: code[1] })}</div>}
      {shown && (
        <Fold lines={shown.split('\n').length} height={height(shown)} keep={12}>
          {html ? <pre dangerouslySetInnerHTML={{ __html: html }} /> : <pre>{shown}</pre>}
        </Fold>
      )}
    </div>
  )
}
function Input({ text, language }: { text: string; language?: string }) {
  const html = useColour(text, language)
  return (
    <div className="in">
      <Fold lines={text.split('\n').length} height={height(text)} keep={12}>
        {html ? <pre dangerouslySetInnerHTML={{ __html: html }} /> : <pre>{text}</pre>}
      </Fold>
      <Copied title={t('复制##tool')} text={() => text} />
    </div>
  )
}
// Words rather than code: what a subagent was asked, and what it reported.
function Prose({ className, text }: { className: string; text: string }) {
  return (
    <div className={className + ' prose'}>
      <Fold lines={text.split('\n').length} height={height(text)} keep={10}>
        <Mark text={text} />
      </Fold>
    </div>
  )
}
// One call unfolded: a single block with what went in above and what came out below.
function Detail({ tool }: { tool: Item }) {
  const { root, open } = useContext(Where)
  const kind = kindOf(tool)
  const input = args(tool)
  const bad = tool.state === 'error' && !tool.refused
  const output = outputOf(tool)
  if (tool.file && ['read', 'write', 'edit'].includes(kind)) {
    const path = local(tool.file, root)
    let rows: Row[] = []
    if (kind === 'read' && !bad)
      // Read numbers its lines: "12\ttext".
      rows = output
        .split('\n')
        .map((line) => /^\s*(\d+)[\t→](.*)$/.exec(line))
        .flatMap((m) => (m ? [{ b: Number(m[1]), text: m[2] }] : []))
    else if (typeof input.content === 'string')
      rows = input.content
        .replace(/\r?\n$/, '')
        .split(/\r?\n/)
        .map((text, i) => ({ b: i + 1, text }))
    else if (input.old_string !== undefined || input.edits) rows = editRows(input)
    return (
      <div className="toolblock">
        <div className="where">
          <FileIcon path={tool.file} />
          {path && open ? (
            <Typography.Link onClick={() => open(path)} title={tool.file}>
              {path}
            </Typography.Link>
          ) : (
            <span title={tool.file}>{path ?? tool.file}</span>
          )}
        </div>
        {!!rows.length && (
          <Fold lines={rows.length} keep={14}>
            <Diff rows={rows} file={tool.file} />
          </Fold>
        )}
        {(bad || (kind === 'read' && !rows.length)) && <Output text={output} bad={bad} />}
      </div>
    )
  }
  const { command, description, prompt } = input
  // The line above says most of a short call; here is what it leaves out.
  const asked =
    kind === 'run' && typeof command === 'string' ? (
      <Input text={command} language={shellOf(tool.name)} />
    ) : kind === 'agent' && typeof prompt === 'string' ? (
      <Prose className="in" text={prompt} />
    ) : kind === 'search' && typeof input.pattern === 'string' ? (
      <Input
        text={[input.pattern, input.path, input.glob].filter((v) => typeof v === 'string').join('  ')}
      />
    ) : kind === 'web' && (first(input.query) || first(input.url)) ? (
      <Input text={[input.query, input.url, prompt].filter((v) => typeof v === 'string').join('\n')} />
    ) : Object.keys(input).length || description ? (
      <Input text={JSON.stringify(input, null, 2)} language="json" />
    ) : tool.text && tool.text.trim() !== '{}' ? (
      <Input text={tool.text} />
    ) : null
  if (!asked && !output) return null
  return (
    <div className="toolblock" title={tool.name?.startsWith('mcp__') ? tool.name : undefined}>
      {asked}
      {kind === 'agent' && output && !bad ? (
        <Prose className="out" text={output} />
      ) : (
        output && <Output text={output} bad={bad} />
      )}
    </div>
  )
}
// A line that folds what is under it, its arrow right after the text, as in Claude desktop.
export function Line({
  className = '',
  start = false,
  children,
  label,
}: {
  className?: string
  start?: boolean
  children: React.ReactNode
  label: React.ReactNode
}) {
  const [open, show] = useState(start)
  return (
    <div className={className}>
      <button type="button" className="line" aria-expanded={open} onClick={() => show(!open)}>
        {label}
        <ChevronRight className={'turn ' + (open ? 'open' : '')} />
      </button>
      {open && children}
    </div>
  )
}
export function ToolGroup({ items, view }: { items: Item[]; view: View }) {
  const all = view === 'verbose'
  const finished = items.filter((x) => x.state)
  // A single call opens at once to what it did.
  if (items.length === 1)
    return (
      <Line
        className="tools"
        start={all}
        label={
          <>
            <Label tool={items[0]} />
            <Ends items={items} />
            <Lines {...total(items)} />
          </>
        }
      >
        <Detail tool={items[0]} />
      </Line>
    )
  return (
    <Line
      className="tools"
      start={all}
      label={
        <>
          <span className="said">{finished.length === 1 ? label(finished[0]) : outline(finished)}</span>
          <Ends items={finished} />
          <Lines {...total(items)} />
        </>
      }
    >
      <div className="calls">
        {items.map((tool) => (
          <Line
            key={tool.id}
            className="call"
            start={all}
            label={
              <>
                {kinds[kindOf(tool)].icon}
                <Label tool={tool} />
                <Ends items={[tool]} />
                <Lines {...total([tool])} />
              </>
            }
          >
            <Detail tool={tool} />
          </Line>
        ))}
      </div>
    </Line>
  )
}

import { useState, useRef, useEffect, type RefObject, type KeyboardEvent } from 'react'
import { Button, Dropdown, Flex, Input, Segmented, Switch, Tag, Typography, type MenuProps } from 'antd'
import {
  Plus,
  ArrowUp,
  Folder,
  ChevronDown,
  Check,
  X,
  ShieldCheck,
  SquareSlash,
  Paperclip,
  CircleDot,
  Square,
  Pencil,
  Bot as BotIcon,
  FileText,
  Puzzle,
  RotateCcw,
  TriangleAlert,
  GitBranch,
  type LucideIcon,
} from 'lucide-react'
import { routeBot, fileReference } from '../shared/bots.mjs'
import { intake, limits, Pictures } from './Attach'
import { Usage, usePlanUsage, resetsAt, windowName } from './Usage'
import { t } from './i18n'
import {
  basename,
  call,
  report,
  running,
  type Chat,
  type BotProfile,
  type Entry,
  type Item,
  type Settings,
  type Model,
  type Command,
  type Picture,
} from './types'
import { place, placeItems, placeName, placeOf } from './Places'

// Layout and interaction follow Claude desktop's composer; the parts are Ant Design's. The menus are
// driven from the text box (typing / or @, arrow and digit keys), so the box keeps the focus and
// this component decides which row is highlighted and which submenu is open. Models and commands
// come from the SDK; sending and the queue go through the desktop process.
export const modes: [value: string, name: string, help: string][] = [
  ['auto', t('自动'), t('运行判断为较低风险的操作，阻止其余操作，很少请求确认')],
  ['default', t('手动'), t('编辑文件和执行大多数命令前会先征求您的同意')],
  ['acceptEdits', t('接受编辑'), t('无需询问即可编辑和删除项目文件')],
  ['plan', t('计划'), t('先探索并提出计划，再进行编辑')],
  ['bypassPermissions', t('跳过权限'), t('不再询问任何操作，只在可丢弃的环境里使用')],
]
export const efforts: Record<string, string> = {
  low: t('低'),
  medium: t('中等'),
  high: t('高'),
  xhigh: t('超高'),
  max: t('最高'),
}
const aliases: Model[] = ['Sonnet', 'Opus', 'Haiku'].map((displayName) => ({
  displayName,
  value: displayName.toLowerCase(),
}))
const titles = {
  refs: t('提及 Bot 或引用文件'),
  model: t('模型'),
  mode: t('权限模式'),
  effort: t('思考强度'),
  more: t('更多模型'),
  commands: t('所有命令'),
  slash: t('斜杠命令'),
  plus: t('添加'),
  rewind: t('回退到提问之前'),
}
type Screen = keyof typeof titles
type Row = {
  label: string
  Icon?: LucideIcon
  value?: string | number
  badge?: string
  // A badge that warns, such as the extra usage of the highest effort.
  warn?: boolean
  detail?: string
  // A line above the row that starts a new part of the menu, with an optional small caption.
  cut?: boolean
  caption?: string
  // A switch on the right instead of a value, for an option that is on or off.
  toggle?: boolean
  // A pill on the right that points to a paid extra.
  offer?: string
  desc?: string
  checked?: boolean
  child?: Screen
  disabled?: boolean
  action?: (tab?: boolean) => void
}
// The folder menu names the system file manager.
const mac = navigator.platform.startsWith('Mac')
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
const mention = /(?:^|[\s，。；：？！、])@([^\s@]*)$/u
type Props = {
  chat: Chat
  projects: string[]
  // Moves the conversation to a project, out of any for '', or to a folder still to be picked.
  relocate: (root?: string) => void
  bots: BotProfile[]
  settings: Settings
  draft: string
  setDraft: (s: string) => void
  input: RefObject<HTMLTextAreaElement | null>
  patch: (v: object) => void
  add: () => void
  page: (name: string) => void
  prefs: () => void
  files: (diff?: boolean) => void
  rewind: (turn: Item) => void
}
export function Composer({
  chat,
  projects,
  relocate,
  bots,
  settings,
  draft,
  setDraft,
  input,
  patch,
  add,
  page,
  prefs,
  files,
  rewind,
}: Props) {
  const busy = running(chat),
    local = chat.provider === 'local'
  const [menu, show] = useState<Screen | ''>(''),
    [child, expand] = useState<Screen | ''>(''),
    [index, point] = useState(0)
  const [hint, note] = useState('')
  // A conversation outside any project gets its folder with its first message.
  const unplaced = !!chat.loose && !chat.events.length
  const root = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null)
  const text = draft.match(/^\/(\S*)$/)?.[1]?.toLowerCase()
  const query = menu === 'slash' ? text || '' : ''
  const level = child || menu
  const [cursor, at] = useState(0)
  const history = useRef<number | null>(null)
  const token = draft.slice(0, cursor).match(mention)?.[1]
  const [fold, collapse] = useState(false)
  const [sending, lock] = useState(false)
  const [entries, suggest] = useState<Entry[]>([])
  const [catalog, setCatalog] = useState<{
    models: Model[]
    commands: Command[]
  }>()
  // Commands include the project's own skills, so another folder has others.
  useEffect(() => setCatalog(undefined), [chat.root])
  const [remoteModels, setRemoteModels] = useState<Model[]>()
  const [loading, load] = useState(false)
  const job = routeBot(draft, bots)
  const [pictures, setPictures] = useState<Picture[]>([])
  const selected: BotProfile[] = job.selected
  const [concurrent, parallelize] = useState(false)
  useEffect(() => {
    if (!job.multiple) parallelize(false)
  }, [job.multiple])
  const commands: Command[] = (busy ? chat.commands : catalog?.commands) ?? chat.commands ?? []
  const models: Model[] = local ? (chat.models ?? catalog?.models ?? aliases) : (remoteModels ?? [])
  const current = models.find(
    (m) => m.value === (chat.model || 'default') || (!!chat.model && m.resolvedModel === chat.model),
  )
  // As Claude desktop names it, family and version (Opus 5.5): the model that answered last, else the
  // chosen or default model's ID, else the name the SDK gives it.
  const modelName =
    pretty(chat.actualModel) ||
    (chat.model
      ? pretty(current?.resolvedModel) || pretty(chat.model) || current?.displayName || chat.model
      : local
        ? pretty(current?.resolvedModel) || current?.resolvedModel || t('默认模型')
        : pretty(settings.model) || settings.model || t('默认模型'))
  const supported =
    current?.supportsEffort === false ? [] : (current?.supportedEffortLevels ?? Object.keys(efforts))
  // High is the default effort: a conversation with none set (new, or just switched model) takes High
  // when the model is known to offer it. Models without effort, or not known, are left as they are.
  useEffect(() => {
    if (
      !chat.effort &&
      !busy &&
      current?.supportsEffort !== false &&
      current?.supportedEffortLevels?.includes('high')
    )
      patch({ effort: 'high' })
  }, [chat.id, chat.effort, chat.model, current?.value, busy])
  const mode = chat.mode
  const offered = modes.filter(([value]) => value !== 'bypassPermissions' || settings.bypass)
  const modeName = modes.find(([value]) => value === mode)?.[1] ?? mode
  // The permission card that Esc and Ctrl+Enter answer. Questions and plans need a real choice.
  const request = [...chat.events]
    .reverse()
    .find(
      (e) => e.kind === 'request' && !e.reply && !['AskUserQuestion', 'ExitPlanMode'].includes(e.name!),
    )
  const prompts = chat.events.filter((e) => e.kind === 'user' && !e.steer)
  const escaped = useRef(0)
  const usage = usePlanUsage(chat)
  // Over 95% of the 5-hour or weekly limit the composer takes no more messages until it resets.
  const blocked = usage.blocked
  const [gitBranch, setBranch] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    if (!busy)
      call('branch', chat.id)
        .then((b: string | null) => live && setBranch(b))
        .catch(() => live && setBranch(null))
    return () => {
      live = false
    }
  }, [chat.id, chat.root, busy])

  function open(name: Screen | '' = '') {
    show(name)
    expand('')
    point(0)
    input.current?.focus()
  }
  function close() {
    open('')
  }
  function sub(name: Screen) {
    expand(name)
    point(0)
  }
  function toggle(name: Screen) {
    open(menu === name ? '' : name)
  }
  function edit(value: string, pos = value.length) {
    history.current = null
    at(pos)
    setDraft(value)
    open(/^\/\S*$/.test(value) ? 'slash' : mention.test(value.slice(0, pos)) ? 'refs' : '')
  }
  function slash() {
    if (!draft) edit('/')
    else open('slash')
  }
  function chooseModel(value: string) {
    if (busy) return note(t('执行结束后才能切换模型'))
    patch({ model: value === 'default' ? '' : value })
    close()
  }
  function chooseEffort(value: string) {
    if (busy) return note(t('执行结束后才能调整思考强度'))
    if (value && !supported.includes(value)) return note(t('该模型不支持所选强度'))
    patch({ effort: value })
    close()
  }
  function chooseMode(value: string) {
    if (busy) return note(t('执行结束后才能切换权限模式'))
    patch({ mode: value })
    close()
  }
  // Commands that act on this window. Everything else, skills included, goes to the SDK.
  function runLocal(raw: string, arg: string) {
    const entry = commands.find((c) => c.name === raw)
    const name = entry?.aliasOf || raw
    if (entry?.terminal || chat.terminalCommands?.includes(name)) {
      note(t('该命令需要在终端使用'))
      return true
    }
    if (entry && !entry.builtin) return false
    switch (name) {
      case 'rewind':
        if (busy) note(t('请先停止当前任务或等待执行结束'))
        else open('rewind')
        break
      case 'model':
        if (arg) chooseModel(arg)
        else open('model')
        break
      case 'effort':
        if (arg) chooseEffort(arg)
        else open('effort')
        break
      case 'plan':
      case 'default':
        chooseMode(name)
        if (arg) setDraft(arg)
        break
      case 'clear':
      case 'new':
        close()
        add()
        break
      case 'diff':
      case 'files':
        close()
        files(name === 'diff')
        break
      case 'config':
        close()
        prefs()
        break
      case 'rename':
        close()
        if (arg) patch({ title: arg })
        else setDraft('/rename ')
        break
      case 'copy': {
        close()
        const last = [...chat.events].reverse().find((e) => e.kind === 'assistant' && e.text)
        if (last?.text)
          navigator.clipboard
            .writeText(last.text)
            .then(() => note(t('已复制最近的回复')))
            .catch(report)
        else note(t('还没有可复制的回复'))
        break
      }
      default:
        return false
    }
    return true
  }
  function execute(entry: Command, complete = false) {
    const rest = text === undefined ? draft : ''
    if (!complete) {
      setDraft(rest)
      if (runLocal(entry.name, '')) return
    }
    setDraft('/' + entry.name + ' ' + rest)
    close()
  }
  // While a turn runs, a message joins it; `later` puts it in the queue for after the turn.
  async function send(later = false) {
    history.current = null
    const value = draft.trim()
    if ((!value && !pictures.length) || sending || blocked) return
    if (!job.task && (job.explicit || !pictures.length)) return note(t('请在 Bot 名称后输入任务'))
    const cmd = value.match(/^\/(\S+)(?:\s+([\s\S]*))?$/)
    if (cmd) {
      setDraft('')
      if (runLocal(cmd[1], cmd[2] ?? '')) return
      setDraft(draft)
    }
    if (!local && !settings.hasKey) return prefs()
    lock(true)
    close()
    try {
      await call('send', chat.id, value, job.multiple && concurrent, pictures, later)
      setDraft('')
      setPictures([])
    } catch (e) {
      report(e)
    } finally {
      lock(false)
      requestAnimationFrame(() => input.current?.focus())
    }
  }
  async function queued(item: string, op: string) {
    try {
      const back = await call('queued', chat.id, item, op)
      if (!back) return
      setDraft(draft.trim() ? draft + '\n' + back.text : back.text)
      setPictures((list) => [...list, ...(back.images ?? [])])
      input.current?.focus()
    } catch (e) {
      report(e)
    }
  }
  // Pictures, pasted, dropped or picked, are attached and go to the model as images. Other files
  // and folders go into the draft as references, as the preview does: @paths inside the project,
  // absolute paths outside it.
  function reference(location: string) {
    const lower = location.toLowerCase(),
      root = chat.root.toLowerCase()
    if (lower.startsWith(root + '\\') || lower.startsWith(root + '/'))
      return fileReference(location.slice(chat.root.length + 1).replaceAll('\\', '/'), bots)
    return /\s/.test(location) ? '"' + location + '"' : location
  }
  async function attach(list: File[], dir = false) {
    if (!list.length) return
    const problems: string[] = []
    let paths: string[] = []
    if (dir) {
      // A picked folder arrives as its files; the folder is the first one's path minus its tail.
      const first = list[0]
      const location = window.desktop.pathFor(first)
      const tail = first.webkitRelativePath.split('/').slice(1).join('\\')
      if (location) paths = [reference(location.slice(0, location.length - tail.length - 1))]
      else problems.push(t('没有文件路径的内容无法引用'))
    } else {
      try {
        const found = await intake(list, chat.root, bots)
        const room = limits.count - pictures.length
        if (found.pictures.length > room)
          found.problems.push(t('一次最多发送 {count} 张图片', { count: limits.count }))
        setPictures((now) => [...now, ...found.pictures.slice(0, Math.max(0, room))])
        paths = found.paths
        problems.push(...found.problems)
      } catch (e) {
        report(e)
      }
    }
    if (problems.length) note(problems.join(t('；')))
    if (paths.length) setDraft([draft.trimEnd(), ...paths].filter(Boolean).join(' ') + ' ')
    input.current?.focus()
  }
  // Models and commands are read from the SDK the first time a menu needs them.
  useEffect(() => {
    let live = true
    const wants = ['model', 'more', 'effort', 'slash', 'commands'].includes(level)
    if (!wants) return
    const remote = !local && ['model', 'more', 'effort'].includes(level)
    if (remote ? remoteModels : (chat.models && chat.commands) || catalog) return
    if (busy && commands.length && !remote) return
    if (!local && !settings.hasKey) return
    if (local && !settings.cli) return note(t('未找到原生 CLI，请先安装 Claude Code'))
    load(true)
    call(remote ? 'models' : 'catalog', chat.id)
      .then((data) => {
        if (!live) return
        if (remote) setRemoteModels(data)
        else setCatalog(data)
      })
      .catch((e) => live && note(e.message))
      .finally(() => live && load(false))
    return () => {
      live = false
    }
  }, [level, chat.id, chat.provider, settings.hasKey])
  useEffect(() => {
    setCatalog(undefined)
    setRemoteModels(undefined)
  }, [chat.provider, settings.url, settings.model])
  useEffect(() => {
    let live = true
    suggest([])
    if (menu !== 'refs' || token === undefined) return
    const t = setTimeout(
      () =>
        call('search', chat.id, token)
          .then((v) => live && suggest(v.slice(0, 20)))
          .catch(report),
      140,
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [menu, token, chat.id])
  useEffect(() => {
    const restore = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (detail.chat !== chat.id) return
      setDraft(detail.text || '')
      setPictures(detail.images ?? [])
      input.current?.focus()
    }
    const undone = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (detail.chat !== chat.id || detail.text !== draft) return
      setDraft('')
      setPictures([])
    }
    window.addEventListener('restoreDraft', restore)
    window.addEventListener('rewindUndone', undone)
    return () => {
      window.removeEventListener('restoreDraft', restore)
      window.removeEventListener('rewindUndone', undone)
    }
  }, [chat.id, draft])
  useEffect(() => {
    input.current?.focus()
  }, [chat.id])

  const branch = (name: Screen, value?: string, Icon?: LucideIcon): Row => ({
    label: titles[name],
    child: name,
    value,
    Icon,
  })
  const select = (label: string, action: () => void, checked: boolean, detail?: string): Row => ({
    label,
    action,
    checked,
    detail,
  })
  const settingsRows: Row[] = [branch('model', modelName), branch('mode', modeName), branch('commands')]
  const rank = (c: Command) =>
    c.name.toLowerCase() === query ? 2 : c.name.toLowerCase().startsWith(query) ? 1 : 0
  const commandRows: Row[] = commands
    .filter(
      (c) => !query || [c.name, c.description, c.argumentHint].join(' ').toLowerCase().includes(query),
    )
    .sort((a, b) => rank(b) - rank(a))
    .map((c) => {
      const terminal = c.terminal || chat.terminalCommands?.includes(c.aliasOf || c.name)
      return {
        label: '/' + c.name,
        desc: [c.description, c.argumentHint].filter(Boolean).join(' '),
        value: terminal ? t('仅终端') : c.aliasOf ? '/' + c.aliasOf : undefined,
        disabled: terminal,
        action: (tab) => execute(c, tab),
      }
    })
  // As in the preview, the menu lists models and marks the one the local or API setting resolves to
  // as Default. Picking that one makes the conversation follow the setting again.
  const fallback = local ? models.find((m) => m.value === 'default')?.resolvedModel : settings.model
  const available: Model[] = models.filter((m) => m.value && m.value !== 'default')
  if (!local && settings.model && !available.some((m) => m.value === settings.model))
    available.unshift({ value: settings.model, displayName: settings.model })
  // The list may name the chosen model by an alias (opus), so it is looked up by its full ID as well.
  if (chat.model && !available.some((m) => [m.value, m.resolvedModel].includes(chat.model)))
    available.push({ value: chat.model, displayName: pretty(chat.model) || chat.model })
  const isDefault = (m: Model) =>
    !!fallback && [m.value, m.resolvedModel, m.displayName].includes(fallback)
  const picked = chat.model
    ? (available.find((m) => m.value === chat.model) ??
      available.find((m) => m.resolvedModel === chat.model))
    : available.find(isDefault)
  const head = available.slice(0, 4)
  const primary = picked && !head.includes(picked) ? [...head.slice(0, 3), picked] : head
  const extra = available.filter((m) => !primary.includes(m))
  const needle = token?.toLowerCase() ?? ''
  const botMatches =
    token === undefined
      ? []
      : bots
          .filter((b) => [b.name, b.display, b.description].join(' ').toLowerCase().includes(needle))
          .sort(
            (a, b) => Number(b.name.toLowerCase() === needle) - Number(a.name.toLowerCase() === needle),
          )
  function complete(ref: string) {
    const prefix = draft.slice(0, cursor - (token?.length ?? 0) - 1) + ref + ' '
    setDraft(prefix + draft.slice(cursor).replace(/^ /, ''))
    close()
    requestAnimationFrame(() => input.current?.setSelectionRange(prefix.length, prefix.length))
  }
  const screens: Record<Screen, Row[]> = {
    refs: [
      ...botMatches.map((b) => ({
        label: '@' + b.name,
        Icon: BotIcon,
        detail: [b.display, b.description].filter(Boolean).join(' · ') || undefined,
        value: b.model || undefined,
        action: () => complete('@' + b.name),
      })),
      ...entries.map((f) => ({
        label: f.path,
        Icon: f.dir ? Folder : FileText,
        action: () => complete(fileReference(f.path, bots)),
      })),
    ],
    slash: query ? commandRows : settingsRows,
    commands: commandRows,
    plus: [
      {
        label: t('添加文件或照片'),
        Icon: Paperclip,
        action: () => file.current?.click(),
        value: 'Ctrl+U',
      },
      {
        label: t('添加文件夹'),
        Icon: Folder,
        action: () => folder.current?.click(),
      },
      { label: t('导入 GitHub 议题'), Icon: CircleDot, disabled: true },
      { label: t('斜杠命令'), Icon: SquareSlash, action: slash },
      { label: t('插件'), Icon: Puzzle, action: () => page('plugins') },
      branch('mode', modeName, ShieldCheck),
    ],
    model: [
      ...primary.map((m, i) => ({
        ...select(m.displayName, () => chooseModel(isDefault(m) ? '' : m.value), m === picked),
        badge: isDefault(m) ? t('默认') : undefined,
        desc: m.resolvedModel || m.value,
        value: i + 1,
      })),
      { ...branch('effort', efforts[chat.effort || '']), cut: true },
      { ...branch('more'), cut: true },
      {
        label: t('启用快速模式'),
        detail: t('需要用量额度'),
        offer: t('购买额度'),
        desc: t('Kiln 暂不支持快速模式'),
        disabled: true,
        cut: true,
        caption: t('快速模式'),
      },
    ],
    more: extra.map((m) => ({
      ...select(m.displayName, () => chooseModel(isDefault(m) ? '' : m.value), m === picked),
      desc: m.resolvedModel || m.value,
    })),
    mode: [
      ...offered.map(([value, name, detail]) =>
        select(name, () => chooseMode(value), mode === value, detail),
      ),
      ...(settings.bypass ? [] : [{ label: t('在设置中允许绕过权限'), action: prefs }]),
    ],
    effort: [
      ...Object.keys(efforts).map((v) => ({
        ...select(efforts[v], () => chooseEffort(v), chat.effort === v),
        badge: v === 'medium' ? t('推荐') : v === 'max' ? t('用量为 3.5× 或以上') : undefined,
        warn: v === 'max',
        disabled: !supported.includes(v),
      })),
      {
        label: 'Ultracode',
        detail: t('大型编程任务。Claude 规划并执行工作流。'),
        desc: t('Kiln 暂不支持 Ultracode'),
        disabled: true,
        toggle: true,
        cut: true,
      },
    ],
    rewind: prompts
      .filter((e) => e.checkpoint)
      .map((e) => ({ label: e.text || t('图片'), action: () => rewind(e) }))
      .reverse(),
  }
  const rows = screens[level as Screen] || []
  function pick(r?: Row, tab = false) {
    if (!r || r.disabled) return
    if (r.child) {
      if (menu === 'slash' && r.child !== 'commands' && text !== undefined) setDraft('')
      if (child || (menu === 'slash' && r.child !== 'commands')) open(r.child)
      else sub(r.child)
    } else {
      close()
      r.action?.(tab)
    }
  }
  function back() {
    if (child) {
      point(
        Math.max(
          0,
          screens[menu as Screen].findIndex((r) => r.child === child),
        ),
      )
      expand('')
    } else close()
  }
  // A press outside the composer and its menus closes them.
  useEffect(() => {
    if (!menu) return
    const outside = (e: PointerEvent) => {
      const target = e.target as HTMLElement
      if (!root.current?.contains(target) && !target.closest?.('.options')) {
        show('')
        expand('')
      }
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  useEffect(() => {
    document
      .querySelector('.options .ant-dropdown-menu-item-selected')
      ?.scrollIntoView({ block: 'nearest' })
  }, [level, index])
  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => note(''), 3000)
    return () => clearTimeout(timer)
  }, [hint])
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    const k = e.key,
      mod = e.ctrlKey || e.metaKey
    // Ctrl+Tab switches conversations and is handled by the window.
    if (e.ctrlKey && k === 'Tab') return
    if (
      !menu &&
      !mod &&
      !e.shiftKey &&
      !e.altKey &&
      prompts.length &&
      (!draft || history.current !== null) &&
      ['ArrowUp', 'ArrowDown'].includes(k) &&
      e.target === input.current
    ) {
      const now = history.current ?? prompts.length
      const next = Math.max(0, Math.min(prompts.length, now + (k === 'ArrowUp' ? -1 : 1)))
      history.current = next === prompts.length ? null : next
      setDraft(prompts[next]?.text || '')
    } else if (k === 'Escape' && !menu) {
      const twice = Date.now() - escaped.current < 600
      escaped.current = Date.now()
      if (request && !draft) call('answer', chat.id, request.id, { action: 'deny' }).catch(report)
      else if (busy) call('stop', chat.id).catch(report)
      else if (twice && !draft && e.target === input.current) open('rewind')
      else return
    } else if (mod && k === 'Enter' && request && !draft && !menu)
      call('answer', chat.id, request.id, {
        action: e.shiftKey && request.always ? 'always' : 'allow',
      }).catch(report)
    else if (mod && k === 'Enter' && busy && !menu && draft.trim()) void send(true)
    else if (mod && k === 'Enter' && busy && !menu && chat.queue?.length)
      void queued(chat.queue[0].id, 'now')
    else if (mod && k === '/') slash()
    else if (mod && k.toLowerCase() === 'u') file.current?.click()
    else if ((mod && e.shiftKey && k.toLowerCase() === 'e') || (e.altKey && k.toLowerCase() === 'e'))
      toggle('effort')
    else if (e.altKey && k.toLowerCase() === 'p') toggle('model')
    // Tab in an empty box takes the suggested next prompt shown as the placeholder.
    else if (k === 'Tab' && !e.shiftKey && !mod && !busy && !menu && !draft && chat.suggestion)
      edit(chat.suggestion)
    else if (k === 'Tab' && e.shiftKey) {
      const ring = offered.map(([value]) => value).slice(0, 4)
      chooseMode(ring[(ring.indexOf(mode) + 1) % ring.length])
    } else if (menu && k === 'Escape') back()
    else if (menu && k === 'ArrowLeft' && child) back()
    else if (menu && k === 'ArrowRight' && rows[index]?.child) pick(rows[index])
    else if (menu && rows.length && ['ArrowUp', 'ArrowDown'].includes(k)) {
      const step = k === 'ArrowDown' ? 1 : -1
      for (let i = 1; i <= rows.length; i++) {
        const next = (index + i * step + rows.length) % rows.length
        if (!rows[next].disabled) {
          point(next)
          break
        }
      }
    } else if (
      ['mode', 'model', 'effort'].includes(level) &&
      /^[1-5]$/.test(k) &&
      rows[Number(k) - 1] &&
      !rows[Number(k) - 1].child &&
      (level !== 'mode' || Number(k) <= offered.length)
    )
      pick(rows[Number(k) - 1])
    // A command typed out in full runs on Enter instead of being completed first.
    else if (menu === 'slash' && k === 'Enter' && text && rows[index]?.label === '/' + text) void send()
    else if (menu && ['Enter', 'Tab'].includes(k) && !e.shiftKey && rows.length)
      pick(rows[index], k === 'Tab')
    else if (k === 'Enter' && !e.shiftKey && !mod) void send()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  // Menu rows become Ant Design menu items. Keys are screen:index, so the highlighted row and the
  // open submenu follow index and child. Inside a submenu a further branch opens in place instead.
  type MenuItem = NonNullable<MenuProps['items']>[number]
  const captioned = (kind: Screen) =>
    !['slash', 'plus', 'more', 'mode', 'effort', 'model'].includes(kind)
  function entry(kind: Screen, r: Row, i: number, nested: boolean): MenuItem {
    const label = (
      <span className="row">
        <span>
          {r.label}
          {r.badge && (
            <Tag bordered={false} className={r.warn ? 'warn' : undefined}>
              {r.warn && <TriangleAlert />}
              {r.badge}
            </Tag>
          )}
        </span>
        {r.detail && (
          <Typography.Text type="secondary" className="detail">
            {r.detail}
          </Typography.Text>
        )}
      </span>
    )
    const base = {
      key: kind + ':' + i,
      label,
      icon: r.Icon && <r.Icon />,
      title: r.desc,
      disabled: r.disabled,
    }
    // A submenu title has no extra slot, so the current value goes into the label.
    if (r.child && !nested)
      return {
        ...base,
        label: (
          <span className="branch">
            {r.label}
            {r.value !== undefined && <span className="value">{r.value}</span>}
          </span>
        ),
        popupClassName: 'options ' + r.child,
        children: items(r.child, true),
      }
    const extra = r.toggle ? (
      <Switch size="small" checked={!!r.checked} disabled={r.disabled} />
    ) : r.checked ? (
      <Check />
    ) : r.offer ? (
      <Tag bordered={false} className="offer">
        {r.offer}
      </Tag>
    ) : (
      r.value
    )
    return { ...base, extra }
  }
  function items(kind: Screen, nested = false): MenuItem[] {
    // Rows that start a new part of the menu get a line above them and, if any, their caption.
    const rows = screens[kind].flatMap((r, i): MenuItem[] => {
      const row = entry(kind, r, i, nested)
      const line: MenuItem[] = r.cut && i > 0 ? [{ type: 'divider', key: kind + ':cut' + i }] : []
      if (r.caption)
        return [...line, { type: 'group', key: kind + ':group' + i, label: r.caption, children: [row] }]
      return [...line, row]
    })
    if (!rows.length)
      rows.push({
        key: kind + ':empty',
        disabled: true,
        label: loading
          ? t('正在读取…')
          : kind === 'rewind'
            ? t('没有可回退的消息')
            : kind === 'refs'
              ? t('没有匹配的 Bot 或文件')
              : kind === 'more'
                ? t('没有更多模型，可输入 /model 加模型 ID')
                : t('没有匹配的命令'),
      })
    const caption =
      kind === 'effort'
        ? t('思考强度越高，回复越详尽，但耗时更长，且会更快消耗您的用量限额。')
        : kind === 'rewind'
          ? t('选择一条提问，查看要恢复的内容后再确认。')
          : captioned(kind)
            ? titles[kind]
            : ''
    return caption
      ? [
          {
            type: 'group',
            key: kind + ':caption',
            label: caption,
            children: rows,
          },
        ]
      : rows
  }
  const branchKey = child ? menu + ':' + screens[menu as Screen].findIndex((r) => r.child === child) : ''
  const fresh = !chat.events.length
  // The project and its branch. As in Codex, a new conversation picks its project from a strip above the
  // box; once it has messages they sit below the box, with the folder menu of Claude desktop.
  const where = (
    <>
      <Dropdown
        trigger={['click']}
        placement={fresh ? 'bottomLeft' : 'topLeft'}
        rootClassName={'folderMenu' + (fresh ? ' placeMenu' : '')}
        menu={{
          items: [
            ...(fresh
              ? placeItems(projects, place(chat))
              : [
                  {
                    key: 'change',
                    label: t('更改项目'),
                    disabled: busy,
                    popupClassName: 'placeMenu',
                    children: placeItems(projects, place(chat)),
                  },
                ]),
            // Without a project there is no folder to act on until the first message.
            ...(unplaced
              ? []
              : [
                  { type: 'divider' as const },
                  { key: 'reveal', label: mac ? t('在访达中显示') : t('在资源管理器中显示') },
                  { key: 'copy', label: t('复制路径') },
                  { key: 'terminal', label: t('在终端中打开') },
                ]),
            ...(fresh ? [] : [{ type: 'divider' as const }, { key: 'add', label: t('添加文件夹…') }]),
          ],
          onClick: ({ key }) => {
            if (key === 'reveal') call('openWith', chat.id, 'explorer').catch(report)
            else if (key === 'copy')
              navigator.clipboard
                .writeText(chat.root)
                .then(() => note(t('已复制路径')))
                .catch(report)
            else if (key === 'add') folder.current?.click()
            else if (key === 'terminal') call('terminal', chat.id).catch(report)
            else {
              const root = placeOf(key)
              if (root !== null) relocate(root)
            }
          },
        }}
      >
        <Button
          size="small"
          type="text"
          className={'projectpick' + (unplaced ? ' unset' : '')}
          title={unplaced ? undefined : chat.root}
          icon={<Folder />}
        >
          <span className="name">{unplaced ? t('选择项目') : placeName(place(chat))}</span>
          <ChevronDown />
        </Button>
      </Dropdown>
      {gitBranch && (
        <span className="gitbranch" title={t('分支：{branch}', { branch: gitBranch })}>
          <GitBranch />
          <span className="name">{gitBranch}</span>
        </span>
      )}
    </>
  )
  const right = ['model', 'mode', 'effort', 'more'].includes(menu)
  return (
    <Dropdown
      open={!!menu}
      // A submenu lives in its own popup; unmounting the menu on close takes it away too.
      destroyOnHidden
      trigger={[]}
      placement={((fresh ? 'bottom' : 'top') + (right ? 'Right' : 'Left')) as 'topLeft'}
      rootClassName={'options ' + menu}
      popupRender={(node) => <div onMouseDown={(e) => e.preventDefault()}>{node}</div>}
      menu={{
        items: menu ? items(menu) : [],
        selectable: true,
        selectedKeys: [level + ':' + index],
        openKeys: branchKey ? [branchKey] : [],
        triggerSubMenuAction: 'click',
        onOpenChange: (keys) => {
          const key = keys.at(-1)
          const r = key ? screens[menu as Screen][Number(key.split(':')[1])] : undefined
          if (r?.child) sub(r.child)
          else expand('')
        },
        onClick: ({ key }) => {
          const [kind, i] = key.split(':')
          const r = screens[kind as Screen]?.[Number(i)]
          if (r?.child) {
            if (menu === 'slash' && r.child !== 'commands' && text !== undefined) setDraft('')
            open(r.child)
          } else pick(r)
        },
      }}
    >
      <div className={'composer' + (fresh ? ' fresh' : '')} ref={root} onKeyDown={keys}>
        {!!chat.queue?.length && (
          <div className="queue">
            <Flex align="center" gap={6}>
              <Typography.Text type="secondary">{busy ? t('执行中') : t('已停止')}</Typography.Text>
              {!!chat.queue?.length && (
                <Button
                  size="small"
                  type="text"
                  aria-expanded={!fold}
                  icon={<ChevronDown />}
                  iconPlacement="end"
                  onClick={() => collapse(!fold)}
                >
                  {t('{count} 条消息已排队', { count: chat.queue.length })}
                </Button>
              )}
              <span className="grow" />
              {!busy && (
                <Button
                  size="small"
                  type="text"
                  title={t('继续执行')}
                  icon={<RotateCcw />}
                  onClick={() => queued(chat.queue![0].id, 'now')}
                />
              )}
            </Flex>
            {!fold &&
              chat.queue?.map((item) => (
                <Flex key={item.id} className="queued" align="center" gap={4}>
                  <Typography.Text ellipsis className="grow">
                    {item.text || t('图片')}
                  </Typography.Text>
                  <Button
                    size="small"
                    type="text"
                    title={t('立即发送')}
                    icon={<ArrowUp />}
                    onClick={() => queued(item.id, 'now')}
                  />
                  <Button
                    size="small"
                    type="text"
                    title={t('在输入框中编辑')}
                    icon={<Pencil />}
                    onClick={() => queued(item.id, 'edit')}
                  />
                  <Button
                    size="small"
                    type="text"
                    title={t('移出队列')}
                    icon={<X />}
                    onClick={() => queued(item.id, 'remove')}
                  />
                </Flex>
              ))}
          </div>
        )}
        {job.bot && (
          <Flex className="target" align="center" gap={8}>
            <Typography.Text ellipsis className="grow">
              {t('本轮交给')}{' '}
              {selected.map((b) => '@' + b.name).join(job.multiple && concurrent ? ' + ' : ' → ')}
              {!job.multiple && job.bot.model && (
                <Typography.Text type="secondary"> {job.bot.model}</Typography.Text>
              )}
            </Typography.Text>
            {job.multiple && (
              <Segmented
                size="small"
                options={[
                  { value: 'serial', label: t('串行') },
                  { value: 'parallel', label: t('并行') },
                ]}
                value={concurrent ? 'parallel' : 'serial'}
                onChange={(v) => parallelize(v === 'parallel')}
              />
            )}
          </Flex>
        )}
        {fresh && (
          <Flex className="where" align="center" gap={2}>
            {where}
          </Flex>
        )}
        <div
          className="entry"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) e.preventDefault()
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return
            e.preventDefault()
            void attach([...e.dataTransfer.files])
          }}
        >
          <input
            hidden
            type="file"
            multiple
            ref={file}
            onChange={(e) => {
              void attach([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          <input
            hidden
            type="file"
            {...{ webkitdirectory: '' }}
            ref={folder}
            onChange={(e) => {
              void attach([...(e.target.files ?? [])], true)
              e.target.value = ''
            }}
          />
          <Pictures
            list={pictures}
            remove={(i) => setPictures((now) => now.filter((_, j) => j !== i))}
          />
          {/* One line, as in Claude desktop: + on the left, the box, then send or stop on the right. */}
          <Flex align="flex-end" gap={4} className="line">
            <Button
              type="text"
              shape="circle"
              title={t('添加')}
              icon={<Plus />}
              onClick={() => toggle('plus')}
            />
            <Input.TextArea
              className="grow"
              ref={(r) => {
                input.current = r?.resizableTextArea?.textArea ?? null
              }}
              variant="borderless"
              autoSize={{ minRows: 1, maxRows: 8 }}
              value={draft}
              disabled={sending || !!blocked}
              placeholder={
                blocked
                  ? t('额度即将用完')
                  : busy
                    ? chat.queue?.length
                      ? t('按 Ctrl+Enter 立即发送')
                      : t('按 Ctrl+Enter 加入队列')
                    : fresh
                      ? t('描述任务或提出问题')
                      : menu === 'slash' && draft === '/'
                        ? t('输入以筛选')
                        : chat.suggestion
                          ? t('{suggestion}（Tab 采纳）', { suggestion: chat.suggestion })
                          : t('输入 / 以使用命令')
              }
              onPaste={(e) => {
                if (!e.clipboardData.files.length) return
                e.preventDefault()
                void attach([...e.clipboardData.files])
              }}
              onChange={(e) => edit(e.target.value, e.target.selectionStart)}
              onSelect={(e) => {
                if (menu === 'refs' && e.currentTarget.selectionStart !== cursor) show('')
              }}
            />
            {/* While a turn runs and nothing is typed, the send button becomes the stop button. */}
            {busy && ((!draft.trim() && !pictures.length) || blocked) ? (
              <Button
                type="primary"
                shape="circle"
                className="post stop"
                title={t('停止')}
                icon={<Square />}
                onClick={() => call('stop', chat.id).catch(report)}
              />
            ) : (
              <Button
                type="primary"
                shape="circle"
                className="post"
                title={busy ? t('发送给当前这一轮 (Enter)，Ctrl+Enter 排队') : t('添加到会话')}
                disabled={sending || !!blocked || (!draft.trim() && !pictures.length)}
                icon={<ArrowUp />}
                onClick={() => send()}
              />
            )}
          </Flex>
        </div>
        <Flex className="underbar" align="center" gap={2}>
          {!fresh && where}
          <span className="grow" />
          <Button
            size="small"
            type="text"
            className="modelpick"
            title={t('切换模型')}
            onClick={() => toggle('model')}
          >
            {modelName}
            <Typography.Text type="secondary">{efforts[chat.effort || ''] || ''}</Typography.Text>
            <ChevronDown />
          </Button>
          <Usage usage={usage} />
          {mode !== 'auto' && (
            <Tag className="tag" color={mode === 'plan' ? 'blue' : 'orange'}>
              <span role="button" tabIndex={0} onClick={() => toggle('mode')}>
                {modeName}
              </span>
              <ChevronDown />
            </Tag>
          )}
        </Flex>
        {blocked && (
          <Typography.Text type="danger" className="hint" role="status">
            {t('{name}已用 {percent}%，重置前暂停发送。', {
              name: windowName(blocked),
              percent: Math.round(blocked.used),
            })}
            {blocked.resets ? ' ' + resetsAt(blocked.resets) : ''}
          </Typography.Text>
        )}
        {hint && (
          <Typography.Text type="warning" className="hint" role="status">
            {hint}
          </Typography.Text>
        )}
      </div>
    </Dropdown>
  )
}

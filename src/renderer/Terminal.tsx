import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, KeyboardEvent as Press, RefObject } from 'react'
import { Button, Flex, Input, Tabs } from 'antd'
import { AtSign, ChevronDown, ChevronUp, Plus, X } from 'lucide-react'
import { Terminal as XTerm, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { filesIn } from '../shared/paths.mjs'
import { t } from './i18n'
import { useLook } from './theme'
import type { Palette } from './themes'
import { mono } from './tokens'
import { activeKey, call, report, save, saved, terminalKey, type Shell, type ShellAbout } from './types'

const mac = navigator.platform.startsWith('Mac')

// How the user's Hyper looks (terminals.mjs reads its settings); what it does not say is Kiln's.
type Hyper = {
  fontSize?: number
  fontFamily?: string
  lineHeight?: number
  letterSpacing?: number
  cursorShape?: string
  cursorBlink?: boolean
  cursor?: string
  cursorAccent?: string
  foreground?: string
  background?: string
  selection?: string
  colors: Record<string, string>
}
// The sixteen colours programs ask for by name, where Hyper's are not used. The light ones are as vivid as
// they can be and still be read: anything duller looks like the dark text around it.
const names = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
const ansi = {
  dark: '#3a3a3a #fa7b72 #7ccf9b #e5b454 #6cb0f5 #d79ae8 #6cc8cf #d0d0d0 #808080 #ffa198 #96d9b5 #f2cc80 #8fc6ff #e6b5f2 #8fdde2 #ffffff',
  light:
    '#1f1e1d #da0917 #008f2b #ac6d00 #0060fa #c810a3 #0086a1 #6b6a65 #797871 #e90a19 #00982e #b77400 #0d6aff #d511ae #008fab #3d3c3a',
}
function isDark(colour: string) {
  const pen = document.createElement('canvas').getContext('2d')!
  pen.fillStyle = colour
  pen.fillRect(0, 0, 1, 1)
  const [r, g, b] = pen.getImageData(0, 0, 1, 1).data
  return r * 0.3 + g * 0.59 + b * 0.11 < 128
}
// Hyper has one set of colours, and Kiln follows the system: Hyper's are used when they suit it, as a
// black terminal is a hole in a light window. Hyper's own background is black.
function colours(look: Palette, theirs?: Hyper): ITheme {
  const hyper =
    theirs && isDark(theirs.background ?? '#000') === (look.mode === 'dark') ? theirs : undefined
  const own = ansi[look.mode].split(' ')
  const all: Record<string, string> = {}
  names.forEach((name, i) => {
    const bright = name[0].toUpperCase() + name.slice(1)
    all[name] = hyper?.colors[name] ?? own[i]
    all['bright' + bright] = hyper?.colors['light' + bright] ?? own[i + 8]
  })
  return {
    ...all,
    background: hyper?.background ?? look.window,
    foreground: hyper?.foreground ?? look.text,
    cursor: hyper?.cursor ?? look.send,
    cursorAccent: hyper?.cursorAccent ?? look.window,
    selectionBackground: hyper?.selection ?? look.pick + '55',
  }
}

// Programs pick colours for a dark background; on a light one those too pale to read are darkened.
function dress(term: XTerm, look: Palette, hyper?: Hyper) {
  term.options.minimumContrastRatio = look.mode === 'light' ? 3.5 : 1
  term.options.theme = colours(look, hyper)
}

// The keys that stay Kiln's while a terminal has the focus. All others are for the program in it:
// Ctrl B and Esc mean something there, and ⌘↵ must not approve a plan from here.
type Key = KeyboardEvent | Press
const ours = (e: Key) =>
  (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Backquote') ||
  (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'Backslash') ||
  (mac && e.metaKey && !e.ctrlKey && !e.altKey && ['n', 'b'].includes(e.key.toLowerCase()))
// Those that are for the terminal itself: ⌘T, or Ctrl Shift T where Ctrl T is the shell's.
type Command = 'new' | 'close' | 'find' | 'clear' | 'next' | 'previous'
function command(e: Key): Command | undefined {
  if (e.altKey || (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey || !e.shiftKey)) return
  if (e.shiftKey && e.code === 'BracketRight') return 'next'
  if (e.shiftKey && e.code === 'BracketLeft') return 'previous'
  if (mac && e.shiftKey) return
  return ({ t: 'new', w: 'close', f: 'find', k: 'clear' } as const)[e.key.toLowerCase()]
}

// The tabs of each folder. The shells are the main process's; this is what the page knows of them.
// dead: it could not start, and shows why until it is closed.
type Tab = ShellAbout & { id: string; dead?: boolean }
type Group = { tabs: Tab[]; active: string }
const groups = new Map<string, Group>()
const watchers = new Set<() => void>()
function put(root: string, group?: Group) {
  if (group) {
    groups.set(root, group)
    sessionStorage.setItem(activeKey(root), group.active)
  } else groups.delete(root)
  for (const f of watchers) f()
}
const watchGroups = (f: () => void) => {
  watchers.add(f)
  return () => void watchers.delete(f)
}
const rootOf = (id: string) => [...groups].find(([, g]) => g.tabs.some((tab) => tab.id === id))?.[0]
// The panel on screen, if any: only one conversation shows at a time.
let panel: { root: string; close: () => void; open: (path: string, line?: number) => void } | undefined
// Whether the tab shown next takes the focus, and the tabs the user is closing.
let grab = false
const closing = new Set<string>()
// The tab each new one was opened from, until its shell is started: it starts in the same folder.
const origins = new Map<string, string>()

function add(root: string) {
  const group = groups.get(root)
  const from = group?.tabs.find((tab) => tab.id === group.active)
  const tab: Tab = { id: crypto.randomUUID(), cwd: from?.cwd, name: from?.name }
  if (from) origins.set(tab.id, from.id)
  grab = true
  put(root, { tabs: [...(group?.tabs ?? []), tab], active: tab.id })
}
function pick(root: string, id: string) {
  const group = groups.get(root)
  if (!group || group.active === id) return
  grab = true
  put(root, { ...group, active: id })
}
function remove(id: string) {
  const root = rootOf(id)
  const it = live.get(id)
  const asked = closing.delete(id)
  if (root === undefined) return
  const { tabs, active } = groups.get(root)!
  const at = tabs.findIndex((tab) => tab.id === id)
  const left = tabs.filter((tab) => tab.id !== id)
  if (id === active) grab = asked || !!it?.host.contains(document.activeElement)
  live.delete(id)
  origins.delete(id)
  if (left.length)
    put(root, { tabs: left, active: id === active ? left[Math.min(at, left.length - 1)].id : active })
  else {
    // Leaving the last one takes the panel with it.
    grab = false
    put(root)
    sessionStorage.removeItem(terminalKey(root))
    if (panel?.root === root) panel.close()
  }
  it?.host.remove()
  it?.term.dispose()
}
async function shut(tab: Tab) {
  closing.add(tab.id)
  if (tab.dead || (await call('terminalClose', tab.id))) remove(tab.id)
  else closing.delete(tab.id)
}
function amend(id: string, change: Partial<Tab>) {
  const root = rootOf(id)
  if (root === undefined) return
  const group = groups.get(root)!
  put(root, { ...group, tabs: group.tabs.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)) })
}
window.desktop.shell((id, e) => {
  if ('data' in e || 'exit' in e) {
    const it = live.get(id)
    if (it) it.take(e)
    else if ('exit' in e) remove(id)
  } else amend(id, { cwd: e.cwd, name: e.name, command: e.command })
})
// A tab Claude works in comes to the front, without the focus. Where no tab is known yet, the panel finds it.
window.desktop.shown((_chat, what) => {
  const group = 'terminal' in what && groups.get(what.root)
  if (!group) return
  const id = what.terminal
  const known = group.tabs.some((tab) => tab.id === id)
  put(what.root, { tabs: known ? group.tabs : [...group.tabs, { id }], active: id })
})

// The terminal of each tab, kept with all it shows while others are on screen.
type Live = {
  term: XTerm
  fit: FitAddon
  search: SearchAddon
  host: HTMLElement
  hyper?: Hyper
  take: (e: Shell) => void
}
const live = new Map<string, Live>()

// Files of the project named in the output open in the file panel, at the line named with them.
function linkFiles(term: XTerm, id: string) {
  term.registerLinkProvider({
    provideLinks(y, done) {
      const buffer = term.buffer.active
      // The whole line as printed, however many rows it takes, and the place of each character.
      let top = y - 1
      while (top > 0 && y - top < 20 && buffer.getLine(top)?.isWrapped) top--
      let text = ''
      const places: { x: number; y: number }[] = []
      for (let row = top; row < top + 40; row++) {
        const line = buffer.getLine(row)
        if (!line || (row > top && !line.isWrapped)) break
        for (let x = 0; x < term.cols; x++) {
          const cell = line.getCell(x)
          if (!cell?.getWidth()) continue // the second half of a wide character
          const chars = cell.getChars() || ' '
          text += chars
          for (let i = 0; i < chars.length; i++) places.push({ x: x + 1, y: row + 1 })
        }
      }
      const found = filesIn(text)
      if (!found.length) return done(undefined)
      call(
        'terminalFiles',
        id,
        found.map((f) => f.paths),
      ).then(
        (files: (string | null)[]) =>
          done(
            found.flatMap((f, i) => {
              const file = files[i]
              if (!file) return []
              return {
                text: text.slice(f.start, f.end),
                range: { start: places[f.start], end: places[f.end - 1] },
                // Not when the press was to select some of it.
                activate: () => term.hasSelection() || panel?.open(file, f.line),
              }
            }),
          ),
        () => done(undefined),
      )
    },
  })
}

function create(
  id: string,
  chat: string,
  hyper: Hyper | undefined,
  look: Palette,
  into: HTMLElement,
): Live {
  const term = new XTerm({
    allowProposedApi: true, // for the character widths and the marks of a search
    fontFamily: hyper?.fontFamily ?? mono,
    fontSize: hyper?.fontSize ?? 13,
    lineHeight: Math.max(1, hyper?.lineHeight ?? 1.1),
    letterSpacing: hyper?.letterSpacing ?? 0,
    cursorBlink: hyper?.cursorBlink ?? true,
    cursorStyle:
      hyper?.cursorShape === 'beam' ? 'bar' : hyper?.cursorShape === 'underline' ? 'underline' : 'block',
    scrollback: 10000,
  })
  dress(term, look, hyper)
  const host = document.createElement('div')
  host.className = 'host'
  into.append(host)
  const fit = new FitAddon()
  const search = new SearchAddon()
  term.loadAddon(fit)
  term.loadAddon(search)
  // Emoji take two columns, as the shell counts them.
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = '11'
  term.loadAddon(new WebLinksAddon((_e, url) => window.open(url)))
  linkFiles(term, id)
  term.open(host)
  fit.fit()
  term.attachCustomKeyEventHandler((e) => {
    if (ours(e) || command(e)) return false
    // Elsewhere Ctrl C copies when something is selected, and Ctrl V pastes.
    if (!mac && e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'v') return false
    if (!mac && e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'c' && term.hasSelection()) {
      if (e.type === 'keydown') {
        navigator.clipboard.writeText(term.getSelection()).catch(report)
        term.clearSelection()
      }
      return false
    }
    return true
  })

  // While what was printed before is written again, the terminal would answer the questions programs
  // asked it then, and the answers would land at the prompt as if typed.
  let replaying = true
  let early: Shell[] | undefined = []
  const send = (data: string) => replaying || void call('terminalWrite', id, data).catch(report)
  term.onData(send)
  term.onResize(({ cols, rows }) => void call('terminalResize', id, cols, rows).catch(report))
  const take = (e: Shell) => {
    if (early) return void early.push(e)
    if ('data' in e)
      return term.write(e.data, () => void call('terminalDrawn', id, e.data.length).catch(() => {}))
    if (!('exit' in e)) return
    // A shell that could not start says why; one the user left goes.
    if (!e.early) return remove(id)
    amend(id, { dead: true })
    term.write('\r\n' + t('终端已退出（代码 {code}）', { code: e.exit }) + '\r\n')
  }
  const it: Live = { term, fit, search, host, hyper, take }
  live.set(id, it)
  const from = origins.get(id)
  origins.delete(id)
  call('terminalOpen', chat, id, term.cols, term.rows, from).then(
    ({ kept, end }: { kept: string; end: number }) =>
      term.write(kept, () => {
        replaying = false
        const list = early!
        early = undefined
        for (const e of list) if (!('at' in e) || e.at >= end) take(e)
      }),
    (e) => {
      remove(id)
      report(e)
    },
  )
  return it
}

// The terminals under a conversation. wanted: the user has just asked for them, so the one shown takes
// the focus.
export default function Terminal({
  id,
  root,
  name,
  wanted,
  quote,
  open,
  close,
}: {
  id: string
  root: string
  name: string
  wanted: RefObject<boolean>
  quote: (text: string) => void
  open: (path: string, diff?: boolean, line?: number) => void
  close: () => void
}) {
  const { palette } = useLook()
  const group = useSyncExternalStore(watchGroups, () => groups.get(root))
  const active = group?.active
  const screen = useRef<HTMLDivElement>(null)
  const [current, enter] = useState<Live>()
  const [height, resize] = useState(saved('terminalHeight', 280))
  const [selected, select] = useState(false)
  const [finding, find] = useState(false)
  const look = useRef(palette)
  look.current = palette
  useLayoutEffect(() => {
    const here = { root, close, open: (path: string, line?: number) => open(path, false, line) }
    panel = here
    return () => {
      if (panel === here) panel = undefined
    }
  })
  // The shells already running for the folder, after the window has reloaded; else a first one.
  useEffect(() => {
    const known = groups.get(root)
    for (const tab of known?.tabs ?? []) if (tab.dead) remove(tab.id)
    if (groups.has(root)) return
    let gone = false
    call('terminalList', id).then((tabs: Tab[]) => {
      if (gone || groups.has(root)) return
      if (!tabs.length) return add(root)
      const last = sessionStorage.getItem(activeKey(root))
      put(root, { tabs, active: tabs.some((tab) => tab.id === last) ? last! : tabs[0].id })
    }, report)
    return () => {
      gone = true
    }
  }, [root])
  useEffect(() => {
    if (!active) return
    const into = screen.current!
    let gone = false
    let undo = () => {}
    async function show(tab: string) {
      let it = live.get(tab)
      if (it) into.append(it.host)
      else {
        const hyper: Hyper | undefined = await call('terminalLook')
        if (gone) return
        it = create(tab, id, hyper, look.current, into)
      }
      const { term, fit, host } = it
      enter(it)
      fit.fit()
      select(term.hasSelection())
      const watch = new ResizeObserver(() => fit.fit())
      watch.observe(into)
      const picking = term.onSelectionChange(() => select(term.hasSelection()))
      if (wanted.current || grab) term.focus()
      wanted.current = grab = false
      undo = () => {
        watch.disconnect()
        picking.dispose()
        host.remove()
      }
    }
    show(active).catch(report)
    return () => {
      gone = true
      enter(undefined)
      undo()
    }
  }, [active])
  useEffect(() => {
    if (current) dress(current.term, palette, current.hyper)
  }, [palette, current])
  useEffect(() => () => void call('terminalFocus', false), [])
  const background = useMemo(() => colours(palette, current?.hyper).background, [palette, current])
  function act(what: Command) {
    if (!group) return
    const at = group.tabs.findIndex((tab) => tab.id === active)
    if (what === 'new') add(root)
    else if (what === 'close') void shut(group.tabs[at]).catch(report)
    else if (what === 'find') {
      find(true)
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.shellpane .findbar input')?.select(),
      )
    } else if (what === 'clear') {
      current?.term.clear()
      if (active) void call('terminalClear', active)
    } else {
      const step = what === 'next' ? 1 : -1
      pick(root, group.tabs[(at + step + group.tabs.length) % group.tabs.length].id)
    }
  }
  return (
    <section
      className="shellpane"
      style={{ height, '--shell': background } as CSSProperties}
      aria-label={t('终端')}
      onFocus={() => void call('terminalFocus', true)}
      onBlur={() => void call('terminalFocus', false)}
      onKeyDown={(e) => {
        if (ours(e)) return
        e.stopPropagation()
        const what = command(e)
        if (!what) return
        e.preventDefault()
        if (!e.repeat || what === 'next' || what === 'previous') act(what)
      }}
    >
      <div
        className="grip"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const h = Math.round(Math.max(120, Math.min(innerHeight * 0.7, innerHeight - e.clientY)))
          resize(h)
          save('terminalHeight', h)
        }}
      />
      <Flex className="bar" align="center" gap={6}>
        <Tabs
          className="grow"
          type="editable-card"
          size="small"
          activeKey={active}
          addIcon={<Plus />}
          locale={{ addAriaLabel: t('新建终端'), removeAriaLabel: t('关闭终端') }}
          onChange={(key) => pick(root, key)}
          // A press on the tab already shown goes back to typing in it.
          onTabClick={(key) => key === active && current?.term.focus()}
          onEdit={(key, action) => {
            if (action === 'add') return add(root)
            const tab = group?.tabs.find((tab) => tab.id === key)
            if (tab) void shut(tab).catch(report)
          }}
          items={group?.tabs.map((tab) => ({
            key: tab.id,
            label: (
              <span className="name" title={[tab.command, tab.cwd].filter(Boolean).join('\n')}>
                {tab.command ?? tab.name ?? name}
              </span>
            ),
            closeIcon: <X />,
          }))}
        />
        {selected && (
          <Button
            type="text"
            size="small"
            icon={<AtSign />}
            // The press would otherwise take the focus, and with it the selection's colour.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const text = current?.term
                .getSelection()
                .replace(/[^\S\n]+$/gm, '')
                .replace(/^\n+|\n+$/g, '')
              if (!text) return
              current!.term.clearSelection()
              quote(text)
            }}
          >
            {t('添加到对话')}
          </Button>
        )}
        <Button type="text" size="small" title={t('收起终端')} icon={<X />} onClick={close} />
      </Flex>
      {finding && current && (
        <Search
          key={active}
          it={current}
          close={() => {
            find(false)
            current.term.focus()
          }}
        />
      )}
      <div className="screen" ref={screen} />
    </section>
  )
}

// Finds text in what a terminal has printed. It starts at the latest match, the one nearest the prompt.
let lastTerm = ''
function Search({ it, close }: { it: Live; close: () => void }) {
  const { term, search } = it
  const [text, change] = useState(lastTerm)
  const [{ at, total }, count] = useState({ at: -1, total: 0 })
  // Frames, as they stand out on any background; the current match is selected as well.
  const options = {
    decorations: {
      matchBorder: '#d9a441',
      matchOverviewRuler: '#d9a441',
      activeMatchBorder: '#ff8a5c',
      activeMatchColorOverviewRuler: '#ff8a5c',
    },
  }
  const step = (back: boolean) =>
    text && (back ? search.findPrevious(text, options) : search.findNext(text, options))
  useEffect(() => {
    const counting = search.onDidChangeResults(({ resultIndex, resultCount }) =>
      count({ at: resultIndex, total: resultCount }),
    )
    return () => {
      counting.dispose()
      search.clearDecorations()
    }
  }, [])
  useEffect(() => {
    lastTerm = text
    term.clearSelection()
    if (text) search.findPrevious(text, options)
    else {
      search.clearDecorations()
      count({ at: -1, total: 0 })
    }
  }, [text])
  return (
    <div
      className="findbar"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') close()
        else if (e.key === 'Enter') step(e.shiftKey)
        else return
        e.preventDefault()
      }}
    >
      <Input
        autoFocus
        size="small"
        aria-label={t('在终端中查找')}
        placeholder={t('在终端中查找')}
        value={text}
        onChange={(e) => change(e.target.value)}
        suffix={
          <small>
            {at + 1}/{total}
          </small>
        }
      />
      <Button
        size="small"
        type="text"
        title={t('上一处')}
        disabled={!total}
        icon={<ChevronUp />}
        onClick={() => step(true)}
      />
      <Button
        size="small"
        type="text"
        title={t('下一处')}
        disabled={!total}
        icon={<ChevronDown />}
        onClick={() => step(false)}
      />
      <Button size="small" type="text" title={t('关闭查找')} icon={<X />} onClick={close} />
    </div>
  )
}

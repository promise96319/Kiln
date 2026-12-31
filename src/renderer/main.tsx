import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { t, either, switched } from './i18n'
import {
  PanelLeft,
  PanelRight,
  Bot,
  Search,
  SquarePen,
  SquareTerminal,
  ChevronRight,
  Plus,
  Ellipsis,
  Pin,
  CodeXml,
  MessageCircle,
  Folder,
  FolderOpen,
  FolderPlus,
  ArrowLeft,
  Check,
  Pencil,
  Mail,
  Trash2,
  CornerDownLeft,
  GitFork,
  Settings as Gear,
  Monitor,
  Server,
  ArrowUpToLine,
  Activity,
  CalendarClock,
} from 'lucide-react'
import {
  Message,
  Changes,
  changed,
  Todos,
  Working,
  Rewound,
  Restored,
  QuickReplies,
  asksYesNo,
  type Change,
} from './Cards'
import { Where } from './Markdown'
import { place, placeItems, placeName, placeOf } from './Places'
import { Composer } from './Composer'
import { Usage, usePlanUsage, type Window } from './Usage'
import { Find } from './Find'
import { Notes, type Note } from './Notes'
import { Rail } from './Rail'
import { Ask } from './Ask'
import { SchedulesPage } from './Schedules'
import { Dot, dot, mark, states, unread } from './States'
import { Tasks } from './Tasks'
import { Rewind, SettingsPage } from './Dialogs'
import { fileReference } from '../shared/bots.mjs'
import { BotBadge, BotEditor, Byline, RunHeader, states as botStates } from './Bots'
import {
  App as AntApp,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Dropdown,
  Empty,
  Flex,
  Input,
  Layout,
  Menu as AntMenu,
  Modal,
  Result,
  Spin,
  Typography,
  type InputRef,
  type MenuProps,
} from 'antd'
import { Theme } from './theme'
import { Guard } from './Guard'
import {
  basename,
  pretty,
  call,
  running,
  save,
  saved,
  report,
  modalOpen,
  shortcut,
  type Chat,
  type Settings,
  type Item,
  type Todo,
  type Tab,
  type BotProfile,
  type Schedule,
  tabId,
  terminalKey,
  activeKey,
} from './types'
import './layout.css'
import './antd.css'
const Files = lazy(() => import('./Files'))
const Terminal = lazy(() => import('./Terminal'))

// A conversation's title; the default one follows the interface language. i18n: zh (the stored default)
const titleOf = (c: Chat) => (either(c.title, '新对话') ? t('新对话') : c.title)
function Match({ value, term }: { value: string; term: string }) {
  const i = value.toLowerCase().indexOf(term)
  return !term || i < 0 ? (
    <>{value}</>
  ) : (
    <>
      {value.slice(0, i)}
      <mark>{value.slice(i, i + term.length)}</mark>
      {value.slice(i + term.length)}
    </>
  )
}
// Text a search can match inside a conversation: prompts, replies and tool output.
const said = (c: Chat) => c.events.flatMap((e) => [e.text, e.output].filter((t): t is string => !!t))

// root is the folder the open files belong to; after a move they are closed.
// passing: the tabId of the one tab that is only being looked at; the next file looked at takes its place.
type Pane = { panel: '' | 'files'; tabs: Tab[]; index: number; passing?: string; root?: string }
// Opens tabs, going to one that is already open; the first one given is shown. A tab opened in passing
// takes the place of the last such tab, and one opened otherwise stays until it is closed.
function withTabs(pane: Pane, list: Tab[], passing = false): Pane {
  const tabs = pane.tabs.slice()
  let kept = pane.passing
  let shown = -1
  for (const tab of list) {
    const id = tabId(tab)
    let index = tabs.findIndex((t) => tabId(t) === id)
    if (index >= 0) {
      if (tab.line) tabs[index] = tab
      if (!passing && kept === id) kept = undefined
    } else if (passing) {
      index = tabs.findIndex((t) => tabId(t) === kept)
      if (index >= 0) tabs[index] = tab
      else tabs.splice((index = tabs.length ? pane.index + 1 : 0), 0, tab)
      kept = id
    } else index = tabs.push(tab) - 1
    if (shown < 0) shown = index
  }
  return { ...pane, panel: 'files', tabs, index: shown, passing: kept }
}
// The side panel of a conversation as it was left.
const paneOf = (id: string, root: string): Pane => {
  const pane: Pane = { panel: '', tabs: [], index: 0, ...saved('pane2:' + id, {}) }
  return pane.root && pane.root !== root ? { ...pane, tabs: [], index: 0, passing: undefined } : pane
}
// The conversation on screen, if any.
let onScreen: string | undefined
// What Claude shows while its conversation is not on screen is there when that is opened.
window.desktop.shown((id, what) => {
  if ('terminal' in what) {
    sessionStorage.setItem(terminalKey(what.root), '1')
    sessionStorage.setItem(activeKey(what.root), what.terminal)
  } else if (id !== onScreen) {
    const pane = paneOf(id, what.root)
    const next = 'file' in what ? withTabs(pane, [what.file]) : { ...pane, panel: 'files' }
    save('pane2:' + id, { ...next, root: what.root })
  }
})
type Shared = {
  bots: BotProfile[]
  settings: Settings
  side: boolean
  showSide: () => void
  menu: (e: React.MouseEvent<HTMLElement>, id: string) => void
  add: (root?: string) => void
  projects: string[]
  relocate: (c: Chat, root?: string) => void
  activate: (c: Chat) => void
  prefs: () => void
  // Opens the settings at the instructions, at one of them if named.
  instructions: (name?: string) => void
  // The plan limit that is used up, if any: no more messages until it resets.
  blocked?: Window
}
// One conversation: its header, messages, composer and side panels. Keyed by chat id.
function Conversation({ chat, shared }: { chat: Chat; shared: Shared }) {
  const { bots, settings, side } = shared
  const id = chat.id
  const patch = (v: object) => call('update', id, v).catch(report)
  const [draft, write] = useState<string>(saved('draft:' + id, ''))
  const setDraft = (s: string) => {
    write(s)
    save('draft:' + id, s)
  }
  const [notes, writeNotes] = useState<Note[]>(() => saved('notes:' + id, []))
  const keepNotes = (change: (now: Note[]) => Note[]) =>
    writeNotes((now) => {
      const next = change(now)
      save('notes:' + id, next)
      return next
    })
  const [noting, note] = useState<Note>()
  const [stored, set] = useState<Pane>(() => paneOf(id, chat.root))
  const pane =
    stored.root && stored.root !== chat.root
      ? { ...stored, tabs: [], index: 0, passing: undefined }
      : stored
  function change(p: Partial<Pane>) {
    const next = { ...pane, ...p, root: chat.root }
    set(next)
    save('pane2:' + id, next)
  }
  const [listRequest, requestList] = useState<{ diff: boolean }>()
  function open(path: string, diff = false, line?: number, passing = false, turn?: Tab['turn']) {
    openTabs([{ path, diff, line, turn }], passing)
  }
  function openTabs(list: Tab[], passing = false) {
    change(withTabs(pane, list, passing))
    setInFiles(true)
  }
  // The same from one render to the next: messages are not drawn again when tabs change, and would go on
  // opening files among the tabs of the time they were drawn.
  const opener = useRef(open)
  opener.current = open
  const where = useMemo(
    () => ({
      chat: id,
      root: chat.root,
      open: (path: string, line?: number) => opener.current(path, false, line),
    }),
    [id, chat.root],
  )
  // What is left after closing tabs. The next tab takes the place of the one shown if that was closed.
  function keepTabs(tabs: Tab[]) {
    const index = tabs.indexOf(pane.tabs[pane.index])
    change({
      tabs,
      index: index >= 0 ? index : Math.max(0, Math.min(pane.index, tabs.length - 1)),
      passing: tabs.some((t) => tabId(t) === pane.passing) ? pane.passing : undefined,
    })
  }
  // Whether the file panel is what the user is in: it was clicked or has the focus last, or a file was
  // just opened there. ⌘W then closes the file shown (main.mjs).
  const [inFiles, setInFiles] = useState(false)
  useEffect(() => {
    const at = (e: Event) => setInFiles(!!(e.target as Element | null)?.closest?.('.files'))
    // A click in a file's page only shows as the focus going there.
    const left = () => {
      const el = document.activeElement
      if (el?.tagName === 'IFRAME') setInFiles(!!el.closest('.files'))
    }
    window.addEventListener('pointerdown', at, true)
    window.addEventListener('focusin', at)
    window.addEventListener('blur', left)
    return () => {
      window.removeEventListener('pointerdown', at, true)
      window.removeEventListener('focusin', at)
      window.removeEventListener('blur', left)
    }
  }, [])
  const inFile = inFiles && pane.panel === 'files' && !!pane.tabs.length
  useEffect(() => {
    if (!inFile) return
    void call('fileFocus', true)
    return () => void call('fileFocus', false)
  }, [inFile])
  useEffect(() => window.desktop.closeFile(() => keepTabs(pane.tabs.filter((_, i) => i !== pane.index))))
  const [finding, find] = useState(false),
    [away, off] = useState(false)
  const [rewinding, rewind] = useState<{ start?: Item }>()
  const input = useRef<HTMLTextAreaElement>(null),
    scroll = useRef<HTMLDivElement>(null)
  const near = useRef(true)
  const empty = !chat.events.length
  useLayoutEffect(() => {
    const el = scroll.current
    if (!el) return
    el.scrollTop = saved('scroll:' + id, el.scrollHeight)
    near.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80
    if (chat.status === 'waiting') el.scrollTop = el.scrollHeight
  }, [empty])
  useLayoutEffect(() => {
    const el = scroll.current
    if (el && !finding && !noting && (near.current || chat.events.at(-1)?.kind === 'user'))
      el.scrollTop = el.scrollHeight
  }, [chat])
  useEffect(() => {
    if (chat.status === 'done' || chat.status === 'error') patch({ read: true })
  }, [chat.status])
  useEffect(() => {
    if (chat.unread) patch({ read: true })
  }, [])
  // The terminals belong to the folder, and so does whether they show: conversations working in the
  // same one show the same, and one moved to another project shows what that project has.
  const terminal = !!sessionStorage.getItem(terminalKey(chat.root))
  const [, redraw] = useState(0)
  const wanted = useRef(false)
  function showTerminal(on: boolean) {
    if (on) sessionStorage.setItem(terminalKey(chat.root), '1')
    else sessionStorage.removeItem(terminalKey(chat.root))
    redraw((n) => n + 1)
  }
  // A conversation outside any project gets its folder with its first message: the panel stays open.
  const before = useRef(chat)
  useLayoutEffect(() => {
    const { root, loose } = before.current
    before.current = chat
    if (root === chat.root || !loose || !chat.loose || !sessionStorage.getItem(terminalKey(root))) return
    sessionStorage.removeItem(terminalKey(root))
    showTerminal(true)
  }, [chat])
  // Claude puts a file or a terminal on screen: the message box keeps the focus.
  useLayoutEffect(() => {
    onScreen = id
    return () => void (onScreen = undefined)
  }, [id])
  useEffect(() =>
    window.desktop.shown((chatId, what) => {
      if ('terminal' in what) return what.root === chat.root ? redraw((n) => n + 1) : undefined
      if (chatId !== id) return
      if ('file' in what) return change(withTabs(paneOf(id, chat.root), [what.file]))
      change({ panel: 'files' })
      requestList({ diff: true })
    }),
  )
  function toggleTerminal(on = !terminal) {
    wanted.current = on
    showTerminal(on)
    if (!on) input.current?.focus()
  }
  // The end of the conversation stays in view when the terminal takes room from it.
  useEffect(() => {
    const el = scroll.current
    if (!el) return
    const watch = new ResizeObserver(() => {
      if (near.current && !finding && !noting) el.scrollTop = el.scrollHeight
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [empty, finding, noting])
  // The conversation stays where it is while a comment is written, though more may have come in below.
  useEffect(() => {
    const el = scroll.current
    if (!noting && el) near.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80
  }, [noting])
  const toggleFiles = () => change({ panel: pane.panel === 'files' ? '' : 'files' })
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (modalOpen()) return
      // By the key's place: with Option held, macOS reports the character it types («) instead.
      if (e.altKey && e.code === 'Backslash' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault()
        if (!e.repeat) toggleFiles()
        return
      }
      // Shift too, as the key is often called Ctrl ~.
      if (e.ctrlKey && e.code === 'Backquote' && !e.altKey && !e.metaKey) {
        e.preventDefault()
        if (!e.repeat) toggleTerminal()
        return
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'f' && !(e.target as HTMLElement).closest?.('.files')) {
        find(true)
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.findbar input')?.select())
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const groups: Item[][] = []
  for (const event of chat.events) {
    if (
      event.kind === 'tool' &&
      groups.at(-1)?.[0].kind === 'tool' &&
      groups.at(-1)?.[0].author?.id === event.author?.id
    )
      groups.at(-1)!.push(event)
    else groups.push([event])
  }
  // Where each group starts among the events, and where its turn stops: at the next prompt.
  const starts: number[] = []
  for (let i = 0, at = 0; i < groups.length; at += groups[i++].length) starts.push(at)
  const ends: number[] = []
  for (let i = groups.length - 1, end = chat.events.length; i >= 0; i--) {
    ends[i] = end
    if (groups[i][0].kind === 'user' && !groups[i][0].steer) end = starts[i]
  }
  // The reply that ends a finished turn: no other reply comes after it before the next prompt.
  const last = (i: number) =>
    groups[i][0].kind === 'assistant' &&
    !(running(chat) && ends[i] === chat.events.length) &&
    !chat.events.slice(starts[i] + groups[i].length, ends[i]).some((e) => e.kind === 'assistant')
  const cut = chat.undo && (
    <Rewound chat={id} files={chat.undo.files.length} locked={running(chat)} key="cut" />
  )
  const cards = new Map<number, { turn: Item; files: Change[]; latest: boolean }>()
  for (let i = 0, start = -1; i < groups.length; i++) {
    const begins = (g?: Item[]) => g?.[0].kind === 'user' && !g[0].steer
    if (begins(groups[i])) start = i
    const next = groups[i + 1]
    if (start < 0 || i === start || (next ? !begins(next) : running(chat))) continue
    const files = changed(groups.slice(start + 1, i + 1).flat())
    if (files.length) cards.set(i, { turn: groups[start][0], files, latest: !next })
  }
  // A turn that stopped short keeps its unfinished plan at its end, where it stopped.
  const halts = new Map<number, Todo[]>()
  for (let i = 0, start = -1; i < groups.length; i++) {
    const begins = (g?: Item[]) => g?.[0].kind === 'user' && !g[0].steer
    if (begins(groups[i])) start = i
    const next = groups[i + 1]
    if (start < 0 || (next ? !begins(next) : running(chat))) continue
    const todos = groups[start][0].halted ? groups[start][0].todos : undefined
    if (todos?.some((t) => t.status !== 'completed')) halts.set(i, todos)
  }
  const turn = [...chat.events].reverse().find((e) => e.kind === 'user' && !e.steer)
  // A finished turn whose reply asks yes or no gets quick answers under it.
  const ending = chat.events.at(-1)
  const quick =
    !running(chat) && !chat.queue?.length && ending?.kind === 'assistant' && asksYesNo(ending.text)
  // The plan stays in view while the turn runs and goes once every step is done.
  const plan =
    running(chat) && turn?.todos?.some((t) => t.status !== 'completed') ? turn.todos : undefined
  // A plan waiting for approval stands in for the composer.
  const planning = chat.events.some((e) => e.kind === 'request' && !e.reply && e.name === 'ExitPlanMode')
  const local = chat.provider === 'local'
  return (
    <>
      {rewinding && (
        <Rewind
          chat={chat}
          start={rewinding.start}
          close={() => rewind(undefined)}
          activate={shared.activate}
        />
      )}
      <div className="session">
        <div className="center">
          <Flex component="header" className="head" align="center" gap={4}>
            {!side && (
              <Button type="text" title={t('显示侧栏')} icon={<PanelLeft />} onClick={shared.showSide} />
            )}
            <Typography.Text strong ellipsis className="title">
              {titleOf(chat)}
            </Typography.Text>
            <Button
              type="text"
              size="small"
              title={t('会话菜单')}
              icon={<Ellipsis />}
              onClick={(e) => shared.menu(e, id)}
            />
            <span className="grow" />
            {!!chat.background?.length && <Tasks chat={id} tasks={chat.background} />}
            <Button
              type="text"
              title={terminal ? t('收起终端') : t('显示终端')}
              aria-expanded={terminal}
              icon={<SquareTerminal />}
              onClick={() => toggleTerminal()}
            />
            <Button
              type="text"
              title={pane.panel === 'files' ? t('收起文件面板') : t('显示文件面板')}
              aria-expanded={pane.panel === 'files'}
              icon={<PanelRight />}
              onClick={toggleFiles}
            />
          </Flex>
          <div className="body">
            <div className={'column ' + (empty ? 'fresh' : '')}>
              {finding && (
                <Find
                  scroll={scroll}
                  stamp={chat.updated}
                  close={() => {
                    find(false)
                    input.current?.focus()
                  }}
                />
              )}
              <div
                className="scroll"
                ref={scroll}
                onScroll={(e) => {
                  const el = e.currentTarget
                  near.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80
                  off(!near.current)
                  save('scroll:' + id, el.scrollTop)
                }}
              >
                {empty ? (
                  <Typography.Title level={3} className="hello">
                    {t('今天想做点什么？')}
                  </Typography.Title>
                ) : (
                  <Where.Provider value={where}>
                    <div className="stream">
                      <Notes
                        scroll={scroll}
                        notes={notes}
                        keep={keepNotes}
                        noting={noting}
                        note={note}
                        stamp={chat.events}
                      />
                      {groups.map((items, i) => (
                        <React.Fragment key={i}>
                          {chat.undo && starts[i] === chat.undo.index && cut}
                          {chat.redo && items[0].checkpoint === chat.redo.uuid && (
                            <Restored chat={id} redo={chat.redo} locked={running(chat)} />
                          )}
                          {items[0].author && items[0].author.id !== groups[i - 1]?.[0].author?.id && (
                            <RunHeader bot={items[0].author} groups={groups} index={i} />
                          )}
                          <Message
                            chat={id}
                            root={chat.root}
                            items={items}
                            locked={running(chat)}
                            final={last(i)}
                            end={ends[i]}
                            view="normal"
                          />
                          {cards.has(i) && (
                            <Changes
                              chat={id}
                              {...cards.get(i)!}
                              open={(list) =>
                                openTabs(
                                  list.map((f) => ({
                                    path: f.file,
                                    diff: true,
                                    turn: { first: f.first, last: f.last, calls: f.calls },
                                  })),
                                )
                              }
                            />
                          )}
                          {halts.has(i) && <Todos list={halts.get(i)!} still />}
                          {items[0].runs &&
                            (items[0].runs.length > 1 ||
                              ['busy', 'waiting'].includes(items[0].runs[0]?.state)) && (
                              <Typography.Text type="secondary" className="botSummary">
                                {items[0].runs.length > 1
                                  ? (items[0].parallel ? t('并行') : t('串行')) + ' · '
                                  : ''}
                                {items[0].runs
                                  .map(
                                    (r) =>
                                      '@' +
                                      r.name +
                                      (r.state === 'done' ? '' : ' ' + botStates[r.state]),
                                  )
                                  .join(items[0].parallel ? '  +  ' : ' → ')}
                              </Typography.Text>
                            )}
                          {items[0].kind === 'user' && items[0].bot && (
                            <Byline>
                              <BotBadge name={items[0].bot.name} />
                              <Typography.Text type="secondary">
                                {pretty(items[0].bot.model) || items[0].bot.model}
                              </Typography.Text>
                            </Byline>
                          )}
                        </React.Fragment>
                      ))}
                      {chat.undo && chat.undo.index >= chat.events.length && cut}
                      {quick && (
                        <QuickReplies
                          key={id + (ending.time ?? 0)}
                          chat={id}
                          stamp={ending.time ?? chat.events.length}
                        />
                      )}
                      {running(chat) && (
                        <div className="live">
                          {plan && <Todos list={plan} />}
                          <Working
                            events={turn ? chat.events.slice(chat.events.indexOf(turn)) : []}
                            waiting={chat.status === 'waiting'}
                          />
                        </div>
                      )}
                    </div>
                  </Where.Provider>
                )}
              </div>
              {!empty && (
                <Rail
                  scroll={scroll}
                  prompts={chat.events.filter((e) => e.kind === 'user').map((e) => e.text ?? '')}
                />
              )}
              {away && (
                <Button
                  shape="round"
                  className="bottomjump"
                  onClick={() =>
                    scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: 'smooth' })
                  }
                >
                  {t('回到底部')} ↓
                </Button>
              )}
              {!planning && (
                <Composer
                  chat={chat}
                  projects={shared.projects}
                  relocate={(root) => shared.relocate(chat, root)}
                  bots={bots}
                  settings={settings}
                  draft={draft}
                  setDraft={setDraft}
                  notes={notes}
                  keepNotes={keepNotes}
                  openNote={note}
                  input={input}
                  patch={patch}
                  add={() => shared.add(place(chat))}
                  prefs={shared.prefs}
                  blocked={shared.blocked}
                  files={(diff = false) => {
                    requestList({ diff })
                    change({ panel: 'files' })
                  }}
                  rewind={(start) => rewind({ start })}
                />
              )}
            </div>
          </div>
          {terminal && (
            <Guard key={chat.root}>
              <Suspense fallback={null}>
                <Terminal
                  id={id}
                  root={chat.root}
                  name={place(chat) || chat.events.length ? basename(chat.root) : '~'}
                  wanted={wanted}
                  close={() => toggleTerminal(false)}
                  open={open}
                  quote={(text) => {
                    // A fence longer than any in the text.
                    const fence = '`'.repeat(
                      Math.max(3, ...(text.match(/`+/g) ?? []).map((s) => s.length + 1)),
                    )
                    const block = [t('终端输出：'), fence, text, fence, ''].join('\n')
                    setDraft(draft + (draft ? '\n' : '') + block)
                    input.current?.focus()
                  }}
                />
              </Suspense>
            </Guard>
          )}
        </div>
        {pane.panel === 'files' && (
          <div className="filepane">
            <Guard key={chat.root}>
              <Suspense fallback={<Spin className="hint" />}>
                <Files
                  key={chat.root}
                  id={id}
                  project={place(chat)}
                  instructions={shared.instructions}
                  listRequest={listRequest}
                  stamp={chat.status + chat.events.filter((e) => e.ended).length}
                  show={(index) => change({ index })}
                  open={open}
                  tabs={pane.tabs}
                  tab={pane.tabs[pane.index]}
                  close={() => change({ panel: '' })}
                  quote={(text) => {
                    if (text.startsWith('@')) text = fileReference(text.slice(1), bots)
                    setDraft(draft + (draft ? '\n' : '') + text + ' ')
                    if (innerWidth < 1080) change({ panel: '' })
                    input.current?.focus()
                  }}
                  passing={pane.passing}
                  stick={() => change({ passing: undefined })}
                  keep={keepTabs}
                />
              </Suspense>
            </Guard>
          </div>
        )}
      </div>
    </>
  )
}

// The right side while 「Bot」 is chosen in the sidebar: every Bot, and one at a time to add or edit.
function BotArea({
  bots,
  chat,
  settings,
  side,
  showSide,
  editing,
  edit,
  saved,
}: {
  bots: BotProfile[]
  chat?: Chat
  settings: Settings
  side: boolean
  showSide: () => void
  editing: BotProfile | null | undefined
  edit: (bot: BotProfile | null | undefined) => void
  saved: (list: BotProfile[]) => void
}) {
  return (
    <div className="center bots">
      <Flex component="header" className="head" align="center" gap={4}>
        {!side && <Button type="text" title={t('显示侧栏')} icon={<PanelLeft />} onClick={showSide} />}
        {editing !== undefined && (
          <Button
            type="text"
            title={t('返回 Bot 列表')}
            icon={<ArrowLeft />}
            onClick={() => edit(undefined)}
          />
        )}
        <Typography.Text strong className="title">
          {editing === undefined
            ? 'Bot'
            : editing
              ? t('编辑 @{name}', { name: editing.name })
              : t('新建 Bot')}
        </Typography.Text>
        <span className="grow" />
        {editing === undefined && (
          <Button type="primary" icon={<Plus />} onClick={() => edit(null)}>
            {t('新建 Bot')}
          </Button>
        )}
      </Flex>
      <div className="body">
        {editing === undefined ? (
          <div className="scroll">
            <div className="botlist">
              <Typography.Paragraph type="secondary">
                {t('在会话里输入 @ 加 Bot 的标识，这一轮就交给它处理。')}
              </Typography.Paragraph>
              {bots.map((b) => (
                <Card key={b.id} size="small" hoverable className="botcard" onClick={() => edit(b)}>
                  <Card.Meta
                    avatar={<span className="avatar">{b.avatar || <Bot />}</span>}
                    title={b.display || b.name}
                    description={
                      <>
                        @{b.name} · {b.model || t('跟随会话的模型')}
                        {b.description && <div>{b.description}</div>}
                      </>
                    }
                  />
                  <Button
                    type="text"
                    icon={<Pencil />}
                    title={t('编辑 @{name}', { name: b.name })}
                    aria-label={t('编辑 @{name}', { name: b.name })}
                  />
                </Card>
              ))}
              {!bots.length && (
                <Empty
                  description={t(
                    '还没有 Bot。点右上角「新建 Bot」，可以从代码审查、测试或文档模板开始。',
                  )}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="scroll">
            <div className="botlist wide">
              <BotEditor
                key={editing?.id ?? 'new'}
                chat={chat}
                bot={editing}
                done={saved}
                close={() => edit(undefined)}
                models={[
                  ...new Set(
                    [
                      settings.model || '',
                      ...(chat?.models ?? []).map((m) => m.value),
                      chat?.actualModel || '',
                    ].filter(Boolean),
                  ),
                ]}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function App() {
  const [chats, setChats] = useState<Chat[]>([])
  const [bots, setBots] = useState<BotProfile[]>([])
  // The right side shows a conversation, or the Bot area: its list, or one Bot being edited; the
  // scheduled tasks likewise.
  const [area, show] = useState<'chat' | 'bots' | 'schedules' | 'settings'>(
    switched ? 'settings' : 'chat',
  )
  const [botEditor, editBot] = useState<BotProfile | null>()
  const [tasks, setTasks] = useState<Schedule[]>([])
  const [task, openTask] = useState<string>()
  // Where in the settings to start, when not at the top.
  const [settingsAt, startAt] = useState<{ name?: string }>()
  const [projects, setProjects] = useState<string[]>([])
  const [settings, configure] = useState<Settings>()
  const [id, select] = useState<string>(saved('active', ''))
  const [side, toggle] = useState(innerWidth >= 760)
  // Projects in the sidebar start folded; false marks one that is open.
  const [fold, collapse] = useState<Record<string, boolean>>(saved('fold3', {}))
  // Whether every project is listed, or only the first few.
  const [all, listAll] = useState(false)
  const [menu, pop] = useState<{ id: string; x: number; y: number }>(),
    [rename, edit] = useState<string>(),
    [dialog, modal] = useState<'search' | Chat>()
  const { message } = AntApp.useApp()
  const finder = useRef<InputRef>(null)
  const [query, filter] = useState(''),
    [cursor, point] = useState(0)
  // The runs of scheduled tasks are listed with their task.
  const listable = (c: Chat) => !c.aside || !!c.pinned
  const live = chats.filter(listable)
  const usage = usePlanUsage(chats)
  const roots = [...new Set([...projects, ...live.map(place)])].filter(Boolean)
  const chat = chats.find((c) => c.id === id) ?? live[0]
  const target = chats.find((c) => c.id === menu?.id)
  // The menu can be a project's instead.
  const folder = menu?.id.startsWith('project:') ? menu.id.slice(8) : undefined
  const term = query.trim().toLowerCase()
  const hits = chats
    .filter((c) =>
      [c.title, placeName(place(c)), ...said(c)].some((v) => v.toLowerCase().includes(term)),
    )
    .slice(0, 50)
  function update(c: Chat) {
    setChats((list) => [c, ...list.filter((x) => x.id !== c.id)].sort((a, b) => b.updated - a.updated))
  }
  const patch = (key: string, v: object) => call('update', key, v).catch(report)
  useEffect(() => {
    const fail = (e: Event) => message.error({ content: String((e as CustomEvent).detail), duration: 6 })
    window.addEventListener('fault', fail)
    const opened = (e: Event) => {
      const c = (e as CustomEvent<Chat>).detail
      update(c)
      go(c.id)
    }
    window.addEventListener('openChat', opened)
    const offOpened = window.desktop.opened((key) => go(key))
    const off = window.desktop.subscribe(update)
    const offTasks = window.desktop.schedules((list, gone) => {
      setTasks(list)
      if (gone.length) setChats((chats) => chats.filter((c) => !gone.includes(c.id)))
    })
    call('init')
      .then((d) => {
        configure(d.settings)
        setBots(d.bots)
        setProjects(d.projects)
        setTasks(d.schedules)
        setChats(d.chats.sort((a: Chat, b: Chat) => b.updated - a.updated))
        const open = d.chats.find((c: Chat) => c.id === id) ?? d.chats.find(listable)
        if (open && listable(open)) collapse((f) => ({ [place(open)]: false, ...f }))
      })
      .catch(report)
    const narrow = matchMedia('(max-width:759px)')
    const changed = (e: MediaQueryListEvent) => {
      if (e.matches) toggle(false)
    }
    narrow.addEventListener('change', changed)
    return () => {
      off()
      offTasks()
      offOpened()
      narrow.removeEventListener('change', changed)
      window.removeEventListener('openChat', opened)
      window.removeEventListener('fault', fail)
    }
  }, [])
  function folds(next: Record<string, boolean>) {
    collapse(next)
    save('fold3', next)
  }
  function go(key?: string) {
    if (!key) return
    show('chat')
    select(key)
    save('active', key)
    // Its project opens, so that the conversation is seen in the sidebar.
    const c = chats.find((x) => x.id === key)
    if (c && !c.aside && !c.pinned && fold[place(c)] !== false) folds({ ...fold, [place(c)]: false })
    modal(undefined)
    pop(undefined)
    edit(undefined)
    if (innerWidth < 760) toggle(false)
  }
  // A run of a scheduled task joins the sidebar once the user writes in it, and is to be seen there.
  useEffect(() => {
    if (chat && !chat.aside && !chat.pinned && fold[place(chat)] !== false)
      folds({ ...fold, [place(chat)]: false })
  }, [chat?.aside])
  const known = (dir: string) => {
    if (dir) setProjects((list) => (list.includes(dir) ? list : [dir, ...list]))
    if (dir) folds({ ...fold, [dir]: false })
  }
  // Starts a conversation in a project, outside any for '', or in a folder still to be picked.
  async function add(root?: string) {
    try {
      const dir: string | undefined = root ?? (await call('folder'))
      if (dir === undefined) return
      const c = await call('create', dir)
      known(dir)
      update(c)
      go(c.id)
    } catch (e) {
      report(e)
    }
  }
  // Starts a conversation with a message written elsewhere than in one.
  async function ask(root: string, text: string) {
    const c = await call('ask', root, text)
    known(root)
    update(c)
    go(c.id)
  }
  async function relocate(c: Chat, root?: string) {
    try {
      const dir: string | undefined = root ?? (await call('folder'))
      if (dir === undefined) return
      const { chat: moved, spare } = await call('move', c.id, dir)
      // A blank conversation joins at most one other there, which it replaces unless it holds a draft.
      for (const key of spare as string[]) {
        if (key === id || saved('draft:' + key, '').trim()) continue
        await call('remove', key)
        setChats((list) => list.filter((x) => x.id !== key))
      }
      known(dir)
      update(moved)
      if (c.id !== chat?.id) message.success(t('已移到“{name}”', { name: placeName(dir) }))
    } catch (e) {
      report(e)
    }
  }
  function arrange(next: string[]) {
    setProjects(next)
    call('arrange', next).catch(report)
  }
  function fork(c: Chat) {
    call('fork', c.id)
      .then((copy) => window.dispatchEvent(new CustomEvent('openChat', { detail: copy })))
      .catch(report)
  }
  function search() {
    filter('')
    point(0)
    modal('search')
    pop(undefined)
  }
  function openMenu(e: React.MouseEvent<HTMLElement>, key: string) {
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    pop({
      id: key,
      x: Math.max(4, Math.min(innerWidth - 205, e.type === 'contextmenu' ? e.clientX : r.left)),
      y: Math.max(4, Math.min(innerHeight - 330, e.type === 'contextmenu' ? e.clientY : r.bottom)),
    })
  }
  async function removeChat(c: Chat) {
    try {
      const warning = await call('remove', c.id)
      setChats((list) => list.filter((x) => x.id !== c.id))
      for (const key of ['draft:', 'notes:', 'pane2:', 'scroll:']) localStorage.removeItem(key + c.id)
      if (warning) report(warning)
      if (c.id === chat?.id) go(live.find((x) => x.id !== c.id)?.id)
    } catch (e) {
      report(e)
    }
  }
  type Action = [typeof Pin, string, string, () => void, boolean?]
  const actions: Action[] = target
    ? [
        [
          Pin,
          target.pinned ? t('取消置顶') : t('置顶'),
          'P',
          () => patch(target.id, { pinned: !target.pinned }),
        ],
        [
          Mail,
          unread(target) ? t('标记为已读') : t('标记为未读'),
          'U',
          () => patch(target.id, unread(target) ? { read: true } : { unread: true }),
          running(target),
        ],
        [
          Pencil,
          t('重命名'),
          'R',
          () => {
            edit(target.id)
            toggle(true)
            folds({ ...fold, [place(target)]: false })
          },
        ],
        [GitFork, t('分叉'), 'F', () => fork(target), !target.events.length],
        [Trash2, t('删除'), 'Backspace', () => modal(target)],
      ]
    : folder
      ? [
          [
            ArrowUpToLine,
            t('移到最上面'),
            'T',
            () => arrange([folder, ...roots.filter((root) => root !== folder)]),
            roots[0] === folder,
          ],
        ]
      : []
  function run(action: () => void) {
    pop(undefined)
    action()
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // The search dialog's keys stay here; any other dialog keeps its own.
      if ((dialog && dialog !== 'search') || (dialog !== 'search' && modalOpen())) return
      if (e.isComposing) return
      if (e.key === 'Escape' && (menu || dialog || rename)) {
        pop(undefined)
        modal(undefined)
        edit(undefined)
        return
      }
      if (menu) {
        const a = actions.find((x) => x[2].toLowerCase() === e.key.toLowerCase() && !x[4])
        if (a) {
          e.preventDefault()
          run(a[3])
        }
        return
      }
      if (!e.ctrlKey && !e.metaKey) return
      const cmd = { k: () => search(), n: () => add(''), b: () => toggle(!side) }[e.key.toLowerCase()]
      if (cmd && !dialog && !rename) {
        e.preventDefault()
        cmd()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })
  // Dragging a conversation onto a project moves it there; anywhere outside the projects, out of its
  // own. dragged is the one being dragged, over the place under the pointer. 已置顶 is not a place, so
  // nothing drops on it.
  const [dragged, drag] = useState<Chat>()
  const [over, hover] = useState<string>()
  function dropPlace(e: React.DragEvent) {
    const el = e.target as Element
    const section = el.closest('.ant-menu-item-group')?.querySelector<HTMLElement>('.sectionRow')
    const project = el.closest('.ant-menu-submenu')?.querySelector<HTMLElement>('.groupRow')
    const to =
      project?.dataset.place ?? (section && section.dataset.section !== 'recents' ? undefined : '')
    return dragged && to !== place(dragged) ? to : undefined
  }
  // Dragging a project puts it between two others: moving is the one dragged, gap the row that a line
  // is drawn on, above or below it.
  const [moving, shift] = useState<string>()
  const [gap, aim] = useState<{ root: string; below: boolean }>()
  const inserted = (to: { root: string; below: boolean }) => {
    const rest = roots.filter((root) => root !== moving)
    rest.splice(rest.indexOf(to.root) + Number(to.below), 0, moving!)
    return rest
  }
  function dropGap(e: React.DragEvent) {
    const row = (e.target as Element).closest('.ant-menu-submenu')
    const root = row?.querySelector<HTMLElement>('.groupRow')?.dataset.place
    if (!moving || !row || !root || root === moving) return
    const { top, height } = row.getBoundingClientRect()
    const to = { root, below: e.clientY > top + height / 2 }
    return inserted(to).some((x, i) => x !== roots[i]) ? to : undefined
  }
  // The sidebar's list, laid out as in Codex: what is pinned, the projects (each a submenu that folds)
  // and, under 最近, the conversations outside any project.
  type Entry = NonNullable<MenuProps['items']>[number]
  function thread(c: Chat, pinned: boolean): Entry {
    // Leaving the name box saves, as Enter does; only Escape gives the new name up.
    const saveName = (value: string) => {
      const title = value.trim()
      if (title && title !== titleOf(c)) patch(c.id, { title })
      edit(undefined)
    }
    return {
      key: c.id,
      className: 'thread',
      icon: pinned ? <MessageCircle /> : undefined,
      label:
        rename === c.id ? (
          <Input
            size="small"
            autoFocus
            defaultValue={titleOf(c)}
            aria-label={t('会话名称')}
            maxLength={100}
            onClick={(e) => e.stopPropagation()}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => saveName(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveName(e.currentTarget.value)
              if (e.key === 'Escape') edit(undefined)
            }}
          />
        ) : (
          <span
            className="threadRow"
            title={titleOf(c) + ' · ' + (c.unread ? t('未读') : states[c.status] || '')}
            onContextMenu={(e) => openMenu(e, c.id)}
            onDoubleClick={() => edit(c.id)}
            draggable
            onDragStart={(e) => {
              // Later: changing the page while the drag starts can cancel it.
              setTimeout(() => drag(c))
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('application/x-kiln-session', c.id)
            }}
            onDragEnd={() => {
              drag(undefined)
              hover(undefined)
            }}
          >
            <span className="threadTitle">{titleOf(c)}</span>
            {!!c.background?.length && (
              <Activity
                className="threadTasks"
                aria-label={t('{count} 个后台任务运行中', { count: c.background.length })}
              />
            )}
            <Dot state={dot(c)} />
            <Button
              type="text"
              size="small"
              className="threadMore"
              title={t('管理 {title}', { title: titleOf(c) })}
              icon={<Ellipsis />}
              onClick={(e) => {
                e.stopPropagation()
                openMenu(e, c.id)
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            />
          </span>
        ),
    }
  }
  function project(root: string): Entry {
    const name = basename(root)
    const rows = live.filter((c) => !c.pinned && place(c) === root)
    const open = fold[root] === false
    // A folded project shows the state that most needs the user among its conversations.
    const state = open ? undefined : mark(rows)
    return {
      key: 'project:' + root,
      className:
        [
          over === root && 'dropping',
          moving === root && 'moving',
          gap?.root === root && (gap.below ? 'gapBelow' : 'gapAbove'),
        ]
          .filter(Boolean)
          .join(' ') || undefined,
      icon: open ? <FolderOpen /> : <Folder />,
      label: (
        <span
          className="groupRow"
          title={root}
          data-place={root}
          onContextMenu={(e) => openMenu(e, 'project:' + root)}
          draggable
          onDragStart={(e) => {
            // Later, as for a conversation above.
            setTimeout(() => shift(root))
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('application/x-kiln-project', root)
          }}
          onDragEnd={() => {
            shift(undefined)
            aim(undefined)
          }}
        >
          <span className="threadTitle">{name}</span>
          <Dot state={state} />
          <Button
            type="text"
            size="small"
            title={t('在 {name} 中新建', { name })}
            icon={<Plus />}
            onClick={(e) => {
              e.stopPropagation()
              add(root)
            }}
          />
        </span>
      ),
      children: rows.map((c) => thread(c, false)),
    }
  }
  const section = (key: string, label: string, children: Entry[], action?: React.ReactNode): Entry => ({
    type: 'group',
    key: 'section:' + key,
    label: (
      <span className="sectionRow" data-section={key}>
        <span className="threadTitle">{label}</span>
        {action}
      </span>
    ),
    children,
  })
  function openThread(key: string) {
    const c = chats.find((x) => x.id === key)
    if (!c) return
    if (c.unread) patch(c.id, { read: true })
    go(c.id)
  }
  const pinned = live.filter((c) => c.pinned)
  // The first five projects, and any other that is in use: the open conversation's, or one with a dot.
  const few = roots.filter(
    (root, i) =>
      i < 5 || live.some((c) => place(c) === root && !c.pinned && (c.id === chat?.id || dot(c))),
  )
  const listed = all ? roots : few
  const list: Entry[] = [
    ...(pinned.length
      ? [
          section(
            'pinned',
            t('已置顶'),
            pinned.map((c) => thread(c, true)),
          ),
        ]
      : []),
    ...(roots.length
      ? [
          section('projects', t('项目'), [
            ...listed.map(project),
            ...(few.length < roots.length
              ? [{ key: 'more', className: 'moreRow', label: all ? t('显示更少') : t('显示更多') }]
              : []),
          ]),
        ]
      : []),
    section(
      'recents',
      t('最近'),
      live.filter((c) => !c.pinned && c.loose).map((c) => thread(c, false)),
      <Button
        type="text"
        size="small"
        title={t('新建无项目会话')}
        icon={<Plus />}
        onClick={() => add('')}
      />,
    ),
  ]
  const openSettings = (at?: { name?: string }) => {
    startAt(at)
    show('settings')
  }
  const asking = {
    root: chat ? place(chat) : '',
    projects: roots,
    blocked: usage.blocked && t('额度即将用完'),
  }
  const sharedProps = {
    bots,
    settings: settings!,
    side,
    showSide: () => toggle(true),
    menu: openMenu,
    add,
    projects: roots,
    relocate,
    activate: (c: Chat) => {
      update(c)
      go(c.id)
    },
    prefs: () => openSettings(),
    instructions: (name?: string) => openSettings({ name }),
    blocked: chat?.provider === 'local' ? usage.blocked : undefined,
  }
  return (
    <Layout className="app">
      {side && (
        <Layout.Sider width={252} theme="light" className="side">
          <Flex className="bar" align="center" gap={2}>
            <Button
              type="text"
              title={t('收起侧栏')}
              aria-label={t('隐藏侧边栏')}
              icon={<PanelLeft />}
              onClick={() => toggle(false)}
            />
          </Flex>
          <AntMenu
            className="nav"
            mode="inline"
            selectedKeys={
              area === 'bots'
                ? ['bots']
                : area === 'schedules' || (area === 'chat' && chat && !listable(chat))
                  ? ['schedules']
                  : []
            }
            items={[
              { key: 'new', icon: <SquarePen />, label: t('新建会话'), extra: shortcut('N') },
              { key: 'project', icon: <FolderPlus />, label: t('新建项目') },
              { key: 'search', icon: <Search />, label: t('搜索'), extra: shortcut('K') },
              {
                key: 'schedules',
                icon: <CalendarClock />,
                label: (
                  <span className="threadRow">
                    <span className="threadTitle">{t('定时任务')}</span>
                    <Dot state={mark(chats.filter((c) => c.aside))} />
                  </span>
                ),
              },
              // Bots are out of sight for now, except for those who have made some.
              ...(bots.length ? [{ key: 'bots', icon: <Bot />, label: 'Bot' }] : []),
            ]}
            onClick={({ key }) =>
              (
                ({
                  // Outside any project; the strip above the box picks one. A project's + starts in it.
                  new: () => add(''),
                  project: () => add(),
                  search: () => search(),
                  bots: () => show('bots'),
                  // From one of its runs back to the task; from the task to the list.
                  schedules: () => {
                    openTask(
                      area === 'chat' && chat && !listable(chat)
                        ? chat.schedule
                        : area === 'schedules'
                          ? undefined
                          : task,
                    )
                    show('schedules')
                  },
                }) as Record<string, () => void>
              )[key]?.()
            }
          />
          <div
            className="threads"
            onDragOver={(e) => {
              if (moving) {
                const at = dropGap(e)
                if (at?.root !== gap?.root || at?.below !== gap?.below) aim(at)
                if (at) e.preventDefault()
                return
              }
              const to = dropPlace(e)
              hover(to)
              if (to !== undefined) e.preventDefault()
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
              hover(undefined)
              aim(undefined)
            }}
            onDrop={(e) => {
              if (moving) {
                const at = dropGap(e)
                aim(undefined)
                if (!at) return
                e.preventDefault()
                arrange(inserted(at))
                return
              }
              const to = dropPlace(e)
              hover(undefined)
              if (to === undefined) return
              e.preventDefault()
              void relocate(dragged!, to)
            }}
          >
            <AntMenu
              mode="inline"
              inlineIndent={12}
              selectedKeys={area === 'chat' && chat ? [chat.id] : []}
              openKeys={listed.filter((root) => fold[root] === false).map((root) => 'project:' + root)}
              onOpenChange={(keys) =>
                folds({
                  ...fold,
                  ...Object.fromEntries(listed.map((root) => [root, !keys.includes('project:' + root)])),
                })
              }
              items={list}
              onClick={({ key }) => (key === 'more' ? listAll(!all) : openThread(key))}
            />
            {dragged && !dragged.loose && (
              <div className={'moveOut' + (over === '' ? ' dropping' : '')}>{t('移出项目')}</div>
            )}
          </div>
          <Flex className="foot" align="center" gap={2}>
            <Button
              className={'prefs' + (area === 'settings' ? ' on' : '')}
              type="text"
              icon={<Gear />}
              onClick={() => openSettings()}
            >
              {t('设置')}
            </Button>
            <Usage usage={usage} />
          </Flex>
        </Layout.Sider>
      )}
      {side && <div className="shade" onClick={() => toggle(false)} />}
      {!settings ? (
        <div className="center">
          <Spin className="loading" description={t('正在载入…')} />
        </div>
      ) : area === 'settings' ? (
        <SettingsPage
          settings={settings}
          update={configure}
          side={side}
          showSide={() => toggle(true)}
          instructions={settingsAt}
          askInstruction={
            <Ask
              {...asking}
              label={t('让 Claude 写指令')}
              hint={t(
                '说一句，让 Claude 来写。例如：测试机是 test.example.com，用本机密钥登录，多人共用，只动自己的容器。要改已有的，也在这里说。',
              )}
              send={(root, text) => ask(root, t('帮我设置 Kiln 的指令：{text}', { text }))}
            />
          }
        />
      ) : area === 'schedules' ? (
        <SchedulesPage
          tasks={tasks}
          chats={chats}
          projects={roots}
          settings={settings}
          root={chat ? place(chat) : ''}
          side={side}
          showSide={() => toggle(true)}
          current={task}
          select={openTask}
          open={openThread}
          ask={
            <Ask
              {...asking}
              label={t('让 Claude 设置定时任务')}
              hint={t(
                '说一句，让 Claude 来设置。例如：每个工作日早上 9 点看一遍昨天的提交，有问题告诉我。要改已有的，也在这里说。',
              )}
              send={(root, text) => ask(root, t('帮我设置定时任务：{text}', { text }))}
            />
          }
        />
      ) : area === 'bots' ? (
        <BotArea
          bots={bots}
          chat={chat}
          settings={settings}
          side={side}
          showSide={() => toggle(true)}
          editing={botEditor}
          edit={editBot}
          saved={(list) => {
            setBots(list)
            editBot(undefined)
          }}
        />
      ) : chat ? (
        <Conversation key={chat.id} chat={chat} shared={sharedProps} />
      ) : (
        <div className="center">
          <Flex component="header" className="head" align="center" gap={4}>
            {!side && (
              <Button
                type="text"
                title={t('显示侧栏')}
                icon={<PanelLeft />}
                onClick={() => toggle(true)}
              />
            )}
            <Typography.Text strong className="title">
              {t('新会话')}
            </Typography.Text>
          </Flex>
          <Result
            className="welcome"
            icon={<FolderOpen size={48} />}
            title={t('从一个项目开始')}
            subTitle={
              <>
                {t('打开本地文件夹，与 Claude 一起阅读、修改和审查代码。')}
                <br />
                {settings.cli ? t('已检测到本机 Claude Code') : t('请先安装 Claude Code')}
              </>
            }
            extra={[
              <Button key="open" type="primary" icon={<FolderOpen />} onClick={() => add()}>
                {t('打开项目')}
              </Button>,
              <Button key="loose" onClick={() => add('')}>
                {t('不选项目，直接开始')}
              </Button>,
            ]}
          />
        </div>
      )}
      {menu && actions.length > 0 && (
        <Dropdown
          key={menu.id + menu.x + ',' + menu.y}
          open
          // Not the default, hover, which closes the menu as soon as the mouse is beside it.
          trigger={['click']}
          rootClassName="rowMenu"
          onOpenChange={(open) => !open && pop(undefined)}
          menu={{
            items: actions.flatMap(([Icon, label, k, , disabled]) => {
              const item = {
                key: k,
                label,
                icon: <Icon />,
                extra: k,
                disabled,
                danger: k === 'Backspace',
              }
              if (!target || k !== 'Backspace') return [item]
              const move = {
                key: 'move',
                label: t('移动到项目'),
                icon: <Folder />,
                disabled: running(target),
                popupClassName: 'placeMenu',
                children: placeItems(roots, place(target)),
              }
              return [move, item]
            }),
            onClick: ({ key }) => {
              const root = placeOf(key)
              run(root === null ? actions.find((a) => a[2] === key)![3] : () => relocate(target!, root))
            },
          }}
        >
          <span className="menuAnchor" style={{ left: menu.x, top: menu.y }} />
        </Dropdown>
      )}
      <Modal
        open={dialog === 'search'}
        title={null}
        footer={null}
        closable={false}
        width={580}
        rootClassName="searchModal"
        onCancel={() => modal(undefined)}
        afterOpenChange={(open) => open && finder.current?.focus()}
        destroyOnHidden
      >
        <Input
          ref={finder}
          autoFocus
          variant="borderless"
          prefix={<Search />}
          placeholder={t('搜索会话')}
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            point(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && hits[cursor]) {
              go(hits[cursor].id)
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const n = Math.max(0, Math.min(hits.length - 1, cursor + (e.key === 'ArrowUp' ? -1 : 1)))
              point(n)
              document.querySelectorAll('.hit')[n]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        <div className="results">
          {hits.map((c, i) => (
            <button
              key={c.id}
              className={'hit ' + (i === cursor ? 'chosen' : '')}
              onMouseMove={() => point(i)}
              onClick={() => {
                go(c.id)
              }}
            >
              <CodeXml />
              <span>
                <Match value={titleOf(c)} term={term} />
                <small>
                  {placeName(place(c))}{' '}
                  {term && (
                    <Match
                      value={(said(c).find((v) => v.toLowerCase().includes(term)) || '').slice(0, 160)}
                      term={term}
                    />
                  )}
                </small>
              </span>
              {i === cursor && <CornerDownLeft />}
            </button>
          ))}
          {!hits.length && <small>{t('没有匹配的会话')}</small>}
        </div>
      </Modal>
      <Modal
        open={!!dialog && dialog !== 'search'}
        title={t('删除会话？')}
        width={440}
        rootClassName="deleteSession"
        okText={t('删除')}
        cancelText={t('取消')}
        okButtonProps={{ danger: true }}
        onCancel={() => modal(undefined)}
        onOk={() => {
          const c = dialog as Chat
          modal(undefined)
          void removeChat(c)
        }}
      >
        {dialog && dialog !== 'search' && (
          <>
            {t('将永久删除“{title}”的消息记录和本机保存的 Claude Code 会话历史，项目文件不受影响。', {
              title: titleOf(dialog),
            })}
            {(running(dialog) || !!dialog.background?.length) && t('正在执行的任务会先停止。')}
            {t('此操作无法撤销。')}
          </>
        )}
      </Modal>
    </Layout>
  )
}
createRoot(document.getElementById('root')!).render(
  <Theme>
    <Guard whole>
      <App />
    </Guard>
  </Theme>,
)

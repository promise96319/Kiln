import type React from 'react'
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  Maximize2,
  Minimize2,
  RefreshCw,
  FolderOpen,
  Globe,
  X,
  Eye,
  Code2,
  ListTree,
  Search,
  AtSign,
  FileDiff,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Rows2,
  Columns2,
  FlaskConicalOff,
  TableOfContents,
} from 'lucide-react'
import {
  Button,
  Dropdown,
  Empty,
  Flex,
  Image,
  Input,
  Segmented,
  Spin,
  Tabs,
  Tooltip,
  Tree,
  Typography,
  type TreeDataNode,
} from 'antd'
import Worker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker'
import { editor, paint } from './colorize'
import { Paper, useLook } from './theme'
import { Mark } from './Markdown'
import { Lines } from './Tools'
import { FileIcon } from './FileIcon'
import { InstructionPicks } from './Instructions'
import { isSide, matcher, plainWords } from '../shared/filter.mjs'
import { Marked, folder } from './Marked'
import { call, basename, report, saved, save, tabId, type Entry, type Tab } from './types'
import { t } from './i18n'
const mac = navigator.platform.startsWith('Mac')

// The file panel: open files as tabs, the file or its changes, and beside it the project tree,
// the changed files, or what the filter box finds.
Object.assign(self, { MonacoEnvironment: { getWorker: () => new Worker() } })
type Content = { image?: string; text?: string }
// fragments: only the replaced passages and what replaced them, without the rest of the file;
// missing: how many of the turn's calls on the file could not be shown.
type Data = { previous?: Content; current?: Content; fragments?: boolean; missing?: number }
type Open = (path: string, diff?: boolean, line?: number, passing?: boolean) => void
type Hit = { line: number; text: string; at: number; length: number }
type Found = {
  files: { path: string; name: string; hits: Hit[]; more: boolean }[]
  total: number
  capped: boolean
}
type Spot = { path: string; x: number; y: number }
type Node = TreeDataNode & { key: string; children?: Node[] }
const hint = (text: string) => (
  <Typography.Text type="secondary" className="hint">
    {text}
  </Typography.Text>
)
// A right click on a file asks for its menu.
const rightClick = (menu: (spot: Spot) => void) => ({
  onRightClick: ({ event, node }: { event: React.MouseEvent; node: TreeDataNode }) => {
    if (!node.isLeaf) return
    event.preventDefault()
    menu({ path: String(node.key), x: event.clientX, y: event.clientY })
  },
})

// The project folders, read one folder at a time as they open. Open folders are remembered, and what
// has been read is read again, in place, whenever fresh changes.
function FolderTree({
  id,
  fresh,
  current,
  open,
  menu,
}: {
  id: string
  fresh: string
  current?: string
  open: Open
  menu: (spot: Spot) => void
}) {
  // What each folder read so far holds, by its path; '' is the project itself.
  const [folders, set] = useState<Record<string, Entry[]>>({})
  const [error, fail] = useState('')
  const [expanded, expand] = useState<string[]>(() => saved('expanded:' + id, []))
  const load = (dir: string) =>
    call('tree', id, dir).then((list: Entry[]) => set((all) => ({ ...all, [dir]: list })))
  useEffect(() => {
    load('').then(
      () => fail(''),
      (e) => fail(e.message),
    )
    for (const dir of Object.keys(folders))
      // A folder that is gone is no longer listed by its parent either.
      if (dir) load(dir).catch(() => set(({ [dir]: _, ...rest }) => rest))
  }, [id, fresh])
  const nodes = (dir: string): Node[] | undefined =>
    folders[dir]?.map((e) => ({
      key: e.path,
      title: e.name ?? basename(e.path),
      isLeaf: !e.dir,
      children: e.dir ? nodes(e.path) : undefined,
    }))
  const top = nodes('')
  if (error || !top?.length) return hint(error || (!top ? t('正在读取…') : t('空目录')))
  return (
    <Tree.DirectoryTree
      treeData={top}
      switcherIcon={<ChevronDown />}
      icon={({ eventKey, isLeaf }: { eventKey?: string; isLeaf?: boolean }) => (
        <FileIcon path={eventKey ?? ''} dir={!isLeaf} />
      )}
      expandedKeys={expanded}
      selectedKeys={current ? [current] : []}
      loadData={({ key }) =>
        load(String(key)).catch(() => set((all) => ({ ...all, [String(key)]: [] })))
      }
      onExpand={(keys) => {
        const next = keys.map(String)
        expand(next)
        save('expanded:' + id, next)
      }}
      onSelect={(_, { node }) => node.isLeaf && open(String(node.key), false, undefined, true)}
      onDoubleClick={(_, node) => node.isLeaf && open(String(node.key))}
      {...rightClick(menu)}
    />
  )
}

// What the filter boxes take (shared/filter.mjs).
const syntax = t('可用 *.ts、src/**、{a,b}；! 开头为排除；空格表示同时满足，逗号表示任意一个')
// How a changed file differs from the last commit; an ordinary edit needs no word beside its counts.
const kinds: Record<string, [string, 'success' | 'danger' | 'warning' | 'secondary']> = {
  added: [t('新增##change'), 'success'],
  deleted: [t('删除##change'), 'danger'],
  renamed: [t('改名##change'), 'secondary'],
  conflict: [t('冲突##change'), 'warning'],
}
// Files whose names match the filter, or the files Git sees as changed: one level, no folders.
function FileList({
  id,
  fresh,
  term,
  diff,
  brief = false,
  whole,
  current,
  open,
  menu,
  first,
}: {
  id: string
  // Changes when files may have changed: the list is then read again without being cleared.
  fresh: string
  term: string
  diff: boolean
  // Leaves out tests and generated files, and says how many; whole brings them back.
  brief?: boolean
  whole?: () => void
  current?: string
  open: Open
  menu: (spot: Spot) => void
  // Told what Enter in the filter box would open.
  first: (path?: string) => void
}) {
  // The changed files are all read, and narrowed down here as the filter is typed.
  const asked = diff ? '' : term
  const [items, set] = useState<Entry[]>()
  const [error, fail] = useState('')
  const shown = useRef('')
  useEffect(() => {
    let live = true
    const wanted = JSON.stringify([id, asked, diff])
    if (shown.current !== wanted) {
      shown.current = wanted
      set(undefined)
      fail('')
    }
    const timer = setTimeout(
      () =>
        call(diff ? 'changes' : 'search', id, asked)
          .then((v: Entry[]) => {
            if (!live) return
            set(v)
            fail('')
          })
          .catch((e) => {
            if (live) fail(diff ? t('更改功能需要 Git 仓库') : e.message)
          }),
      asked ? 180 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, asked, diff, fresh])
  const matching = useMemo(() => {
    const picks = matcher(term)
    return diff ? items?.filter((f) => picks(f.path)) : items
  }, [diff, items, term])
  const rows = useMemo(
    () => (brief ? matching?.filter((f) => !isSide(f.path)) : matching),
    [brief, matching],
  )
  const hidden = (matching?.length ?? 0) - (rows?.length ?? 0)
  useEffect(() => {
    first(term ? rows?.[0]?.path : undefined)
  }, [rows, term])
  // What to mark in a text: of several words, the first that is there.
  const words = plainWords(term)
  const mark = (text: string) => words.find((w) => text.toLowerCase().includes(w.toLowerCase()))
  // The open one stays in view, also when opening it left the list less room.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      list.current?.querySelector('.ant-tree-treenode-selected')?.scrollIntoView({ block: 'nearest' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [current, rows])
  const left = hidden > 0 && (
    <Typography.Text type="secondary" className="hint">
      {t('已隐藏 {count} 个测试或生成的文件', { count: hidden })}{' '}
      <Typography.Link onClick={whole}>{t('显示')}</Typography.Link>
    </Typography.Text>
  )
  if (error || !rows?.length)
    return (
      (!error && left) ||
      hint(
        error ||
          (!rows ? t('正在读取…') : diff && !items?.length ? t('工作区没有变更') : t('找不到匹配文件')),
      )
    )
  return (
    <div ref={list}>
      <Tree
        blockNode
        className="flat"
        treeData={rows.map((f) => ({ key: f.path, isLeaf: true, title: f.path, entry: f }))}
        selectedKeys={current ? [current] : []}
        titleRender={(n) => {
          // A row that left the list (a file committed or reverted) is still drawn while it folds
          // away, so it carries its own entry instead of being looked up in the new list.
          const f = n.entry
          const [word, tone] = kinds[f.kind ?? ''] ?? []
          return (
            <Flex
              gap={6}
              align="center"
              className="entry"
              title={(f.from ? f.from + ' → ' : '') + f.path}
            >
              <FileIcon path={f.path} />
              <span className="name">
                <Marked text={basename(f.path)} term={mark(basename(f.path)) ?? words[0] ?? ''} />
              </span>
              <Typography.Text type="secondary" ellipsis className="folder">
                <Marked text={folder(f.path)} term={mark(folder(f.path)) ?? ''} />
              </Typography.Text>
              {word && (
                <Typography.Text type={tone} className="kind">
                  {word}
                </Typography.Text>
              )}
              <Lines {...f} />
            </Flex>
          )
        }}
        onSelect={(_, { node }) => open(String(node.key), diff, undefined, true)}
        onDoubleClick={(_, node) => open(String(node.key), diff)}
        {...rightClick(menu)}
      />
      {left}
    </div>
  )
}

// What a "?" in the filter box finds: lines of text, under the file they are in.
function Matches({ id, text, open }: { id: string; text: string; open: Open }) {
  const [found, set] = useState<Found>()
  const [error, fail] = useState('')
  const [options, choose] = useState({ exact: false, word: false, regex: false })
  const [within, limit] = useState('')
  useEffect(() => {
    let live = true
    fail('')
    if (!text) return set(undefined)
    const timer = setTimeout(
      () =>
        call('grep', id, text, { ...options, within })
          .then((v) => {
            if (live) set(v)
          })
          .catch((e) => {
            if (live) fail(e.message)
          }),
      250,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, text, options, within])
  const switches: [keyof typeof options, string, string][] = [
    ['exact', 'Aa', t('区分大小写')],
    ['word', 'ab', t('全词匹配')],
    ['regex', '.*', t('正则表达式')],
  ]
  const nodes: Node[] =
    found?.files.map((f) => ({
      key: f.path,
      title: (
        <Flex gap={6} align="center" className="entry" title={f.path}>
          <FileIcon path={f.path} />
          <span className="name">{f.name}</span>
          <Typography.Text type="secondary" ellipsis className="folder">
            {folder(f.path)}
          </Typography.Text>
        </Flex>
      ),
      children: [
        ...f.hits.map((hit) => ({
          key: f.path + '\n' + hit.line,
          isLeaf: true,
          className: 'hit',
          title: (
            <Flex gap={8} className="entry">
              <Typography.Text type="secondary">{hit.line}</Typography.Text>
              <Typography.Text ellipsis>
                {hit.text.slice(0, hit.at)}
                <mark>{hit.text.slice(hit.at, hit.at + hit.length)}</mark>
                {hit.text.slice(hit.at + hit.length)}
              </Typography.Text>
            </Flex>
          ),
        })),
        ...(f.more
          ? [
              {
                key: f.path + '\nmore',
                isLeaf: true,
                selectable: false,
                title: hint(t('此文件中有更多匹配项')),
              },
            ]
          : []),
      ],
    })) ?? []
  return (
    <>
      <Input
        allowClear
        size="small"
        className="within"
        placeholder={t('在哪些文件里找，如 src/**/*.ts')}
        title={syntax}
        value={within}
        onChange={(e) => limit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !within || e.nativeEvent.isComposing) return
          limit('')
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      <Flex align="center" gap={2} className="found">
        <Typography.Text type="secondary" ellipsis className="grow">
          {error ||
            (!text
              ? t('输入要在文件内容里找的文字')
              : !found
                ? t('正在搜索…')
                : t('{count} 处匹配', { count: found.total + (found.capped ? '+' : '') }))}
        </Typography.Text>
        {switches.map(([key, label, name]) => (
          <Tooltip key={key} title={name}>
            <Button
              size="small"
              type={options[key] ? 'primary' : 'text'}
              aria-label={name}
              aria-pressed={options[key]}
              onClick={() => choose({ ...options, [key]: !options[key] })}
            >
              {label}
            </Button>
          </Tooltip>
        ))}
      </Flex>
      {!!nodes.length && (
        <Tree
          key={JSON.stringify([text, options, within, found?.total])}
          blockNode
          defaultExpandAll
          treeData={nodes}
          selectedKeys={[]}
          onSelect={(_, { node }) => {
            const [path, line] = String(node.key).split('\n')
            const file = found!.files.find((f) => f.path === path)!
            open(path, false, line ? Number(line) : file.hits[0]?.line, true)
          }}
        />
      )}
    </>
  )
}

const languages: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  md: 'markdown',
  py: 'python',
  rs: 'rust',
  sh: 'shell',
  json: 'javascript',
}
// One place where a file differs: where it is drawn, in pixels from the top of the text, and its line.
type Place = { kind: 'insert' | 'delete' | 'modify'; line: number; top: number; bottom: number }
type Code = ReturnType<typeof editor.create>
function placesOf(
  code: Code,
  changes: ReturnType<ReturnType<typeof editor.createDiffEditor>['getLineChanges']>,
) {
  const last = code.getModel()?.getLineCount() ?? 0
  // Removed lines take room between the lines of the new file, which the line's top does not count in.
  const under = (line: number) =>
    line < last ? code.getTopForLineNumber(line + 1) : code.getContentHeight()
  return (changes ?? []).map((c): Place => {
    const gone = !c.modifiedEndLineNumber
    const line = c.modifiedStartLineNumber
    return {
      kind: gone ? 'delete' : c.originalEndLineNumber ? 'modify' : 'insert',
      line: Math.max(1, line),
      top: gone ? (line ? code.getBottomForLineNumber(line) : 0) : code.getTopForLineNumber(line, true),
      bottom: gone ? under(line) : code.getBottomForLineNumber(c.modifiedEndLineNumber),
    }
  })
}
const isPage = (file: string) => /\.html?$/i.test(file)
const nothing: Data = {}
// A page of the project, running as in a browser. It is loaded again when a file it uses has changed,
// and stays as it is, with what was typed or scrolled in it, when none has.
function Page({
  id,
  path,
  fresh,
  revision,
}: {
  id: string
  path: string
  fresh: string
  revision: number
}) {
  const [url, set] = useState('')
  const [load, again] = useState(0)
  const [error, fail] = useState('')
  // The source file the page asked for, which no browser runs as it is.
  const [source, need] = useState('')
  // The last press of the refresh button that was answered: a new one loads the page in any case.
  const answered = useRef<number>(undefined)
  useEffect(() => {
    let live = true
    call('page', id, path, answered.current !== revision).then(
      (page: { url: string; stale: boolean }) => {
        if (!live) return
        answered.current = revision
        fail('')
        set(page.url)
        if (page.stale) {
          need('')
          again((n) => n + 1)
        }
      },
      (e) => live && fail(e.message),
    )
    return () => {
      live = false
    }
  }, [id, path, fresh, revision])
  if (error) return hint(error)
  if (!url) return <Spin className="hint" />
  // The page is on an address of its own, so its scripts reach neither Kiln's window nor its bridge.
  return (
    <>
      {source && (
        <Typography.Text type="secondary" className="fragments">
          {t(
            '这个页面还没有构建：它要用的 {file} 浏览器不能直接运行，所以页面可能是空白的。请打开构建后生成的页面。',
            { file: source },
          )}
        </Typography.Text>
      )}
      <iframe
        key={load}
        className="page"
        title={path}
        src={url}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        allow="clipboard-write"
        onLoad={() =>
          call('page', id, path).then(
            (page: { source?: string }) => need(page.source ?? ''),
            () => {},
          )
        }
      />
    </>
  )
}
function Preview({
  id,
  tab,
  data,
  error,
  fresh,
  revision,
  quote,
  browse,
  reveal,
}: {
  id: string
  tab: Tab
  data: Data
  // Why the source cannot be shown; the page itself may still be.
  error: string
  fresh: string
  revision: number
  quote: (value: string) => void
  browse: () => void
  reveal: () => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const { palette } = useLook()
  const [inline, setInline] = useState(saved('diffInline', true))
  // Markdown opens as the document it describes, and HTML as the page it is, unless a line is asked for.
  const [source, setSource] = useState(!/\.md$/i.test(tab.path) && !(isPage(tab.path) && !tab.line))
  useEffect(() => {
    if (tab.line && isPage(tab.path)) setSource(true)
  }, [tab])
  const [selection, select] = useState('')
  const ext = tab.path.split('.').pop()!.toLowerCase()
  const md = ext === 'md' && !tab.diff
  const html = isPage(tab.path) && !tab.diff
  const image = data.current?.image || data.previous?.image
  const value = data.current?.text || ''
  const before = data.previous?.text || ''
  // A file that is all new or all gone has no other side: it is shown whole, in the colour of its lines.
  const whole = !tab.diff ? '' : !before ? 'insert' : !value ? 'delete' : ''
  // Where the reader was, for when the same file is drawn again after a change.
  const place = useRef<number>(undefined)
  // Every place the file differs, how tall the text is, and which of the places the reader is at.
  const [places, locate] = useState<{ list: Place[]; height: number }>({ list: [], height: 1 })
  const [at, reach] = useState(0)
  const shown = useRef<Code>(undefined)
  // Until when scrolling comes from a jump, which has already said where it goes.
  const jumping = useRef(0)
  // The place to go back to when the same change is drawn in one column instead of two, or the reverse:
  // lines wrap differently there, so how far it was scrolled says nothing.
  const stay = useRef<number>(undefined)
  function bring(code: Code, list: Place[], index: number) {
    const { top, bottom } = list[index]
    // A short change goes to the middle, a long one starts near the top.
    const room = code.getLayoutInfo().height - (bottom - top)
    jumping.current = Date.now() + 500
    reach(index)
    code.setScrollTop(Math.max(0, top - Math.max(40, room / 2)))
  }
  function jump(to: number) {
    const count = places.list.length
    if (shown.current && count) bring(shown.current, places.list, (to + count) % count)
  }
  useEffect(() => {
    if (!container.current) return
    const lang = languages[ext] || ext
    const count = (text: string) => text.split('\n').length
    const options = {
      automaticLayout: true,
      readOnly: true,
      domReadOnly: true,
      minimap: { enabled: false },
      fontSize: 13,
      scrollBeyondLastLine: false,
      // The two columns of a change need a gap between their numbers.
      lineNumbersMinChars: Math.max(3, String(Math.max(...[before, value].map(count))).length + 1),
      theme: paint(palette),
      padding: { top: 12, bottom: 12 },
      // Room between the line numbers with their signs and the text.
      lineDecorationsWidth: 18,
      renderLineHighlight: 'none' as const,
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: {
        vertical: 'visible' as const,
        verticalScrollbarSize: 12,
        verticalSliderSize: 8,
        horizontalScrollbarSize: 12,
        horizontalSliderSize: 8,
        useShadows: false,
      },
      links: false,
      contextmenu: false,
      stickyScroll: { enabled: false },
      lineNumbers: data.fragments ? ('off' as const) : ('on' as const),
    }
    const original = editor.createModel(before, lang)
    const modified = editor.createModel(value, lang)
    const side = tab.diff && !whole
    const diff = side
      ? editor.createDiffEditor(container.current, {
          ...options,
          renderSideBySide: !inline,
          useInlineViewWhenSpaceIsLimited: false,
          renderOverviewRuler: false,
          renderGutterMenu: false,
          renderMarginRevertIcon: false,
          wordWrap: 'on',
          diffWordWrap: 'on',
        })
      : null
    diff?.setModel({ original, modified })
    const code =
      diff?.getModifiedEditor() ??
      editor.create(container.current, {
        ...options,
        wordWrap: whole ? 'on' : 'off',
        model: whole === 'delete' ? original : modified,
      })
    if (whole) {
      const text = whole === 'delete' ? before : value
      code.createDecorationsCollection([
        {
          range: {
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: Math.max(1, text.replace(/\n$/, '').split('\n').length),
            endColumn: 1,
          },
          options: { isWholeLine: true, className: 'line-' + whole, marginClassName: 'gutter-' + whole },
        },
      ])
    }
    shown.current = code
    let list: Place[] = []
    // Where things are drawn moves as lines wrap and removed lines are put in.
    const measure = () => {
      if (!diff) return
      list = placesOf(code, diff.getLineChanges())
      locate({ list, height: Math.max(code.getContentHeight(), code.getLayoutInfo().height) })
    }
    locate({ list, height: 1 })
    const follow = [
      code.onDidContentSizeChange(measure),
      code.onDidLayoutChange(measure),
      code.onDidScrollChange((e) => {
        if (!e.scrollTopChanged || Date.now() < jumping.current) return
        // The line that counts as read goes down the view as the text is scrolled, so that the first and
        // the last place are both reached.
        const { height } = code.getLayoutInfo()
        const line = e.scrollTop + height * (e.scrollTop / Math.max(1, e.scrollHeight - height))
        reach(Math.max(0, list.filter((p) => p.top < line).length - 1))
      }),
      ...(diff ? [diff.onDidUpdateDiff(measure)] : []),
    ]
    // The differences are worked out a moment later; the first one is then brought into view.
    let working = !!diff
    const settle = diff?.onDidUpdateDiff(() => {
      settle?.dispose()
      working = false
      measure()
      if (stay.current !== undefined && list[stay.current]) bring(code, list, stay.current)
      // Not Monaco's own way there: it moves the cursor, which fails when the file is left right after.
      else if (place.current === undefined) list.length && bring(code, list, 0)
      else code.setScrollTop(place.current)
      stay.current = undefined
    })
    if (place.current !== undefined) code.setScrollTop(place.current)
    else if (tab.line) {
      code.setPosition({ lineNumber: tab.line, column: 1 })
      code.revealLineInCenter(tab.line)
    }
    select('')
    const listen = code.onDidChangeCursorSelection((e) =>
      select(
        e.selection.isEmpty()
          ? ''
          : '@' +
              tab.path +
              (data.fragments
                ? ''
                : '#L' + e.selection.startLineNumber + '-L' + e.selection.endLineNumber) +
              '\n' +
              code.getModel()!.getValueInRange(e.selection),
      ),
    )
    return () => {
      place.current = code.getScrollTop()
      listen.dispose()
      settle?.dispose()
      follow.forEach((f) => f.dispose())
      shown.current = undefined
      ;(diff ?? code).dispose()
      // Monaco fails when the texts go while it still compares them, which it does for 5 seconds at most.
      setTimeout(
        () => {
          original.dispose()
          modified.dispose()
        },
        working ? 6000 : 0,
      )
    }
  }, [tab, data, inline, source, palette])
  return (
    <>
      <Flex align="center" gap={2} className="bar">
        <Flex gap={8} align="baseline" className="where grow" title={tab.path}>
          <span className="name">{basename(tab.path)}</span>
          <Typography.Text type="secondary" ellipsis className="folder">
            {folder(tab.path)}
          </Typography.Text>
        </Flex>
        {!!places.list.length && (
          <Flex align="center" className="steps">
            <Button
              type="text"
              size="small"
              title={t('上一处改动')}
              icon={<ChevronUp />}
              onClick={() => jump(at - 1)}
            />
            <Typography.Text type="secondary">
              {Math.min(at, places.list.length - 1) + 1}/{places.list.length}
            </Typography.Text>
            <Button
              type="text"
              size="small"
              title={t('下一处改动')}
              icon={<ChevronDown />}
              onClick={() => jump(at + 1)}
            />
          </Flex>
        )}
        {tab.diff && !image && !whole && (
          <Segmented
            size="small"
            value={inline ? 'inline' : 'side'}
            onChange={(v) => {
              stay.current = at
              setInline(v === 'inline')
              save('diffInline', v === 'inline')
            }}
            options={[
              { value: 'inline', icon: <Rows2 />, title: t('行内') },
              { value: 'side', icon: <Columns2 />, title: t('并排') },
            ]}
          />
        )}
        {(md || html) && (
          <Segmented
            size="small"
            value={source ? 'source' : 'preview'}
            onChange={(v) => setSource(v === 'source')}
            options={[
              { value: 'preview', icon: <Eye />, title: t('预览') },
              { value: 'source', icon: <Code2 />, title: t('源码') },
            ]}
          />
        )}
        <Button
          type="text"
          size="small"
          title={t('添加到对话')}
          icon={<AtSign />}
          onClick={() => quote(selection || '@' + tab.path)}
        >
          {selection ? t('引用选段') : null}
        </Button>
        {isPage(tab.path) && (
          <Button
            type="text"
            size="small"
            title={t('在浏览器中打开')}
            icon={<Globe />}
            onClick={browse}
          />
        )}
        <Button
          type="text"
          size="small"
          title={mac ? t('在访达中显示') : t('在资源管理器中显示')}
          icon={<FolderOpen />}
          onClick={reveal}
        />
      </Flex>
      {data.fragments && (
        <Typography.Text type="secondary" className="fragments">
          {data.missing
            ? t(
                '这一轮没有存下完整文件，只显示改动的片段，片段之间以 ⋯ 隔开；另有 {count} 处改动的记录已不存在。',
                {
                  count: data.missing,
                },
              )
            : t('这一轮没有存下完整文件，只显示改动的片段，片段之间以 ⋯ 隔开。')}
        </Typography.Text>
      )}
      {image ? (
        <div className="scroll pictures">
          {data.previous?.image && (
            <>
              <Typography.Text type="secondary">{t('原图')}</Typography.Text>
              <Image src={data.previous.image} />
            </>
          )}
          {data.current?.image && <Image src={data.current.image} />}
        </div>
      ) : md && !source ? (
        <Doc text={value} />
      ) : html && !source ? (
        <Page id={id} path={tab.path} fresh={fresh} revision={revision} />
      ) : error ? (
        hint(error)
      ) : (
        <div
          className="editing"
          onPointerLeave={(e) => e.currentTarget.classList.remove('held')}
          onPointerMove={(e) => {
            // The marks lie over the slider, which can still be dragged where they meet.
            const slider = shown.current
              ?.getContainerDomNode()
              .querySelector('.scrollbar.vertical > .slider')
              ?.getBoundingClientRect()
            e.currentTarget.classList.toggle(
              'held',
              !!slider && e.clientY >= slider.top && e.clientY <= slider.bottom,
            )
          }}
        >
          <div className="editor" ref={container} />
          {!!places.list.length && (
            <div className="places">
              {places.list.map((p, i) => (
                <button
                  type="button"
                  key={i}
                  className={p.kind + (i === at ? ' here' : '')}
                  title={t('第 {line} 行的改动', { line: p.line })}
                  style={{
                    top: (p.top / places.height) * 100 + '%',
                    height: ((p.bottom - p.top) / places.height) * 100 + '%',
                  }}
                  onClick={() => jump(i)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}

// A heading, known by its text and those it stands under, so that a file saved again keeps what is folded.
type Heading = { text: string; key: string; parents: string[] }
function outlineOf(found: { text: string; level: number }[]) {
  const above: { level: number; key: string }[] = []
  const seen = new Map<string, number>()
  return found.map(({ text, level }): Heading => {
    while (above.length && above[above.length - 1].level >= level) above.pop()
    const parents = above.map((h) => h.key)
    const path = [...parents.slice(-1), text].join('\n')
    const nth = seen.get(path) ?? 0
    seen.set(path, nth + 1)
    const key = path + '\t' + nth
    above.push({ level, key })
    return { text, key, parents }
  })
}
// A Markdown file as it reads, with its headings in a box over the top right corner that a button opens
// and closes. The box lies on the text, so that the text keeps its width.
function Doc({ text }: { text: string }) {
  const scroll = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(saved('outline', false))
  const [list, setList] = useState<Heading[]>([])
  const [folded, fold] = useState<ReadonlySet<string>>(new Set())
  const [here, reach] = useState(0)
  // Until when scrolling comes from a click in the box, which has already said where it goes.
  const jumping = useRef(0)
  const headings = () => [
    ...scroll.current!.querySelectorAll<HTMLElement>(
      '.markdown :is(h1, h2, h3, h4, h5, h6):not(.footnotes-name)',
    ),
  ]
  const topOf = (el: HTMLElement) =>
    el.getBoundingClientRect().top - scroll.current!.getBoundingClientRect().top
  function follow() {
    if (Date.now() < jumping.current) return
    const { scrollTop, scrollHeight, clientHeight } = scroll.current!
    // The line that counts as read goes down the view as the text is scrolled, so that the last headings
    // are reached too.
    const line = 24 + clientHeight * (scrollTop / Math.max(1, scrollHeight - clientHeight))
    reach(Math.max(0, headings().filter((el) => topOf(el) <= line).length - 1))
  }
  useLayoutEffect(() => {
    setList(
      outlineOf(headings().map((el) => ({ text: el.innerText.trim(), level: Number(el.tagName[1]) }))),
    )
    follow()
  }, [text])
  useEffect(() => {
    box.current?.querySelector('.here')?.scrollIntoView({ block: 'nearest' })
  }, [here, open, folded])
  function jump(index: number) {
    const el = headings()[index]
    if (!el) return
    jumping.current = Date.now() + 300
    reach(index)
    scroll.current!.scrollTop += topOf(el) - 14
  }
  // The heading being read, or the one it is folded away under.
  const hidden = list[here]?.parents.find((p) => folded.has(p))
  const shown = hidden ? list.findIndex((h) => h.key === hidden) : here
  const name = open ? t('收起大纲') : t('展开大纲')
  return (
    <Paper className="docframe">
      <div className="scroll doc" ref={scroll} onScroll={follow}>
        <Mark text={text} />
      </div>
      {/* A single heading is only the title. */}
      {list.length > 1 && (
        <div className={'outline ' + (open ? 'open' : '')} ref={box}>
          <Flex align="center" className="top">
            {open && <span className="grow">{t('大纲')}</span>}
            <Button
              type="text"
              size="small"
              title={name}
              aria-label={name}
              aria-expanded={open}
              icon={<TableOfContents />}
              onClick={() => {
                setOpen(!open)
                save('outline', !open)
              }}
            />
          </Flex>
          {open && (
            <nav>
              {list.map(
                (h, i) =>
                  !h.parents.some((p) => folded.has(p)) && (
                    <Flex key={i} align="center" className={'line ' + (i === shown ? 'here' : '')}>
                      {h.parents.map((p) => (
                        <span key={p} className="stem" />
                      ))}
                      {list[i + 1]?.parents.includes(h.key) ? (
                        <button
                          type="button"
                          className="twist"
                          aria-label={
                            folded.has(h.key)
                              ? t('展开 {name}', { name: h.text })
                              : t('折叠 {name}', { name: h.text })
                          }
                          aria-expanded={!folded.has(h.key)}
                          onClick={() => {
                            const next = new Set(folded)
                            if (!next.delete(h.key)) next.add(h.key)
                            fold(next)
                          }}
                        >
                          <ChevronRight />
                        </button>
                      ) : (
                        <span className="twist" />
                      )}
                      <button
                        type="button"
                        className={'entry depth' + Math.min(h.parents.length, 2)}
                        aria-current={i === shown || undefined}
                        // The whole of it, when it is cut off.
                        onMouseEnter={({ currentTarget: e }) =>
                          (e.title = e.scrollWidth > e.clientWidth ? h.text : '')
                        }
                        onClick={() => jump(i)}
                      >
                        {h.text}
                      </button>
                    </Flex>
                  ),
              )}
            </nav>
          )}
        </div>
      )}
    </Paper>
  )
}

export default function Files({
  id,
  listRequest,
  stamp,
  show,
  open,
  quote,
  close,
  tab,
  tabs,
  passing,
  stick,
  keep,
  project,
  instructions,
}: {
  id: string
  // The project whose instructions are picked here, '' for none, and the way to where they are written.
  project: string
  instructions: (name?: string) => void
  listRequest?: { diff: boolean }
  // Changes as Claude works, whenever files may have changed.
  stamp: string
  // Goes to an open tab.
  show: (index: number) => void
  open: Open
  quote: (value: string) => void
  close: () => void
  tab?: Tab
  tabs: Tab[]
  // The tab that is only being looked at, by its tabId.
  passing?: string
  // Makes that tab one that stays.
  stick: () => void
  // Closes every tab but these.
  keep: (tabs: Tab[]) => void
}) {
  const [tree, showTree] = useState(saved('tree', true))
  const [diff, setDiff] = useState(!!tab?.diff && !tab.turn)
  // The list shows the instructions instead.
  const [picking, pick] = useState(false)
  // Files and changes are filtered apart: opening one or the other switches the list.
  const [terms, setTerms] = useState({ files: '', changes: '' })
  const term = terms[diff ? 'changes' : 'files']
  const search = (text: string) => setTerms((old) => ({ ...old, [diff ? 'changes' : 'files']: text }))
  // For all projects, as what is worth a review differs little between them.
  const [brief, setBrief] = useState(saved('briefChanges', false))
  function shorten(on: boolean) {
    setBrief(on)
    save('briefChanges', on)
  }
  const [revision, reload] = useState(0)
  const [data, set] = useState<Data>()
  const [error, fail] = useState('')
  const [wide, max] = useState(false)
  const [width, resize] = useState(saved('width', 660))
  // The file list beside the open file can be dragged wider or narrower; the file keeps at least 300px.
  const [listWidth, resizeList] = useState(saved('treeWidth', 250))
  const [spot, menu] = useState<Spot>()
  const first = useRef<string>(undefined)
  // The width it gets, which the room beside the conversation can make less than the width asked for.
  const panel = useRef<HTMLElement>(null)
  const [actual, measure] = useState(width)
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => measure(e.contentRect.width))
    watch.observe(panel.current!)
    return () => watch.disconnect()
  }, [])
  // The list stays where it is when a file is picked, to go on to the next one. A panel too narrow for
  // the two side by side has the list above the file.
  const stacked = !wide && actual < 460
  const listLimit = Math.max(160, actual - 300)
  // With no file open the list can be hidden too, but it comes back once the last open file is closed,
  // even if it was hidden beside that file: it is where the next one is picked.
  const [emptyTree, showEmptyTree] = useState(true)
  useEffect(() => {
    if (tab) showEmptyTree(true)
  }, [tab])
  const listed = tab ? tree : emptyTree
  function toggle(next: boolean) {
    showTree(next)
    showEmptyTree(next)
    save('tree', next)
  }
  // Files can also change outside Kiln, so coming back to the window counts as a change.
  const [returns, returned] = useState(0)
  useEffect(() => {
    const back = () => returned((n) => n + 1)
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [])
  const fresh = [stamp, revision, returns].join()
  // The list follows the tab: changes beside a change, files beside a file. A turn's own change is not
  // one of the listed ones, so it leaves the list as it is.
  useEffect(() => {
    if (tab && !tab.turn) setDiff(tab.diff)
    pick(false)
  }, [tab])
  const loaded = useRef<Tab>(undefined)
  useEffect(() => {
    let live = true
    // The same file read again keeps its place on screen, and is drawn again only if it changed.
    if (loaded.current !== tab) {
      loaded.current = tab
      set(undefined)
      fail('')
    }
    if (tab)
      (tab.turn?.calls
        ? call('fragments', id, tab.turn.calls)
        : tab.turn
          ? call('versions', id, tab.turn.first, tab.turn.last)
          : call('read', id, tab.path, tab.diff)
      )
        .then((v) => {
          if (!live) return
          fail('')
          set((old) => (JSON.stringify(old) === JSON.stringify(v) ? old : v))
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    return () => {
      live = false
    }
  }, [tab, fresh, id])
  useEffect(() => {
    if (listRequest) {
      setTerms({ files: '', changes: '' })
      showTree(true)
      showEmptyTree(true)
      setDiff(listRequest.diff)
      pick(false)
      reload((n) => n + 1)
    }
  }, [listRequest])
  const drop = (closed: Tab) => keep(tabs.filter((t) => t !== closed))
  const attach = (text: string) => {
    quote(text)
    max(false)
    if (innerWidth < 980) close()
  }
  const content = !diff && (term.startsWith('?') || term.startsWith('？')) // i18n: zh — a full-width question mark typed with a Chinese keyboard
  const browse = (path: string) => call('browse', id, path).catch(report)
  const actions: [string, (path: string) => void][] = [
    [t('作为上下文附加'), (path) => attach('@' + path)],
    [t('复制路径'), (path) => navigator.clipboard.writeText(path).catch(report)],
    ...(spot && isPage(spot.path) ? [[t('在浏览器中打开'), browse] as [string, typeof browse]] : []),
    [
      mac ? t('在访达中显示') : t('在资源管理器中显示'),
      (path) => call('reveal', id, path).catch(report),
    ],
  ]
  const current = tab?.path
  // A page is shown even when its source is too large to be.
  const page = !!tab && !tab.diff && isPage(tab.path)
  return (
    <aside ref={panel} className={'files ' + (wide ? 'wide' : '')} style={{ width }}>
      <div
        className="grip"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            const w = Math.max(315, innerWidth - e.clientX)
            resize(w)
            save('width', w)
          }
        }}
      />
      <Flex align="center" gap={2} className="head">
        <Tabs
          className="grow"
          type="editable-card"
          size="small"
          hideAdd
          activeKey={tab ? String(tabs.indexOf(tab)) : undefined}
          onChange={(k) => show(Number(k))}
          onEdit={(k, action) => action === 'remove' && drop(tabs[Number(k)])}
          items={tabs.map((f, i) => ({
            key: String(i),
            label: (
              <Dropdown
                trigger={['contextMenu']}
                menu={{
                  items: [
                    ...(tabId(f) === passing ? [{ key: 'stick', label: t('固定标签') }] : []),
                    { key: 'close', label: t('关闭##tab') },
                    { key: 'others', label: t('关闭其他'), disabled: tabs.length < 2 },
                    { key: 'all', label: t('全部关闭') },
                  ],
                  onClick: ({ key, domEvent }) => {
                    // The menu is drawn inside the tab, which would take the click for one on itself.
                    domEvent.stopPropagation()
                    if (key === 'stick') stick()
                    else if (key === 'close') drop(f)
                    else keep(key === 'others' ? [f] : [])
                  },
                }}
              >
                <Flex
                  gap={6}
                  align="center"
                  className={'tabName ' + (tabId(f) === passing ? 'passing' : '')}
                  title={f.path + (tabId(f) === passing ? '\n' + t('预览中，双击固定') : '')}
                  onDoubleClick={() => tabId(f) === passing && stick()}
                >
                  {f.diff ? <FileDiff aria-label={t('变更')} /> : <FileIcon path={f.path} />}
                  <span>{basename(f.path)}</span>
                </Flex>
              </Dropdown>
            ),
            closeIcon: <X aria-label={t('关闭文件')} />,
          }))}
        />
        <Button
          type="text"
          title={t('刷新')}
          icon={<RefreshCw />}
          onClick={() => reload(revision + 1)}
        />
        <Button
          color={listed ? 'primary' : 'default'}
          variant={listed ? 'filled' : 'text'}
          title={listed ? t('隐藏文件树') : t('显示文件树')}
          aria-pressed={listed}
          icon={<ListTree />}
          onClick={() => toggle(!listed)}
        />
        <Button
          type="text"
          title={wide ? t('还原') : t('最大化')}
          icon={wide ? <Minimize2 /> : <Maximize2 />}
          onClick={() => max(!wide)}
        />
        <Button type="text" title={t('关闭侧栏')} icon={<X />} onClick={close} />
      </Flex>
      <div className={'panes ' + (stacked ? 'stacked' : '')}>
        {!(stacked && listed && !tab) && (
          <div className="viewer">
            {!tab ? (
              <Empty
                className="blank"
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  <>
                    <strong>{t('打开的文件显示在这里')}</strong>
                    <br />
                    {t('请在目录树中选择一个文件，或在对话中点击文件路径。')}
                  </>
                }
              />
            ) : error && !page ? (
              hint(error)
            ) : !data && !error ? (
              <Spin className="hint" />
            ) : (
              <Preview
                key={tab.path + tab.diff + (tab.turn?.last ?? '')}
                id={id}
                data={data ?? nothing}
                error={error}
                tab={tab}
                fresh={fresh}
                revision={revision}
                quote={attach}
                browse={() => browse(tab.path)}
                reveal={() => call('reveal', id, tab.path).catch(report)}
              />
            )}
          </div>
        )}
        {listed && (
          <div className="fileTree" style={{ width: Math.min(listWidth, listLimit) }}>
            <div
              className="split"
              title={t('拖动调整宽度')}
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const right = panel.current!.getBoundingClientRect().right
                const w = Math.round(Math.min(Math.max(160, right - e.clientX), listLimit))
                resizeList(w)
                save('treeWidth', w)
              }}
            />
            <Segmented
              block
              value={picking ? 'instructions' : diff ? 'changes' : 'files'}
              onChange={(v) => {
                pick(v === 'instructions')
                if (v !== 'instructions') setDiff(v === 'changes')
              }}
              options={[
                { value: 'files', label: t('文件') },
                { value: 'changes', label: t('变更') },
                { value: 'instructions', label: t('指令') },
              ]}
            />
            {picking && <InstructionPicks root={project} manage={instructions} />}
            <Flex gap={4} align="center" className="filter" hidden={picking}>
              <Input
                allowClear
                prefix={<Search />}
                placeholder={diff ? '*.ts, !test' : t('筛选，或输入 ? 搜索')}
                title={syntax}
                value={term}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (e.key === 'Escape' && term) search('')
                  else if (e.key === 'Enter' && term && !content && first.current)
                    open(first.current, diff, undefined, true)
                  else return
                  e.preventDefault()
                  e.stopPropagation()
                }}
              />
              {diff && (
                <Tooltip title={brief ? t('显示测试和生成的文件') : t('隐藏测试和生成的文件')}>
                  <Button
                    color={brief ? 'primary' : 'default'}
                    variant={brief ? 'filled' : 'text'}
                    aria-label={t('隐藏测试和生成的文件')}
                    aria-pressed={brief}
                    icon={<FlaskConicalOff />}
                    onClick={() => shorten(!brief)}
                  />
                </Tooltip>
              )}
            </Flex>
            <div className="scroll tree" hidden={picking}>
              {content ? (
                <Matches id={id} text={term.slice(1).trim()} open={open} />
              ) : diff || term.trim() ? (
                <FileList
                  id={id}
                  fresh={fresh}
                  term={term.trim()}
                  diff={diff}
                  brief={diff && brief}
                  whole={() => shorten(false)}
                  current={current}
                  open={open}
                  menu={menu}
                  first={(path) => (first.current = path)}
                />
              ) : (
                <FolderTree id={id} fresh={fresh} current={current} open={open} menu={menu} />
              )}
            </div>
          </div>
        )}
      </div>
      {spot && (
        <Dropdown
          key={spot.path + spot.x + ',' + spot.y}
          open
          onOpenChange={(open) => !open && menu(undefined)}
          menu={{
            items: actions.map(([name]) => ({ key: name, label: name })),
            onClick: ({ key }) => {
              menu(undefined)
              actions.find((a) => a[0] === key)![1](spot.path)
            },
          }}
        >
          <span className="menuAnchor" style={{ left: spot.x, top: spot.y }} />
        </Dropdown>
      )}
    </aside>
  )
}

import type React from 'react'
import { useState, useEffect, useRef } from 'react'
import {
  Maximize2,
  Minimize2,
  RefreshCw,
  FolderOpen,
  X,
  Copy,
  Check,
  Eye,
  Code2,
  ListTree,
  Search,
  AtSign,
} from 'lucide-react'
import {
  Breadcrumb,
  Button,
  Dropdown,
  Empty,
  Flex,
  Image,
  Input,
  Segmented,
  Spin,
  Tabs,
  Tag,
  Tooltip,
  Tree,
  Typography,
  type TreeDataNode,
} from 'antd'
import Worker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker'
import { editor, paint } from './colorize'
import { useLook } from './theme'
import { Mark } from './Cards'
import { call, basename, report, saved, save, type Entry, type Tab } from './types'
import { t } from './i18n'
const mac = navigator.platform.startsWith('Mac')

// The file panel: open files as tabs, the file or its changes, and beside it the project tree,
// the changed files, or what the filter box finds.
Object.assign(self, { MonacoEnvironment: { getWorker: () => new Worker() } })
type Content = { image?: string; text?: string }
// fragments: only the replaced passages and what replaced them, without the rest of the file;
// missing: how many of the turn's calls on the file could not be shown.
type Data = { previous?: Content; current?: Content; fragments?: boolean; missing?: number }
type Open = (path: string, diff?: boolean, line?: number, replace?: boolean) => void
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
// The letters of the filter, in order, wherever the name has them.
function Marked({ text, term }: { text: string; term: string }) {
  const want = term.toLowerCase().replace(/\s+/g, '')
  const at = text.toLowerCase().indexOf(want)
  const picked = new Set<number>()
  if (at >= 0) for (let i = 0; i < want.length; i++) picked.add(at + i)
  else
    for (let i = 0, from = 0; i < want.length; i++) {
      const next = text.toLowerCase().indexOf(want[i], from)
      if (next < 0) break
      picked.add(next)
      from = next + 1
    }
  return <>{[...text].map((letter, i) => (picked.has(i) ? <mark key={i}>{letter}</mark> : letter))}</>
}
const folder = (file: string) => file.split('/').slice(0, -1).join('/')
// A right click on a file asks for its menu.
const rightClick = (menu: (spot: Spot) => void) => ({
  onRightClick: ({ event, node }: { event: React.MouseEvent; node: TreeDataNode }) => {
    if (!node.isLeaf) return
    event.preventDefault()
    menu({ path: String(node.key), x: event.clientX, y: event.clientY })
  },
})

// The project folders, read one folder at a time as they open. Open folders are remembered.
function FolderTree({
  id,
  current,
  open,
  menu,
}: {
  id: string
  current?: string
  open: Open
  menu: (spot: Spot) => void
}) {
  const [nodes, set] = useState<Node[]>()
  const [error, fail] = useState('')
  const [expanded, expand] = useState<string[]>(() => saved('expanded:' + id, []))
  const node = (e: Entry): Node => ({ key: e.path, title: e.name ?? basename(e.path), isLeaf: !e.dir })
  const place = (list: Node[], key: string, children: Node[]): Node[] =>
    list.map((n) =>
      n.key === key
        ? { ...n, children }
        : n.children
          ? { ...n, children: place(n.children, key, children) }
          : n,
    )
  useEffect(() => {
    call('tree', id, '')
      .then((list: Entry[]) => set(list.map(node)))
      .catch((e) => fail(e.message))
  }, [id])
  if (error || !nodes?.length) return hint(error || (!nodes ? t('正在读取…') : t('空目录')))
  return (
    <Tree.DirectoryTree
      treeData={nodes}
      expandedKeys={expanded}
      selectedKeys={current ? [current] : []}
      loadData={async ({ key }) => {
        const list: Entry[] = await call('tree', id, key).catch(() => [])
        set((all) => place(all ?? [], String(key), list.map(node)))
      }}
      onExpand={(keys) => {
        const next = keys.map(String)
        expand(next)
        save('expanded:' + id, next)
      }}
      onSelect={(_, { node }) => node.isLeaf && open(String(node.key), false, undefined, true)}
      {...rightClick(menu)}
    />
  )
}

// Files whose names match the filter, or the files Git sees as changed: one level, no folders.
function FileList({
  id,
  term,
  diff,
  current,
  open,
  menu,
  first,
}: {
  id: string
  term: string
  diff: boolean
  current?: string
  open: Open
  menu: (spot: Spot) => void
  // Told what Enter in the filter box would open.
  first: (path?: string) => void
}) {
  const [items, set] = useState<Entry[]>()
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    set(undefined)
    fail('')
    first()
    const timer = setTimeout(
      () =>
        call(diff ? 'changes' : 'search', id, term)
          .then((v: Entry[]) => {
            if (!live) return
            set(v)
            if (term) first(v[0]?.path)
          })
          .catch((e) => {
            if (live) fail(diff ? t('更改功能需要 Git 仓库') : e.message)
          }),
      term ? 180 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, term, diff])
  if (error || !items?.length)
    return hint(error || (!items ? t('正在读取…') : diff ? t('工作区没有变更') : t('找不到匹配文件')))
  return (
    <Tree
      blockNode
      treeData={items.map((f) => ({ key: f.path, isLeaf: true, title: f.path }))}
      selectedKeys={current ? [current] : []}
      titleRender={(n) => {
        const f = items.find((e) => e.path === n.key)!
        return (
          <Flex gap={6} align="center" className="entry" title={f.path}>
            {diff ? (
              <Typography.Text ellipsis>{f.path}</Typography.Text>
            ) : (
              <>
                <span className="name">
                  <Marked text={basename(f.path)} term={term} />
                </span>
                <Typography.Text type="secondary" ellipsis>
                  {folder(f.path)}
                </Typography.Text>
              </>
            )}
            {f.status && <Tag>{f.status}</Tag>}
          </Flex>
        )
      }}
      onSelect={(_, { node }) => open(String(node.key), diff, undefined, true)}
      {...rightClick(menu)}
    />
  )
}

// What a "?" in the filter box finds: lines of text, under the file they are in.
function Matches({ id, text, open }: { id: string; text: string; open: Open }) {
  const [found, set] = useState<Found>()
  const [error, fail] = useState('')
  const [options, choose] = useState({ exact: false, word: false, regex: false })
  useEffect(() => {
    let live = true
    fail('')
    if (!text) return set(undefined)
    const timer = setTimeout(
      () =>
        call('grep', id, text, options)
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
  }, [id, text, options])
  const switches: [keyof typeof options, string, string][] = [
    ['exact', 'Aa', t('区分大小写')],
    ['word', 'ab', t('全词匹配')],
    ['regex', '.*', t('正则表达式')],
  ]
  const nodes: Node[] =
    found?.files.map((f) => ({
      key: f.path,
      title: (
        <Flex gap={6} className="entry" title={f.path}>
          <span className="name">{f.name}</span>
          <Typography.Text type="secondary" ellipsis>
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
          key={JSON.stringify([text, options, found?.total])}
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
function Preview({
  tab,
  data,
  quote,
  reveal,
}: {
  tab: Tab
  data: Data
  quote: (value: string) => void
  reveal: () => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const { palette } = useLook()
  const [inline, setInline] = useState(false)
  // Markdown opens as the document it describes; a page opens as its source.
  const [source, setSource] = useState(!/\.md$/i.test(tab.path))
  const [selection, select] = useState('')
  const [copied, copy] = useState(false)
  const ext = tab.path.split('.').pop()!.toLowerCase()
  const md = ext === 'md' && !tab.diff
  const html = /^html?$/.test(ext) && !tab.diff
  const image = data.current?.image || data.previous?.image
  const value = data.current?.text || ''
  useEffect(() => {
    if (!container.current) return
    const lang = languages[ext] || ext
    const options = {
      automaticLayout: true,
      readOnly: true,
      domReadOnly: true,
      minimap: { enabled: false },
      fontSize: 13,
      scrollBeyondLastLine: false,
      lineNumbersMinChars: 3,
      theme: paint(palette),
      padding: { top: 10 },
      links: false,
      contextmenu: false,
      stickyScroll: { enabled: false },
      lineNumbers: data.fragments ? ('off' as const) : ('on' as const),
    }
    const original = editor.createModel(data.previous?.text || '', lang)
    const modified = editor.createModel(value, lang)
    const diff = tab.diff
      ? editor.createDiffEditor(container.current, {
          ...options,
          renderSideBySide: !inline,
          useInlineViewWhenSpaceIsLimited: false,
        })
      : null
    diff?.setModel({ original, modified })
    const code =
      diff?.getModifiedEditor() ?? editor.create(container.current, { ...options, model: modified })
    if (tab.line) {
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
              modified.getValueInRange(e.selection),
      ),
    )
    return () => {
      listen.dispose()
      ;(diff ?? code).dispose()
      original.dispose()
      modified.dispose()
    }
  }, [tab, data, inline, source, palette])
  return (
    <>
      <Flex align="center" gap={2} className="bar">
        <Breadcrumb
          className="grow"
          separator="\"
          items={tab.path.split('/').map((title) => ({ title }))}
        />
        {tab.diff && !image && (
          <Segmented
            size="small"
            value={inline ? 'inline' : 'side'}
            onChange={(v) => setInline(v === 'inline')}
            options={[
              { value: 'side', label: t('并排') },
              { value: 'inline', label: t('行内') },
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
        {!image && !data.fragments && (
          <Button
            type="text"
            size="small"
            title={t('复制文件')}
            icon={copied ? <Check /> : <Copy />}
            onClick={() =>
              navigator.clipboard
                .writeText(value)
                .then(() => {
                  copy(true)
                  setTimeout(() => copy(false), 1400)
                })
                .catch(report)
            }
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
        <div className="scroll doc">
          <Mark text={value} />
        </div>
      ) : html && !source ? (
        // Shown as a static page: scripts stay off, so a project file cannot act inside the app.
        <iframe className="page" sandbox="" srcDoc={value} title={tab.path} />
      ) : (
        <div className="editor" ref={container} />
      )}
    </>
  )
}

// The last request to show an opened file that the panel acted on. It lives outside the panel because
// a request can be what opens the panel, and reopening the panel later must not act on it again.
let handled: object | undefined
export default function Files({
  id,
  listRequest,
  showRequest,
  open,
  quote,
  close,
  tab,
  tabs,
  remove,
}: {
  id: string
  listRequest?: { diff: boolean }
  showRequest?: object
  open: Open
  quote: (value: string) => void
  close: () => void
  tab?: Tab
  tabs: Tab[]
  remove: (i: number) => void
}) {
  const [tree, showTree] = useState(saved('tree', true))
  const [diff, setDiff] = useState(!!tab?.diff)
  const [term, search] = useState('')
  const [revision, reload] = useState(0)
  const [data, set] = useState<Data>()
  const [error, fail] = useState('')
  const [wide, max] = useState(false)
  const [width, resize] = useState(saved('width', 660))
  // The file list beside the open file can be dragged wider or narrower; the file keeps at least 240px.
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
  // Too narrow for both: the tree then takes the place of the file until one is picked.
  const narrow = !wide && actual < 560
  // A file opened from outside the panel is shown in place of the list when there is room for only one,
  // until the list is asked for again. The panel may learn that it is narrow only after it opened.
  const [preferFile, focusFile] = useState(false)
  const listed = !tab || (tree && !(narrow && preferFile))
  function toggle(next: boolean) {
    focusFile(false)
    showTree(next)
    save('tree', next)
  }
  const pick: Open = (path, changed, line, replace) => {
    open(path, changed, line, replace)
    if (narrow) showTree(false)
  }
  // A file opened from elsewhere, such as a changed file in the conversation, is shown even when the
  // panel is too narrow for both, as one picked from the list is.
  // Each request is acted on once, also when it is what opened the panel; reopening the panel later
  // does not hide the list again.
  useEffect(() => {
    if (!showRequest || showRequest === handled) return
    handled = showRequest
    focusFile(true)
  }, [showRequest])
  useEffect(() => {
    let live = true
    set(undefined)
    fail('')
    if (tab)
      (tab.turn?.calls
        ? call('fragments', id, tab.turn.calls)
        : tab.turn
          ? call('versions', id, tab.turn.first, tab.turn.last)
          : call('read', id, tab.path, tab.diff)
      )
        .then((v) => {
          if (live) set(v)
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    return () => {
      live = false
    }
  }, [tab, revision, id])
  useEffect(() => {
    if (listRequest) {
      search('')
      focusFile(false)
      showTree(true)
      setDiff(listRequest.diff)
      reload((n) => n + 1)
    }
  }, [listRequest])
  const attach = (text: string) => {
    quote(text)
    max(false)
    if (innerWidth < 980) close()
  }
  const content = term.startsWith('?') || term.startsWith('？') // i18n: zh — a full-width question mark typed with a Chinese keyboard
  const actions: [string, (path: string) => void][] = [
    [t('作为上下文附加'), (path) => attach('@' + path)],
    [t('复制路径'), (path) => navigator.clipboard.writeText(path).catch(report)],
    [
      mac ? t('在访达中显示') : t('在资源管理器中显示'),
      (path) => call('reveal', id, path).catch(report),
    ],
  ]
  const current = tab && !tab.diff ? tab.path : undefined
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
          onChange={(k) => pick(tabs[Number(k)].path, tabs[Number(k)].diff)}
          onEdit={(k, action) => action === 'remove' && remove(Number(k))}
          items={tabs.map((f, i) => ({
            key: String(i),
            label: (f.diff ? '± ' : '') + basename(f.path),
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
      <div className="panes">
        {!(narrow && listed) && (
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
            ) : error ? (
              hint(error)
            ) : !data ? (
              <Spin className="hint" />
            ) : (
              <Preview
                key={tab.path + tab.diff + (tab.turn?.last ?? '')}
                data={data}
                tab={tab}
                quote={attach}
                reveal={() => call('reveal', id, tab.path).catch(report)}
              />
            )}
          </div>
        )}
        {listed && (
          <div className="fileTree" style={{ width: Math.min(listWidth, Math.max(160, actual - 240)) }}>
            <div
              className="split"
              title={t('拖动调整宽度')}
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const right = panel.current!.getBoundingClientRect().right
                const w = Math.round(Math.min(Math.max(160, right - e.clientX), actual - 240))
                resizeList(w)
                save('treeWidth', w)
              }}
            />
            <Segmented
              block
              value={diff ? 'changes' : 'files'}
              onChange={(v) => setDiff(v === 'changes')}
              options={[
                { value: 'files', label: t('文件') },
                { value: 'changes', label: t('变更') },
              ]}
            />
            {!diff && (
              <Input
                allowClear
                prefix={<Search />}
                placeholder={t('筛选，或输入 ? 搜索')}
                value={term}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (e.key === 'Escape' && term) search('')
                  else if (e.key === 'Enter' && !content && first.current)
                    pick(first.current, false, undefined, true)
                  else return
                  e.preventDefault()
                  e.stopPropagation()
                }}
              />
            )}
            <div className="scroll tree">
              {content && !diff ? (
                <Matches id={id} text={term.slice(1).trim()} open={pick} />
              ) : diff || term.trim() ? (
                <FileList
                  key={revision}
                  id={id}
                  term={diff ? '' : term.trim()}
                  diff={diff}
                  current={current}
                  open={pick}
                  menu={menu}
                  first={(path) => (first.current = path)}
                />
              ) : (
                <FolderTree key={revision} id={id} current={current} open={pick} menu={menu} />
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

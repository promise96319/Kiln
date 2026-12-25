import type React from 'react'
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  Children,
} from 'react'
import Markdown, { type Components } from 'react-markdown'
import gfm from 'remark-gfm'
import breaks from 'remark-breaks'
import {
  Check,
  ChevronDown,
  ChevronUp,
  CodeXml,
  Copy,
  Image as ImageIcon,
  Info,
  Lightbulb,
  MessageSquareWarning,
  OctagonAlert,
  TriangleAlert,
  Workflow,
} from 'lucide-react'
import { Button, Flex, Image, Tooltip, Typography } from 'antd'
import { basename, call, report } from './types'
import { useLook } from './theme'
import type { Drawing } from './diagram'
import { t } from './i18n'

// Text as the conversation shows it: Markdown, code blocks and the small buttons on them.

// The conversation a piece of text belongs to: which project its file names are in, and how to open one.
type Place = { chat?: string; root?: string; open?: (path: string, line?: number) => void }
export const Where = createContext<Place>({})
// A path as the file panel wants it, from the project's root; nothing for one outside the project.
export function local(path: string, root = '') {
  const full = path.replaceAll('\\', '/')
  const base = root.replaceAll('\\', '/').replace(/\/$/, '') + '/'
  if (base !== '/' && full.startsWith(base)) return full.slice(base.length)
  return /^(\/|~|[a-z]:|\.\.\/)/i.test(full) ? undefined : full.replace(/^\.\//, '')
}
// `src/main.ts:12` names a file: it has a folder and an extension, and nothing a path would not have.
const filename =
  /^([^\s:*?"'<>|{}()$=,;]+\/[^\s:*?"'<>|{}()$=,;/]+\.[a-z][a-z0-9]{0,7})(?::(\d+))?(?:[:-]\d+)*$/i
function FileLink({ path, line, children }: { path: string; line?: number; children: React.ReactNode }) {
  const { open } = useContext(Where)
  return (
    <Typography.Link title={path} onClick={() => open?.(path, line)}>
      {children}
    </Typography.Link>
  )
}
// An address on the web; the main process opens it in the browser.
export function Web({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <Typography.Link href={url} target="_blank" title={url}>
      {children}
    </Typography.Link>
  )
}
// An address written as it is runs on into Chinese punctuation, which does not belong to it.
export const beyond = /[，。；：！？、（）《》「」『』【】“”‘’…]/
function Anchor({ href, id, children }: { href?: string; id?: string; children?: React.ReactNode }) {
  const { root, open } = useContext(Where)
  if (href && /^(https?|mailto):/i.test(href)) {
    const bare = typeof children === 'string' && /^(https?:\/\/|www\.)/i.test(children)
    const end = bare ? children.search(beyond) : -1
    if (end <= 0) return <Web url={href}>{children}</Web>
    const shown = (children as string).slice(0, end)
    return (
      <>
        <Web url={(/^www/i.test(shown) ? 'http://' : '') + shown}>{shown}</Web>
        {(children as string).slice(end)}
      </>
    )
  }
  // A footnote and its way back.
  if (href?.startsWith('#'))
    return (
      <a
        id={id}
        href={href}
        onClick={(e) => {
          e.preventDefault()
          document.getElementById(href.slice(1))?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }}
      >
        {children}
      </a>
    )
  const match = href?.match(/^([^:?#]+)(?:#L(\d+))?/)
  let path: string | undefined
  try {
    path = match && open ? local(decodeURIComponent(match[1]), root) : undefined
  } catch {}
  if (!path) return <span title={href}>{children}</span>
  return (
    <FileLink path={path} line={Number(match![2]) || undefined}>
      {children}
    </FileLink>
  )
}
function Inline({ children }: { children?: React.ReactNode }) {
  const { root, open } = useContext(Where)
  const match = open && typeof children === 'string' ? children.match(filename) : null
  const path = match ? local(match[1], root) : undefined
  if (!path) return <code>{children}</code>
  return (
    <FileLink path={path} line={Number(match![2]) || undefined}>
      <code>{children}</code>
    </FileLink>
  )
}
// A picture from the project is shown; one on the web is only linked, so that reading a reply does not
// make requests of its own.
function Shot({ src = '', alt }: { src?: string; alt?: string }) {
  const { chat, root, open } = useContext(Where)
  const [data, set] = useState('')
  let path: string | undefined
  try {
    path = /^[a-z][a-z+.-]+:/i.test(src) ? undefined : local(decodeURIComponent(src), root)
  } catch {}
  useEffect(() => {
    if (!chat || !path) return
    let live = true
    call('read', chat, path)
      .then((found) => live && set(found?.current?.image ?? ''))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [chat, path])
  if (data) return <Image className="shot" src={data} alt={alt} />
  const shown = (
    <>
      <ImageIcon /> {alt || basename(src) || t('图片')}
    </>
  )
  return (
    <span className="picture">
      {/^https?:/i.test(src) ? (
        <Web url={src}>{shown}</Web>
      ) : path && open ? (
        <FileLink path={path}>{shown}</FileLink>
      ) : (
        shown
      )}
    </span>
  )
}
// GitHub's marked quotes: > [!WARNING]
const callouts: Record<string, [string, React.ReactNode]> = {
  note: [t('说明'), <Info />],
  tip: [t('提示##callout'), <Lightbulb />],
  important: [t('重要'), <MessageSquareWarning />],
  warning: [t('警告'), <TriangleAlert />],
  caution: [t('当心'), <OctagonAlert />],
}
function Quote({ children }: { children?: React.ReactNode }) {
  const list = Children.toArray(children)
  const at = list.findIndex((c) => isValidElement(c))
  const first = list[at]
  const inner = isValidElement<{ children?: React.ReactNode }>(first)
    ? Children.toArray(first.props.children)
    : []
  const kind = typeof inner[0] === 'string' && /^\[!(\w+)\]\s*/.exec(inner[0])
  const found = kind && callouts[kind[1].toLowerCase()]
  if (!kind || !found) return <blockquote>{children}</blockquote>
  // What follows the mark on its own line, without the line break between them.
  const rest = [(inner[0] as string).slice(kind[0].length), ...inner.slice(1)]
  while (
    rest.length &&
    ((typeof rest[0] === 'string' && !rest[0].trim()) ||
      (isValidElement(rest[0]) && rest[0].type === 'br'))
  )
    rest.shift()
  return (
    <div className={'callout ' + kind[1].toLowerCase()}>
      <div className="name">
        {found[1]} {found[0]}
      </div>
      {!!rest.length && <p>{rest}</p>}
      {list.slice(at + 1)}
    </div>
  )
}
// HTML in a reply is shown as it is written, but for <br>: a table cell has no other way to a new line.
type Piece = { type: string; value?: string; children?: Piece[] }
const lineBreaks = () => (tree: Piece) => {
  const visit = (node: Piece) =>
    node.children?.forEach((child, i, all) => {
      if (child.type === 'html' && /^<br\s*\/?>$/i.test(child.value ?? '')) all[i] = { type: 'break' }
      else visit(child)
    })
  visit(tree)
}
// The same functions from one render to the next: with new ones React would rebuild every code block,
// and its copy button would forget that it was just pressed.
const components: Components = {
  a: ({ href, id, children }) => (
    <Anchor href={href} id={id}>
      {children}
    </Anchor>
  ),
  blockquote: ({ children }) => <Quote>{children}</Quote>,
  code: ({ children }) => <Inline>{children}</Inline>,
  img: ({ src, alt }) => <Shot src={typeof src === 'string' ? src : ''} alt={alt} />,
  input: ({ checked }) => <Box on={!!checked} />,
  pre: ({ children }) => (
    <Code
      language={
        isValidElement(children)
          ? /language-([\w+#-]+)/.exec(
              String((children.props as { className?: string }).className ?? ''),
            )?.[1]
          : undefined
      }
      text={plain(children)}
    />
  ),
  // Wide tables scroll inside their frame.
  table: ({ children }) => (
    <div className="tableframe">
      <table>{children}</table>
    </div>
  ),
}
export const Box = ({ on }: { on: boolean }) => (
  <span className={'box ' + (on ? 'checked' : '')}>{on && <Check />}</span>
)
export function Mark({ text }: { text?: string }) {
  // Footnotes are numbered from 1 in every reply, so each reply's have names of their own.
  const id = useId()
  const options = useMemo(
    () => ({
      clobberPrefix: id + '-',
      footnoteLabel: t('脚注'),
      footnoteLabelProperties: { className: ['footnotes-name'] },
    }),
    [id],
  )
  return (
    <Typography className="markdown">
      {/* A single line break is kept, as Claude desktop shows it: a bold lead-in, its text below. */}
      <Markdown
        remarkPlugins={[gfm, breaks, lineBreaks]}
        remarkRehypeOptions={options}
        components={components}
      >
        {text}
      </Markdown>
    </Typography>
  )
}

// A quiet icon button that names itself shortly after the pointer rests on it.
export function Act({
  label,
  hint = label,
  icon,
  disabled,
  onClick,
}: {
  label: string
  // Said instead of the label, such as why the button is off.
  hint?: string
  icon: React.ReactNode
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Tooltip
      title={hint}
      placement="bottom"
      arrow={false}
      mouseEnterDelay={0.3}
      classNames={{ root: 'actHint' }}
    >
      {/* A disabled button gets no pointer events, so the hint listens on what is around it. */}
      <span className="act">
        <Button
          type="text"
          size="small"
          aria-label={label}
          icon={icon}
          disabled={disabled}
          onClick={onClick}
        />
      </span>
    </Tooltip>
  )
}
export function Copied({ text, title }: { text: () => string; title: string }) {
  const [done, set] = useState(false)
  return (
    <Act
      label={title}
      hint={done ? t('已复制') : title}
      icon={done ? <Check /> : <Copy />}
      onClick={() =>
        navigator.clipboard
          .writeText(text())
          .then(() => {
            set(true)
            setTimeout(() => set(false), 1600)
          })
          .catch(report)
      }
    />
  )
}

// The text inside rendered Markdown, such as a fenced block's <code>.
const plain = (node: React.ReactNode): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(plain).join('')
      : isValidElement(node)
        ? plain((node.props as { children?: React.ReactNode }).children)
        : ''
// What a fence calls its language, written out where the short form is not the name.
const languageNames: Record<string, string> = {
  bash: 'Bash',
  c: 'C',
  cpp: 'C++',
  cs: 'C#',
  csharp: 'C#',
  css: 'CSS',
  graphql: 'GraphQL',
  html: 'HTML',
  ini: 'INI',
  javascript: 'JavaScript',
  js: 'JavaScript',
  json: 'JSON',
  jsonc: 'JSON',
  jsx: 'JSX',
  kt: 'Kotlin',
  less: 'Less',
  md: 'Markdown',
  mjs: 'JavaScript',
  php: 'PHP',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  py: 'Python',
  rb: 'Ruby',
  rs: 'Rust',
  scss: 'SCSS',
  sh: 'Shell',
  sql: 'SQL',
  svg: 'SVG',
  toml: 'TOML',
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML',
  yml: 'YAML',
}
const wordless = /^(|text|txt|plain|plaintext)$/i
const languageName = (language = '') =>
  wordless.test(language)
    ? t('纯文本')
    : (languageNames[language.toLowerCase()] ?? language[0].toUpperCase() + language.slice(1))
// Code coloured by Monaco, as HTML; '' until it is ready or when the language is unknown. While a reply
// streams in, the last colouring stays up until the next one is ready, so the block does not flicker. A
// new theme colours it again.
export function useColour(text: string, language = '') {
  const [html, paint] = useState('')
  const { palette } = useLook()
  useEffect(() => {
    if (wordless.test(language) || !text) return paint('')
    let live = true
    import('./colorize')
      .then((m) => m.colorize(text, language, palette))
      .then((result) => live && paint(result))
      .catch(() => live && paint(''))
    return () => {
      live = false
    }
  }, [text, language, palette])
  return html
}
// Shows the first lines of something long, and the rest when asked: a block that scrolls by itself
// would catch the wheel on its way down the conversation.
export function Fold({
  lines,
  height = lines,
  keep = 20,
  children,
}: {
  lines: number
  // How many lines it takes on screen, when long ones wrap.
  height?: number
  keep?: number
  children: React.ReactNode
}) {
  const [open, show] = useState(false)
  // A few lines more are not worth a click.
  if (height <= keep + 5) return children
  return (
    <>
      <div
        className={'fold ' + (open ? '' : 'shut')}
        style={{ '--lines': keep } as React.CSSProperties}
        // Find goes to what is folded away: the text is there to be found, so it is shown.
        onScroll={(e) => !open && e.currentTarget.scrollTop > 0 && show(true)}
      >
        {children}
      </div>
      <button type="button" className="unfold" aria-expanded={open} onClick={() => show(!open)}>
        {open ? <ChevronUp /> : <ChevronDown />}
        {open ? t('收起') : lines > keep ? t('展开全部 {count} 行', { count: lines }) : t('展开全部')}
      </button>
    </>
  )
}
// A code block: its language and a copy button above the code. A single line has only the button, beside
// it. Code keeps its lines and scrolls sideways; text without a language wraps.
export function Code({ text: given, language = '' }: { text: string; language?: string }) {
  const text = given.replace(/\n$/, '')
  return /^mermaid$/i.test(language) ? (
    <Diagram text={text} />
  ) : (
    <Block text={text} language={language} />
  )
}
function Block({
  text,
  language = '',
  name = languageName(language),
  children,
}: {
  text: string
  language?: string
  name?: React.ReactNode
  // Buttons before the copy button.
  children?: React.ReactNode
}) {
  const patch = /^(diff|patch)$/i.test(language)
  const html = useColour(text, patch ? '' : language)
  const lines = text.split('\n')
  const single = lines.length === 1
  const copy = <Copied title={t('复制代码')} text={() => text} />
  const wraps = wordless.test(language) || /^(md|markdown)$/i.test(language)
  const pre = html ? (
    <pre className={wraps ? 'wraps' : ''} dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <pre className={wraps ? 'wraps' : ''}>
      {patch
        ? lines.map((line, i) => (
            <span
              key={i}
              className={
                'row ' +
                (/^\+(?!\+\+ )/.test(line)
                  ? 'added'
                  : /^-(?!-- )/.test(line)
                    ? 'removed'
                    : /^(@@|diff |index |\+\+\+ |--- )/.test(line)
                      ? 'meta'
                      : '')
              }
            >
              {line || ' '}
            </span>
          ))
        : text}
    </pre>
  )
  if (single)
    return (
      <div className="codeblock one">
        {pre}
        {copy}
      </div>
    )
  return (
    <div className="codeblock">
      <Flex align="center" gap={8} className="top">
        <CodeXml />
        <span className="grow">{name}</span>
        {children}
        {copy}
      </Flex>
      <Fold lines={lines.length}>{pre}</Fold>
    </div>
  )
}
// Diagrams already drawn, so that a conversation opened again does not jump as they are.
const drawings = new Map<string, Drawing>()
// A Mermaid diagram, drawn once its text has stopped growing; until then, and when it cannot be drawn,
// its source. A click on it opens it large.
function Diagram({ text }: { text: string }) {
  const { palette } = useLook()
  const key = palette.id + '\n' + text
  const [drawn, set] = useState<{ text: string; drawing?: Drawing; error?: string }>()
  const [source, show] = useState(false)
  useEffect(() => {
    if (drawings.has(key)) return
    let live = true
    let timer = setTimeout(
      () =>
        import('./diagram')
          .then((m) => m.draw(text, palette))
          .then((drawing) => {
            if (drawings.size > 100) drawings.clear()
            drawings.set(key, drawing)
            if (live) set({ text, drawing })
          })
          .catch((e) => {
            // It may only be unfinished.
            if (live) timer = setTimeout(() => set({ text, error: String(e?.message ?? e) }), 1000)
          }),
      200,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [key])
  // In a new theme the old colours stay up until the new ones are ready.
  const now = drawn?.text === text ? drawn : undefined
  const drawing = drawings.get(key) ?? now?.drawing
  if (!drawing || source)
    return (
      <Block
        text={text}
        language="mermaid"
        name={
          <>
            Mermaid
            {now?.error && !drawing && (
              <span className="undrawn" title={now.error}>
                {t('语法有误，无法画成图')}
              </span>
            )}
          </>
        }
      >
        {drawing && <Act label={t('显示图')} icon={<Workflow />} onClick={() => show(false)} />}
      </Block>
    )
  return (
    <div className="codeblock diagram">
      <Flex align="center" gap={8} className="top">
        <Workflow />
        <span className="grow">Mermaid</span>
        <Act label={t('显示源码')} icon={<CodeXml />} onClick={() => show(true)} />
        <Copied title={t('复制代码')} text={() => text} />
      </Flex>
      <div className="canvas">
        <Image src={drawing.src} width={drawing.width} alt={t('Mermaid 图')} />
      </div>
    </div>
  )
}

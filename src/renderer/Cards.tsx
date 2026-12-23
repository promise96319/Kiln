import type React from 'react'
import { isValidElement, useEffect, useMemo, useRef, useState, memo } from 'react'
import Markdown, { type Components } from 'react-markdown'
import gfm from 'remark-gfm'
import breaks from 'remark-breaks'
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleMinus,
  CodeXml,
  Copy,
  FileCode2,
  GitFork,
  Info,
  LoaderCircle,
  Pencil,
  Undo2,
  X,
} from 'lucide-react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Collapse,
  Dropdown,
  Flex,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  type InputRef,
} from 'antd'
import {
  basename,
  call,
  modalOpen,
  shortcut,
  report,
  save,
  saved,
  type Item,
  type Picture,
  type Question,
  type Todo,
  type View,
} from './types'
import { intake, limits, Pictures } from './Attach'
import { useLook } from './theme'
import { t, either, locale } from './i18n'

// The conversation: prompts, replies, tool calls, and the cards that ask the user something.
export function Mark({ text, open }: { text?: string; open?: (path: string, line?: number) => void }) {
  const latest = useRef(open)
  useEffect(() => {
    latest.current = open
  })
  const links = !!open
  // The same functions from one render to the next: with new ones React would rebuild every code
  // block, and its copy button would forget that it was just pressed.
  const components = useMemo<Components>(
    () => ({
      img: ({ alt }) => <span>{alt}</span>,
      pre: ({ children }) => (
        <Code
          language={
            isValidElement(children)
              ? /language-([\w+#-]+)/.exec(
                  String((children.props as { className?: string }).className ?? ''),
                )?.[1]
              : undefined
          }
        >
          {children}
        </Code>
      ),
      // Wide tables scroll inside their frame.
      table: ({ children }) => (
        <div className="tableframe">
          <table>{children}</table>
        </div>
      ),
      a: ({ href, children }) => {
        if (href && /^(https?|mailto):/i.test(href)) {
          // An address written as it is runs on into Chinese punctuation, which Markdown does not end
          // it at: only the part before is the link.
          const bare = typeof children === 'string' && /^(https?:\/\/|www\.)/i.test(children)
          const end = bare ? children.search(/[，。；：！？、（）《》「」『』【】“”‘’…]/) : -1
          const shown = end > 0 ? (children as string).slice(0, end) : children
          const url = end > 0 ? (/^www/i.test(shown as string) ? 'http://' : '') + shown : href
          return (
            <>
              {/* The main process opens it in the browser. */}
              <Typography.Link href={url} target="_blank" title={url}>
                {shown}
              </Typography.Link>
              {end > 0 && (children as string).slice(end)}
            </>
          )
        }
        const match = href?.match(/^([^:?#]+)(?:#L(\d+))?$/)
        if (!match || !links) return <span title={href}>{children}</span>
        return (
          <Typography.Link
            onClick={() => {
              try {
                latest.current?.(decodeURIComponent(match[1]), Number(match[2]))
              } catch (e) {
                report(e)
              }
            }}
          >
            {children}
          </Typography.Link>
        )
      },
    }),
    [links],
  )
  return (
    <Typography className="markdown">
      {/* A single line break is kept, as Claude desktop shows it: a bold lead-in, its text below. */}
      <Markdown remarkPlugins={[gfm, breaks]} components={components}>
        {text}
      </Markdown>
    </Typography>
  )
}
// A quiet icon button that names itself shortly after the pointer rests on it.
function Act({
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
function Copied({ text, title }: { text: () => string; title: string }) {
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
  diff: 'Diff',
  go: 'Go',
  html: 'HTML',
  java: 'Java',
  javascript: 'JavaScript',
  js: 'JavaScript',
  json: 'JSON',
  jsx: 'JSX',
  markdown: 'Markdown',
  md: 'Markdown',
  mjs: 'JavaScript',
  py: 'Python',
  python: 'Python',
  rs: 'Rust',
  rust: 'Rust',
  sh: 'Shell',
  shell: 'Shell',
  sql: 'SQL',
  toml: 'TOML',
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML',
  yml: 'YAML',
  zsh: 'Zsh',
}
const languageName = (language = '') =>
  !language || /^(text|txt|plain|plaintext)$/i.test(language)
    ? t('纯文本')
    : (languageNames[language.toLowerCase()] ?? language)
// A code block, coloured by Monaco when its language is known. While a reply streams in, the
// last colouring stays up until the next one is ready, so the block does not flicker. A new theme
// colours it again.
function Code({ children, language }: { children?: React.ReactNode; language?: string }) {
  const text = plain(children)
  const [html, paint] = useState('')
  const { palette } = useLook()
  useEffect(() => {
    if (!language || !text) return paint('')
    let live = true
    import('./colorize')
      .then((m) => m.colorize(text, language, palette))
      .then((result) => live && paint(result))
      .catch(() => live && paint(''))
    return () => {
      live = false
    }
  }, [text, language, palette])
  return (
    <div className="codeblock">
      <Flex align="center" gap={8} className="top">
        <CodeXml />
        <span className="grow">{languageName(language)}</span>
        <Copied title={t('复制代码')} text={() => text} />
      </Flex>
      {html ? <pre dangerouslySetInnerHTML={{ __html: html }} /> : <pre>{children}</pre>}
    </div>
  )
}
type Choice = [name: string, note: string | undefined, act: () => void, keys?: string]
// A main action with the less common ones folded behind an arrow.
function Split({
  label,
  keys,
  act,
  more,
}: {
  label: string
  keys?: string
  act: () => void
  more: Choice[]
}) {
  return (
    <Space.Compact>
      <Button type="primary" onClick={act}>
        {label}
        {keys && <kbd>{keys}</kbd>}
      </Button>
      {!!more.length && (
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          menu={{
            items: more.map(([name, note, , hint]) => ({
              key: name,
              label: (
                <Flex vertical>
                  {name}
                  {note && <Typography.Text type="secondary">{note}</Typography.Text>}
                </Flex>
              ),
              extra: hint,
            })),
            onClick: ({ key }) => more.find(([name]) => name === key)![2](),
          }}
        >
          <Button type="primary" title={t('更多选项')} icon={<ChevronDown />} />
        </Dropdown>
      )}
    </Space.Compact>
  )
}
// One question at a time. A single choice answers on the click; several choices wait for "next".
function Questions({
  list,
  id,
  reply,
}: {
  list: Question[]
  id: string
  reply: (action: string, data?: object) => void
}) {
  const key = 'choices:' + id
  type Pick = { selected: string[]; other: string }
  const [choices, set] = useState(() =>
    saved<Pick[]>(
      key,
      list.map(() => ({ selected: [], other: '' })),
    ),
  )
  // Coming back to the card continues at the first question still open.
  const [step, go] = useState(() =>
    Math.max(
      0,
      choices.findIndex((c) => !c.selected.length && !c.other.trim()),
    ),
  )
  const other = useRef<InputRef>(null)
  const q = list[step],
    current = choices[step]
  const value = (c: Pick) => [...c.selected, c.other.trim()].filter(Boolean).join(', ')
  function change(selected: string[], other: string) {
    const next = choices.map((v, i) => (i === step ? { selected, other } : v))
    set(next)
    save(key, next)
    return next
  }
  // Moves on with the answers as they are now, or sends them once nothing is left to ask.
  function advance(all = choices) {
    if (!value(all[step])) return
    const missing = all.findIndex((c, i) => i > step && !value(c))
    const open = missing < 0 ? all.findIndex((c) => !value(c)) : missing
    if (step + 1 < list.length) go(step + 1)
    else if (open >= 0) go(open)
    else
      reply('allow', {
        answers: Object.fromEntries(list.map((item, i) => [item.question, value(all[i])])),
      })
  }
  // A choice that shows a preview has to stay on screen to be read, so it does not answer by itself.
  const instant = !q.multiSelect && !q.options.some((o) => o.preview)
  function select(label: string) {
    if (!q.multiSelect) {
      const next = change([label], '')
      if (instant) advance(next)
      return
    }
    const on = current.selected.includes(label)
    change(
      on ? current.selected.filter((v) => v !== label) : [...current.selected, label],
      current.other,
    )
  }
  const letter = (i: number) => String.fromCharCode(65 + i)
  // The highlighted row follows the mouse and the arrow keys; the last row is the one for another answer.
  const [active, highlight] = useState(0)
  const [typing, type] = useState(false)
  const typed = typing || !!current.other
  useEffect(() => {
    highlight(0)
    type(false)
  }, [step])
  function choose(i: number) {
    if (i < q.options.length) select(q.options[i].label)
    else {
      type(true)
      requestAnimationFrame(() => other.current?.focus())
    }
  }
  // Letters (or digits) pick a choice, the arrow keys move the highlight and Enter or Space picks it,
  // unless the user is typing somewhere else.
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        target.closest('input, textarea, [contenteditable], button') ||
        modalOpen()
      )
        return
      const size = q.options.length + 1
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
        highlight((active + size + (e.key === 'ArrowDown' ? 1 : -1)) % size)
      else if (e.key === 'Enter' || e.key === ' ') choose(active)
      else if (e.key.length === 1 && /^[a-z1-9]$/i.test(e.key)) {
        const index = Number(e.key) ? Number(e.key) - 1 : e.key.toUpperCase().charCodeAt(0) - 65
        if (index >= size) return
        highlight(index)
        choose(index)
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const count = current.selected.length + (current.other.trim() ? 1 : 0)
  const last = step + 1 === list.length
  const mark = (on: boolean, i: number) =>
    q.multiSelect ? (
      <span className={'box ' + (on ? 'checked' : '')}>{on && <Check />}</span>
    ) : (
      <kbd>{letter(i)}</kbd>
    )
  return (
    <>
      <div className="ask">{q.question}</div>
      <div className="answers" role="group" aria-label={q.question}>
        {q.options.map((o, i) => {
          const on = current.selected.includes(o.label)
          return (
            <Button
              key={o.label + step}
              type="text"
              block
              className={'answer ' + (active === i ? 'active' : '')}
              aria-pressed={on}
              onMouseMove={() => highlight(i)}
              onClick={() => select(o.label)}
            >
              {mark(on, i)}
              <span className="label">
                {o.label}
                {o.description && <small>{o.description}</small>}
                {on && o.preview && <pre className="preview">{o.preview}</pre>}
              </span>
              {!q.multiSelect && <ArrowRight />}
            </Button>
          )
        })}
        {typed ? (
          <div className="answer custom">
            <Input
              key={step}
              ref={other}
              variant="borderless"
              placeholder={t('其他回答')}
              aria-label={t('其他回答')}
              value={current.other}
              onChange={(e) => change(q.multiSelect ? current.selected : [], e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                if (e.key === 'Enter') advance()
                else if (e.key === 'Escape') {
                  if (!current.other) type(false)
                  other.current?.blur()
                } else return
                e.preventDefault()
                e.stopPropagation()
              }}
            />
            {!q.multiSelect && (
              <Button
                type="primary"
                size="small"
                className="send"
                aria-label={t('提交')}
                icon={<ArrowUp />}
                disabled={!current.other.trim()}
                onClick={() => advance()}
              />
            )}
          </div>
        ) : (
          <Button
            type="text"
            block
            className={'answer ' + (active === q.options.length ? 'active' : '')}
            onMouseMove={() => highlight(q.options.length)}
            onClick={() => choose(q.options.length)}
          >
            {mark(false, q.options.length)}
            <span className="label">
              <em>{t('其他回答')}</em>
            </span>
            {!q.multiSelect && <ArrowRight />}
          </Button>
        )}
      </div>
      <Flex align="center" gap={2} className="footer">
        {list.length > 1 && (
          <>
            <Button
              type="text"
              size="small"
              aria-label={t('上一题')}
              icon={<ChevronLeft />}
              disabled={!step}
              onClick={() => go(step - 1)}
            />
            <span>{t('第 {step} 项，共 {total} 项', { step: step + 1, total: list.length })}</span>
            <Button
              type="text"
              size="small"
              aria-label={t('下一题')}
              icon={<ChevronRight />}
              disabled={last}
              onClick={() => go(step + 1)}
            />
          </>
        )}
        {q.multiSelect && <small className="count">{t('已选择 {count} 项', { count })}</small>}
        <span className="grow" />
        <Button
          type="text"
          className="skip"
          // i18n: zh — the message goes to Claude, which keeps answering in Chinese
          onClick={() => reply('deny', { message: '跳过此问题' })}
        >
          {t('跳过')}
        </Button>
        {(!instant || !last || list.length > 1) && (
          <Button type="primary" disabled={!value(current)} onClick={() => advance()}>
            {last ? t('提交') : t('下一步')}
          </Button>
        )}
      </Flex>
    </>
  )
}
// Shows what a tool call would do in the form a reviewer reads fastest: a diff for edits,
// the command for shell calls, and the raw arguments for everything else.
function Proposal({ item }: { item: Item }) {
  const input = (item.input ?? {}) as Record<string, any>
  const path = (file: string) => (
    <Typography.Text code className="path">
      {file}
    </Typography.Text>
  )
  if (item.diff?.length) {
    // A new file has only its own line numbers; an edit shows the old and the new side by side.
    const fresh = item.diff.every((row) => row.sign === '+')
    return (
      <>
        {path(input.file_path)}
        <div className="diff">
          {item.diff.map((row, i) =>
            row.gap ? (
              <div key={i} className="gap">
                ⋯
              </div>
            ) : (
              <div key={i} className={row.sign === '+' ? 'added' : row.sign === '-' ? 'removed' : ''}>
                {!fresh && <span className="no">{row.a}</span>}
                <span className="no">{row.b}</span>
                <span className="sign">{row.sign}</span>
                <code>{row.text}</code>
              </div>
            ),
          )}
        </div>
      </>
    )
  }
  if (typeof input.file_path === 'string')
    return (
      <>
        {path(input.file_path)}
        <Code>{JSON.stringify({ ...input, file_path: undefined }, null, 2)}</Code>
      </>
    )
  if (typeof input.command === 'string')
    return (
      <>
        {input.description && <Typography.Paragraph>{input.description}</Typography.Paragraph>}
        <Code>{input.command}</Code>
      </>
    )
  return <Code>{JSON.stringify(item.input, null, 2)}</Code>
}
const commands = ['Bash', 'PowerShell']
// Replies the desktop process stores on a request, in the language of the time; shown in the current one.
// i18n: zh — source texts, compared with either() and shown through t()
const settledReplies = ['已批准', '已始终允许', '已取消', '已拒绝']
// i18n: zh — also the message a skipped question sends to Claude
const fixedReplies = [...settledReplies, '跳过此问题']
const replyText = (reply?: string) => {
  const fixed = fixedReplies.find((r) => either(reply, r))
  return fixed ? t(fixed) : reply
}
function asks(item: Item) {
  const file = basename(String(item.input?.file_path ?? ''))
  if (item.name === 'Write')
    return item.exists
      ? t('允许 Claude 覆盖 {file}？', { file })
      : t('允许 Claude 创建 {file}？', { file })
  if (['Edit', 'MultiEdit', 'NotebookEdit'].includes(item.name!))
    return t('允许 Claude 编辑 {file}？', { file })
  if (commands.includes(item.name!)) return t('允许 Claude 运行此命令？')
  return t('允许 Claude 使用 {tool}？', { tool: item.name })
}
// The plan's own heading names it; without one its first line does.
const heading = (plan?: string) =>
  (plan ?? '')
    .split('\n')
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .find(Boolean)
    ?.slice(0, 80) || t('实施计划')
// A card's buttons give way to one line of text when the user wants to say what to do instead.
function Remark({
  placeholder,
  send,
  back,
  submit,
}: {
  placeholder: string
  send: string
  back: () => void
  submit: (message: string) => void
}) {
  const [message, set] = useState('')
  return (
    <>
      <Input
        autoFocus
        placeholder={placeholder}
        value={message}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Enter' && message.trim()) submit(message.trim())
          else if (e.key === 'Escape') back()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      <Flex gap={8} className="footer">
        <Button onClick={back}>{t('返回')}</Button>
        <span className="grow" />
        <Button type="primary" disabled={!message.trim()} onClick={() => submit(message.trim())}>
          {send}
        </Button>
      </Flex>
    </>
  )
}
function Request({ item, chat }: { item: Item; chat: string }) {
  const [noting, note] = useState(false)
  const [shown, show] = useState(true)
  function reply(action: string, data?: object) {
    call('answer', chat, item.id, { action, ...data })
      .then(() => localStorage.removeItem('choices:' + item.id))
      .catch(report)
  }
  const plan = item.name === 'ExitPlanMode'
  const list = item.input?.questions
  const question = item.name === 'AskUserQuestion' && Array.isArray(list) && !!list.length
  // The plan card stands in for the composer, so its shortcuts are heard anywhere in the window.
  useEffect(() => {
    if (!plan || item.reply) return
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter' || modalOpen()) return
      e.preventDefault()
      reply('allow', { mode: e.shiftKey ? 'default' : 'auto' })
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  if (item.reply) {
    if (question)
      return item.answers ? (
        <div className="answered">
          {Object.entries(item.answers).map(([q, v]) => (
            <div key={q}>
              {q}
              <strong>
                <Check />
                <span>{v}</span>
              </strong>
            </div>
          ))}
        </div>
      ) : (
        <Typography.Text type="secondary" className="resolved">
          {t('提问未回答 · {reply}', { reply: replyText(item.reply) })}
        </Typography.Text>
      )
    const settled = settledReplies.some((r) => either(item.reply, r))
    if (plan)
      return (
        <Collapse
          ghost
          size="small"
          className="tools"
          items={[
            {
              key: 'plan',
              // i18n: zh — a stored reply, compared in either language
              label: either(item.reply, '已批准')
                ? t('已提出计划“{plan}” 已批准', { plan: heading(item.input?.plan) })
                : t('已提出计划“{plan}” 未批准', { plan: heading(item.input?.plan) }),
              children: (
                <>
                  <Mark text={item.input?.plan} />
                  {!settled && (
                    <Typography.Paragraph>
                      {t('修改意见：{reply}', { reply: item.reply })}
                    </Typography.Paragraph>
                  )}
                </>
              ),
            },
          ]}
        />
      )
    // The tool's own row says how the call ended; only what the user wrote is worth repeating.
    return settled ? null : (
      <Typography.Text type="secondary" className="resolved">
        {t('已拒绝并备注：{reply}', { reply: item.reply })}
      </Typography.Text>
    )
  }
  if (question)
    return (
      <div className="question">
        <Questions list={list!} id={item.id!} reply={reply} />
      </div>
    )
  if (plan)
    return (
      <Card size="small" className="card">
        <Typography.Text type="secondary">{t('Claude 提出了一个计划')}</Typography.Text>
        <Typography.Title level={5}>{heading(item.input?.plan)}</Typography.Title>
        {item.input?.plan && (
          <Button type="link" size="small" className="toggle" onClick={() => show(!shown)}>
            {shown ? t('收起计划') : t('打开计划')}
          </Button>
        )}
        {shown && item.input?.plan && <Mark text={item.input.plan} />}
        {noting ? (
          <Remark
            placeholder={t('需要更改哪些内容？')}
            send={t('修订')}
            back={() => note(false)}
            submit={(message) => reply('deny', { message })}
          />
        ) : (
          <Flex gap={8} className="footer">
            <span className="grow" />
            <Button onClick={() => reply('deny')}>{t('拒绝')}</Button>
            <Button onClick={() => note(true)}>{t('修改…')}</Button>
            <Split
              label={t('接受并使用自动模式')}
              keys={shortcut('Enter')}
              act={() => reply('allow', { mode: 'auto' })}
              more={[
                [
                  t('接受'),
                  t('之后每次编辑和命令都先询问'),
                  () => reply('allow', { mode: 'default' }),
                  shortcut('Shift Enter'),
                ],
                [
                  t('接受并允许编辑'),
                  t('编辑文件不再询问'),
                  () => reply('allow', { mode: 'acceptEdits' }),
                ],
              ]}
            />
          </Flex>
        )}
      </Card>
    )
  return (
    <Card size="small" className="card" title={asks(item)}>
      <Proposal item={item} />
      {noting ? (
        <Remark
          placeholder={t('告诉 Claude 应改为做什么')}
          send={t('拒绝并发送')}
          back={() => note(false)}
          submit={(message) => reply('deny', { message })}
        />
      ) : (
        <Flex gap={8} className="footer">
          <Button onClick={() => note(true)}>{t('添加备注')}</Button>
          <span className="grow" />
          <Button title={t('拒绝后这一轮会停下 (Esc)')} onClick={() => reply('deny')}>
            {t('拒绝')}
          </Button>
          <Split
            label={t('允许一次')}
            keys={shortcut('Enter')}
            act={() => reply('allow')}
            more={[
              ...(item.always
                ? [
                    [
                      t('始终允许'),
                      item.always,
                      () => reply('always'),
                      shortcut('Shift Enter'),
                    ] as Choice,
                  ]
                : []),
              [t('允许并切换到自动模式'), undefined, () => reply('allow', { mode: 'auto' })],
            ]}
          />
        </Flex>
      )}
    </Card>
  )
}
// How long ago a prompt was sent: coarse while recent, a date once it is old.
function ago(time: number, now: number) {
  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) return t('现在')
  if (minutes < 60) return t('{count}分钟前', { count: minutes })
  if (minutes < 1440) return t('{count}小时前', { count: Math.floor(minutes / 60) })
  if (minutes < 10080) return t('{count}天前', { count: Math.floor(minutes / 1440) })
  const date = new Date(time)
  const thisYear = date.getFullYear() === new Date(now).getFullYear()
  return date.toLocaleDateString(locale(), {
    year: thisYear ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
function Sent({ time, now }: { time?: number; now: number }) {
  return time ? (
    <Typography.Text type="secondary" className="time" title={new Date(time).toLocaleString(locale())}>
      {ago(time, now)}
    </Typography.Text>
  ) : null
}
// The last reply of a turn has its actions at its lower left and keeps room for them.
function Reply({
  item,
  chat,
  final,
  end,
  open,
}: {
  item: Item
  chat: string
  final: boolean
  // Where this reply's turn stops, when it is the turn's last reply and nothing is running.
  end?: number
  open: (file: string, line?: number) => void
}) {
  const [now, look] = useState(Date.now)
  return (
    <article className={'assistant ' + (final ? 'final' : '')} onMouseEnter={() => look(Date.now())}>
      <Mark text={item.text} open={open} />
      {/* Only the reply that ends a turn has actions; replies between tool calls are steps of it. */}
      {final && (
        <Flex align="center" className="actions">
          <Copied title={t('复制消息')} text={() => item.text || ''} />
          {end !== undefined && (
            <Act
              label={t('从此处分叉')}
              icon={<GitFork />}
              onClick={() =>
                call('fork', chat, end)
                  .then((next) => window.dispatchEvent(new CustomEvent('openChat', { detail: next })))
                  .catch(report)
              }
            />
          )}
          <Sent time={item.time} now={now} />
        </Flex>
      )}
    </article>
  )
}
const consequence = t(
  '保存后，这条消息之后的对话会被丢弃，期间 Claude 对文件的改动也会回退，之后可以撤销。终端命令造成的改动不保证能回退。',
)
// Edits a sent prompt where it stands. Saving drops every later turn and reverts tracked file edits.
function Rewrite({
  item,
  chat,
  root,
  close,
}: {
  item: Item
  chat: string
  root: string
  close: () => void
}) {
  const [text, set] = useState(item.text || '')
  const [pictures, setPictures] = useState<Picture[]>(item.images ?? [])
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [explained, explain] = useState(false)
  const [asking, ask] = useState(false)
  const [quiet, hush] = useState(false)
  const before = item.images ?? []
  const changed =
    text.trim() !== (item.text || '').trim() ||
    pictures.length !== before.length ||
    pictures.some((p, i) => p.id !== before[i].id)
  const ready = changed && !busy && (!!text.trim() || !!pictures.length)
  async function attach(files: File[]) {
    if (!files.length) return
    try {
      const found = await intake(files, root, [])
      const room = limits.count - pictures.length
      setPictures((list) => [...list, ...found.pictures.slice(0, Math.max(0, room))])
      if (found.paths.length)
        set((value) => (value && !/\s$/.test(value) ? value + ' ' : value) + found.paths.join(' ') + ' ')
      if (found.problems.length) fail(found.problems.join(t('；')))
    } catch (e) {
      fail((e as Error).message)
    }
  }
  async function submit(confirmed = false) {
    if (!ready) return
    if (!confirmed && !saved('quiet:edit', false)) return ask(true)
    ask(false)
    if (quiet) save('quiet:edit', true)
    wait(true)
    fail('')
    try {
      await call('edit', chat, item.checkpoint, text.trim(), !!item.parallel, undefined, pictures)
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [error, explained])
  return (
    <section
      className="rewrite"
      ref={box}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        void attach([...e.dataTransfer.files])
      }}
    >
      <Pictures
        list={pictures}
        remove={busy ? undefined : (i) => setPictures((list) => list.filter((_, j) => j !== i))}
      />
      <Input.TextArea
        aria-label={t('编辑消息')}
        autoFocus
        autoSize={{ minRows: 1, maxRows: 16 }}
        onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
        onPaste={(e) => {
          if (!e.clipboardData.files.length) return
          e.preventDefault()
          void attach([...e.clipboardData.files])
        }}
        value={text}
        disabled={busy}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Escape') close()
          else if (e.key === 'Enter' && !e.shiftKey) void submit()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      <Modal
        open={asking}
        title={t('回退并发送此编辑？')}
        onCancel={() => ask(false)}
        footer={
          <Flex align="center" gap={8}>
            <Checkbox checked={quiet} onChange={(e) => hush(e.target.checked)}>
              {t('不再显示')}
            </Checkbox>
            <span className="grow" />
            <Button onClick={() => ask(false)}>{t('取消')}</Button>
            <Button type="primary" autoFocus onClick={() => submit(true)}>
              {t('回退并发送')}
            </Button>
          </Flex>
        }
      >
        {t(
          '您的编辑将替换原始消息，并将其后的所有内容移出对话，期间 Claude 对文件的改动也会回退。之后可以撤销。',
        )}
      </Modal>
      {explained && <Typography.Text type="secondary">{consequence}</Typography.Text>}
      {error && <Alert type="error" showIcon title={error} />}
      <Flex gap={8} justify="flex-end">
        <Button
          type={explained ? 'primary' : 'text'}
          ghost={explained}
          title={consequence}
          icon={<Info />}
          onClick={() => explain(!explained)}
        />
        <Button disabled={busy} onClick={close}>
          {t('取消')}
        </Button>
        <Button type="primary" disabled={!ready} loading={busy} onClick={() => submit()}>
          {busy ? t('正在保存…') : t('保存')}
        </Button>
      </Flex>
    </section>
  )
}
type Preview = { filesChanged?: string[]; insertions?: number; deletions?: number }
const scopes: [string, string, string][] = [
  [
    'both',
    t('代码与对话'),
    t(
      '这条消息及之后的对话会移出，文件恢复到发送这条消息之前的样子。回退后可以撤销；终端命令造成的改动不保证能恢复。',
    ),
  ],
  ['chat', t('仅限对话'), t('只移出这条消息及之后的对话，文件保持现在的样子。回退后可以撤销。')],
  ['files', t('仅代码'), t('只把文件恢复到发送这条消息之前的样子，对话保持不变。这一项不能撤销。')],
]
// Asks before going back to a prompt: what to restore, and which files that would touch.
function Back({ item, chat, close }: { item: Item; chat: string; close: () => void }) {
  const [scope, pick] = useState('both')
  const [preview, set] = useState<Preview>()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    call('rewind', chat, item.checkpoint, 'preview')
      .then((found) => set(found ?? {}))
      .catch(() => set({}))
  }, [])
  const files = preview?.filesChanged ?? []
  // With no file to restore, only the conversation can go back.
  const chosen = files.length ? scope : 'chat'
  async function confirm() {
    wait(true)
    fail('')
    try {
      if (chosen === 'files') await call('rewind', chat, item.checkpoint, 'files', preview)
      else {
        const draft = await call(
          'rewindTo',
          chat,
          item.checkpoint,
          chosen === 'chat' ? 'chat' : undefined,
        )
        window.dispatchEvent(new CustomEvent('restoreDraft', { detail: { chat, ...draft } }))
      }
      close()
    } catch (e) {
      fail((e as Error).message)
      wait(false)
    }
  }
  return (
    <Modal
      open
      title={t('回退到此消息？')}
      rootClassName="backModal ownKeys"
      maskClosable={!busy}
      keyboard={!busy}
      closable={!busy}
      onCancel={close}
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            {t('取消')}
          </Button>
          <Button type="primary" loading={busy} disabled={!preview} onClick={confirm}>
            {busy ? t('正在回溯…') : t('回溯')}
          </Button>
        </>
      }
    >
      <Typography.Paragraph type="secondary" ellipsis className="quote">
        {item.text || t('图片')}
      </Typography.Paragraph>
      {!preview ? (
        <Typography.Paragraph>
          <Spin size="small" /> {t('正在检查文件改动…')}
        </Typography.Paragraph>
      ) : files.length ? (
        <>
          <Flex align="center" gap={8}>
            {t('恢复')}
            <Select
              aria-label={t('恢复')}
              className="grow"
              value={scope}
              disabled={busy}
              onChange={pick}
              options={scopes.map(([value, label]) => ({ value, label }))}
            />
          </Flex>
          {chosen !== 'chat' && (
            <Card
              size="small"
              className="filelist"
              title={
                <>
                  {t('将恢复 {count} 个文件', { count: files.length })}{' '}
                  <Lines added={preview.insertions ?? 0} removed={preview.deletions ?? 0} />
                </>
              }
            >
              {files.map((file) => (
                <Typography.Text key={file} ellipsis title={file} className="file">
                  <FileCode2 /> {basename(file)}
                </Typography.Text>
              ))}
            </Card>
          )}
        </>
      ) : (
        <Typography.Paragraph>
          {item.away
            ? t('这条消息发送时，会话还在别的文件夹里，所以不恢复文件。')
            : t('这条消息之后没有可以恢复的文件改动，只回退对话。')}
        </Typography.Paragraph>
      )}
      {preview && (
        <Typography.Paragraph type="secondary">
          {scopes.find(([value]) => value === chosen)![2]}
        </Typography.Paragraph>
      )}
      {error && <Alert type="error" showIcon title={error} />}
    </Modal>
  )
}
function Prompt({
  item,
  chat,
  root,
  locked,
}: {
  item: Item
  chat: string
  root: string
  locked: boolean
}) {
  const [editing, edit] = useState(false)
  const [backing, back] = useState(false)
  const [busy, wait] = useState(false)
  // Read again on every hover, which is the only time the label can be seen.
  const [now, look] = useState(Date.now)
  const reason = item.steer
    ? t('运行中插入的消息不能单独回退或编辑')
    : !item.checkpoint
      ? t('这条消息没有检查点')
      : locked
        ? t('执行结束后可用')
        : ''
  async function run(task: () => Promise<unknown>) {
    if (busy) return
    wait(true)
    try {
      await task()
    } catch (e) {
      report(e)
    } finally {
      wait(false)
    }
  }
  const actions: [string, React.ReactNode, () => void][] = [
    [
      t('从此处分叉'),
      <GitFork />,
      () =>
        run(async () => {
          const result = await call('rewind', chat, item.checkpoint, 'chat')
          save('draft:' + result.chat.id, result.draft)
          window.dispatchEvent(new CustomEvent('openChat', { detail: result.chat }))
        }),
    ],
    [t('回退到此处'), <Undo2 />, () => back(true)],
    [t('编辑'), <Pencil />, () => edit(true)],
  ]
  if (editing && !reason)
    return <Rewrite item={item} chat={chat} root={root} close={() => edit(false)} />
  return (
    <article className="user" onMouseEnter={() => look(Date.now())}>
      <Pictures list={item.images} />
      {item.text && <div>{item.text}</div>}
      <Flex align="center" className="actions">
        <Sent time={item.time} now={now} />
        {actions.map(([label, icon, act]) => (
          <Act
            key={label}
            label={label}
            hint={reason || label}
            icon={icon}
            disabled={!!reason || busy}
            onClick={act}
          />
        ))}
        <Copied title={t('复制消息')} text={() => item.text || ''} />
      </Flex>
      {item.steer === 'pending' && (
        <Button
          type="link"
          size="small"
          className="hurry"
          title={t('停止当前这一步，马上处理这条消息')}
          onClick={() => call('hurry', chat).catch(report)}
        >
          {t('立即发送')}
        </Button>
      )}
      {backing && <Back item={item} chat={chat} close={() => back(false)} />}
    </article>
  )
}
// Tool calls read as what was done, not which tool did it: a verb, then what it acted on.
type Kind = 'read' | 'write' | 'edit' | 'run' | 'search' | 'web' | 'agent' | 'other'
// doing: in progress; done: finished; tried: refused or failed; many: a finished group of them.
const kinds: Record<
  Kind,
  { doing: string; done: string; tried: string; many: (count: number) => string }
> = {
  read: {
    doing: t('正在读取'),
    done: t('已读取'),
    tried: t('尝试读取'),
    many: (count) => t('已读取 {count} 个文件', { count }),
  },
  write: {
    doing: t('正在写入'),
    done: t('已创建'),
    tried: t('尝试创建'),
    many: (count) => t('已创建 {count} 个文件', { count }),
  },
  edit: {
    doing: t('正在编辑'),
    done: t('已编辑'),
    tried: t('尝试编辑'),
    many: (count) => t('已编辑 {count} 个文件', { count }),
  },
  run: {
    doing: t('正在运行命令'),
    done: t('已运行'),
    tried: t('尝试运行'),
    many: (count) => t('已运行 {count} 个命令', { count }),
  },
  search: {
    doing: t('正在搜索'),
    done: t('已搜索'),
    tried: t('尝试搜索'),
    many: (count) => t('已搜索 {count} 次', { count }),
  },
  web: {
    doing: t('正在查询网页'),
    done: t('已查询网页'),
    tried: t('尝试查询网页'),
    many: (count) => t('已查询网页 {count} 次', { count }),
  },
  agent: {
    doing: t('正在执行子任务'),
    done: t('已派出'),
    tried: t('尝试派出'),
    many: (count) => t('已派出 {count} 个子任务', { count }),
  },
  other: {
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
}
const created = (tool: Item) => tool.name === 'Write' && /created/i.test(tool.output || '')
// Writing over a file that was already there is an edit.
const kindOf = (tool: Item): Kind => {
  const kind = named[tool.name || ''] ?? 'other'
  return kind === 'write' && tool.state === 'done' && !created(tool) ? 'edit' : kind
}
// The stored arguments are cut off when long, and then there is nothing to read from them.
function args(tool: Item): Record<string, unknown> {
  try {
    return JSON.parse(tool.text || '{}')
  } catch {
    return {}
  }
}
function label(tool: Item) {
  const kind = kindOf(tool)
  const { doing, done, tried } = kinds[kind]
  const input = args(tool)
  const first = (value: unknown) =>
    typeof value === 'string' ? value.trim().split('\n')[0].slice(0, 80) : ''
  const subject =
    kind === 'run'
      ? first(input.description) || first(input.command)
      : kind === 'search'
        ? first(input.pattern)
        : kind === 'web'
          ? first(input.query) || first(input.url)
          : kind === 'agent'
            ? first(input.description)
            : kind === 'other'
              ? tool.name
              : tool.file && basename(tool.file)
  // A command's own description already says what it does.
  if (kind === 'run' && subject && tool.state) return subject
  // A call that was refused or failed only tried.
  const verb = !tool.state ? doing : tool.refused || tool.state === 'error' ? tried : done
  return [verb, subject].join(' ')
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
const fate = (tool: Item) => {
  const end = endOf(tool)
  return end ? ends[end].word : ''
}
function Fate({ tool }: { tool: Item }) {
  const end = endOf(tool)
  return end ? <Tag color={end === 'error' ? 'error' : 'default'}>{ends[end].word}</Tag> : null
}
function outline(items: Item[]) {
  const finished = items.filter((x) => x.state)
  if (finished.length === 1) return [label(finished[0]), fate(finished[0])].filter(Boolean).join(' ')
  const groups = new Map<Kind, Item[]>()
  for (const tool of finished) groups.set(kindOf(tool), [...(groups.get(kindOf(tool)) ?? []), tool])
  const parts = [...groups].map(([kind, list]) => {
    const { done, many } = kinds[kind]
    const file = list.length === 1 && ['read', 'write', 'edit'].includes(kind) && list[0].file
    return file ? done + ' ' + basename(file) : many(list.length)
  })
  const counted = (['error', 'refused', 'stopped'] as End[])
    .map((end) => [items.filter((x) => endOf(x) === end).length, end] as const)
    .filter(([count]) => count)
    .map(([count, end]) => ends[end].many(count))
  return parts.join(', ') + (counted.length ? t('（{list}）', { list: counted.join(t('，')) }) : '')
}
const total = (list: { added?: number; removed?: number; state?: string }[]) => ({
  added: list.reduce((sum, x) => sum + ((x.state ?? 'done') === 'done' ? (x.added ?? 0) : 0), 0),
  removed: list.reduce((sum, x) => sum + ((x.state ?? 'done') === 'done' ? (x.removed ?? 0) : 0), 0),
})
export function Lines({ added, removed }: { added?: number; removed?: number }) {
  return (
    <>
      {!!added && (
        <Typography.Text type="success" className="lines">
          +{added}
        </Typography.Text>
      )}
      {!!removed && (
        <Typography.Text type="danger" className="lines">
          −{removed}
        </Typography.Text>
      )}
    </>
  )
}
// first/last: the turn's first and last calls on the file. calls: every call on it, given when not
// all of them kept their copies, so that the change is pieced together from their arguments instead.
export type Change = {
  file: string
  added: number
  removed: number
  created: boolean
  first: string
  last: string
  calls?: string[]
}
// The files a turn's finished edits touched, in the order they were first touched.
export function changed(items: Item[]) {
  const files = new Map<string, Change & { kept: boolean; ids: string[] }>()
  for (const tool of items) {
    if (tool.kind !== 'tool' || tool.state !== 'done' || !tool.file) continue
    if (!['write', 'edit'].includes(named[tool.name || ''])) continue
    const change = files.get(tool.file) ?? {
      file: tool.file,
      added: 0,
      removed: 0,
      created: false,
      first: tool.id!,
      last: tool.id!,
      kept: true,
      ids: [],
    }
    change.created ||= created(tool)
    change.added += tool.added ?? 0
    change.removed += tool.removed ?? 0
    change.kept &&= !!tool.kept
    change.last = tool.id!
    change.ids.push(tool.id!)
    files.set(tool.file, change)
  }
  return [...files.values()].map(({ kept, ids, ...c }): Change => (kept ? c : { ...c, calls: ids }))
}
// What a finished turn changed on disk. The latest turn's changes can be put back from here.
export function Changes({
  files,
  chat,
  turn,
  latest,
  open,
}: {
  files: Change[]
  chat: string
  turn: Item
  latest: boolean
  open: (files: Change[]) => void
}) {
  const [busy, wait] = useState(false)
  async function undo() {
    wait(true)
    try {
      await call('revert', chat, turn.checkpoint)
    } catch (e) {
      report(e)
    } finally {
      wait(false)
    }
  }
  const action = turn.reverted ? (
    <Typography.Text type="secondary">{t('已撤销')}</Typography.Text>
  ) : latest && turn.checkpoint && !turn.away ? (
    <Popconfirm
      title={t('撤销这一轮的改动？')}
      description={t('改动的文件会恢复到这一轮开始之前的样子，之后手动做的修改也会被覆盖。')}
      okText={t('确认撤销')}
      onConfirm={undo}
    >
      <Button type="text" size="small" className="undo" loading={busy}>
        {busy ? t('正在撤销…') : t('撤销')}
      </Button>
    </Popconfirm>
  ) : null
  // As in the Claude app: a header with the count and undo, a row per file that opens its diff,
  // and the totals with a way to open every diff of the turn.
  return (
    <div className="changes">
      <Flex align="center" className="head">
        <span className="grow">{t('已更改 {count} 个文件', { count: files.length })}</span>
        {action}
      </Flex>
      {files.map((f) => (
        <button
          type="button"
          className={'row ' + (f.created ? 'created' : '')}
          key={f.file}
          title={f.file}
          onClick={() => open([f])}
        >
          <CodeXml />
          <span className="name">{basename(f.file)}</span>
          {f.created ? (
            <Typography.Text type="success" className="lines">
              A +{f.added}
            </Typography.Text>
          ) : (
            <Lines {...f} />
          )}
        </button>
      ))}
      <button type="button" className="sum" onClick={() => open(files)}>
        {t('查看更改')}
        <Lines {...total(files)} />
      </button>
    </div>
  )
}
// Marks where the conversation was cut by a rewind or an edit, and takes the cut back.
export function Rewound({ chat, files, locked }: { chat: string; files: number; locked: boolean }) {
  const [changed, warn] = useState<string[]>()
  const [busy, wait] = useState(false)
  async function undo(force = false) {
    wait(true)
    try {
      const back = await call('undo', chat, force)
      if (back.changed) return warn(back.changed)
      window.dispatchEvent(new CustomEvent('rewindUndone', { detail: { chat, text: back.text } }))
    } catch (e) {
      report(e)
    } finally {
      wait(false)
    }
  }
  return (
    <Alert
      className="rewound"
      type={changed ? 'warning' : 'info'}
      showIcon
      title={
        changed
          ? t('这些文件在回退后又被改过，撤销会覆盖它们：{files}', { files: changed.join(t('、')) })
          : files
            ? t('已回退到此处，恢复了 {count} 个文件', { count: files })
            : t('已回退到此处')
      }
      action={
        <Space>
          {changed && (
            <Button size="small" onClick={() => warn(undefined)}>
              {t('取消')}
            </Button>
          )}
          {!locked && (
            <Button size="small" loading={busy} onClick={() => undo(!!changed)}>
              {changed ? t('仍然撤销') : t('撤销回退')}
            </Button>
          )}
        </Space>
      }
    />
  )
}
// Where an undone rewind had cut: it can be made again until the next message is sent.
export function Restored({
  chat,
  redo,
  locked,
}: {
  chat: string
  redo: { uuid: string; scope?: string }
  locked: boolean
}) {
  const [busy, wait] = useState(false)
  async function again() {
    wait(true)
    try {
      const draft = await call('rewindTo', chat, redo.uuid, redo.scope)
      window.dispatchEvent(new CustomEvent('restoreDraft', { detail: { chat, ...draft } }))
    } catch (e) {
      report(e)
      wait(false)
    }
  }
  return (
    <Alert
      className="rewound"
      type="info"
      showIcon
      title={t('已撤销回退')}
      action={
        !locked && (
          <Button size="small" loading={busy} onClick={again}>
            {t('重做回退')}
          </Button>
        )
      }
    />
  )
}
// The plan of the turn in progress, kept in view under the conversation. It is only shown while
// the turn runs and some step is still open.
// still: the turn stopped, so the step it was on no longer spins.
export function Todos({ list, still = false }: { list: Todo[]; still?: boolean }) {
  const done = list.filter((todo) => todo.status === 'completed').length
  return (
    <div className="todos">
      <Flex align="center" justify="space-between" className="summary">
        <span>{t('计划')}</span>
        <span>
          {done} / {list.length}
        </span>
      </Flex>
      {list.map((todo) => (
        <Flex key={todo.id} align="center" gap={10} className={'row ' + todo.status}>
          {todo.status === 'completed' ? (
            <CircleCheck />
          ) : todo.status === 'in_progress' ? (
            still ? (
              <CircleMinus />
            ) : (
              <LoaderCircle className="spin" />
            )
          ) : (
            <CircleDashed />
          )}
          <span>{(todo.status === 'in_progress' && todo.doing) || todo.text}</span>
        </Flex>
      ))}
    </div>
  )
}
const elapsed = (seconds: number) =>
  seconds < 60
    ? t('{s}秒', { s: seconds })
    : t('{m}分{s}秒', { m: Math.floor(seconds / 60), s: seconds % 60 })
// What a running turn is doing right now, and since when: the open tool call, or else the model
// thinking or writing since the last thing that finished. events: the turn, from its prompt on.
function activity(events: Item[]) {
  const tool = [...events].reverse().find((e) => e.kind === 'tool' && !e.state)
  const since = Math.max(
    0,
    ...events.map((e) =>
      e.kind === 'tool' ? (e.ended ?? 0) : e.kind === 'thinking' ? 0 : (e.time ?? 0),
    ),
  )
  if (tool) return { tool, text: label(tool), since: tool.time ?? since }
  return { text: events.at(-1)?.kind === 'assistant' ? t('正在回复') : t('思考中'), since }
}
// The line under a running turn: what it is doing and how long that step has taken, or that it
// waits for the user. The chevron opens the arguments of the call in progress.
export function Working({ events, waiting }: { events: Item[]; waiting: boolean }) {
  const [now, tick] = useState(Date.now)
  const [open, show] = useState(false)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  if (waiting)
    return (
      <div className="working">
        <span className="waiting">
          <CircleDot />
          <span>{t('需要您的输入')}</span>
        </span>
      </div>
    )
  const { tool, text, since } = activity(events)
  const seconds = since ? Math.max(0, Math.floor((now - since) / 1000)) : 0
  const detail =
    tool && (typeof args(tool).command === 'string' ? (args(tool).command as string) : tool.text)
  return (
    <div className="working">
      <button
        type="button"
        className="now"
        aria-expanded={detail ? open : undefined}
        disabled={!detail}
        onClick={() => show(!open)}
      >
        <span className="dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <span className="what">{text}</span>
        {!!since && <span className="took">{elapsed(seconds)}</span>}
        {detail && <ChevronRight className={open ? 'open' : ''} />}
      </button>
      {open && detail && <Code>{detail}</Code>}
    </div>
  )
}
// Whether a reply ends by asking a yes-or-no question: its last sentence is a question of that
// kind, not a choice between things.
export function asksYesNo(text?: string) {
  const line =
    (text ?? '')
      .trim()
      .split('\n')
      .filter((l) => l.trim())
      .at(-1) ?? ''
  const sentence = (
    line
      .split(/(?<=[。！!；;])/)
      .filter((p) => p.trim())
      .at(-1) ?? ''
  ).replace(/[*_\s]+$/, '')
  if (
    !/[？?]$/.test(sentence) ||
    /还是|或者|哪个|哪种|哪些|什么|怎么|如何|\bor\b|\bwhich\b|\bwhat\b|\bhow\b/i.test(sentence)
  )
    return false
  return /吗|么|是否|要不要|需不需要|可不可以|能不能|好不好|行不行|\b(shall|should|can|may) (i|we)\b|\b(do|would) you (want|like)\b|\bwant me to\b|\bok(ay)? to\b|\bis (that|this|it) (ok|okay|fine|alright)\b|\b(ready|good) to (go|proceed)\b/i.test(
    sentence,
  )
}
// Two answers under a reply that asked yes or no, as in Claude desktop: one click, or Ctrl+Enter
// with an empty input, sends it. Closing hides them for that reply.
export function QuickReplies({ chat, stamp }: { chat: string; stamp: number }) {
  const key = 'quick:' + chat
  const [closed, close] = useState(() => saved(key, 0) === stamp)
  const answer = (text: string) => call('send', chat, text, false, [], false).catch(report)
  // i18n: zh — what the buttons send goes to Claude, which keeps answering in Chinese
  const [yes, no] = ['好的', '先不用']
  useEffect(() => {
    if (closed) return
    const keys = (e: KeyboardEvent) => {
      const input = document.querySelector<HTMLTextAreaElement>('.composer textarea')
      if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter' || e.defaultPrevented || modalOpen()) return
      if (input?.value.trim() || document.querySelector('.composer .thumb')) return
      e.preventDefault()
      void answer(yes)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [closed, chat])
  if (closed) return null
  return (
    <Flex align="center" gap={8} className="quick">
      <Button type="primary" onClick={() => answer(yes)}>
        {t('好的')} <kbd>{shortcut('Enter')}</kbd>
      </Button>
      <Button onClick={() => answer(no)}>{t('先不用')}</Button>
      <Button
        type="text"
        title={t('关闭')}
        aria-label={t('关闭')}
        icon={<X />}
        onClick={() => {
          save(key, stamp)
          close(true)
        }}
      />
    </Flex>
  )
}
// One tool call inside a group: what it did, its arguments, and its output.
function ToolCall({ tool, view, open }: { tool: Item; view: View; open: (file: string) => void }) {
  return (
    <div className="call">
      <Collapse
        ghost
        size="small"
        defaultActiveKey={view === 'verbose' ? ['call'] : []}
        items={[
          {
            key: 'call',
            label: (
              <>
                {label(tool)} <Fate tool={tool} />
              </>
            ),
            children: (
              <>
                <Typography.Text type="secondary">{tool.name}</Typography.Text>
                {typeof args(tool).command === 'string' ? (
                  <Code language={tool.name === 'PowerShell' ? 'powershell' : 'shell'}>
                    {args(tool).command as string}
                  </Code>
                ) : (
                  <Code>{tool.text}</Code>
                )}
                {tool.output && <Code>{tool.output}</Code>}
              </>
            ),
          },
        ]}
      />
      {tool.file && (
        <Typography.Link className="file" onClick={() => open(tool.file!)}>
          <FileCode2 /> {tool.file}
        </Typography.Link>
      )}
    </div>
  )
}
export const Message = memo(
  function Message({
    items,
    chat,
    root,
    locked,
    final,
    end,
    view,
    open,
  }: {
    items: Item[]
    chat: string
    root: string
    locked: boolean
    final: boolean
    end?: number
    view: View
    open: (file: string, line?: number) => void
  }) {
    const e = items[0]
    // Thinking is not shown, as in Claude desktop: the line under a running turn says 思考中.
    if (e.kind === 'thinking') return null
    // Until a call finishes, the line under the turn says what it is doing.
    if (e.kind === 'tool' && !items.some((t) => t.state)) return null
    if (e.kind === 'tool')
      return (
        <Collapse
          key={view}
          ghost
          size="small"
          className="tools"
          expandIconPlacement="end"
          defaultActiveKey={view === 'verbose' ? ['tools'] : []}
          items={[
            {
              key: 'tools',
              label: (
                <>
                  {outline(items)} <Lines {...total(items)} />
                </>
              ),
              children: items.map((tool) => (
                <ToolCall key={tool.id} tool={tool} view={view} open={open} />
              )),
            },
          ]}
        />
      )
    if (e.kind === 'request') return <Request item={e} chat={chat} />
    if (e.kind === 'notice') return <Alert type="warning" className="notice" title={e.text} />
    if (e.kind === 'user') return <Prompt item={e} chat={chat} root={root} locked={locked} />
    return <Reply item={e} chat={chat} final={final} end={final ? end : undefined} open={open} />
  },
  (a, b) =>
    a.chat === b.chat &&
    a.locked === b.locked &&
    a.final === b.final &&
    a.end === b.end &&
    a.view === b.view &&
    JSON.stringify(a.items) === JSON.stringify(b.items),
)

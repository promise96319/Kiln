import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ChevronDown, MessageSquarePlus, Pencil, X } from 'lucide-react'
import { Button, Flex, Input, Typography } from 'antd'
import { t } from './i18n'

// Comments on Claude's replies: select some words, say what is wrong with them where they stand, and send
// all comments with the next message.

export type Note = {
  id: string
  quote: string
  text: string
  // Where the words are: which of the replies on screen, and from which of its letters to which. White
  // space does not count: it differs between plain code and the same code coloured.
  reply: number
  from: number
  to: number
}
type Point = { x: number; y: number }

const bare = (s: string) => s.replace(/\s+/g, '')
const repliesIn = (scroll: Element | null) => [
  ...(scroll?.querySelectorAll('article.assistant > .markdown') ?? []),
]
// The texts of a reply, without the names and buttons of its code blocks, which change.
function textsOf(reply: Element) {
  const walk = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT)
  const list: Text[] = []
  while (walk.nextNode()) {
    const node = walk.currentNode as Text
    if (!node.parentElement!.closest('button, .codeblock .top')) list.push(node)
  }
  return list
}
// The letters of a reply that are in a range.
function lettersIn(reply: Element, range: Range) {
  let count = 0
  let from = -1
  let to = -1
  for (const node of textsOf(reply)) {
    if (range.intersectsNode(node)) {
      const start = node === range.startContainer ? range.startOffset : 0
      const end = node === range.endContainer ? range.endOffset : node.length
      const before = count + bare(node.data.slice(0, start)).length
      const inside = bare(node.data.slice(start, end)).length
      if (inside) {
        if (from < 0) from = before
        to = before + inside
      }
    }
    count += bare(node.data).length
  }
  return from < 0 ? undefined : { from, to }
}
function rangeOf(reply: Element, from: number, to: number) {
  const range = new Range()
  let count = 0
  for (const node of textsOf(reply))
    for (let i = 0; i < node.length; i++) {
      if (/\s/.test(node.data[i])) continue
      if (count === from) range.setStart(node, i)
      if (++count === to) {
        range.setEnd(node, i + 1)
        return range
      }
    }
}
// Where a comment's words are now. After a rewind they may be in another reply, or gone.
function find(scroll: Element | null, note: Note) {
  const words = bare(note.quote)
  const replies = repliesIn(scroll)
  const inOrder = replies
    .map((reply, i) => ({ reply, away: Math.abs(i - note.reply) }))
    .sort((a, b) => a.away - b.away)
  for (const { reply, away } of inOrder) {
    const text = textsOf(reply)
      .map((node) => bare(node.data))
      .join('')
    if (!away && text.slice(note.from, note.to) === words) return rangeOf(reply, note.from, note.to)
    const at = text.indexOf(words)
    if (at >= 0) return rangeOf(reply, at, at + words.length)
  }
}
// What is selected, if it is in one reply.
function selected(scroll: Element | null) {
  const selection = getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const found = repliesIn(scroll).flatMap((element, reply) => {
    const letters = range.intersectsNode(element) && lettersIn(element, range)
    return letters ? [{ element, reply, ...letters }] : []
  })
  if (found.length !== 1) return
  const { element, reply, from, to } = found[0]
  // Three clicks select a paragraph and the start of what follows it, which may not be the reply's.
  const words = rangeOf(element, from, to)
  return words && { reply, from, to, words }
}
function endOf(range: Range) {
  const rects = [...range.getClientRects()].filter((r) => r.width)
  return rects.at(-1)
}

export function Notes({
  scroll,
  notes,
  keep,
  noting,
  note,
  stamp,
}: {
  scroll: RefObject<HTMLDivElement | null>
  notes: Note[]
  keep: (change: (now: Note[]) => Note[]) => void
  // The comment being written or changed.
  noting?: Note
  note: (n?: Note) => void
  // Changes with the conversation.
  stamp: unknown
}) {
  const layer = useRef<HTMLDivElement>(null)
  const [offer, setOffer] = useState<Point>()
  const [marks, setMarks] = useState<Record<string, Point>>({})
  const ranges = useRef(new Map<string, Range>())
  // A place in the window, as one in the conversation, which scrolls.
  function within(x: number, y: number) {
    const origin = layer.current!.getBoundingClientRect()
    return { x: Math.round(x - origin.left), y: Math.round(y - origin.top) }
  }
  function place() {
    ranges.current.clear()
    const next: Record<string, Point> = {}
    for (const n of [...notes.filter((n) => n.id !== noting?.id), ...(noting ? [noting] : [])]) {
      const range = find(scroll.current, n)
      const end = range && endOf(range)
      if (!range || !end) continue
      ranges.current.set(n.id, range)
      next[n.id] = within(end.right, end.bottom)
    }
    const of = (list: Note[]) => new Highlight(...list.flatMap((n) => ranges.current.get(n.id) ?? []))
    CSS.highlights.set('notes', of(notes.filter((n) => n.id !== noting?.id)))
    CSS.highlights.set('noting', of(noting ? [noting] : []))
    setMarks((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
  }
  const placing = useRef(place)
  placing.current = place
  useLayoutEffect(() => placing.current(), [notes, noting, stamp])
  useEffect(() => {
    // Text moves as the window changes, code is coloured and diagrams are drawn.
    const watch = new ResizeObserver(() => placing.current())
    watch.observe(layer.current!.parentElement!)
    return () => {
      watch.disconnect()
      CSS.highlights.delete('notes')
      CSS.highlights.delete('noting')
    }
  }, [])
  useEffect(() => {
    const area = scroll.current!
    const own = (e: Event) => layer.current?.contains(e.target as Node)
    const gone = () => getSelection()?.isCollapsed && setOffer(undefined)
    const down = (e: Event) => own(e) || setOffer(undefined)
    let timer: ReturnType<typeof setTimeout>
    const up = (e: Event) => {
      if (own(e)) return
      // A press on what is selected only takes the selection away after this.
      clearTimeout(timer)
      timer = setTimeout(() => {
        const found = selected(area)
        const end = found && endOf(found.words)
        setOffer(end && within(end.right, end.bottom))
      })
    }
    document.addEventListener('selectionchange', gone)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', gone)
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
    }
  }, [])
  // A click on words with a comment opens it.
  useEffect(() => {
    const area = scroll.current!
    const click = (e: MouseEvent) => {
      if (!getSelection()?.isCollapsed || (e.target as Element).closest('a, button, .notes')) return
      const hit = notes.find((n) =>
        [...(ranges.current.get(n.id)?.getClientRects() ?? [])].some(
          (r) =>
            e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom,
        ),
      )
      if (hit) note(hit)
    }
    area.addEventListener('click', click)
    return () => area.removeEventListener('click', click)
  }, [notes])
  function start() {
    const found = selected(scroll.current)
    setOffer(undefined)
    if (!found) return
    const { words, ...at } = found
    // The selection's text has the line breaks that a range's own lacks.
    const selection = getSelection()!
    selection.removeAllRanges()
    selection.addRange(words)
    const quote = selection
      .toString()
      .replace(/\u00a0/g, ' ') // as coloured code has them
      .replace(/\n\s*\n/g, '\n')
      .trim()
    selection.removeAllRanges()
    note({ id: crypto.randomUUID(), quote, text: '', ...at })
  }
  // Its words may be gone: it is then changed where the reader is.
  const lost = () => {
    const area = scroll.current!.getBoundingClientRect()
    return within(area.left, area.top + area.height / 2)
  }
  const spot = noting && (marks[noting.id] ?? (layer.current ? lost() : undefined))
  return (
    <div className="notes" ref={layer}>
      {offer && !noting && (
        <Button
          size="small"
          className="offer"
          style={{ left: `min(${offer.x}px, 100% - 32px)`, top: offer.y }}
          icon={<MessageSquarePlus />}
          // The press would otherwise take the selection away.
          onMouseDown={(e) => e.preventDefault()}
          onClick={start}
        >
          {t('评论')}
        </Button>
      )}
      {notes.map(
        (n, i) =>
          marks[n.id] &&
          n.id !== noting?.id && (
            <button
              type="button"
              key={n.id}
              className="mark"
              style={{ left: marks[n.id].x, top: marks[n.id].y }}
              title={n.text}
              aria-label={t('评论 {number}：', { number: i + 1 }) + n.text}
              onClick={() => note(n)}
            >
              {i + 1}
            </button>
          ),
      )}
      {noting && spot && (
        <Editor
          key={noting.id}
          note={noting}
          at={spot}
          kept={notes.some((n) => n.id === noting.id)}
          done={(text) => {
            if (text) {
              const next = { ...noting, text }
              keep((now) =>
                now.some((n) => n.id === noting.id)
                  ? now.map((n) => (n.id === noting.id ? next : n))
                  : [...now, next],
              )
            }
            note(undefined)
          }}
          drop={() => {
            keep((now) => now.filter((n) => n.id !== noting.id))
            note(undefined)
          }}
        />
      )}
    </div>
  )
}
function Editor({
  note,
  at,
  kept,
  done,
  drop,
}: {
  note: Note
  at: Point
  kept: boolean
  // With nothing, it is closed as it was.
  done: (text?: string) => void
  drop: () => void
}) {
  const [text, set] = useState(note.text)
  const box = useRef<HTMLDivElement>(null)
  const closed = useRef(false)
  const close = (act: () => void) => {
    if (closed.current) return
    closed.current = true
    act()
  }
  useEffect(() => {
    box.current?.querySelector('textarea')?.focus({ preventScroll: true })
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <div
      className="noteedit"
      ref={box}
      style={{ '--x': at.x + 'px', top: at.y + 8 } as React.CSSProperties}
      // A press elsewhere keeps what was written; another window coming to the front changes nothing.
      onBlur={(e) => {
        if (document.hasFocus() && !e.currentTarget.contains(e.relatedTarget))
          close(() => done(text.trim()))
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === 'Escape') close(() => done())
        else if (e.key === 'Enter' && !e.shiftKey && (e.target as Element).tagName === 'TEXTAREA')
          close(() => done(text.trim()))
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <Input.TextArea
        variant="borderless"
        autoSize={{ minRows: 2, maxRows: 8 }}
        aria-label={t('评论')}
        placeholder={t('写下这一段的问题')}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <Flex align="center" gap={6}>
        {kept && (
          // The press moves the focus, which would close it first.
          <Button
            size="small"
            type="text"
            danger
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => close(drop)}
          >
            {t('删除')}
          </Button>
        )}
        <span className="grow" />
        <Button
          size="small"
          type="text"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => close(() => done())}
        >
          {t('取消')}
        </Button>
        <Button
          size="small"
          type="primary"
          disabled={!text.trim()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => close(() => done(text.trim()))}
        >
          {t('保存')}
        </Button>
      </Flex>
    </div>
  )
}
// Over the message box: the comments that go with the next message.
export function NoteList({
  notes,
  open,
  drop,
}: {
  notes: Note[]
  open: (n: Note) => void
  drop: (n: Note) => void
}) {
  const [shown, show] = useState(false)
  return (
    <div className="queue notelist">
      <Flex align="center" gap={6}>
        <Button
          size="small"
          type="text"
          aria-expanded={shown}
          icon={<ChevronDown />}
          iconPlacement="end"
          onClick={() => show(!shown)}
        >
          {t('{count} 条评论', { count: notes.length })}
        </Button>
        <Typography.Text type="secondary" ellipsis>
          {t('随下一条消息发出')}
        </Typography.Text>
      </Flex>
      {shown &&
        notes.map((n, i) => (
          <Flex key={n.id} className="queued" align="center" gap={4}>
            <button type="button" className="grow" title={t('跳到原文')} onClick={() => open(n)}>
              <span className="number">{i + 1}</span>
              <span className="said">{n.text}</span>
              <span className="about">{n.quote}</span>
            </button>
            <Button
              size="small"
              type="text"
              title={t('编辑')}
              icon={<Pencil />}
              onClick={() => open(n)}
            />
            <Button size="small" type="text" title={t('删除')} icon={<X />} onClick={() => drop(n)} />
          </Flex>
        ))}
    </div>
  )
}

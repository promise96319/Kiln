import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { t } from './i18n'

// Down the left of the conversation, a bar for each message the user sent: how long the conversation is,
// which part is in view, and a way to any message with a click. Pointing at a bar shows the message and
// what it was answered. It lies outside the scrolling text, so ⌘F does not find what it shows.
const apart = 8, // between two bars, in pixels
  tight = 5, // at least; past that, neighbours share a bar
  above = 24 // what is left over a message gone to
export function Rail({
  scroll,
  prompts,
}: {
  scroll: RefObject<HTMLDivElement | null>
  prompts: string[]
}) {
  const count = prompts.length
  const [box, fit] = useState({ top: 0, height: 0, gutter: 0 })
  // The turns in view, first and last.
  const [[from, to], see] = useState([-1, -1])
  const [at, point] = useState<{ index: number; reply: string }>()
  const refresh = useRef(() => {})
  // The messages as they stand in the conversation; one being edited has a form in its place.
  const sent = () => [
    ...(scroll.current?.querySelectorAll<HTMLElement>('.stream > :is(article.user, .rewrite)') ?? []),
  ]
  refresh.current = () => {
    const el = scroll.current
    const stream = el?.querySelector('.stream')
    if (!el || !stream) return
    const view = el.getBoundingClientRect()
    const gutter = Math.floor(stream.getBoundingClientRect().left - view.left)
    const next = { top: el.offsetTop, height: el.clientHeight, gutter }
    fit((old) =>
      old.top === next.top && old.height === next.height && old.gutter === gutter ? old : next,
    )
    // A turn goes on until the next message. One that only shows as the space left over the message
    // gone to is not in view.
    const tops = sent().map((e) => e.getBoundingClientRect().top - view.top)
    const first = Math.max(0, tops.filter((top) => top <= above + 1).length - 1)
    const last = Math.max(first, tops.filter((top) => top < el.clientHeight).length - 1)
    see((old) => (old[0] === first && old[1] === last ? old : [first, last]))
  }
  useEffect(() => {
    const el = scroll.current
    const stream = el?.querySelector('.stream')
    if (!el || !stream) return
    let frame = 0
    const soon = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        refresh.current()
      })
    }
    const watch = new ResizeObserver(soon)
    watch.observe(el)
    watch.observe(stream)
    el.addEventListener('scroll', soon, { passive: true })
    soon()
    return () => {
      watch.disconnect()
      el.removeEventListener('scroll', soon)
      cancelAnimationFrame(frame)
    }
  }, [count])
  const room = box.height - 120
  if (count < 2 || room < 40) return null

  const height = Math.min((count - 1) * apart, room)
  const bars = Math.min(count, Math.floor(height / tight) + 1)
  const barOf = (index: number) => Math.round((index / (count - 1)) * (bars - 1))
  const shown = at && at.index < count ? at : undefined
  const near = shown ? barOf(shown.index) : -9
  // Beside narrow margins the bars stand at the edge and stay clear of the text.
  const roomy = box.gutter >= 48
  const left = roomy ? 16 : 4
  const longest = Math.min(24, box.gutter - left - 2)

  function look(index: number) {
    if (index === at?.index) return
    const all = sent()
    let reply = ''
    for (let e = all[index]?.nextElementSibling; e && e !== all[index + 1]; e = e.nextElementSibling)
      if (e.matches('article.assistant'))
        reply = e.querySelector<HTMLElement>('.markdown')?.innerText || reply
    point({ index, reply: reply.slice(0, 400).replace(/\s+/g, ' ').trim() })
  }
  function pointed(e: React.MouseEvent<HTMLElement>) {
    const rail = e.currentTarget.getBoundingClientRect()
    const part = (e.clientY - rail.top - tight) / (rail.height - tight * 2)
    return Math.max(0, Math.min(count - 1, Math.round(part * (count - 1))))
  }
  function go(index: number) {
    const el = scroll.current
    const message = sent()[index]
    if (el && message)
      el.scrollTop += message.getBoundingClientRect().top - el.getBoundingClientRect().top - above
  }
  return (
    <div
      className="rail"
      style={
        {
          top: box.top + box.height / 2 - height / 2,
          left,
          height,
          '--long': longest + 'px',
        } as CSSProperties
      }
    >
      {Array.from({ length: bars }, (_, i) => (
        <i
          key={i}
          className={
            (from >= 0 && i >= barOf(from) && i <= barOf(to) ? 'seen ' : '') +
            (['at', 'by', 'off'][Math.abs(i - near)] ?? '')
          }
          style={{ top: bars > 1 ? (i / (bars - 1)) * 100 + '%' : 0 }}
        />
      ))}
      <button
        type="button"
        aria-label={t('跳到消息：{text}', {
          text: prompts[shown?.index ?? Math.max(0, from)].slice(0, 80),
        })}
        style={{ top: -tight, bottom: -tight, width: Math.min(40, box.gutter - left) }}
        // The composer keeps the focus.
        onMouseDown={(e) => e.preventDefault()}
        onMouseMove={(e) => !e.buttons && look(pointed(e))}
        onMouseLeave={() => point(undefined)}
        onFocus={() => look(Math.max(0, from))}
        onBlur={() => point(undefined)}
        onClick={(e) => go(e.detail ? pointed(e) : (shown?.index ?? Math.max(0, from)))}
        onKeyDown={(e) => {
          const now = shown?.index ?? Math.max(0, from)
          const next = { ArrowUp: now - 1, ArrowDown: now + 1, Home: 0, End: count - 1 }[e.key]
          if (next === undefined) return
          e.preventDefault()
          look(Math.max(0, Math.min(count - 1, next)))
        }}
        onWheel={(e) => scroll.current?.scrollBy({ top: e.deltaY })}
      />
      {shown && (
        <div className="glance" style={{ top: (shown.index / (count - 1)) * 100 + '%' }}>
          <b>{prompts[shown.index] || t('图片')}</b>
          {shown.reply && <span>{shown.reply}</span>}
        </div>
      )}
    </div>
  )
}

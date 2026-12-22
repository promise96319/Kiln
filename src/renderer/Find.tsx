import { useEffect, useState, type RefObject } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { Button, Input } from 'antd'
import { t } from './i18n'
// Find in the conversation. Works on the rendered text, so it finds exactly what can be read,
// and opens folded sections on the way to a match.
export function Find({
  scroll,
  close,
  stamp,
}: {
  scroll: RefObject<HTMLDivElement | null>
  close: () => void
  stamp: unknown
}) {
  const [term, change] = useState(''),
    [index, point] = useState(0),
    [total, count] = useState(0),
    [exact, toggle] = useState(false)
  useEffect(() => {
    const root = scroll.current
    const ranges: Range[] = []
    if (term && root) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const regex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), exact ? 'gu' : 'giu')
      for (
        let node = walk.nextNode() as Text | null;
        node && ranges.length < 10000;
        node = walk.nextNode() as Text | null
      ) {
        if (
          node.parentElement!.closest(
            '[hidden],textarea,dialog:not([open]),[data-cds=MessageActions],.actions',
          )
        )
          continue
        for (const m of node.data.matchAll(regex)) {
          const r = new Range()
          r.setStart(node, m.index!)
          r.setEnd(node, m.index! + m[0].length)
          ranges.push(r)
          if (ranges.length === 10000) break
        }
      }
    }
    count(ranges.length)
    const current = ranges[((index % ranges.length) + ranges.length) % ranges.length]
    if (CSS.highlights) {
      CSS.highlights.set('matches', new Highlight(...ranges))
      CSS.highlights.set('current', new Highlight(...(current ? [current] : [])))
    }
    if (current && root) {
      const el = current.startContainer.parentElement!
      for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null)
        d.open = true
      const rect = current.getBoundingClientRect()
      root.scrollTop += rect.top - root.getBoundingClientRect().top - root.clientHeight / 2
    }
    return () => {
      CSS.highlights?.delete('matches')
      CSS.highlights?.delete('current')
    }
  }, [term, index, exact, stamp])
  return (
    <div
      className="findbar"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
        if (e.key === 'Enter') {
          e.preventDefault()
          point((i) => i + (e.shiftKey ? -1 : 1))
        }
      }}
    >
      <Input
        autoFocus
        size="small"
        aria-label={t('在对话中查找')}
        value={term}
        onChange={(e) => {
          change(e.target.value)
          point(0)
        }}
        placeholder={t('在对话中查找')}
        suffix={
          <small>
            {total ? (((index % total) + total) % total) + 1 : 0}/{total}
          </small>
        }
      />
      <Button
        size="small"
        type={exact ? 'primary' : 'text'}
        title={t('区分大小写')}
        aria-pressed={exact}
        onClick={() => toggle(!exact)}
      >
        Aa
      </Button>
      <Button
        size="small"
        type="text"
        title={t('上一处')}
        disabled={!total}
        icon={<ChevronUp />}
        onClick={() => point((i) => i - 1)}
      />
      <Button
        size="small"
        type="text"
        title={t('下一处')}
        disabled={!total}
        icon={<ChevronDown />}
        onClick={() => point((i) => i + 1)}
      />
      <Button size="small" type="text" title={t('关闭查找')} icon={<X />} onClick={close} />
    </div>
  )
}

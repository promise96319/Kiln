import { isDark, setDark } from './setup'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, Input, Segmented, Switch } from 'antd'
import { Theme } from '../../src/renderer/theme'
import { saved, save } from '../../src/renderer/types'
import '../../src/renderer/layout.css'
import '../../src/renderer/antd.css'
import './gallery.css'
import { Where } from '../../src/renderer/Markdown'
import { parts, type Sample } from './samples'
import { findings } from './findings'

const numbered = parts.map((part, i) => ({
  ...part,
  list: part.list.map((s, j) => ({ ...s, no: i + 1 + '.' + (j + 1) })),
}))

function Item({
  sample,
  note,
  write,
}: {
  sample: Sample & { no: string }
  note: string
  write: (text: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    for (const label of sample.press ?? [])
      [...box.current!.querySelectorAll('button')]
        .find((b) => b.getAttribute('aria-label') === label || b.textContent?.includes(label))
        ?.click()
  }, [])
  return (
    <section className="g-item" id={sample.id}>
      <div className="g-title">
        <i>{sample.no}</i> {sample.title}
      </div>
      {sample.about && <div className="g-about">{sample.about}</div>}
      {findings[sample.id] && (
        <ul className="g-found">
          {findings[sample.id].map((text) => (
            <li key={text} className={text.startsWith('【重要】') ? 'main' : ''}>
              {text}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className={sample.show ? 'g-show' : ''}>
        <div className="stream">{sample.view}</div>
      </div>
      <Input.TextArea
        className="g-note"
        autoSize
        placeholder="写下你的意见，没有就留空"
        value={note}
        onChange={(e) => write(e.target.value)}
      />
    </section>
  )
}
function Page() {
  const [notes, set] = useState(() => saved<Record<string, string>>('gallery:notes', {}))
  const [dark, shade] = useState(isDark)
  const [wide, widen] = useState(true)
  const [found, reveal] = useState(true)
  const [copied, mark] = useState(false)
  const main = useRef<HTMLDivElement>(null)
  // The card being edited scrolls itself into view as it opens; the page starts at the top.
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1))
    const timer = setTimeout(
      () => (target ? target.scrollIntoView() : main.current?.scrollTo(0, 0)),
      200,
    )
    return () => clearTimeout(timer)
  }, [])
  const written = numbered.flatMap((p) => p.list).filter((s) => notes[s.id]?.trim())
  return (
    <div
      className={'g ' + (found ? '' : 'plain')}
      style={{ '--g-width': wide ? '784px' : '468px' } as React.CSSProperties}
    >
      <nav className="g-nav">
        {numbered.map((part) => (
          <div key={part.name}>
            <b>{part.name}</b>
            {part.list.map((s) => (
              <a key={s.id} href={'#' + s.id} className={notes[s.id]?.trim() ? 'noted' : ''}>
                <i>{s.no}</i> {s.title}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <div className="g-main" ref={main}>
        <div className="g-bar">
          <Segmented
            value={dark ? '暗色' : '亮色'}
            options={['暗色', '亮色']}
            onChange={(v) => {
              setDark(v === '暗色')
              shade(v === '暗色')
            }}
          />
          <Segmented
            value={wide ? '正常宽度' : '窄窗口'}
            options={['正常宽度', '窄窗口']}
            onChange={(v) => widen(v === '正常宽度')}
          />
          <Switch size="small" checked={found} onChange={reveal} /> 显示发现的问题
          <span className="grow" />
          <Button
            type="primary"
            disabled={!written.length}
            onClick={() =>
              navigator.clipboard
                .writeText(written.map((s) => `${s.no} ${s.title}：${notes[s.id].trim()}`).join('\n'))
                .then(() => {
                  mark(true)
                  setTimeout(() => mark(false), 1600)
                })
            }
          >
            {copied ? '已复制' : `复制我的意见（${written.length}）`}
          </Button>
        </div>
        {numbered.map((part) => (
          <div key={part.name}>
            <div className="g-part">{part.name}</div>
            {part.list.map((s) => (
              <Item
                key={s.id}
                sample={s}
                note={notes[s.id] ?? ''}
                write={(text) => {
                  const next = { ...notes, [s.id]: text }
                  set(next)
                  save('gallery:notes', next)
                }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <Theme>
    <Where.Provider value={{ chat: 'gallery', root: '/Users/me/kiln', open: () => {} }}>
      <Page />
    </Where.Provider>
  </Theme>,
)

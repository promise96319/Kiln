import { useEffect, useRef, useState } from 'react'
import { Popover } from 'antd'
import { call, running, type Chat } from './types'
import { useLook } from './theme'
import type { Palette } from './themes'
import { t, locale } from './i18n'

export type Window = { key: string; model?: string; used: number; resets: string | null }
type PlanUsage = { available: boolean; windows?: Window[] }

// The two windows the ring shows; the per-model weekly ones appear only on hover.
const main = (w: Window) => w.key === 'five_hour' || w.key === 'seven_day'
export const windowName = (w: Window) =>
  w.key === 'five_hour'
    ? t('5 小时额度')
    : w.key === 'seven_day'
      ? t('每周额度')
      : t('每周 · {model}', { model: w.model ?? w.key })
// Above 75% amber, above 85% red; above 95% the composer stops taking messages.
const blocking = 95
const tone = (used: number, p: Palette) => (used > 85 ? p.danger : used > 75 ? p.warning : p.quiet)

export function resetsAt(iso: string | null) {
  if (!iso) return ''
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const time = at.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  if (at.toDateString() === new Date().toDateString()) return t('今天 {time} 重置', { time })
  const day = at.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
  return t('{day} {time} 重置', { day, time })
}

// The plan's usage, read when the app opens, after each turn, whenever the SDK reports the limit, and
// when a window resets.
export function usePlanUsage(chats: Chat[]) {
  const [data, set] = useState<PlanUsage>()
  // A check that fails leaves the last figures up.
  const load = (fresh: boolean) =>
    void call('usage', fresh)
      .then((v: PlanUsage) => set(v))
      .catch(() => {})
  const busy = chats.filter(running).length
  const before = useRef(0)
  useEffect(() => {
    if (busy < before.current) load(true)
    before.current = busy
  }, [busy])
  const reported = chats
    .flatMap((c) => (c.limit ? [c.limit.status + ' ' + c.limit.used] : []))
    .sort()
    .join()
  useEffect(() => {
    load(false)
    load(true)
  }, [reported])
  const windows = data?.available ? (data.windows ?? []) : []
  const blocked = windows.find((w) => main(w) && w.used > blocking)
  useEffect(() => {
    if (!windows.length) return
    // Just after the next reset. While sending is paused, at least every five minutes.
    const resets = windows.map((w) => new Date(w.resets ?? NaN).getTime()).filter(Number.isFinite)
    const next = Math.min(...resets) - Date.now() + 5000
    const wait = blocked ? Math.min(Math.max(30000, next), 5 * 60000) : Math.max(5 * 60000, next)
    if (!Number.isFinite(wait)) return
    const timer = setTimeout(() => load(true), wait)
    return () => clearTimeout(timer)
  }, [data])
  return { windows, blocked, refresh: () => load(true) }
}

// The ring's two arcs, clockwise from the top left: the 5-hour limit over it, the weekly one under it.
// Both fill from their left end.
const arcs: Record<string, string> = {
  five_hour: 'M3.2 5.4A11 11 0 0 1 20.8 5.4',
  seven_day: 'M1.3 9.5A11 11 0 1 0 22.7 9.5',
}
// One ring at the foot of the sidebar, as in Codex: what is left of the 5-hour and the weekly limit.
// Hovering names every limit. Shown only for a claude.ai login.
export function Usage({ usage }: { usage: ReturnType<typeof usePlanUsage> }) {
  const { palette } = useLook()
  const { windows } = usage
  if (!windows.some(main)) return null
  const left = (w: Window) => Math.max(0, 100 - Math.round(w.used))
  const line = (w: Window) => windowName(w) + ' · ' + t('剩余 {percent}%', { percent: left(w) })
  return (
    <Popover
      content={windows.map((w) => (
        <div key={w.key} className="limit">
          <span>{line(w)}</span>
          <span className="resets">{resetsAt(w.resets)}</span>
        </div>
      ))}
      placement="topLeft"
      arrow={false}
      rootClassName="usageDetail"
      onOpenChange={(open) => open && usage.refresh()}
    >
      <span className="usage" role="img" tabIndex={0} aria-label={windows.map(line).join(', ')}>
        <svg
          viewBox="0 0 24 24"
          width={24}
          height={24}
          fill="none"
          strokeWidth={2}
          strokeLinecap="round"
        >
          {windows.filter(main).map((w) => (
            <g key={w.key} data-limit={w.key}>
              <path d={arcs[w.key]} stroke={palette.track} />
              {left(w) > 0 && (
                <path
                  d={arcs[w.key]}
                  stroke={tone(w.used, palette)}
                  pathLength={100}
                  strokeDasharray={left(w) + ' 200'}
                />
              )}
            </g>
          ))}
          <circle cx={12} cy={12} r={4} />
        </svg>
      </span>
    </Popover>
  )
}

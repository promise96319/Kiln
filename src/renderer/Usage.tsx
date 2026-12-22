import { useEffect, useState } from 'react'
import { Flex, Popover, Progress, Typography } from 'antd'
import { call, running, type Chat } from './types'
import { useLook } from './theme'
import type { Palette } from './themes'
import { t, locale } from './i18n'

export type Window = { key: string; model?: string; used: number; resets: string | null }
export type PlanUsage = { available: boolean; plan?: string | null; windows?: Window[] }

const plans: Record<string, string> = { pro: 'Pro', max: 'Max', team: 'Team', enterprise: 'Enterprise' }
// The two windows shown in the composer bar; the per-model weekly windows appear only on hover.
const short = (key: string) => (key === 'five_hour' ? t('5 小时') : key === 'seven_day' ? t('每周') : '')
export const windowName = (w: Window) =>
  w.key === 'five_hour'
    ? t('5 小时额度')
    : w.key === 'seven_day'
      ? t('每周额度')
      : t('每周 · {model}', { model: w.model ?? w.key })
// Above 75% amber, above 85% red; above 95% the composer stops taking messages.
export const blocking = 95
export const tone = (used: number, p: Palette) =>
  used > 85 ? p.danger : used > 75 ? p.warning : p.quiet

export function resetsAt(iso: string | null) {
  if (!iso) return ''
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const time = at.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  if (at.toDateString() === new Date().toDateString()) return t('今天 {time} 重置', { time })
  const day = at.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
  return t('{day} {time} 重置', { day, time })
}

// The plan's usage, read when the conversation opens, after each turn and whenever the SDK reports the
// limit. While a window is over the block, it is read again when that window resets.
export function usePlanUsage(chat: Chat) {
  const [data, set] = useState<PlanUsage>()
  const busy = running(chat)
  const local = chat.provider === 'local'
  function load(fresh: boolean) {
    if (!local) return set(undefined)
    call('usage', chat.id, fresh)
      .then((v: PlanUsage | undefined) => set(v))
      .catch(() => set(undefined))
  }
  useEffect(() => load(false), [chat.id, chat.provider])
  useEffect(() => {
    if (!busy) load(true)
  }, [busy])
  useEffect(() => {
    if (chat.limit) load(true)
  }, [chat.limit?.status, chat.limit?.used])
  const windows = data?.available ? (data.windows ?? []) : []
  const blocked = windows.find((w) => short(w.key) && w.used > blocking)
  useEffect(() => {
    if (!blocked) return
    // Check again just after the reset, or in five minutes when the reset time is unknown or far off.
    const reset = blocked.resets ? new Date(blocked.resets).getTime() - Date.now() + 5000 : Infinity
    const wait = Math.max(30000, Math.min(Number.isFinite(reset) ? reset : Infinity, 5 * 60000))
    const timer = setTimeout(() => load(true), wait)
    return () => clearTimeout(timer)
  }, [blocked?.key, blocked?.resets, data])
  return { plan: data?.plan, windows, blocked, refresh: () => load(true) }
}

// The 5-hour and weekly windows beside the model, each a small ring and its share; every window in
// detail on hover. Shown only for a claude.ai login on the local Claude Code.
export function Usage({ usage }: { usage: ReturnType<typeof usePlanUsage> }) {
  const { palette } = useLook()
  const { windows, plan } = usage
  const bar = windows.filter((w) => short(w.key))
  if (!bar.length) return null
  const detail = (
    <Flex vertical gap={10} className="usageDetail">
      <Typography.Text type="secondary">
        {t('套餐额度')}
        {plan ? ' · ' + (plans[plan] ?? plan) : ''}
      </Typography.Text>
      {windows.map((w) => (
        <div key={w.key}>
          <Flex justify="space-between" gap={16}>
            <span>{windowName(w)}</span>
            <span>{t('已用 {percent}%', { percent: Math.round(w.used) })}</span>
          </Flex>
          <Progress percent={w.used} showInfo={false} size="small" strokeColor={tone(w.used, palette)} />
          <Typography.Text type="secondary" className="resets">
            {resetsAt(w.resets)}
          </Typography.Text>
        </div>
      ))}
    </Flex>
  )
  return (
    <Popover
      content={detail}
      placement="topRight"
      arrow={false}
      onOpenChange={(open) => open && usage.refresh()}
    >
      <span className="usage">
        {bar.map((w) => {
          const percent = Math.round(w.used)
          const color = w.used > 75 ? tone(w.used, palette) : undefined
          return (
            <span
              key={w.key}
              className="window"
              style={{ color }}
              aria-label={windowName(w) + ' ' + t('已用 {percent}%', { percent })}
            >
              <Progress
                type="circle"
                percent={w.used}
                size={14}
                strokeWidth={14}
                showInfo={false}
                strokeColor={tone(w.used, palette)}
                railColor={palette.track}
              />
              {short(w.key)} {percent}%
            </span>
          )
        })}
      </span>
    </Popover>
  )
}

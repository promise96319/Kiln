// When a scheduled task runs, one of:
// - every: minutes between runs;
// - time ('HH:MM') and days (0 is Sunday): a time of day on those days;
// - once: one moment, in milliseconds.
import { t } from './i18n.mjs'

/** @typedef {{ every: number, once?: undefined, time?: undefined, days?: undefined }
 *  | { once: number, every?: undefined, time?: undefined, days?: undefined }
 *  | { time: string, days: number[], every?: undefined, once?: undefined }} When */

export const shortest = 5
export const everyDay = [0, 1, 2, 3, 4, 5, 6]
export const workdays = [1, 2, 3, 4, 5]

// The same with nothing else in it, or an error that says what is wrong.
export function checkWhen(when) {
  if (when?.every !== undefined) {
    const every = Number(when.every)
    if (!Number.isInteger(every) || every < shortest || every > 60 * 24 * 30)
      throw Error(t('间隔要在 {least} 分钟到 30 天之间', { least: shortest }))
    return { every }
  }
  if (when?.once !== undefined) {
    if (!Number.isFinite(when.once)) throw Error(t('请选择日期和时间'))
    return { once: when.once }
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(when?.time ?? '')) throw Error(t('请选择时间'))
  const days = [...new Set(when.days ?? everyDay)].sort()
  if (!days.length || days.some((d) => !everyDay.includes(d))) throw Error(t('请至少选择一天'))
  return { time: when.time, days }
}
// The next run after a moment, if there is one. Runs at an interval keep to the times counted from last,
// the run before.
export function nextRun(when, after, last = after) {
  if (when.once !== undefined) return when.once > after ? when.once : undefined
  if (when.every) {
    const step = when.every * 60000
    return last + Math.max(1, Math.floor((after - last) / step) + 1) * step
  }
  const [hours, minutes] = when.time.split(':').map(Number)
  // By the calendar, not by adding hours: a day is not always 24 of them.
  for (let day = 0; day <= 7; day++) {
    const at = new Date(after)
    at.setDate(at.getDate() + day)
    at.setHours(hours, minutes, 0, 0)
    if (at.getTime() > after && when.days.includes(at.getDay())) return at.getTime()
  }
}

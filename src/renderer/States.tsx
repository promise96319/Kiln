import { type Chat } from './types'
import { t } from './i18n'

export const states: Record<string, string> = {
  busy: t('执行中'),
  waiting: t('等待回答'),
  done: t('已完成'),
  error: t('执行失败'),
  idle: t('空闲'),
}
export const unread = (c: Chat) => c.status === 'done' || !!c.unread
// The dot of a conversation: grey while running, amber while waiting for an answer, blue once finished
// and red if it failed, until the conversation is opened.
export const dot = (c: Chat) =>
  ['busy', 'waiting', 'error'].includes(c.status) ? c.status : unread(c) ? 'done' : ''
// Of several conversations, the state that most needs the user.
export const mark = (list: Chat[]) =>
  ['waiting', 'error', 'done', 'busy'].find((state) => list.some((c) => dot(c) === state))
export const Dot = ({ state }: { state?: string }) =>
  state ? <span className={'threadDot ' + state} aria-label={states[state]} /> : null

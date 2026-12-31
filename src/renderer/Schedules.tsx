import { useEffect, useState } from 'react'
import {
  App as AntApp,
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Typography,
} from 'antd'
import { ArrowLeft, PanelLeft, Play, Plus, Trash2 } from 'lucide-react'
import { everyDay, workdays, type When } from '../shared/schedule.mjs'
import { efforts, modes } from './Composer'
import { placeName } from './Places'
import { Dot, dot, mark, states } from './States'
import { locale, t } from './i18n'
import { call, pretty, report, running, type Chat, type Schedule, type Settings } from './types'

// The scheduled tasks (schedules.mjs): the list, and one of them with its settings and its runs, which
// are conversations.

const clock = (time: number) =>
  new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const dayName = (day: number, weekday: 'short' | 'narrow' = 'short') =>
  // The 4th of January 2026 was a Sunday.
  new Date(2026, 0, 4 + day).toLocaleDateString(locale(), { weekday })
// 今天 09:00, 明天 09:00, 1月5日 周二 09:00
function moment(at: number) {
  const time = clock(at)
  const date = new Date(at)
  const day = new Date()
  if (date.toDateString() === day.toDateString()) return t('今天 {time}', { time })
  day.setDate(day.getDate() + 1)
  if (date.toDateString() === day.toDateString()) return t('明天 {time}', { time })
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return t('{day} {time}', {
    day: date.toLocaleDateString(locale(), { year, month: 'short', day: 'numeric', weekday: 'short' }),
    time,
  })
}
const units = [
  { value: 1, label: t('分钟') },
  { value: 60, label: t('小时') },
  { value: 1440, label: t('天') },
]
// The largest unit an interval is a whole number of.
const unitOf = (every: number) => [1440, 60, 1].find((unit) => every % unit === 0)!
const sameDays = (a: number[], b: number[]) => a.join() === b.join()
// Monday first, as the days are offered.
const week = [1, 2, 3, 4, 5, 6, 0]
export function rhythm(when: When) {
  if (when.once !== undefined) return t('{time}，只运行一次', { time: moment(when.once) })
  if (when.every !== undefined) {
    const unit = unitOf(when.every)
    const count = when.every / unit
    if (unit === 1) return t('每 {count} 分钟', { count })
    return unit === 60 ? t('每 {count} 小时', { count }) : t('每 {count} 天', { count })
  }
  const { time, days } = when
  if (sameDays(days, everyDay)) return t('每天 {time}', { time })
  if (sameDays(days, workdays)) return t('工作日 {time}', { time })
  const names = week.filter((d) => days.includes(d)).map((d) => dayName(d))
  return t('每{days} {time}', { days: names.join(t('、')), time })
}

type Kind = 'day' | 'work' | 'week' | 'every' | 'once'
const kinds: { value: Kind; label: string }[] = [
  { value: 'day', label: t('每天') },
  { value: 'work', label: t('工作日') },
  { value: 'week', label: t('每周') },
  { value: 'every', label: t('每隔一段时间') },
  { value: 'once', label: t('只运行一次') },
]
// What the form holds: every way of saying when, so that changing one's mind loses nothing.
type Draft = Omit<Schedule, 'id' | 'when' | 'on' | 'created' | 'next' | 'fault'> & {
  kind: Kind
  time: string
  days: number[]
  count: number | null
  unit: number
  once: string
}
// As <input type="datetime-local"> has it.
const localTime = (at: number) =>
  new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
function draftOf(task: Schedule | undefined, root: string): Draft {
  const when = task?.when
  const unit = when?.every ? unitOf(when.every) : 60
  const days = when?.days ?? everyDay
  const kind = when?.once ? 'once' : when?.every ? 'every' : sameDays(days, everyDay) ? 'day' : 'week'
  const soon = new Date()
  soon.setHours(soon.getHours() + 1, 0, 0, 0)
  return {
    title: task?.title ?? '',
    prompt: task?.prompt ?? '',
    root: task?.root ?? root,
    model: task?.model ?? 'claude-opus-5-6',
    effort: task?.effort ?? 'high',
    mode: task?.mode ?? 'auto',
    kind: sameDays(days, workdays) ? 'work' : kind,
    time: when?.time ?? '09:00',
    days: kind === 'week' ? days : [1],
    count: when?.every ? when.every / unit : 1,
    unit,
    once: localTime(when?.once ?? soon.getTime()),
  }
}
const whenOf = (d: Draft) =>
  d.kind === 'every'
    ? { every: (d.count ?? 0) * d.unit }
    : d.kind === 'once'
      ? { once: new Date(d.once).getTime() }
      : { time: d.time, days: d.kind === 'day' ? everyDay : d.kind === 'work' ? workdays : d.days }

function Editor({
  task,
  root,
  projects,
  chats,
  settings,
  touched,
  done,
  footer,
}: {
  task?: Schedule
  // For a new one: the project it starts out with.
  root: string
  projects: string[]
  chats: Chat[]
  settings: Settings
  touched: (yes: boolean) => void
  done: () => void
  footer?: React.ReactNode
}) {
  const [draft, change] = useState(() => draftOf(task, root))
  const [saving, wait] = useState(false)
  const { message } = AntApp.useApp()
  const patch = (v: Partial<Draft>) => {
    change({ ...draft, ...v })
    touched(true)
  }
  // The models Claude Code offers, as any conversation has heard of them.
  const known = chats.find((c) => c.provider === 'local' && c.models?.length)?.models ?? []
  const names = new Map(
    known.map((m) => [m.value, pretty(m.resolvedModel) || pretty(m.value) || m.displayName]),
  )
  for (const id of ['claude-opus-5-6', draft.model])
    if (id && ![...names.values()].includes(pretty(id) || id)) names.set(id, pretty(id) || id)
  const model =
    [...names].find(([id, name]) => id === draft.model || name === pretty(draft.model))?.[0] ??
    (draft.model || undefined)
  const levels = known.find((m) => m.value === model)?.supportedEffortLevels ?? Object.keys(efforts)
  async function submit() {
    wait(true)
    try {
      const { title, prompt, root, model, effort, mode } = draft
      const when = whenOf(draft)
      // A single run that is over gets another with its new time; a paused task stays paused.
      const again = when.once !== undefined && when.once !== task?.when.once
      await call('saveSchedule', {
        ...{ title, prompt, root, model, effort, mode, when },
        ...(task ? { id: task.id } : {}),
        ...(again ? { on: true } : {}),
      })
      touched(false)
      message.success(t('已保存'))
      done()
    } catch (e) {
      report(e)
    } finally {
      wait(false)
    }
  }
  return (
    <Form layout="vertical" component="div" className="scheduleForm">
      <Form.Item label={t('名称')} htmlFor="schedule-title">
        <Input
          id="schedule-title"
          autoFocus={!task}
          maxLength={100}
          value={draft.title}
          placeholder={t('例如：早上看一遍待办')}
          onChange={(e) => patch({ title: e.target.value })}
        />
      </Form.Item>
      <Form.Item
        label={t('要做什么')}
        htmlFor="schedule-prompt"
        extra={t('每次都是一个新会话，看不到之前的对话，请把需要的信息写全。')}
      >
        <Input.TextArea
          id="schedule-prompt"
          autoSize={{ minRows: 4, maxRows: 16 }}
          value={draft.prompt}
          placeholder={t('例如：看看昨天以来的提交，列出可能有问题的改动')}
          onChange={(e) => patch({ prompt: e.target.value })}
        />
      </Form.Item>
      <Form.Item label={t('什么时候')}>
        <Flex gap={8} wrap>
          <Select
            className="kind"
            aria-label={t('频率')}
            value={draft.kind}
            options={kinds}
            onChange={(kind) => patch({ kind })}
          />
          {draft.kind === 'every' ? (
            <Space.Compact>
              <InputNumber
                aria-label={t('间隔')}
                min={1}
                precision={0}
                value={draft.count}
                onChange={(count) => patch({ count })}
              />
              <Select
                className="unit"
                aria-label={t('单位')}
                value={draft.unit}
                options={units}
                onChange={(unit) => patch({ unit })}
              />
            </Space.Compact>
          ) : draft.kind === 'once' ? (
            <Input
              className="moment"
              type="datetime-local"
              aria-label={t('日期和时间')}
              value={draft.once}
              onChange={(e) => patch({ once: e.target.value })}
            />
          ) : (
            <Input
              className="clock"
              type="time"
              aria-label={t('时间')}
              value={draft.time}
              onChange={(e) => patch({ time: e.target.value })}
            />
          )}
        </Flex>
        {draft.kind === 'week' && (
          <Flex gap={6} className="days" role="group" aria-label={t('星期')}>
            {week.map((day) => {
              const on = draft.days.includes(day)
              return (
                <Button
                  key={day}
                  size="small"
                  type={on ? 'primary' : 'default'}
                  aria-pressed={on}
                  onClick={() =>
                    patch({
                      days: on ? draft.days.filter((d) => d !== day) : [...draft.days, day].sort(),
                    })
                  }
                >
                  {dayName(day)}
                </Button>
              )
            })}
          </Flex>
        )}
      </Form.Item>
      <div className="pair">
        <Form.Item label={t('项目')}>
          <Select
            aria-label={t('项目')}
            value={draft.root}
            options={['', ...projects].map((root) => ({
              value: root,
              label: placeName(root),
              title: root,
            }))}
            onChange={(root) => patch({ root })}
          />
        </Form.Item>
        <Form.Item label={t('权限模式')}>
          <Select
            aria-label={t('权限模式')}
            value={draft.mode}
            options={modes
              .filter(([value]) => value !== 'bypassPermissions' || settings.bypass)
              .map(([value, label, title]) => ({ value, label, title }))}
            onChange={(mode) => patch({ mode })}
          />
        </Form.Item>
        <Form.Item label={t('模型')}>
          <Select
            aria-label={t('模型')}
            value={model}
            options={[...names].map(([value, label]) => ({ value, label }))}
            onChange={(model) => patch({ model })}
          />
        </Form.Item>
        <Form.Item label={t('思考强度')}>
          <Select
            aria-label={t('思考强度')}
            value={draft.effort || undefined}
            options={levels.map((value) => ({ value, label: efforts[value] ?? value }))}
            onChange={(effort) => patch({ effort })}
          />
        </Form.Item>
      </div>
      <Flex gap={8}>
        <Button type="primary" disabled={saving} onClick={submit}>
          {task ? t('保存') : t('创建')}
        </Button>
        {footer}
      </Flex>
    </Form>
  )
}

const about = (c: Chat) =>
  c.events
    .filter((e) => (e.kind === 'assistant' || e.kind === 'notice') && e.text?.trim())
    .at(-1)
    ?.text?.trim()
    .split('\n')[0]
    .slice(0, 200)
function Runs({ runs, open }: { runs: Chat[]; open: (id: string) => void }) {
  const [all, show] = useState(false)
  const few = 10
  return (
    <section className="scheduleRuns">
      <h2>{t('运行记录')}</h2>
      {!runs.length && <Typography.Text type="secondary">{t('还没有运行过')}</Typography.Text>}
      {(all ? runs : runs.slice(0, few)).map((c) => (
        <button key={c.id} onClick={() => open(c.id)}>
          <time title={new Date(c.started!).toLocaleString(locale())}>{moment(c.started!)}</time>
          <span className="about">
            {running(c) ? states[c.status] : about(c) || states[c.status] || ''}
          </span>
          {c.late && (
            <span
              className="late"
              title={t('原定 {time}，当时 Kiln 没有开着，或电脑在休眠', { time: moment(c.late) })}
            >
              {t('补跑')}
            </span>
          )}
          <Dot state={dot(c)} />
        </button>
      ))}
      {!all && runs.length > few && (
        <Button type="text" size="small" onClick={() => show(true)}>
          {t('显示更多')}
        </Button>
      )}
    </section>
  )
}

export function SchedulesPage({
  tasks,
  chats,
  projects,
  settings,
  root,
  side,
  showSide,
  current,
  select,
  open,
}: {
  tasks: Schedule[]
  chats: Chat[]
  projects: string[]
  settings: Settings
  root: string
  side: boolean
  showSide: () => void
  // The task on screen: '' for a new one, nothing for the list.
  current?: string
  select: (id?: string) => void
  open: (chat: string) => void
}) {
  const task = tasks.find((x) => x.id === current)
  const listing = current === undefined || (!!current && !task)
  const [dirty, touch] = useState(false)
  const { message, modal } = AntApp.useApp()
  useEffect(() => touch(false), [current])
  // "Today" and "tomorrow" move on by themselves.
  const [, look] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => look((n) => n + 1), 60000)
    return () => clearInterval(timer)
  }, [])
  const runsOf = (id: string) =>
    chats.filter((c) => c.schedule === id).sort((a, b) => (b.started ?? 0) - (a.started ?? 0))
  const turn = (task: Schedule, on: boolean) =>
    call('saveSchedule', { id: task.id, on }).catch((e) => report(e))
  const next = (task: Schedule) => (task.next ? t('下次 {time}', { time: moment(task.next) }) : '')
  const fault = (task: Schedule) =>
    task.fault && (
      <Typography.Text type="danger" className="fault">
        {t('{time} 没能运行：{error}', { time: moment(task.fault.time), error: task.fault.text })}
      </Typography.Text>
    )
  const leave = (to?: string) => {
    if (!dirty) return select(to)
    modal.confirm({
      title: t('放弃没有保存的修改？'),
      okText: t('放弃修改'),
      cancelText: t('继续编辑'),
      onOk: () => select(to),
    })
  }
  return (
    <div className="center bots schedules">
      <Flex component="header" className="head" align="center" gap={4}>
        {!side && <Button type="text" title={t('显示侧栏')} icon={<PanelLeft />} onClick={showSide} />}
        {!listing && (
          <Button
            type="text"
            title={t('返回定时任务列表')}
            icon={<ArrowLeft />}
            onClick={() => leave()}
          />
        )}
        <Typography.Text strong className="title">
          {listing ? t('定时任务') : task ? task.title : t('新建定时任务')}
        </Typography.Text>
        <span className="grow" />
        {listing && (
          <Button type="primary" icon={<Plus />} onClick={() => select('')}>
            {t('新建定时任务')}
          </Button>
        )}
        {!listing && task && (
          <>
            <Switch
              size="small"
              checked={task.on}
              aria-label={t('启用')}
              title={task.on ? t('暂停') : t('启用')}
              onChange={(on) => turn(task, on)}
            />
            <Button
              icon={<Play />}
              disabled={dirty}
              title={dirty ? t('请先保存修改') : undefined}
              onClick={() =>
                call('runSchedule', task.id)
                  .then(() => message.success(t('已开始运行')))
                  .catch(report)
              }
            >
              {t('立即运行')}
            </Button>
          </>
        )}
      </Flex>
      <div className="body">
        <div className="scroll">
          <div className="botlist">
            {listing ? (
              <>
                <Typography.Paragraph type="secondary">
                  {t(
                    '到了时间，Kiln 会新开一个会话去做。Kiln 要开着、电脑要醒着；错过的，等 Kiln 再打开时补跑最近的一次。',
                  )}
                </Typography.Paragraph>
                {tasks.map((task) => (
                  <Card
                    key={task.id}
                    size="small"
                    hoverable
                    className={'botcard' + (task.on ? '' : ' off')}
                    onClick={() => select(task.id)}
                  >
                    <Card.Meta
                      title={task.title}
                      description={
                        <>
                          {[
                            rhythm(task.when),
                            placeName(task.root),
                            task.on ? task.when.once === undefined && next(task) : t('已停用'),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          {task.fault && <div>{fault(task)}</div>}
                        </>
                      }
                    />
                    <Dot state={mark(runsOf(task.id))} />
                    <Switch
                      size="small"
                      checked={task.on}
                      aria-label={t('启用 {title}', { title: task.title })}
                      onClick={(on, e) => {
                        e.stopPropagation()
                        void turn(task, on)
                      }}
                    />
                  </Card>
                ))}
                {!tasks.length && (
                  <Empty
                    description={t(
                      '还没有定时任务。可以在这里新建，也可以在会话里直接说，例如“每个工作日早上 9 点看一遍昨天的提交”。',
                    )}
                  />
                )}
              </>
            ) : (
              <>
                {task && (
                  <Typography.Paragraph type="secondary" className="now">
                    {[
                      rhythm(task.when),
                      task.on ? task.when.once === undefined && next(task) : t('已停用'),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    {task.fault && <div>{fault(task)}</div>}
                  </Typography.Paragraph>
                )}
                <Editor
                  // Changed from elsewhere, by Claude for one, it is shown as it now is.
                  key={
                    task
                      ? JSON.stringify([
                          ...[task.id, task.title, task.prompt, task.root, task.when],
                          ...[task.model, task.effort, task.mode],
                        ])
                      : 'new'
                  }
                  task={task}
                  root={root}
                  projects={projects}
                  chats={chats}
                  settings={settings}
                  touched={touch}
                  done={() => !task && select(undefined)}
                  footer={
                    task ? (
                      <>
                        <span className="grow" />
                        <Button
                          danger
                          icon={<Trash2 />}
                          onClick={() =>
                            modal.confirm({
                              title: t('删除定时任务？'),
                              content: t('以后不再运行。以前运行的会话会保留，可以用搜索找到。'),
                              okText: t('删除'),
                              cancelText: t('取消'),
                              okButtonProps: { danger: true },
                              onOk: () =>
                                call('removeSchedule', task.id)
                                  .then(() => select(undefined))
                                  .catch(report),
                            })
                          }
                        >
                          {t('删除')}
                        </Button>
                      </>
                    ) : (
                      <Button onClick={() => leave()}>{t('取消')}</Button>
                    )
                  }
                />
                {task && <Runs runs={runsOf(task.id)} open={open} />}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

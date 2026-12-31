import test from 'node:test'
import assert from 'node:assert/strict'
import { checkWhen, everyDay, nextRun, workdays } from '../src/shared/schedule.mjs'
import { Schedules } from '../src/main/schedules.mjs'
import { setLanguage } from '../src/shared/i18n.mjs'

setLanguage('zh')
const at = (text) => new Date(text).getTime()
const minute = 60000

test('the next run: a time of day on its days, an interval, one moment', () => {
  // 2027-01-04 is a Monday.
  const daily = { time: '09:00', days: everyDay }
  assert.equal(nextRun(daily, at('2027-01-04T08:59')), at('2027-01-04T09:00'))
  assert.equal(nextRun(daily, at('2027-01-04T09:00')), at('2027-01-05T09:00'))
  const working = { time: '09:00', days: workdays }
  assert.equal(nextRun(working, at('2027-01-08T10:00')), at('2027-01-11T09:00'))
  assert.equal(nextRun({ time: '09:00', days: [1] }, at('2027-01-04T09:00')), at('2027-01-11T09:00'))
  // An interval keeps to its own times, however late the look is.
  const start = at('2027-01-04T09:00')
  assert.equal(nextRun({ every: 30 }, start), start + 30 * minute)
  assert.equal(nextRun({ every: 30 }, start + 95 * minute, start), start + 120 * minute)
  assert.equal(nextRun({ once: start }, start - 1), start)
  assert.equal(nextRun({ once: start }, start), undefined)
})

test('what is no time to run at is refused', () => {
  assert.deepEqual(checkWhen({ time: '09:00' }), { time: '09:00', days: everyDay })
  assert.deepEqual(checkWhen({ time: '09:00', days: [5, 1, 1] }), { time: '09:00', days: [1, 5] })
  assert.throws(() => checkWhen({ every: 4 }), { message: '间隔要在 5 分钟到 30 天之间' })
  assert.throws(() => checkWhen({ every: NaN }), /间隔要在/)
  assert.throws(() => checkWhen({ once: NaN }), { message: '请选择日期和时间' })
  assert.throws(() => checkWhen({ time: '9 点' }), { message: '请选择时间' })
  assert.throws(() => checkWhen({ time: '24:00' }), { message: '请选择时间' })
  assert.throws(() => checkWhen({ time: '09:00', days: [] }), { message: '请至少选择一天' })
  assert.throws(() => checkWhen({ time: '09:00', days: [7] }), { message: '请至少选择一天' })
  assert.throws(() => checkWhen(), { message: '请选择时间' })
})

// A store kept as text, as the real one keeps it, and the runs that were started.
function setup(kept = {}) {
  const runs = []
  let fails = ''
  const store = {
    projects: ['/work'],
    get: (key) => kept[key] && JSON.parse(kept[key]),
    set: (key, value) => (kept[key] = JSON.stringify(value)),
  }
  const start = async (task, due) => {
    if (fails) throw Error(fails)
    runs.push([task.title, due])
    return { id: 'run' }
  }
  return {
    kept,
    runs,
    fail: (text) => (fails = text),
    schedules: new Schedules(store, start, () => {}),
  }
}
const plan = { title: '早报', prompt: '看提交', root: '/work', when: { time: '09:00' } }

test('a task runs once at its time, and what was missed is made up for once', async () => {
  const { schedules, runs, kept } = setup()
  const now = at('2027-01-04T08:00')
  const task = schedules.save(plan, now)
  assert.equal(task.next, at('2027-01-04T09:00'))
  await schedules.tick(at('2027-01-04T08:59'))
  assert.deepEqual(runs, [])
  await schedules.tick(at('2027-01-04T09:00:05'))
  await schedules.tick(at('2027-01-04T09:00:20'))
  assert.deepEqual(runs, [['早报', at('2027-01-04T09:00')]])
  // Kiln was closed for three days.
  const later = setup(kept)
  await later.schedules.tick(at('2027-01-07T20:00'))
  await later.schedules.tick(at('2027-01-07T20:01'))
  assert.equal(later.runs.length, 1)
  assert.equal(later.schedules.list()[0].next, at('2027-01-08T09:00'))
})

test('a single run ends its task, and a paused task does not run', async () => {
  const { schedules, runs } = setup()
  const now = at('2027-01-04T08:00')
  const once = schedules.save({ ...plan, when: { once: now + minute } }, now)
  const paused = schedules.save({ ...plan, title: '周报' }, now)
  schedules.save({ id: paused.id, on: false }, now)
  assert.equal(schedules.find(paused.id).next, undefined)
  await schedules.tick(at('2027-01-05T10:00'))
  assert.deepEqual(runs, [['早报', now + minute]])
  assert.equal(schedules.find(once.id).on, false)
  // It cannot be turned on again without a new time; a paused one goes on from now.
  assert.throws(() => schedules.save({ id: once.id, on: true }, at('2027-01-05T10:00')), {
    message: '这个时间已经过去，请换一个',
  })
  const resumed = schedules.save({ id: paused.id, on: true }, at('2027-01-05T10:00'))
  assert.equal(resumed.next, at('2027-01-06T09:00'))
  assert.equal(resumed.title, '周报')
})

test('changing a task keeps its next run unless its time changed', () => {
  const { schedules } = setup()
  const now = at('2027-01-04T08:00')
  const { id, next } = schedules.save({ ...plan, when: { every: 60 } }, now)
  assert.equal(schedules.save({ id, prompt: '看问题' }, now + 10 * minute).next, next)
  assert.equal(schedules.save({ id, when: { every: 30 } }, now + 10 * minute).next, now + 40 * minute)
  assert.throws(() => schedules.save({ ...plan, title: ' ' }), { message: '请填写名称' })
  assert.throws(() => schedules.save({ ...plan, prompt: '' }), { message: '请写清楚要做什么' })
  assert.throws(() => schedules.save({ ...plan, root: '/else' }), { message: '请先添加项目' })
  assert.throws(() => schedules.save({ ...plan, mode: 'all' }), { message: '未知的权限模式' })
  assert.throws(() => schedules.save({ id: 'gone' }), { message: '这个定时任务已不存在' })
  assert.equal(schedules.list().length, 1)
})

test('a run that cannot start says so with its task, and the next one clears that', async () => {
  const { schedules, fail } = setup()
  const now = at('2027-01-04T08:00')
  const { id } = schedules.save(plan, now)
  fail('找不到文件夹')
  await schedules.tick(at('2027-01-04T09:00'))
  assert.equal(schedules.find(id).fault.text, '找不到文件夹')
  assert.equal(schedules.find(id).next, at('2027-01-05T09:00'))
  // Asked for by hand, the one who asked is told too.
  await assert.rejects(schedules.run(id), { message: '找不到文件夹' })
  fail('')
  await schedules.run(id)
  assert.equal(schedules.find(id).fault, undefined)
  schedules.remove(id)
  assert.deepEqual(schedules.list(), [])
})

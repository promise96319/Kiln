// Scheduled tasks: at its time, each starts a conversation of its own. They run while Kiln does; of the
// runs missed meanwhile, or while the computer slept, one is made up for.
import { randomUUID } from 'node:crypto'
import { t } from '../shared/i18n.mjs'
import { checkWhen, nextRun } from '../shared/schedule.mjs'

const modes = ['auto', 'default', 'acceptEdits', 'plan', 'bypassPermissions']

export class Schedules {
  // start(task, due): begins a run, due being when it should have been, or nothing for one asked for by
  // hand. Returns its conversation, or throws. changed(list): told after every change.
  constructor(store, start, changed) {
    this.store = store
    this.start = start
    this.changed = changed
    this.tasks = store.get('schedules') ?? []
  }
  list() {
    return this.tasks
  }
  find(id) {
    const task = this.tasks.find((x) => x.id === id)
    if (!task) throw Error(t('这个定时任务已不存在'))
    return task
  }
  keep() {
    this.store.set('schedules', this.tasks)
    this.changed(this.tasks)
  }
  // Adds a task, or changes the one with the given id; what is left out stays as it is.
  save(input, now = Date.now()) {
    const old = input.id ? this.find(input.id) : undefined
    const from = { on: true, root: '', model: '', effort: '', mode: 'auto', ...old, ...input }
    const task = {
      id: old?.id ?? randomUUID(),
      title: String(from.title ?? '')
        .trim()
        .slice(0, 100),
      prompt: String(from.prompt ?? '').trim(),
      root: from.root,
      model: String(from.model).trim(),
      effort: from.effort,
      mode: from.mode,
      when: checkWhen(from.when),
      on: from.on === true,
      created: old?.created ?? now,
    }
    if (!task.title) throw Error(t('请填写名称'))
    if (!task.prompt) throw Error(t('请写清楚要做什么'))
    if (task.root && !this.store.projects.includes(task.root)) throw Error(t('请先添加项目'))
    if (!modes.includes(task.mode)) throw Error(t('未知的权限模式'))
    if (task.on) {
      const same = old?.on && JSON.stringify(old.when) === JSON.stringify(task.when)
      task.next = same ? old.next : nextRun(task.when, now)
      if (!task.next) throw Error(t('这个时间已经过去，请换一个'))
    }
    this.tasks = old ? this.tasks.map((x) => (x === old ? task : x)) : [task, ...this.tasks]
    this.keep()
    return task
  }
  remove(id) {
    this.find(id)
    this.tasks = this.tasks.filter((x) => x.id !== id)
    this.keep()
  }
  async run(id, due) {
    const task = this.find(id)
    try {
      const chat = await this.start(task, due)
      delete task.fault
      return chat
    } catch (e) {
      task.fault = { time: Date.now(), text: e.message }
      if (due === undefined) throw e
    } finally {
      this.keep()
    }
  }
  // Starts what is due. The next time is written down first, so that a run that takes Kiln down with it
  // is not started again and again.
  async tick(now = Date.now()) {
    const due = this.tasks.filter((x) => x.on && x.next <= now).map((task) => [task, task.next])
    if (!due.length) return
    for (const [task, at] of due) {
      task.next = nextRun(task.when, now, at)
      if (task.next) continue
      delete task.next
      task.on = false
    }
    this.keep()
    for (const [task, at] of due) if (this.tasks.includes(task)) await this.run(task.id, at)
  }
}

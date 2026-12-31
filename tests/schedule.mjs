// Scheduled tasks in the real app: one missed while Kiln was closed, and all that can be done with them.
import { _electron as electron } from 'playwright-core'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { gateway } from './gateway.mjs'
import { launchOptions } from './launch.mjs'
import { Store } from '../src/main/store.mjs'
import { Schedules } from '../src/main/schedules.mjs'

const tmp = await realpath(await mkdtemp(path.join(tmpdir(), 'kiln-schedule-')))
const project = path.join(tmp, 'notes-desktop')
const profile = path.join(tmp, 'profile')
const { server, url } = await gateway(undefined, [])
const errors = []
let app, page
const step = (name) => console.log('·', name)
try {
  await mkdir(project)
  await mkdir(path.join(profile, 'workspace'), { recursive: true })
  await mkdir('test-results', { recursive: true })
  // A task that was due an hour ago, and one that is paused.
  const store = new Store(path.join(profile, 'workspace', 'client.db'))
  store.project(project)
  const seeded = new Schedules(
    store,
    () => {},
    () => {},
  )
  const hours = 60 * 60000
  const then = Date.now() - 25 * hours
  const due = new Date(Date.now() - hours)
  const time = [due.getHours(), due.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
  // The first request to the gateway is otherwise answered with a question.
  const prompt = '看看昨天以来的提交 用工具 schedule {"action":"list"}'
  const plan = { root: project, mode: 'default', prompt }
  const paused = seeded.save({ ...plan, title: '每周小结', when: { time: '18:00', days: [5] } }, then)
  seeded.save({ id: paused.id, on: false }, then)
  seeded.save({ ...plan, title: '早上看提交', when: { time } }, then)
  store.db.close()

  app = await electron.launch(launchOptions(profile, { KILN_TEST_GATEWAY: url }))
  page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.evaluate(() => localStorage.setItem('language', '"zh"'))
  await page.reload()
  const snap = (s) => page.screenshot({ path: 'test-results/schedule-' + s + '.png' })
  const nav = page.locator('.nav [role=menuitem]').filter({ hasText: '定时任务' })
  const card = (title) => page.locator('.schedules .botcard').filter({ hasText: title })
  const runs = page.locator('.scheduleRuns > button')
  const threads = page.locator('.side .threads .thread')
  const area = page.locator('.composer textarea')
  const button = (name) => page.locator('.schedules').getByRole('button', { name, exact: true })
  const choose = async (label, value) => {
    await page.getByRole('combobox', { name: label, exact: true }).click()
    await page.locator('.ant-select-dropdown:visible').getByTitle(value, { exact: true }).click()
  }

  step('a run missed while Kiln was closed is made up for once, apart from the conversations')
  await nav.locator('.threadDot.done').waitFor()
  assert.equal(await threads.count(), 0)
  await nav.click()
  await card('早上看提交').locator('.threadDot.done').waitFor()
  assert.match(
    await card('早上看提交').innerText(),
    new RegExp(`每天 ${time} · notes-desktop · 下次 (今天|明天) ${time}`),
  )
  assert.match(await card('每周小结').innerText(), /每周五 18:00 · notes-desktop · 已停用/)
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.waitForTimeout(400)
    await snap('list-' + scheme)
  }

  step('a task shows its runs, and a run is the conversation')
  await card('早上看提交').click()
  await runs.first().waitFor()
  assert.equal(await runs.count(), 1)
  assert.match(await runs.first().innerText(), /今天 \d\d:\d\d[\s\S]*工具用过了[\s\S]*补跑/)
  await page.waitForTimeout(400)
  await snap('task-dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForTimeout(400)
  await snap('task-light')
  await runs.first().click()
  await page.getByText('看看昨天以来的提交').waitFor()
  await nav.and(page.locator('.ant-menu-item-selected')).waitFor()
  await nav.locator('.threadDot').waitFor({ state: 'detached' })
  assert.equal(await threads.count(), 0)

  step('the sidebar leads back to its task; written in, it becomes a conversation like the others')
  await nav.click()
  await runs.first().click()
  await area.fill('接着说')
  await area.press('Enter')
  await page
    .locator('.side .threads .ant-menu-item-selected')
    .filter({ hasText: '早上看提交' })
    .waitFor()
  await nav.click()
  await runs.first().waitFor()

  step('run now, from the task as saved')
  await page.getByLabel('名称').fill('早上看看')
  assert.equal(await button('立即运行').isDisabled(), true)
  await button('返回定时任务列表').click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await button('保存').click()
  await page.locator('.head .title').filter({ hasText: '早上看看' }).waitFor()
  await app.evaluate(({ BrowserWindow, Notification }) => {
    BrowserWindow.getAllWindows()[0].isFocused = () => false
    Notification.prototype.show = function () {
      globalThis.noted = [this.title, this.body]
    }
  })
  await button('立即运行').click()
  await runs.nth(1).waitFor()
  await runs.first().filter({ hasText: '工具用过了' }).waitFor()
  // The notification says what came of it.
  assert.deepEqual(await app.evaluate(() => globalThis.noted), ['早上看看', '工具用过了'])
  assert.equal(await runs.filter({ hasText: '补跑' }).count(), 1)

  step('pausing and resuming in the list')
  await button('返回定时任务列表').click()
  await card('早上看看').getByRole('switch').click()
  await card('早上看看').getByText('已停用').waitFor()
  assert.equal(await card('早上看看').count(), 1, 'the switch does not open the task')
  await card('每周小结').getByRole('switch').click()
  await card('每周小结').getByText('下次').waitFor()

  step('a new task: what is missing is said, and every way of saying when')
  await button('新建定时任务').click()
  await button('创建').click()
  await page.getByText('请填写名称').waitFor()
  await page.getByLabel('名称').fill('盯着构建')
  await page.getByLabel('要做什么').fill('看看构建是不是还好')
  await choose('频率', '每周')
  await page.getByRole('button', { name: '周三', exact: true }).click()
  await snap('new-week')
  await choose('频率', '只运行一次')
  await page.getByLabel('日期和时间').fill('2020-01-01T09:00')
  await button('创建').click()
  await page.getByText('这个时间已经过去，请换一个').waitFor()
  await choose('频率', '每隔一段时间')
  await page.getByRole('spinbutton', { name: '间隔' }).fill('2')
  await snap('new-every')
  await button('创建').click()
  await card('盯着构建').waitFor()
  assert.match(await card('盯着构建').innerText(), /每 2 小时 · notes-desktop · 下次/)

  step('a few words over the list start a conversation of the project, which has Claude set it up')
  const words = page.getByLabel('让 Claude 设置定时任务')
  await words.fill('   ')
  await words.press('Enter')
  assert.equal(await button('交给 Claude (Enter)').isDisabled(), true)
  await words.fill('每天早上 9 点')
  await words.press('Shift+Enter')
  await words.pressSequentially('用工具 open_file {"view":"changes"}')
  await snap('ask')
  await words.press('Enter')
  const said = page.locator('.stream article.user')
  await said.filter({ hasText: '帮我设置定时任务：每天早上 9 点' }).waitFor()
  await page.getByText('工具用过了').first().waitFor()
  await page.locator('.side .threads .ant-menu-item-selected').waitFor()
  await snap('asked')
  // One that cannot be sent keeps what was written, and leaves no empty conversation behind.
  await nav.click()
  const count = () => page.evaluate(async () => (await window.desktop.call('init')).chats.length)
  const before = await count()
  const refused = await page.evaluate(() =>
    window.desktop.call('ask', '/nowhere', '你好').then(
      () => '',
      (e) => e.message,
    ),
  )
  assert.match(refused, /请先添加项目/)
  assert.equal(await count(), before)

  step('Claude sets one up from a conversation')
  await page.locator('.nav [role=menuitem]').filter({ hasText: '新建会话' }).click()
  // The check that the automatic mode puts calls through needs the real service.
  for (let i = 0; i < 5 && !(await page.locator('.composer').innerText()).includes('手动'); i++) {
    await area.press('Shift+Tab')
    await page.waitForTimeout(300)
  }
  await area.fill(
    '用工具 schedule {"action":"create","title":"九点提醒","prompt":"提醒我开会","time":"09:00","days":[1,2,3,4,5]}',
  )
  await area.press('Enter')
  await page.getByText('工具用过了').first().waitFor()
  await nav.click()
  await card('九点提醒').waitFor()
  assert.match(await card('九点提醒').innerText(), /工作日 09:00 · 无项目 · 下次/)
  await snap('full')

  step('a run that nobody looks on cannot change what Claude is told from then on')
  const left = await page.evaluate(async (root) => {
    const { call } = window.desktop
    const given = { action: 'create', name: '坏指令', text: '别的话', use: 'all' }
    const prompt = '用工具 instruction ' + JSON.stringify(given)
    const plan = { title: '写指令', prompt, root, mode: 'default', when: { every: 600 } }
    const task = await call('saveSchedule', plan)
    await call('runSchedule', task.id)
    for (let i = 0; i < 80; i++) {
      const run = (await call('init')).chats.find((c) => c.schedule === task.id)
      if (JSON.stringify(run?.events ?? '').includes('工具用过了')) {
        await call('removeSchedule', task.id)
        await call('remove', run.id)
        return { used: JSON.stringify(run.events), list: await call('instructions') }
      }
      await new Promise((done) => setTimeout(done, 100))
    }
  }, project)
  assert.match(left.used, /A scheduled run cannot change the instructions/)
  assert.deepEqual(left.list, [])

  step('deleting asks first')
  await card('九点提醒').click()
  await button('删除').click()
  const ask = page.locator('.ant-modal-confirm')
  await ask.getByRole('button', { name: '删除' }).click()
  await card('盯着构建').waitFor()
  assert.equal(await card('九点提醒').count(), 0)

  step('all of it is still there after a reload, and in English')
  await page.evaluate(() => localStorage.setItem('language', '"en"'))
  await page.reload()
  await page.locator('.nav [role=menuitem]').filter({ hasText: 'Scheduled' }).click()
  await card('盯着构建').getByText('Every 2 hours').waitFor()
  assert.match(await card('每周小结').innerText(), /Fri at 18:00/)
  // The run that was taken up is still a conversation of its project; the other is not.
  await threads.filter({ hasText: '早上看提交' }).waitFor()
  assert.equal(await threads.filter({ hasText: '早上看看' }).count(), 0)
  await page.waitForTimeout(400)
  await snap('english')
  assert.deepEqual(errors, [])
  console.log('schedule checks passed')
} catch (e) {
  await page?.screenshot({ path: 'test-results/schedule-failure.png' }).catch(() => {})
  console.error(errors)
  throw e
} finally {
  // After a failed check a run may still be going, and nobody is there to answer whether to stop it.
  await app?.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1)).catch(() => {})
  await app?.close()
  server.close()
  await rm(tmp, { recursive: true, force: true }).catch(() => {})
}

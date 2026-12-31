// The main frame (sidebar, header, composer) against the real desktop process and SDK. A local
// gateway stands in for the Messages API, so nothing leaves the machine and nothing is billed.
import { _electron as electron } from 'playwright-core'
import {
  mkdir,
  stat,
  writeFile,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  access,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { randomFillSync } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import assert from 'node:assert/strict'
import { gateway } from './gateway.mjs'
import { launchOptions } from './launch.mjs'
import { t as english, setLanguage } from '../src/shared/i18n.mjs'

// The checks below name things in Chinese, so the window is switched to Chinese after the first step
// checks that a new install starts in English. english('中文') gives the English a text should show.
setLanguage('en')

const tmp = await realpath(await mkdtemp(path.join(tmpdir(), 'ember-frame-')))
// Stands in for the user's Documents, where conversations outside any project get their folders.
const documents = path.join(tmp, 'documents')
const project = path.join(tmp, 'notes-desktop')
// No expected answers: the first tool result switches the gateway to plain text replies.
const { server, url, requests } = await gateway(undefined, [])
const errors = []
let app, page
// The user's own clipboard text while a check borrows the clipboard; put back even if the check fails.
let clip
async function restoreClip() {
  if (clip === undefined) return
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), clip)
  clip = undefined
}
const step = (name) => console.log('·', name)
// A PNG of random colours, which do not compress, so the file is about as large as its pixels.
function noise(width, height) {
  const rows = randomFillSync(Buffer.alloc(height * (1 + width * 3)))
  for (let y = 0; y < height; y++) rows[y * (1 + width * 3)] = 0
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
try {
  await mkdir(project)
  await mkdir('test-results', { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: project })
  await writeFile(path.join(project, 'example.ts'), 'export const example = 42\n')
  // New conversations go to the mock gateway, never to the real Claude service.
  // A bare shell for the terminal, away from the user's own settings and history.
  await writeFile(path.join(tmp, '.zshrc'), "PS1='$ '\nunset HISTFILE\nbindkey -e\n")
  app = await electron.launch(
    launchOptions(path.join(tmp, 'profile'), {
      KILN_TEST_GATEWAY: url,
      SHELL: '/bin/zsh',
      ZDOTDIR: tmp,
    }),
  )
  app.process().stderr.on('data', (s) => console.log(String(s).slice(0, 300)))
  await app.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)
  page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  page.on('console', (m) => m.type() === 'error' && console.log(m.text()))
  await page.evaluate(() => window.addEventListener('fault', (e) => console.error('fault:', e.detail)))
  const text = (s) => page.getByText(s, { exact: true }).first()
  const snap = (s) => page.screenshot({ path: 'test-results/frame-' + s + '.png' })
  const area = page.locator('.composer textarea')
  const idle = () => page.getByTitle('停止').waitFor({ state: 'hidden', timeout: 30000 })
  // Sidebar entries and menu rows are Ant Design menu items; a row's first line is its name.
  const nav = (name) => page.locator('.nav [role=menuitem]').filter({ hasText: name })
  const names = (selector) =>
    page.locator(selector).evaluateAll((list) => list.map((e) => e.innerText.trim().split('\n')[0]))

  step('a new install starts in English; the rest of the checks run in Chinese')
  await text(english('打开项目')).waitFor()
  await page.evaluate(() => localStorage.setItem('language', '"zh"'))
  await page.reload()
  await page.evaluate(() => window.addEventListener('fault', (e) => console.error('fault:', e.detail)))

  step('open a project from the welcome screen')
  await text('打开项目').waitFor()
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, project)
  await text('打开项目').click()
  await text('今天想做点什么？').waitFor()
  await snap('home')
  assert.deepEqual(
    (await names('.nav [role=menuitem]')).map((t) => t.replace(/\s*Ctrl \w$/, '')),
    ['新建会话', '新建项目', '搜索', '定时任务'],
  )
  const actions = page.locator('header.head')
  const box = async (s) => (await actions.getByTitle(s).boundingBox()) ?? assert.fail(s)
  // The title bar keeps one icon: 文件.
  await box('文件')
  assert.equal(await actions.getByTitle('会话设置').count(), 0)

  // The folder is a fresh repository, so the composer shows its (unborn) branch beside the folder.
  assert.match(await page.locator('.composer .gitbranch .name').innerText(), /^(main|master|\S+)$/)

  step('the + menu lists only what works')
  await page.locator('.entry [title="添加"]').click()
  assert.deepEqual(await names('.ant-dropdown.options.plus [role=menuitem]'), [
    '添加文件或照片',
    '添加文件夹',
    '斜杠命令',
    '权限模式',
  ])
  // Shortcuts read as the system writes them.
  const mac = process.platform === 'darwin'
  const keyed = (locator, key) => locator.filter({ hasText: key }).first().waitFor()
  await keyed(page.locator('.ant-dropdown.options.plus [role=menuitem]'), mac ? '⌘U' : 'Ctrl U')
  await page.keyboard.press('Escape')
  // A new conversation's project is below the box, as in any other: its menu lists the projects at once.
  const picked = page.locator('.composer .projectpick')
  const entry = await page.locator('.composer .entry').boundingBox()
  assert.ok((await picked.boundingBox()).y >= entry.y + entry.height)
  await picked.click()
  await page.locator('.folderMenu').getByText('无项目').waitFor()
  await page.locator('.ant-dropdown.options.plus').waitFor({ state: 'hidden' })
  await page.waitForTimeout(300)
  await snap('project-menu')
  assert.deepEqual(await names('.folderMenu [role=menuitem]'), [
    '无项目',
    'notes-desktop',
    '打开其他文件夹…',
    process.platform === 'darwin' ? '在访达中显示' : '在资源管理器中显示',
    '复制路径',
    '在终端中打开',
  ])
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.composer .underbar').getByText('本地').count(), 0)

  step('设置 is a page with its sections, and offers neither an API nor colour themes')
  await page.locator('.side .foot .prefs').click()
  const prefsPage = page.locator('.center.settings')
  assert.deepEqual(await prefsPage.locator('.prefsNav button').allInnerTexts(), [
    '通用',
    '指令',
    '权限',
    'Claude Code',
  ])
  assert.equal(await prefsPage.getByText('自定义 API').count(), 0)
  await snap('settings')
  await prefsPage.locator('.prefsNav button').filter({ hasText: 'Claude Code' }).click()
  await prefsPage.locator('.prefRow .path').waitFor()
  // Chrome starts as Claude Code has it on this computer, and stays as it is set here from then on.
  const chrome = prefsPage.getByRole('switch', { name: '在 Chrome 中操作网页' })
  const wasOn = await chrome.getAttribute('aria-checked')
  const turned = String(wasOn !== 'true')
  await chrome.click()
  await prefsPage.locator(`[role=switch][aria-checked=${turned}]`).waitFor()
  await snap('settings-claude')
  await page.reload()
  await page.evaluate(() => window.addEventListener('fault', (e) => console.error('fault:', e.detail)))
  await page.locator('.side .foot .prefs').click()
  await prefsPage.locator('.prefsNav button').filter({ hasText: 'Claude Code' }).click()
  await prefsPage.locator(`[role=switch][aria-checked=${turned}]`).waitFor()
  // 新建 starts outside any project, whatever was open, and goes back to its blank conversation however
  // often it is pressed. Picking a project files it there, in place of the blank one already there.
  await nav('新建会话').click()
  await nav('新建会话').click()
  await picked.filter({ hasText: '选择项目' }).waitFor()
  assert.equal(await page.locator('.thread').count(), 2)
  await snap('choose')
  const pick = async (name) => {
    await picked.click()
    await page.locator('.folderMenu').getByRole('menuitem', { name, exact: true }).click()
    await picked.filter({ hasText: name }).waitFor()
  }
  await area.fill('选项目前写的草稿')
  await pick('notes-desktop')
  assert.equal(await area.inputValue(), '选项目前写的草稿')
  await area.fill('')
  // Nothing under the box names the access method any more; the gateway's model shows it.
  await page
    .locator('.modelpick')
    .filter({ hasText: /sonnet.?4.6/i })
    .waitFor()
  // The blank one there goes a moment after the other has come.
  await page.locator('.thread').nth(1).waitFor({ state: 'detached' })
  assert.equal(await page.locator('.thread').count(), 1)
  assert.equal(await page.locator('.composer .tag').count(), 0)
  await snap('custom')

  step('the plan usage ring at the foot of the sidebar, and the row with the window buttons')
  assert.equal(await page.locator('.side .usage').count(), 0)
  // The test account has no plan: the answer is replaced with a sample.
  await app.evaluate(({ ipcMain }) => {
    const real = ipcMain._invokeHandlers.get('workspace')
    const windows = [
      { key: 'five_hour', used: 20, resets: new Date(Date.now() + 3600e3).toISOString() },
      { key: 'seven_day', used: 80, resets: new Date(Date.now() + 2 * 86400e3).toISOString() },
    ]
    globalThis.sampleUsage = windows
    ipcMain.removeHandler('workspace')
    ipcMain.handle('workspace', (e, op, ...args) =>
      op === 'usage' ? { value: { available: true, windows } } : real(e, op, ...args),
    )
  })
  await page.reload()
  const limits = page.locator('.usageDetail .limit')
  // The real pointer passing over the test window can end a hover, so it is tried again.
  for (let i = 0; i < 3 && !(await limits.first().isVisible()); i++) {
    await page.mouse.move(400, 300)
    await page.locator('.side .usage').hover()
    await limits
      .first()
      .waitFor({ timeout: 3000 })
      .catch(() => {})
  }
  await limits.first().waitFor()
  const said = await limits.allInnerTexts()
  assert.match(said[0], /^5 小时额度 · 剩余 80%\s+.*重置$/)
  assert.match(said[1], /^每周额度 · 剩余 20%\s+.*重置$/)
  // The upper arc is the 5-hour limit and the lower one the weekly, each filled by what is left.
  const arc = (key) => page.locator(`.side .usage [data-limit=${key}] path`)
  const filled = async (key) => parseFloat(await arc(key).nth(1).getAttribute('stroke-dasharray'))
  assert.deepEqual([await filled('five_hour'), await filled('seven_day')], [80, 20])
  assert.ok(
    (await arc('five_hour').first().boundingBox()).y < (await arc('seven_day').first().boundingBox()).y,
  )
  await snap('usage')
  // Yellow above 70% used, red above 80%, critical above 90%, when the dot in the middle turns as well.
  const used = async (...figures) => {
    await app.evaluate((_, figures) => {
      globalThis.sampleUsage.forEach((w, i) => (w.used = figures[i]))
    }, figures)
    await page.reload()
    await arc('five_hour').first().waitFor()
    return page
      .locator('.side .usage')
      .evaluate((e) => [
        ...[...e.querySelectorAll('[data-level]')].map((g) => g.dataset.level),
        !!e.querySelector('circle').style.fill,
      ])
  }
  assert.deepEqual(await used(70, 71), ['', 'warm', false])
  assert.deepEqual(await used(81, 90), ['hot', 'hot', false])
  assert.deepEqual(await used(91, 20), ['critical', '', true])
  assert.deepEqual(await used(20, 80), ['', 'warm', false])
  await page.locator('header.head').hover()
  if (process.platform === 'darwin') {
    // The first button clears the window's own three, whether the sidebar is open or not.
    const left = async (s) => (await page.locator(s).first().boundingBox()).x
    assert.ok((await left('.side .bar button')) >= 80)
    await page.locator('.side .bar button').click()
    assert.ok((await left('header.head button')) >= 80)
    await snap('no-sidebar')
    // Full screen has no such buttons, so nothing is kept free for them.
    const full = (name) =>
      app.evaluate(({ BrowserWindow }, n) => BrowserWindow.getAllWindows()[0].emit(n), name)
    await full('enter-full-screen')
    await page.locator('html.full').waitFor()
    assert.ok((await left('header.head button')) < 30)
    await full('leave-full-screen')
    await page.locator('html:not(.full)').waitFor()
    await page.getByTitle('显示侧栏').click()
  }

  step('switch the model from the composer')
  await page.locator('.modelpick').click()
  await page
    .locator('.options.model [role=menuitem]')
    .filter({ hasText: 'Sonnet 4.6' })
    .filter({ hasText: '默认' })
    .waitFor()
  await page.locator('.options.model').getByText('Opus 4.6').click()
  await page.locator('.modelpick').filter({ hasText: 'Opus 4.6' }).waitFor()
  // Picking an effort closes the menu and its submenu.
  await page.locator('.modelpick').click()
  await page.locator('.ant-dropdown.options.model').getByText('思考强度').click()
  await page.locator('.options.effort [role=menuitem]:not([aria-disabled=true])').first().click()
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('.options')].some(
        (e) => e.getBoundingClientRect().height > 0 && !e.className.includes('hidden'),
      ),
    null,
    { timeout: 3000 },
  )
  // From automatic, the default, Shift+Tab goes to manual and then to accepting edits.
  for (const name of ['手动', '接受编辑']) {
    await area.press('Shift+Tab')
    await page.locator('.tag').getByText(name).waitFor()
  }

  step('commands come from the SDK')
  await area.fill('/rew')
  const slashMenu = page.locator('.options.slash')
  const lit = page.locator('.options .lit')
  await slashMenu.getByText('/rewind', { exact: true }).waitFor({ timeout: 30000 })
  assert.match(await lit.innerText(), /从检查点恢复对话或文件/)
  await snap('commands')

  step('the / menu is one list of commands with what they do; /model still opens the models')
  await area.fill('/')
  await slashMenu.getByText('/code-review', { exact: true }).waitFor()
  const slashNames = await slashMenu.locator('.command > :first-child').allInnerTexts()
  assert.ok(slashNames.length > 10 && slashNames.every((name) => name.startsWith('/')))
  assert.equal(await slashMenu.locator('[role=menuitem]').count(), slashNames.length)
  assert.equal(
    await slashMenu.locator('.ant-dropdown-menu-submenu, .ant-dropdown-menu-item-group').count(),
    0,
  )
  // As wide as the box, so what a command does has room.
  const wide = async (at) => Math.round((await at.boundingBox()).width)
  assert.equal(
    await wide(slashMenu.locator('.ant-dropdown-menu')),
    await wide(page.locator('.composer')),
  )
  await snap('slash')
  await area.fill('/model')
  await slashMenu.getByText('/model', { exact: true }).waitFor()
  await area.press('Enter')
  await page.locator('.options.model').waitFor()
  assert.equal(await area.inputValue(), '')
  await page.keyboard.press('Escape')
  await area.fill('/co')
  await slashMenu.getByText('/compact', { exact: true }).waitFor()
  // Escape closes the menu, and more letters of the same word do not open it again.
  await area.press('Escape')
  await area.pressSequentially('d')
  assert.equal(await slashMenu.count(), 0)

  step('a / within the text offers skills and leaves the rest of the text alone')
  await area.fill('先用 /clear')
  assert.equal(await slashMenu.count(), 0)
  await area.fill('先用 /code-rev 看看')
  for (let i = 0; i < 3; i++) await area.press('ArrowLeft')
  await area.press('Backspace')
  await slashMenu.getByText('/code-review', { exact: true }).waitFor()
  await snap('slash-inline')
  await area.press('Enter')
  assert.equal(await area.inputValue(), '先用 /code-review 看看')
  await area.fill('')

  step('answer a question card')
  // The first turn that neither writes nor edits gets a question from the gateway.
  const stream = page.locator('.stream')
  await area.fill('请先问我一个问题')
  await area.press('Enter')
  const choice = stream.locator('.question').getByRole('button', { name: /甲/ })
  await choice.waitFor({ timeout: 40000 })
  // Opened while its turn runs, a conversation still shows the branch.
  await page.reload()
  await choice.waitFor()
  await page.locator('.composer .gitbranch').waitFor()
  // While the turn runs, the send button is the stop button and no status bar sits above the box.
  await page.locator('.composer .entry .stop').waitFor()
  assert.equal(await page.locator('.composer .queue').count(), 0)
  await area.fill('补充')
  await page.locator('.composer .entry .stop').waitFor({ state: 'hidden' })
  await area.fill('')
  // 其他回答 is a row until picked; then it is a box to type in, and Escape on an empty box undoes it.
  const asking = stream.locator('.question')
  await asking.getByRole('button', { name: '其他回答' }).click()
  await asking.getByLabel('其他回答').press('Escape')
  await asking.getByRole('button', { name: '其他回答' }).waitFor()
  await choice.hover()
  await page.waitForTimeout(400)
  await snap('question')
  await choice.click()
  await stream.getByText('选择已收到').waitFor({ timeout: 40000 })
  await stream.locator('.answered').getByText('甲', { exact: true }).waitFor()
  await idle()
  await snap('answered')

  step('stop a running turn: it ends quietly and its prompt can still be edited')
  // The line under a running turn says what it is doing and for how long that step has taken.
  await area.fill('慢速回答，等我停下')
  await area.press('Enter')
  await stream
    .locator('.live .working .now')
    .filter({ hasText: /思考中|正在回复/ })
    .waitFor()
  // The sidebar row shows a grey dot while it runs; its menu stays hidden until the row is hovered.
  await page.locator('.side .thread.ant-menu-item-selected .threadDot.busy').waitFor()
  assert.equal(await page.locator('.side .thread.ant-menu-item-selected .threadMore').isVisible(), false)
  await snap('working')
  assert.equal(await area.getAttribute('placeholder'), `按 ${mac ? '⌘↵' : 'Ctrl Enter'} 加入队列`)
  await page.locator('.composer .entry .stop').click()
  await idle()
  await stream.locator('.live').waitFor({ state: 'hidden' })
  assert.equal(await stream.locator('.notice').count(), 0)
  const halted = stream.locator('article.user').last()
  await halted.hover()
  assert.equal(await halted.getByRole('button', { name: '编辑' }).isEnabled(), true)
  assert.equal(await halted.getByRole('button', { name: '从此处分叉' }).isEnabled(), true)

  step('a command left in the background: the turn ends, and Claude goes on when the command does')
  await area.fill('后台运行 9 秒')
  await area.press('Enter')
  const allow = page.getByRole('button', { name: /^允许一次|^允许/ }).first()
  const behind = page.locator('header .tasksButton')
  await Promise.race([behind.waitFor(), allow.waitFor().then(() => allow.click())])
  await behind.waitFor()
  await stream.getByText('命令已在后台运行').waitFor()
  // Claude has had its say, so the conversation is free: only the button and the sidebar tell.
  await idle()
  await stream.locator('.live').waitFor({ state: 'hidden' })
  assert.equal(await behind.innerText(), '1')
  await page.locator('.side .thread.ant-menu-item-selected .threadTasks').waitFor()
  assert.equal(await page.locator('.side .threadDot.busy').count(), 0)
  await stream.getByText('后台命令已跑完').waitFor({ timeout: 20000 })
  await behind.waitFor({ state: 'hidden' })
  await idle()

  await area.fill('后台运行 90 秒，每秒报数')
  await area.press('Enter')
  await stream.getByText('命令已在后台运行').nth(1).waitFor({ timeout: 20000 })
  await idle()
  await behind.click()
  const tasks = page.locator('.tasks')
  await tasks.locator('.codeblock').getByText('sleep 1').waitFor()
  await tasks.getByText('等一会儿', { exact: true }).waitFor()
  await tasks
    .locator('.printed')
    .getByText(/^tick 2$/m)
    .waitFor()
  await snap('background')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(400)
  await snap('background-dark')
  await page.emulateMedia({ colorScheme: null })
  await page.keyboard.press('Escape')
  await stream.locator('article.user').last().click()
  await tasks.waitFor({ state: 'hidden' })

  // It can be forked: the copy knows what was said so far, and the original runs on.
  const bgHere = page.locator('.side .thread.ant-menu-item-selected')
  const origin = await bgHere.locator('.threadTitle').innerText()
  await bgHere.click({ button: 'right' })
  await page.locator('.rowMenu [role=menuitem]').filter({ hasText: '分叉' }).click()
  await page.locator('header .title').getByText('（分叉）').waitFor()
  await stream.getByText('命令已在后台运行').nth(1).waitFor()
  assert.equal(await behind.count(), 0)
  await snap('forked')
  await area.fill('分叉后的问题')
  await area.press('Enter')
  // The copy already holds the same reply from an earlier turn, so it is the second that counts.
  await stream.getByText('选择已收到').nth(1).waitFor()
  await idle()
  const forked = requests.findLast((r) => JSON.stringify(r.messages.at(-1)).includes('分叉后的问题'))
  assert.match(JSON.stringify(forked.messages), /后台运行 90 秒/)
  assert.equal(await stream.locator('.notice').count(), 0)
  await page
    .locator('.side .thread')
    .filter({ hasText: origin })
    .filter({ hasNotText: '（分叉）' })
    .click()
  await behind.waitFor()

  // The next turn runs beside the task. While it does, earlier turns can be forked, not edited.
  await area.fill('慢速回答，等我再停下')
  await area.press('Enter')
  await stream.locator('.live').waitFor()
  const earlier = stream.locator('.assistant.final').filter({ hasText: '后台命令已跑完' })
  await earlier.hover()
  assert.equal(await earlier.getByRole('button', { name: '从此处分叉' }).isEnabled(), true)
  const prompted = stream.locator('article.user').first()
  await prompted.hover()
  assert.equal(await prompted.getByRole('button', { name: '从此处分叉' }).isEnabled(), true)
  assert.equal(await prompted.getByRole('button', { name: '编辑' }).isEnabled(), false)
  // A fork of the whole session leaves the running turn out, prompt and all.
  await bgHere.click({ button: 'right' })
  await page.locator('.rowMenu [role=menuitem]').filter({ hasText: '分叉' }).click()
  await page.locator('header .title').getByText('（分叉）').waitFor()
  await stream.locator('article.user').first().waitFor()
  assert.equal(
    await stream.locator('article.user').filter({ hasText: '慢速回答，等我再停下' }).count(),
    0,
  )
  assert.equal(await area.inputValue(), '')
  await page
    .locator('.side .thread')
    .filter({ hasText: origin })
    .filter({ hasNotText: '（分叉）' })
    .click()
  await stream.locator('.live').waitFor()
  // The composer's stop button ends the reply and leaves the task.
  await page.locator('.composer .entry .stop').click()
  await idle()
  await stream.locator('.live').waitFor({ state: 'hidden' })
  assert.equal(await stream.locator('.notice').count(), 0)
  assert.equal(await behind.innerText(), '1')
  await area.fill('插一句')
  await area.press('Enter')
  await stream.locator('article.user').filter({ hasText: '插一句' }).waitFor()
  await stream.getByText('选择已收到').nth(1).waitFor()
  await idle()
  assert.equal(await behind.innerText(), '1')

  // What needs the session to itself would end the task, so it asks.
  await app.evaluate(({ dialog }) => {
    globalThis.asked = []
    globalThis.boxes = dialog.showMessageBox
    dialog.showMessageBox = async (_win, options) => (asked.push(options.message), { response: 0 })
  })
  const last = stream.locator('article.user').last()
  await last.hover()
  await last.getByRole('button', { name: '编辑' }).click()
  await stream.locator('.rewrite textarea').fill('换一句')
  await stream.locator('.rewrite textarea').press(mac ? 'Meta+Enter' : 'Control+Enter')
  await page.getByRole('button', { name: '回退并发送' }).click()
  await page.getByText('已取消，后台任务继续运行').waitFor()
  assert.deepEqual(await app.evaluate(() => asked), ['继续操作会停止 1 个后台任务'])
  await app.evaluate(({ dialog }) => void (dialog.showMessageBox = boxes))
  await stream.locator('.rewrite textarea').press('Escape')
  assert.equal(await behind.innerText(), '1')

  await behind.click()
  await tasks.getByRole('button', { name: '停止' }).click()
  await behind.waitFor({ state: 'hidden' })
  await idle()

  step('a reply that asks yes or no gets quick answers')
  await area.fill('用是非问句回答')
  await area.press('Enter')
  const quick = stream.locator('.quick')
  await quick.waitFor({ timeout: 40000 })
  // The likely answer stands out from the other.
  assert.equal(await quick.locator('.ant-btn-primary').count(), 1)
  assert.match(
    await quick.locator('.ant-btn-primary').innerText(),
    mac ? /^好的\s*⌘↵$/ : /^好的\s*Ctrl Enter$/,
  )
  await snap('quick')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(400)
  await snap('quick-dark')
  await page.emulateMedia({ colorScheme: null })
  await quick.getByRole('button', { name: '先不用' }).click()
  await stream.locator('article.user').filter({ hasText: '先不用' }).waitFor()
  await quick.waitFor({ state: 'hidden' })
  await idle()

  step('Tab or the right arrow in an empty box takes the suggested next prompt')
  await page.waitForFunction(
    (e) => e.placeholder.endsWith('（Tab 或 → 采纳）'),
    await area.elementHandle(),
    { timeout: 15000 },
  )
  await snap('suggestion')
  const suggested = (await area.getAttribute('placeholder')).replace('（Tab 或 → 采纳）', '')
  assert.ok(suggested)
  for (const key of ['ArrowRight', 'Tab']) {
    await area.press(key)
    assert.equal(await area.inputValue(), suggested)
    // What was taken can be typed on to, at its end.
    await page.keyboard.type('!')
    assert.equal(await area.inputValue(), suggested + '!')
    await area.fill('')
  }
  await area.press('Shift+ArrowRight')
  assert.equal(await area.inputValue(), '')
  // With text in the box the arrow only moves the caret.
  await area.fill('ab')
  await area.evaluate((e) => e.setSelectionRange(0, 0))
  await area.press('ArrowRight')
  await page.keyboard.type('X')
  assert.equal(await area.inputValue(), 'aXb')
  await area.fill('')

  step('refuse a new file from its permission card')
  // Shift+Tab goes round the modes on offer; the tag shows the one in use.
  // The change goes through the desktop process, so each press waits for the tag to follow.
  const shown = () =>
    page
      .locator('.composer .tag, .tag')
      .first()
      .innerText()
      .catch(() => '自动')
  const modeTo = async (name) => {
    for (let i = 0; i < 5 && !(await shown()).includes(name); i++) {
      const before = await shown()
      await area.press('Shift+Tab')
      for (let t = 0; t < 50 && (await shown()) === before; t++) await page.waitForTimeout(100)
    }
    await page.locator('.tag').filter({ hasText: name }).waitFor()
  }
  await modeTo('手动')
  // Claude Code edits only files it has read, so the card is asked for with a new file. Refusing
  // it outright ends the turn.
  const refused = path.join(project, 'refused.txt')
  await area.fill('写入测试文件 ' + refused)
  await area.press('Enter')
  const card = stream.locator('.card').filter({ hasText: '允许 Claude 创建 refused.txt？' })
  await card.waitFor({ timeout: 40000 })
  await card.locator('.diff .added').first().waitFor()
  await keyed(card.locator('kbd'), mac ? '⌘↵' : 'Ctrl Enter')
  await card.getByTitle('更多选项').click()
  await page.getByRole('menuitem', { name: /允许并切换到自动模式/ }).waitFor()
  await page.keyboard.press('Escape')
  await snap('permission')
  await card.getByRole('button', { name: '拒绝', exact: true }).click()
  await card.waitFor({ state: 'hidden', timeout: 20000 })
  await idle()
  const tried = stream.locator('.tools').filter({ hasText: '已拒绝' }).last()
  await tried.waitFor()
  // The line opens to what was asked for, without the raw arguments, and folds again.
  const line = tried.locator('.line').first()
  await line.click()
  await tried.locator('.toolblock .where').getByText('refused.txt').waitFor()
  await tried.locator('.toolblock .diff code').first().waitFor()
  assert.doesNotMatch(await tried.locator('.toolblock').innerText(), /file_path/)
  await snap('tool-open')
  await line.click()
  await tried.locator('.toolblock').waitFor({ state: 'detached' })
  await assert.rejects(access(refused))
  await modeTo('接受编辑')

  step('send a turn that writes a file')
  const note = path.join(project, 'note.txt')
  await area.fill('写入测试文件 ' + note)
  await area.press('Enter')
  await page.locator('.stream').getByText('文件已写好').waitFor({ timeout: 40000 })
  await idle()
  assert.equal(await readFile(note, 'utf8'), 'one\ntwo\n')
  const first = requests.find((r) => JSON.stringify(r.messages).includes('写入测试文件'))
  assert.equal(first.model, 'claude-opus-4-6')
  await snap('turn')
  // The changed file opens as this turn's diff, from the copies kept when the tool ran, not from git.
  const changes = stream.locator('.changes').last()
  await changes.getByText('已更改 1 个文件').waitFor()
  await changes.locator('.row').filter({ hasText: 'note.txt' }).click()
  const pane = page.locator('.files')
  await pane.getByRole('tab', { name: 'note.txt' }).waitFor()
  // The turn made the file, so it is shown whole, as added lines, without an empty other side.
  await pane.locator('.monaco-editor .line-insert').first().waitFor()
  assert.equal(await pane.locator('.monaco-diff-editor').count(), 0)
  assert.ok(
    await page.evaluate(() =>
      Object.keys(localStorage).some(
        (k) => k.startsWith('pane2:') && localStorage[k].includes('"turn":'),
      ),
    ),
  )
  await snap('turn-diff')
  await pane.getByTitle('关闭侧栏').click()
  await pane.waitFor({ state: 'hidden' })

  step('rewind from /rewind, restoring the conversation and the file')
  await area.fill('/rewind')
  await area.press('Enter')
  await page
    .locator('.options.rewind')
    .getByText('写入测试文件 ' + note)
    .click()
  await text('回退到提问之前').waitFor()
  await page.getByText(/将恢复 1 个文件/).waitFor({ timeout: 20000 })
  await snap('rewind')
  await page.getByRole('radio', { name: '恢复对话和文件' }).check()
  await page.getByRole('button', { name: '确认恢复文件' }).click()
  await text('回退到提问之前').waitFor({ state: 'hidden', timeout: 20000 })
  await assert.rejects(access(note))
  assert.equal(await area.inputValue(), '写入测试文件 ' + note)
  await area.fill('')

  step('the file panel: tree, name filter, content search, changes')
  await actions.getByTitle('显示文件面板').click()
  const panel = page.locator('.files')
  // Its button is the sidebar's, mirrored: the same press puts the panel away again.
  await panel.waitFor()
  await actions.getByTitle('收起文件面板').click()
  await panel.waitFor({ state: 'hidden' })
  // Option + \ does the same while typing, and leaves no character behind.
  await area.focus()
  await page.keyboard.press('Alt+Backslash')
  await panel.waitFor()
  await page.keyboard.press('Alt+Backslash')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await area.inputValue(), '')
  await actions.getByTitle('显示文件面板').click()
  const nodes = panel.locator('.tree .ant-tree-node-content-wrapper')
  // Files carry the icon of their type, drawn from a font that has loaded.
  const badge = (name) =>
    nodes
      .filter({ hasText: name })
      .locator('.fileIcon')
      .evaluate((e) => {
        const { fontFamily, color } = getComputedStyle(e)
        return [e.textContent, fontFamily, color].join(' ')
      })
  await writeFile(path.join(project, 'icon.md'), '# Icon\n')
  await writeFile(path.join(project, 'icon.zzz'), 'plain\n')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await nodes.filter({ hasText: 'icon.zzz' }).waitFor()
  const badges = await Promise.all(['example.ts', 'icon.md', 'icon.zzz'].map(badge))
  assert.equal(new Set(badges).size, 3, badges.join('\n'))
  await page.waitForFunction(() =>
    [...document.fonts].some((f) => f.family === 'icons-fi' && f.status === 'loaded'),
  )
  // A Markdown file has its headings in a box over the corner of the text, which keeps its width.
  const chapter = (name, mark = '##') => `${mark} ${name}\n\n${'一段正文。\n\n'.repeat(12)}`
  await writeFile(
    path.join(project, 'icon.md'),
    '# 手册\n\n' +
      ['安装', '配置', '用法'].map((n) => chapter(n) + chapter(n + '的细节', '###')).join('') +
      '```md\n# 不是标题\n```\n\n' +
      '#### 例子\n\n用 `run` 运行，见 **下面**：\n\n```ts\n// 注释\nexport const a: string = "1"\n```\n\n' +
      '| 名称 | 值 |\n| --- | --- |\n| `a` | 1 |\n\n> 引用\n\n```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```\n\n' +
      '- 一\n  - 二\n\n## 最后\n\n完。\n',
  )
  await page.locator('.files .tree').getByText('icon.md', { exact: true }).click()
  const doc = page.locator('.files .doc')
  const outline = page.locator('.files .outline')
  await doc.locator('h1').waitFor()
  const width = await doc.locator('h1').evaluate((e) => e.clientWidth)
  assert.equal(await outline.locator('nav').count(), 0)
  await outline.getByTitle('展开大纲').click()
  assert.deepEqual(await outline.locator('nav .entry').allInnerTexts(), [
    '手册',
    ...['安装', '配置', '用法'].flatMap((n) => [n, n + '的细节']),
    '例子',
    '最后',
  ])
  assert.equal(await doc.locator('h1').evaluate((e) => e.clientWidth), width)
  const here = outline.locator('nav .here')
  assert.equal(await here.innerText(), '手册')
  await outline.getByText('配置', { exact: true }).click()
  assert.equal(await here.innerText(), '配置')
  const offset = await doc
    .locator('h2', { hasText: '配置' })
    .evaluate((e) => e.getBoundingClientRect().top - e.closest('.doc').getBoundingClientRect().top)
  assert.ok(offset >= 0 && offset < 40, 'the heading is at the top: ' + offset)
  await snap('outline')
  // It is read on white in both looks, box and code included.
  const styleOf = (target, name) => target.evaluate((e, n) => getComputedStyle(e)[n], name)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await styleOf(doc, 'backgroundColor'), 'rgb(255, 255, 255)')
  assert.equal(await styleOf(outline, 'backgroundColor'), 'rgb(255, 255, 255)')
  assert.equal(await styleOf(doc.locator('h1'), 'fontSize'), '30px')
  const keyword = doc.locator('.codeblock pre span', { hasText: /^export$/ })
  assert.equal(await styleOf(keyword, 'color'), 'rgb(148, 57, 127)')
  assert.equal(
    await doc.locator('.codeblock pre', { hasText: 'export const' }).innerText(),
    '// 注释\nexport const a: string = "1"',
  )
  await doc.locator('.diagram').waitFor()
  await outline.getByText('例子', { exact: true }).click()
  await snap('document')
  // An arrow folds what stands under a heading, which then stands for all of it.
  const indents = await outline
    .locator('nav .entry')
    .evaluateAll((list) => list.slice(0, 3).map((e) => e.getBoundingClientRect().left))
  assert.ok(indents[1] - indents[0] >= 16 && indents[2] - indents[1] >= 16, 'indented: ' + indents)
  await outline.getByRole('button', { name: '折叠 用法', exact: true }).click()
  assert.equal(await outline.getByText('用法的细节', { exact: true }).count(), 0)
  assert.equal(await outline.getByText('例子', { exact: true }).count(), 0)
  assert.equal(await here.innerText(), '用法')
  await snap('outline-folded')
  await outline.getByRole('button', { name: '展开 用法', exact: true }).click()
  assert.equal(await here.innerText(), '例子')
  // Scrolled by hand, it says where the reader is, down to the last heading.
  await page.waitForTimeout(350)
  await doc.evaluate((e) => (e.scrollTop = e.scrollHeight))
  await here.filter({ hasText: '最后' }).waitFor()
  await outline.getByTitle('收起大纲').click()
  await outline.locator('nav').waitFor({ state: 'detached' })
  await rm(path.join(project, 'icon.md'))
  await rm(path.join(project, 'icon.zzz'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await nodes.filter({ hasText: 'icon.zzz' }).waitFor({ state: 'detached' })
  // A PNG larger than text may be opens as a picture that fits the panel, and a click enlarges it.
  await writeFile(path.join(project, 'shot.png'), noise(2000, 1300))
  assert.ok((await stat(path.join(project, 'shot.png'))).size > 5 * 1024 * 1024)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await nodes.filter({ hasText: 'shot.png' }).click()
  const picture = panel.locator('.pictures img')
  await picture.waitFor()
  await page.waitForFunction(() => document.querySelector('.files .pictures img')?.naturalWidth > 100)
  const [photo, around] = [await picture.boundingBox(), await panel.locator('.pictures').boundingBox()]
  assert.ok(photo.width > 100 && photo.x + photo.width <= around.x + around.width)
  await snap('picture')
  await picture.click()
  await page.locator('.ant-image-preview img').waitFor()
  await page.waitForTimeout(400)
  await snap('picture-large')
  await page.keyboard.press('Escape')
  await page.locator('.ant-image-preview').waitFor({ state: 'hidden' })
  await rm(path.join(project, 'shot.png'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await nodes.filter({ hasText: 'shot.png' }).waitFor({ state: 'detached' })
  // Its tab stays and says so.
  await panel.getByText('找不到文件', { exact: true }).waitFor()
  await snap('file-gone')

  step('an HTML page runs in the file panel, apart from Kiln, and opens in the browser')
  await writeFile(
    path.join(project, 'site.html'),
    `<link rel="stylesheet" href="site.css"><h1>页面</h1><input>
    <a href="https://example.com/out">外面</a> <a href="site.html?two">里面</a>
    <script>
      document.querySelector('h1').textContent = '脚本已运行'
      let reach = 'none'
      try { reach = String(parent.document.title) } catch { reach = 'refused' }
      document.body.dataset.reach = reach + ' ' + typeof window.desktop
      fetch('example.ts').then(() => 'read', () => 'refused').then((v) => (document.body.dataset.fetch = v))
    </script>`,
  )
  await writeFile(path.join(project, 'site.css'), 'h1 { color: rgb(1, 2, 3) }')
  const refocus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await refocus()
  await nodes.filter({ hasText: 'site.html' }).click()
  const inside = page.frameLocator('.files iframe.page')
  await inside.getByRole('heading', { name: '脚本已运行' }).waitFor()
  const colour = () => inside.locator('h1').evaluate((e) => getComputedStyle(e).color)
  assert.equal(await colour(), 'rgb(1, 2, 3)')
  await inside.locator('body[data-fetch]').waitFor()
  assert.deepEqual(await inside.locator('body').evaluate((e) => ({ ...e.dataset })), {
    reach: 'refused undefined',
    fetch: 'refused',
  })
  await snap('page')
  // Coming back to the window leaves the page alone until a file it uses has changed.
  await inside.locator('input').fill('还在')
  await refocus()
  await page.waitForTimeout(400)
  assert.equal(await inside.locator('input').inputValue(), '还在')
  await writeFile(path.join(project, 'site.css'), 'h1 { color: rgb(4, 5, 6) }')
  await refocus()
  await page.waitForTimeout(600)
  await inside.getByRole('heading', { name: '脚本已运行' }).waitFor()
  assert.equal(await colour(), 'rgb(4, 5, 6)')
  // Links: to the web outside, to the project inside. The browser is not really started.
  await app.evaluate(({ app, shell }) => {
    globalThis.outside = []
    const { openExternal } = shell
    globalThis.restore = () => (shell.openExternal = openExternal)
    shell.openExternal = async (url) => void globalThis.outside.push(url)
    shell.openPath = async (file) => (globalThis.outside.push(file), '')
    app.getApplicationInfoForProtocol = async () => ({})
  })
  await inside.getByRole('link', { name: '外面' }).click()
  await inside.getByRole('link', { name: '里面' }).click()
  await page.waitForTimeout(400)
  await inside.getByRole('heading', { name: '脚本已运行' }).waitFor()
  await panel.getByTitle('在浏览器中打开').click()
  await nodes.filter({ hasText: 'site.html' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: '在浏览器中打开' }).click()
  await page.waitForFunction(() => !document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden)'))
  await page.waitForTimeout(200)
  const real = path.join(await realpath(project), 'site.html')
  assert.deepEqual(await app.evaluate(() => globalThis.outside), ['https://example.com/out', real, real])
  await app.evaluate(() => globalThis.restore())
  assert.equal(await panel.getByText('这个页面还没有构建').count(), 0)
  // A page that is still source would be blank without a word.
  await writeFile(path.join(project, 'raw.html'), '<script type="module" src="./main.tsx"></script>')
  await writeFile(path.join(project, 'main.tsx'), 'export {}')
  await refocus()
  await nodes.filter({ hasText: 'raw.html' }).click()
  await panel.getByText('它要用的 main.tsx 浏览器不能直接运行').waitFor()
  await snap('page-unbuilt')
  await rm(path.join(project, 'raw.html'))
  await rm(path.join(project, 'main.tsx'))
  await nodes.filter({ hasText: 'site.html' }).click()
  await panel.getByTitle('源码').click()
  await panel.locator('.monaco-editor').first().waitFor()
  await rm(path.join(project, 'site.html'))
  await rm(path.join(project, 'site.css'))
  await refocus()
  await nodes.filter({ hasText: 'site.html' }).waitFor({ state: 'detached' })
  await nodes.filter({ hasText: 'example.ts' }).click()
  await page.locator('.monaco-editor').first().waitFor()
  // The list stays when a file is picked, also beside the conversation, where the panel is narrow.
  const filter = panel.getByPlaceholder('筛选，或输入 ? 搜索')
  assert.ok(await filter.isVisible())
  await panel.getByTitle('最大化').click()
  // The edge between the file and the list drags the list wider.
  const list = panel.locator('.fileTree')
  const before = (await list.boundingBox()).width
  const edge = await panel.locator('.fileTree > .split').boundingBox()
  await page.mouse.move(edge.x + 3, edge.y + 200)
  await page.mouse.down()
  await page.mouse.move(edge.x - 97, edge.y + 200, { steps: 5 })
  await page.mouse.up()
  assert.ok((await list.boundingBox()).width > before + 80)
  await filter.fill('exts')
  await panel.locator('.tree .entry .name').filter({ hasText: 'example.ts' }).waitFor()
  await filter.fill('*.ts, !example')
  await panel.getByText('找不到匹配文件').waitFor()
  await filter.fill('./*.t?')
  await panel.locator('.tree .entry .name').filter({ hasText: 'example.ts' }).waitFor()
  await filter.fill('?const example')
  await panel.getByText('1 处匹配').waitFor()
  await snap('files')
  const within = panel.getByPlaceholder('在哪些文件里找，如 src/**/*.ts')
  await within.fill('*.md, docs/**')
  await panel.getByText('0 处匹配').waitFor()
  await within.fill('./*.ts')
  await panel.getByText('1 处匹配').waitFor()
  await panel.locator('.tree .hit').first().click()
  await page.locator('.monaco-editor').first().waitFor()
  await filter.fill('')
  await panel.locator('.ant-tree-treenode-selected').filter({ hasText: 'example.ts' }).waitFor()
  const commit = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first']
  execFileSync('git', ['add', '.'], { cwd: project })
  execFileSync('git', commit, { cwd: project })
  await writeFile(path.join(project, 'example.ts'), 'export const example = 43\n')
  await writeFile(path.join(project, 'fresh.ts'), 'export const fresh = 1\nexport const more = 2\n')
  await panel.locator('.fileTree').getByText('变更', { exact: true }).click()
  const listed = (name) => nodes.filter({ hasText: name })
  // Words and line counts instead of Git's letters.
  await listed('example.ts').getByText('+1', { exact: true }).waitFor()
  await listed('fresh.ts').getByText('新增', { exact: true }).waitFor()
  await listed('fresh.ts').getByText('+2', { exact: true }).waitFor()
  // The changes have a filter of their own, which can also leave files out.
  const narrowed = panel.getByPlaceholder('*.ts, !test')
  await narrowed.fill('fresh')
  await listed('example.ts').waitFor({ state: 'detached' })
  assert.equal(await listed('fresh.ts').locator('mark').count(), 5)
  await narrowed.fill('.ts !fresh')
  await listed('fresh.ts').waitFor({ state: 'detached' })
  await listed('example.ts').waitFor()
  await snap('changes-filter')
  await narrowed.press('Enter')
  await page.locator('.monaco-diff-editor').first().waitFor()
  // It stays while the changes are gone through, and Escape shows them all again.
  assert.equal(await narrowed.inputValue(), '.ts !fresh')
  await narrowed.fill('*.{md,ts}, !ex*')
  await listed('fresh.ts').waitFor()
  assert.equal(await listed('example.ts').count(), 0)
  await narrowed.fill('')
  // Tests and generated files can be left out, and the list says how many are.
  await writeFile(path.join(project, 'fresh.test.ts'), 'export {}\n')
  await refocus()
  await listed('fresh.test.ts').waitFor()
  await panel.getByRole('button', { name: '隐藏测试和生成的文件' }).click()
  await listed('fresh.test.ts').waitFor({ state: 'detached' })
  await panel.getByText('已隐藏 1 个测试或生成的文件').waitFor()
  await snap('changes-brief')
  await narrowed.fill('*.test.ts')
  await listed('fresh.ts').waitFor({ state: 'detached' })
  await panel.locator('.tree .hint').getByText('显示', { exact: true }).click()
  await listed('fresh.test.ts').waitFor()
  await rm(path.join(project, 'fresh.test.ts'))
  await narrowed.fill('nothing like it')
  await panel.getByText('找不到匹配文件').waitFor()
  await narrowed.press('Escape')
  await listed('fresh.ts').waitFor()
  await listed('example.ts').click()
  await page.locator('.monaco-diff-editor').first().waitFor()
  // The list stays, marks the open change, and the next one is a click away.
  await panel.locator('.ant-tree-treenode-selected').filter({ hasText: 'example.ts' }).waitFor()
  await panel.getByTitle('并排').click()
  await panel.getByTitle('行内').click()
  await snap('diff')
  await listed('fresh.ts').click()
  await panel.locator('.ant-tree-treenode-selected').filter({ hasText: 'fresh.ts' }).waitFor()
  await panel.locator('.monaco-editor .line-insert').first().waitFor()
  // Going through the list faster than the differences are worked out raises no error.
  for (let i = 0; i < 6; i++) await listed(i % 2 ? 'fresh.ts' : 'example.ts').click()
  // Nor does leaving a change at the moment its first place is brought into view.
  await page.evaluate(async () => {
    const until = (ok) =>
      new Promise((done) => {
        const look = () => (ok() ? done() : setTimeout(look, 2))
        look()
      })
    const click = (name) =>
      [...document.querySelectorAll('.files .tree .ant-tree-node-content-wrapper')]
        .find((e) => e.innerText.includes(name))
        .click()
    const place = () => document.querySelector('.files .places button')
    for (let i = 0; i < 5; i++) {
      click('example.ts')
      await until(place)
      click('fresh.ts')
      await until(() => !place())
    }
  })
  // A change committed while the list is open leaves it; the row folding away drew the whole window
  // blank once.
  await writeFile(path.join(project, 'gone.ts'), 'export const gone = 1\n')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await listed('gone.ts').waitFor()
  execFileSync('git', ['add', 'gone.ts'], { cwd: project })
  execFileSync('git', [...commit, '--', 'gone.ts'], { cwd: project })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await listed('gone.ts').waitFor({ state: 'detached' })
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.guard').count(), 0)
  await listed('example.ts').waitFor()
  // A long file shows where it differs beside the text, and goes from one place to the next.
  const long = (edit) =>
    Array.from({ length: 300 }, (_, i) => edit(i + 1) ?? 'line ' + (i + 1))
      .filter((line) => line !== '')
      .join('\n') + '\n'
  await writeFile(
    path.join(project, 'long.txt'),
    long(() => undefined),
  )
  execFileSync('git', ['add', 'long.txt'], { cwd: project })
  execFileSync('git', [...commit, '--', 'long.txt'], { cwd: project })
  await writeFile(
    path.join(project, 'long.txt'),
    long((n) => ({ 5: 'edited 5', 150: '', 290: 'line 290\nadded after 290' })[n]),
  )
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await listed('long.txt').click()
  const places = panel.locator('.places button')
  await page.waitForFunction(() => document.querySelectorAll('.files .places button').length === 3)
  assert.deepEqual(await places.evaluateAll((list) => list.map((e) => e.className.split(' ')[0])), [
    'modify',
    'delete',
    'insert',
  ])
  const steps = panel.locator('.steps')
  const drawn = (content) =>
    page.waitForFunction((want) => {
      const box = document.querySelector('.files .editing > .editor').getBoundingClientRect()
      return [...document.querySelectorAll('.files .view-line, .files .view-lines .view-line')].some(
        (e) => {
          const at = e.getBoundingClientRect()
          return (
            e.textContent.replace(/\u00a0/g, ' ') === want &&
            at.top >= box.top &&
            at.bottom <= box.bottom
          )
        },
      )
    }, content)
  await drawn('edited 5')
  await steps.getByText('1/3').waitFor()
  await places.nth(2).click()
  await drawn('added after 290')
  await steps.getByText('3/3').waitFor()
  await snap('places')
  await steps.getByTitle('上一处改动').click()
  await drawn('line 151')
  await steps.getByText('2/3').waitFor()
  await steps.getByTitle('下一处改动').click()
  await steps.getByTitle('下一处改动').click()
  await drawn('edited 5')
  await steps.getByText('1/3').waitFor()
  // The slider can be dragged where a mark lies over it.
  const slider = panel.locator('.editor.modified .scrollbar.vertical > .slider')
  const grip = await slider.boundingBox()
  const mark = await places.nth(0).boundingBox()
  const hold = [mark.x + mark.width / 2, mark.y + mark.height / 2]
  assert.ok(hold[1] > grip.y && hold[1] < grip.y + grip.height)
  await page.mouse.move(...hold)
  await page.mouse.down()
  await page.mouse.move(hold[0], hold[1] + 200, { steps: 5 })
  await page.mouse.up()
  assert.ok((await slider.boundingBox()).y > grip.y + 150)
  await page.mouse.move(hold[0] - 200, hold[1])
  await places.nth(0).click()
  await steps.getByText('1/3').waitFor()
  // Scrolled by hand, the count follows.
  await page.locator('.files .editing > .editor').hover()
  await page.waitForTimeout(600)
  for (let i = 0; i < 160; i++) await page.mouse.wheel(0, 120)
  await steps.getByText('3/3').waitFor()
  // Seen in two columns instead of one, it is still the same place.
  await places.nth(1).click()
  await steps.getByText('2/3').waitFor()
  await panel.getByTitle('并排').click()
  await drawn('line 151')
  await steps.getByText('2/3').waitFor()
  await panel.getByTitle('行内').click()
  await drawn('line 151')
  await steps.getByText('2/3').waitFor()
  // A file clicked in the list is only looked at, and the next one takes its tab; a double click keeps it.
  const passing = panel.locator('.tabName.passing')
  const settled = (want) =>
    page.waitForFunction(
      (want) =>
        JSON.stringify([...document.querySelectorAll('.files .tabName')].map((e) => e.innerText)) ===
        want,
      JSON.stringify(want),
    )
  await settled(['long.txt'])
  await listed('example.ts').click()
  await settled(['example.ts'])
  await listed('example.ts').dblclick()
  await passing.waitFor({ state: 'hidden' })
  await listed('fresh.ts').click()
  await settled(['example.ts', 'fresh.ts'])
  await listed('long.txt').click()
  await settled(['example.ts', 'long.txt'])
  // Going back to an open one does not open it twice, and the tab itself can be kept too.
  await listed('example.ts').click()
  await listed('long.txt').click()
  await passing.filter({ hasText: 'long.txt' }).dblclick()
  await passing.waitFor({ state: 'hidden' })
  await listed('fresh.ts').click()
  await settled(['example.ts', 'long.txt', 'fresh.ts'])
  await panel.locator('.monaco-editor .line-insert').first().waitFor()
  await page.waitForTimeout(500)
  await snap('tabs')
  await panel.locator('.tabName').filter({ hasText: 'long.txt' }).click({ button: 'middle' })
  await settled(['example.ts', 'fresh.ts'])
  await panel.locator('.ant-tabs-tab-active').filter({ hasText: 'fresh.ts' }).waitFor()
  await panel.locator('.tabName').filter({ hasText: 'example.ts' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: '关闭其他' }).click()
  await settled(['example.ts'])
  await panel.locator('.ant-tabs-tab-active').filter({ hasText: 'example.ts' }).waitFor()
  // A change made elsewhere shows up when the window gets the focus back, without a refresh.
  await writeFile(path.join(project, 'fresh.ts'), 'export const fresh = 1\n')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await listed('fresh.ts').getByText('+1', { exact: true }).waitFor()
  await panel.getByTitle('还原').click()
  await listed('example.ts').click()
  await panel.locator('.ant-tree-treenode-selected').filter({ hasText: 'example.ts' }).waitFor()
  await snap('diff-beside')
  await panel.getByTitle('最大化').click()

  // The preview toolbar has no copy button; copying a path goes through the clipboard without an error.
  assert.equal(await panel.getByTitle('复制文件').count(), 0)
  clip = await app.evaluate(({ clipboard }) => clipboard.readText())
  await app.evaluate(({ clipboard }) => clipboard.writeText(''))
  await nodes.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: '复制路径' }).click()
  await page.waitForFunction(() => !document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden)'))
  // The write is asynchronous and needs the window to have the focus.
  let copied = ''
  for (let i = 0; i < 30 && !copied; i++) {
    copied = await app.evaluate(({ clipboard }) => clipboard.readText())
    if (!copied) await page.waitForTimeout(100)
  }
  assert.match(copied, /\S/)
  assert.equal(await page.locator('.ant-message-error').count(), 0)
  await restoreClip()

  // ⌘W closes the file shown while the panel is what one is in, and nothing elsewhere: no menu has it
  // for the window. Playwright's own keys do not pass the main process, where ⌘W is caught.
  if (process.platform === 'darwin') {
    const menu = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu().items.map((top) => [
        top.role,
        top.submenu.items.map((item) => [item.role, item.accelerator]),
      ]),
    )
    assert.deepEqual(
      menu.map(([role]) => role),
      ['appmenu', 'editmenu', 'viewmenu', 'windowmenu'],
    )
    const items = menu.flatMap(([, items]) => items)
    assert.ok(items.some(([role]) => role === 'quit'))
    assert.ok(items.some(([role]) => role === 'paste'))
    assert.ok(!items.some(([role, key]) => role === 'close' || /\+W$/i.test(key ?? '')))
    const closeKey = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({
          type: 'keyDown',
          keyCode: 'W',
          modifiers: ['meta'],
        }),
      )
    const open = panel.locator('.ant-tabs-tab-remove')
    const before = await open.count()
    assert.ok(before)
    await panel.getByTitle('还原').click()
    await area.click()
    await closeKey()
    await page.waitForTimeout(300)
    assert.equal(await open.count(), before)
    assert.ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()))
    await panel.locator('.ant-tabs-tab-active .tabName').click()
    await page.waitForTimeout(100)
    await closeKey()
    await page.waitForFunction(
      (left) => document.querySelectorAll('.files .ant-tabs-tab-remove').length === left,
      before - 1,
    )
    await panel.getByTitle('最大化').click()
  }

  // Closing the last file keeps the list, and the button hides and shows it with no file open too.
  const openTabs = panel.locator('.ant-tabs-tab-remove')
  for (let n = await openTabs.count(); n; n--) {
    await openTabs.first().click()
    await page.waitForFunction(
      (left) => document.querySelectorAll('.files .ant-tabs-tab-remove').length === left,
      n - 1,
    )
  }
  await list.waitFor()
  await panel.getByTitle('隐藏文件树').click()
  await list.waitFor({ state: 'hidden' })
  await panel.getByText('打开的文件显示在这里').waitFor()
  await snap('files-empty')
  await panel.getByTitle('显示文件树').click()
  await list.waitFor()
  await panel.getByTitle('还原').click()
  // The same beside the conversation, where there is room for only one of the two.
  await panel.getByTitle('隐藏文件树').click()
  await list.waitFor({ state: 'hidden' })
  await panel.getByTitle('显示文件树').click()
  await list.waitFor()

  await panel.getByTitle('关闭侧栏').click()
  await panel.waitFor({ state: 'hidden' })

  step('the Bot area: add a Bot, then hand it a turn with @')
  // The sidebar has the area only for those who have a Bot.
  await page.evaluate(() => window.desktop.call('saveBot', { name: 'first', prompt: '随便看看' }))
  await page.reload()
  await nav('Bot').click()
  await page.locator('.center.bots header').getByText('Bot', { exact: true }).waitFor()
  await page.locator('.center.bots').getByRole('button', { name: '新建 Bot' }).click()
  await text('代码审查').click()
  const role = '请审查模块的异常处理，并按严重程度列出风险。'
  await page.getByRole('tab', { name: '人格定义' }).click()
  await page.getByRole('textbox', { name: '人格定义' }).fill(role)
  await page.getByRole('tab', { name: '运行配置' }).click()
  await page.getByLabel('模型 ID').fill('claude-opus-4-6')
  await page.keyboard.press('Escape')
  await snap('bot-editor')
  await text('创建 Bot').click()
  await page.locator('.botcard').filter({ hasText: '@review' }).waitFor()
  await snap('bot-list')
  await page.locator('.thread .threadTitle').first().click()
  await area.fill('@rev')
  await area.press('Tab')
  assert.equal(await area.inputValue(), '@review ')
  // The cursor is put after the name one frame later, which would undo the selection fill() types over.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
  await area.fill('@review 检查 @exa')
  await page.locator('.options.refs .lit .fileIcon').waitFor()
  assert.equal(await page.locator('.options.refs .lit .path').innerText(), 'example.ts')
  await snap('refs')
  await page.locator('.options.refs').getByText('example.ts').click()
  assert.equal(await area.inputValue(), '@review 检查 @example.ts ')
  await page
    .locator('.composer .target')
    .getByText(/本轮交给 @review/)
    .waitFor()
  await snap('bot')
  await area.press('Enter')
  await page.locator('.stream .byline').waitFor({ timeout: 40000 })
  await idle()
  const review = requests.findLast((r) => JSON.stringify(r.messages).includes('检查 @example.ts'))
  assert.ok(JSON.stringify(review.system).includes(role))
  assert.equal(review.model, 'claude-opus-4-6')
  assert.doesNotMatch(JSON.stringify(review.messages), /@review 检查/)
  await snap('bot-reply')

  step('paste a screenshot into the composer and send it')
  // A screenshot on the clipboard has no file path; it is attached and sent as an image.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  )
  const paste = () =>
    area.evaluate(
      (el, bytes) => {
        const data = new DataTransfer()
        data.items.add(new File([new Uint8Array(bytes)], '', { type: 'image/png' }))
        el.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        )
      },
      [...png],
    )
  await area.fill('看看这张图')
  await paste()
  await paste()
  await page.locator('.composer .thumb').nth(1).waitFor()
  await page.locator('.composer .thumb').first().getByTitle('移除图片').click()
  assert.equal(await page.locator('.composer .thumb').count(), 1)
  await snap('attach')
  await area.press('Enter')
  await page.locator('.stream .user .thumb img').first().waitFor({ timeout: 40000 })
  await page.locator('.composer .thumb').waitFor({ state: 'hidden' })
  await idle()
  const pictured = requests.findLast((r) => JSON.stringify(r.messages.at(-1)).includes('看看这张图'))
  const blocks = pictured.messages.at(-1).content
  assert.equal(blocks.filter((b) => b.type === 'image').length, 1)

  step('a reply in Markdown: paragraphs, a numbered list, a heading, bullets and a quote')
  await area.fill('排版示例')
  await area.press('Enter')
  await page.locator('.stream .markdown h2').waitFor({ timeout: 40000 })
  await idle()
  await page.locator('.stream .markdown h2').scrollIntoViewIfNeeded()
  await snap('markdown')
  // Web addresses open in the browser, and one written as it is ends where the sentence goes on.
  await app.evaluate(({ shell }) => {
    globalThis.opened = []
    shell.openExternal = async (url) => void globalThis.opened.push(url)
  })
  const reply = page.locator('.stream .markdown').filter({ has: page.locator('h2') })
  await reply.getByRole('link', { name: '官网', exact: true }).click()
  await reply.getByRole('link', { name: 'https://example.com/pool', exact: true }).click()
  assert.deepEqual(await app.evaluate(() => globalThis.opened), [
    'https://example.com/times?q=a',
    'https://example.com/pool',
  ])
  assert.equal(app.windows().length, 1)

  // <br> starts a new line in a table's cell; in code it stays, and so does any other HTML.
  const cell = reply.locator('.tableframe td').nth(1)
  assert.equal(await cell.innerText(), 'lane：分道\ncoach：教练\n写法是 <br>，<b>不是</b>别的')
  await cell.scrollIntoViewIfNeeded()
  await snap('table')

  step('a bar for each message, down the left of the conversation')
  const rail = page.locator('.column .rail')
  const bars = rail.locator('i')
  const sentOnes = page.locator('.stream > article.user')
  const sentCount = await sentOnes.count()
  assert.ok(sentCount > 2, 'the conversation has a few messages')
  assert.equal(await bars.count(), sentCount)
  // How far a message stands below the top of the view.
  const below = (nth) =>
    sentOnes
      .nth(nth)
      .evaluate((e) => e.getBoundingClientRect().top - e.closest('.scroll').getBoundingClientRect().top)
  const barAt = async (nth) => {
    const spot = await bars.nth(nth).boundingBox()
    return [spot.x + 2, spot.y + 1]
  }
  // Pointing shows the message and its reply; ⌘F does not find what is shown there.
  await page.mouse.move(...(await barAt(sentCount - 1)))
  const glance = rail.locator('.glance')
  await glance.getByText('排版示例', { exact: true }).waitFor()
  assert.ok((await glance.locator('span').innerText()).length > 10)
  assert.equal(await page.locator('.scroll .glance').count(), 0)
  await snap('rail')
  await page.mouse.click(...(await barAt(0)))
  await page.waitForFunction(() => document.querySelector('.rail i')?.classList.contains('seen'))
  assert.ok((await below(0)) >= 0 && (await below(0)) < 60)
  await page.getByRole('button', { name: /回到底部/ }).waitFor()
  await page.mouse.click(...(await barAt(sentCount - 1)))
  await page.waitForFunction(() =>
    document.querySelector('.rail i:last-of-type')?.classList.contains('seen'),
  )
  assert.ok(Math.abs((await below(sentCount - 1)) - 24) < 2)
  assert.equal(await bars.first().evaluate((e) => e.classList.contains('seen')), false)
  // By the keyboard too.
  await rail.getByRole('button').focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('.rail i')[1]?.classList.contains('seen'))
  assert.ok(Math.abs((await below(1)) - 24) < 2)
  await area.focus()
  await page.mouse.move(600, 5)
  await glance.waitFor({ state: 'detached' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(400)
  await page.mouse.move(...(await barAt(1)))
  await glance.waitFor()
  await page.waitForTimeout(250)
  await snap('rail-dark')
  await page.emulateMedia({ colorScheme: null })
  // Beside narrow margins the bars stay clear of the text.
  const files = page.getByTitle('显示文件面板')
  const showFiles = await files.isVisible()
  if (showFiles) await files.click()
  await page.waitForTimeout(400)
  const edges = await page.evaluate(() => ({
    bar: Math.max(
      ...[...document.querySelectorAll('.rail i')].map((e) => e.getBoundingClientRect().right),
    ),
    text: document.querySelector('.stream').getBoundingClientRect().left,
  }))
  assert.ok(edges.bar <= edges.text, JSON.stringify(edges))
  await page.mouse.move(600, 5)
  await snap('rail-narrow')
  if (showFiles) await page.getByTitle('收起文件面板').click()

  step('what a message offers under the pointer')
  const asked = page.locator('.stream article.user').last()
  const hint = page.locator('.actHint:not(.ant-tooltip-hidden)')
  await asked.scrollIntoViewIfNeeded()
  await asked.hover()
  await asked.getByRole('button', { name: '编辑' }).hover()
  await hint.getByText('编辑', { exact: true }).waitFor()
  await snap('message-actions')
  // The row keeps clear of what comes next.
  assert.ok(
    await asked.evaluate(
      (e) =>
        e.nextElementSibling.getBoundingClientRect().top >=
        e.querySelector('.actions').getBoundingClientRect().bottom,
    ),
  )
  await asked.getByRole('button', { name: '复制' }).click()
  await hint.getByText('已复制', { exact: true }).waitFor()
  // A code block's button too: it says so, and what was copied is the code alone.
  const code = page.locator('.stream .codeblock').filter({ hasText: 'const open' }).last()
  await code.getByRole('button', { name: '复制代码' }).hover()
  await hint.getByText('复制代码', { exact: true }).waitFor()
  await code.getByRole('button', { name: '复制代码' }).click()
  await hint.getByText('已复制', { exact: true }).waitFor()
  assert.equal(
    (await app.evaluate(({ clipboard }) => clipboard.readText())).trim(),
    'const open = true\nexport default open',
  )
  // The block names its language and stands out from the page.
  assert.match(await code.locator('.top').innerText(), /TypeScript/)
  // A Mermaid block is drawn, as a picture, and its source is a click away.
  const diagram = page.locator('.stream .codeblock.diagram').last()
  await diagram.waitFor()
  await diagram.scrollIntoViewIfNeeded()
  await page.waitForFunction((e) => e.naturalWidth > 100, await diagram.locator('img').elementHandle())
  await snap('diagram')
  await diagram.getByRole('button', { name: '显示源码' }).click()
  const flow = page.locator('.stream .codeblock').filter({ hasText: 'flowchart LR' }).last()
  await flow.getByRole('button', { name: '显示图' }).click()
  await diagram.waitFor()
  // A single line needs no heading: the button alone, beside it.
  const short = page.locator('.stream .codeblock').filter({ hasText: 'npm test' }).last()
  assert.equal(await short.locator('.top').count(), 0)
  assert.equal(await short.getByRole('button', { name: '复制代码' }).count(), 1)
  const ground = (l) => l.evaluate((e) => getComputedStyle(e).backgroundColor)
  assert.notEqual(await ground(code), await ground(page.locator('body')))
  // A message's buttons, pressed with the pointer, still go away with the pointer.
  await page.locator('header .title').hover()
  await page.waitForFunction(
    (e) => getComputedStyle(e).opacity === '0',
    await asked.locator('.actions').elementHandle(),
  )

  step('instructions are written once in 设置, and a project picks those it needs')
  {
    const systems = () => JSON.stringify(requests.at(-1).system)
    const send = async (words) => {
      const before = requests.length
      await area.fill(words)
      await area.press('Enter')
      await page.waitForFunction(() => !document.querySelector('.composer [title="停止"]'))
      while (requests.length === before) await page.waitForTimeout(50)
      await idle()
    }
    const folder = path.join(tmp, 'profile', 'workspace', 'instructions')
    const settingsPage = page.locator('.center.settings')
    const content = settingsPage.getByLabel('指令内容')
    const write = async (name, words) => {
      await settingsPage.getByRole('button', { name: '新建指令' }).click()
      const title = settingsPage.getByLabel('指令名称')
      await title.fill(name)
      await title.press('Enter')
      await content.fill(words)
      await settingsPage.getByTitle('返回全部指令').click()
      await settingsPage.locator('.instruction').filter({ hasText: name }).waitFor()
    }
    await page.locator('.side .foot .prefs').click()
    await settingsPage.locator('.prefsNav button').filter({ hasText: '指令' }).click()
    await settingsPage.getByLabel('让 Claude 写指令').waitFor()
    await page.waitForTimeout(300)
    await snap('instructions-ask')
    await write('测试机', '测试机的代号是青蛙。')
    await write('GitLab', '合并请求的标签写蓝鲸。')
    assert.equal(await readFile(path.join(folder, '测试机.md'), 'utf8'), '测试机的代号是青蛙。')
    // A name already taken is refused, and the old one stays.
    await settingsPage.locator('.instruction').filter({ hasText: 'GitLab' }).click()
    const title = settingsPage.getByLabel('指令名称')
    await title.fill('测试机')
    await title.press('Enter')
    await page.getByText('已有同名的指令').waitFor()
    await page.waitForFunction(
      () => document.querySelector('[aria-label="指令名称"]').value === 'GitLab',
    )
    // What is changed elsewhere meanwhile is not written over without asking.
    await writeFile(path.join(folder, 'GitLab.md'), '合并请求的标签写海豚。')
    await content.fill('合并请求的标签写鲨鱼。')
    await settingsPage.getByText('这份指令已在别处改过').waitFor()
    await snap('instruction-editor')
    await settingsPage.getByRole('button', { name: '用别处的' }).click()
    await page.waitForFunction(() =>
      document.querySelector('[aria-label="指令内容"]').value.includes('海豚'),
    )
    await settingsPage.getByTitle('返回全部指令').click()
    await snap('instructions')
    await page.locator('.threads .thread').first().click()
    // Not picked, they are not given to Claude.
    await send('没有指令')
    assert.ok(!systems().includes('青蛙') && !systems().includes('海豚'))
    if (!(await page.locator('.files').count())) await page.getByTitle('显示文件面板').click()
    if (!(await page.locator('.files .fileTree').count())) await page.getByTitle('显示文件树').click()
    const picks = page.locator('.instructionPicks')
    await page.locator('.files .fileTree .ant-segmented').getByText('指令', { exact: true }).click()
    await picks.getByRole('checkbox', { name: '测试机' }).check()
    // The switch and the box are still moving; the pictures are of where they stop.
    await page.waitForTimeout(400)
    await snap('instructions-picked')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.waitForTimeout(400)
    await snap('instructions-picked-light')
    await page.emulateMedia({ colorScheme: null })
    await send('有一份指令')
    assert.ok(systems().includes('青蛙') && !systems().includes('海豚'))
    // From here to the one to edit; for every project it need not be picked.
    await picks.locator('.pick').filter({ hasText: 'GitLab' }).hover()
    await picks.getByTitle('编辑“GitLab”').click()
    await settingsPage.getByRole('switch', { name: '所有项目都用' }).click()
    await settingsPage.locator('.instructionUse [aria-checked=true]').waitFor()
    await content.fill('合并请求的标签写海豹。')
    await page.locator('.threads .thread').first().click()
    await page.locator('.files .fileTree .ant-segmented').getByText('指令', { exact: true }).click()
    await picks.getByText('所有项目都用').waitFor()
    await send('两份指令')
    assert.ok(systems().includes('青蛙') && systems().includes('海豹'))
    // Neither is wanted by the checks after this.
    await picks.getByRole('checkbox', { name: '测试机' }).uncheck()
    await page.evaluate(() => window.desktop.call('instructionUse', 'GitLab', null, false))
    await page.locator('.files .fileTree .ant-segmented').getByText('文件', { exact: true }).click()
  }

  step('Claude shows files and works in the terminal in Kiln itself, without asking')
  const useTool = async (name, input) => {
    const used = page.locator('.stream .markdown').filter({ hasText: '工具用过了' })
    const before = await used.count()
    await area.fill(`用工具 ${name} ${JSON.stringify(input)}`)
    await area.press('Enter')
    await used.nth(before).waitFor()
    await idle()
  }
  const outside = path.join(tmp, '外面.md')
  await writeFile(outside, '# 项目外的说明\n')
  await writeFile(path.join(project, 'shown.md'), '# 给你看的\n\n正文\n')
  await useTool('open_file', { path: 'shown.md' })
  await page.locator('.files .markdown h1').filter({ hasText: '给你看的' }).waitFor()
  await useTool('open_file', { path: outside })
  await page.locator('.files .markdown h1').filter({ hasText: '项目外的说明' }).waitFor()
  await snap('tool-file')
  // Only that file: its neighbours outside the project stay out of reach.
  const chatNow = await page.evaluate(
    async () => (await window.desktop.call('init')).chats.sort((a, b) => b.updated - a.updated)[0].id,
  )
  const refusedRead = await page.evaluate(
    ([id, file]) =>
      window.desktop.call('read', id, file, false).then(
        () => '',
        (e) => e.message,
      ),
    [chatNow, path.join(tmp, 'other.md')],
  )
  assert.match(refusedRead, /项目内/)
  // An instruction it writes is on screen in full. The list of them in the panel follows what it does.
  const chosen = page.locator('.instructionPicks')
  await useTool('instruction', { action: 'create', name: '发布', text: '# 发布\n\n先跑测试' })
  await page.locator('.files .markdown').filter({ hasText: '先跑测试' }).waitFor()
  await page.locator('.files .fileTree .ant-segmented').getByText('指令', { exact: true }).click()
  await chosen.getByRole('checkbox', { name: '发布', checked: true }).waitFor()
  await snap('tool-instruction')
  const ruleFile = path.join(tmp, 'profile', 'workspace', 'instructions', '发布.md')
  // Not over a text it has not read; the test's turns each start without having read any.
  await useTool('instruction', { action: 'update', name: '发布', text: '# 发布\n\n再打标签' })
  assert.match(await readFile(ruleFile, 'utf8'), /先跑测试/)
  await useTool('instruction', { action: 'update', name: '发布', use: 'none' })
  await chosen.getByRole('checkbox', { name: '发布', checked: false }).waitFor()
  await page.evaluate(() => window.desktop.call('instructionRemove', '发布'))
  await page.locator('.files .fileTree .ant-segmented').getByText('文件', { exact: true }).click()
  await useTool('open_file', { view: 'changes' })
  await page.locator('.files .fileTree').getByText('shown.md').first().waitFor()
  // One it cannot show is said to Claude, not to the user.
  await writeFile(path.join(project, 'thing.bin'), Buffer.from([0, 1, 2, 0]))
  await useTool('open_file', { path: 'thing.bin' })
  assert.equal(await page.locator('.files .ant-tabs-tab').filter({ hasText: 'thing.bin' }).count(), 0)
  const lastResult = () =>
    JSON.stringify(
      requests.flatMap((r) => r.messages.at(-1).content).findLast((b) => b.type === 'tool_result'),
    )
  assert.match(lastResult(), /二进制/)
  await rm(path.join(project, 'thing.bin'))
  await rm(path.join(project, 'shown.md'))
  if (process.platform !== 'win32') {
    await useTool('terminal_run', { command: 'echo kiln-$((40+2))' })
    assert.match(lastResult(), /kiln-42/)
    const shellpane = page.locator('.shellpane')
    await shellpane.locator('.xterm-rows').filter({ hasText: 'kiln-42' }).waitFor()
    // The message box keeps the focus, and nobody was asked.
    assert.equal(await area.evaluate((e) => e === document.activeElement), true)
    assert.equal(await stream.getByText('允许 Claude').count(), 0)
    await snap('tool-terminal')
    await useTool('terminal_run', { command: 'exit' })
    await shellpane.waitFor({ state: 'hidden' })
  }
  await page.getByTitle('收起文件面板').click()

  step('comment on parts of a reply, and send the comments together')
  {
    const offer = page.locator('.notes .offer')
    const writing = page.locator('.notes .noteedit textarea')
    const numbers = page.locator('.notes .mark')
    const comments = page.locator('.composer .notelist')
    const comment = async (target, text) => {
      await target.scrollIntoViewIfNeeded()
      await target.click({ clickCount: 3 })
      await offer.click()
      await writing.fill(text)
    }
    const items = reply.locator('li')
    // Nothing is offered for what is not Claude's.
    await page.locator('.stream article.user').first().click({ clickCount: 3 })
    await page.waitForTimeout(100)
    assert.equal(await offer.count(), 0)
    await items.first().scrollIntoViewIfNeeded()
    await items.first().locator('strong').click({ clickCount: 3 })
    await offer.waitFor()
    await snap('comment-offer')
    await page.keyboard.press('Shift')
    await comment(items.first().locator('strong'), '为什么是淡季？')
    await snap('comment-write')
    await writing.press('Enter')
    await writing.waitFor({ state: 'detached' })
    assert.deepEqual(await numbers.allInnerTexts(), ['1'])
    // Code counts too, though its colours split it up. A press elsewhere keeps what was written.
    const line = reply.locator('.codeblock pre', { hasText: 'export default' })
    await comment(line, '改成 false')
    await area.click()
    await comments.getByText('2 条评论').waitFor()
    assert.deepEqual(await numbers.allInnerTexts(), ['1', '2'])
    // Esc writes nothing.
    await comment(items.nth(1), '不要这一条')
    await writing.press('Escape')
    await writing.waitFor({ state: 'detached' })
    assert.equal(await numbers.count(), 2)
    // One is changed from its number, and another taken out of the list.
    await numbers.first().click()
    assert.equal(await writing.inputValue(), '为什么是淡季？')
    await writing.fill('淡季从几月算起？')
    await writing.press('Enter')
    await comment(items.nth(1), '多余的')
    await writing.press('Enter')
    await comments.getByText('3 条评论').click()
    await snap('comments')
    // What takes one back to the end stays clear of the list.
    const jump = await page.locator('.bottomjump').boundingBox()
    const top = (await comments.boundingBox()).y
    assert.ok(jump.y + jump.height <= top && jump.y > top - 60, JSON.stringify([jump, top]))
    await comments.locator('.queued').nth(2).getByTitle('删除').click()
    await comments.getByText('2 条评论').waitFor()
    // They are kept with the conversation until they are sent.
    await page.reload()
    await numbers.nth(1).waitFor()
    assert.deepEqual(await numbers.allInnerTexts(), ['1', '2'])
    // From the list to the words, wherever the conversation stands.
    await page.locator('.column .scroll').evaluate((e) => (e.scrollTop = 0))
    await comments.getByText('2 条评论').click()
    await comments.getByText('淡季从几月算起？').click()
    await writing.waitFor()
    const seen = await writing.boundingBox()
    assert.ok(seen.y > 0 && seen.y < 700, 'the words are on screen: ' + JSON.stringify(seen))
    await writing.press('Escape')
    await area.fill('整体再短一些')
    await area.press('Enter')
    const letter = page.locator('.stream article.user').last()
    await letter.getByText('整体再短一些').waitFor()
    assert.equal(await comments.count(), 0)
    assert.equal(await numbers.count(), 0)
    await idle()
    const mail = requests
      .flatMap((r) => r.messages ?? [])
      .filter((m) => m.role === 'user')
      .flatMap((m) => (typeof m.content === 'string' ? m.content : m.content.map((b) => b.text ?? '')))
      .findLast((s) => s.includes('整体再短一些'))
    assert.match(
      mail,
      /整体再短一些\n\n评论 1：\n> 冬天是淡季[^\n]*(\n> [^\n]+)*\n\n淡季从几月算起？\n\n评论 2：\n> export default open\n\n改成 false/,
    )
    await snap('comments-sent')
    // Comments alone are a message.
    await comment(items.first().locator('strong'), '再说一遍')
    await writing.press('Enter')
    await area.press('Enter')
    await letter.getByText('再说一遍').waitFor()
    assert.equal(await comments.count(), 0)
    await idle()
    // The conversation does not move on under a comment being written, when a reply comes in below.
    await area.fill('慢速回答，等我写评论')
    await area.press('Enter')
    await letter.getByText('慢速回答，等我写评论').waitFor()
    const replies = page.locator('.stream > article.assistant')
    const before = await replies.count()
    await comment(replies.last().locator('p').first(), '写到一半')
    const place = () => page.locator('.column .scroll').evaluate((e) => e.scrollTop)
    const stood = await place()
    await replies.nth(before).waitFor()
    await idle()
    assert.equal(await place(), stood)
    assert.equal(await writing.inputValue(), '写到一半')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.waitForTimeout(500)
    await snap('comment-light')
    await page.emulateMedia({ colorScheme: null })
    await writing.press('Escape')
  }

  step('the sidebar menu, search and delete dialog')
  const row = page.locator('.thread').first()
  await row.click({ button: 'right' })
  await page.locator('.rowMenu').getByText('重命名').waitFor()
  await snap('row-menu')
  await page.keyboard.press('r')
  await page.getByLabel('会话名称').fill('笔记检查')
  await page.getByLabel('会话名称').press('Enter')
  await page.locator('header .title').getByText('笔记检查').waitFor()
  // A double click renames in place too, and the box keeps the focus. Escape leaves the name alone.
  const nameBox = page.getByLabel('会话名称')
  const renamed = async (name, key) => {
    await row.locator('.threadTitle').dblclick()
    await nameBox.waitFor()
    await page.waitForTimeout(300)
    assert.ok(await nameBox.evaluate((e) => e === document.activeElement))
    await page.keyboard.type(name)
    await page.keyboard.press(key)
    await nameBox.waitFor({ state: 'hidden' })
  }
  await renamed('双击改名', 'Enter')
  await page.locator('header .title').getByText('双击改名').waitFor()
  await renamed('不保存', 'Escape')
  await page.waitForTimeout(300)
  assert.equal(await row.locator('.threadTitle').innerText(), '双击改名')
  // Clicking elsewhere saves; an emptied box leaves the name alone.
  await row.locator('.threadTitle').dblclick()
  await nameBox.fill('点别处保存')
  await area.click()
  await page.locator('header .title').getByText('点别处保存').waitFor()
  await nameBox.waitFor({ state: 'hidden' })
  await row.locator('.threadTitle').dblclick()
  await nameBox.fill(' ')
  await area.click()
  await nameBox.waitFor({ state: 'hidden' })
  await page.waitForTimeout(300)
  assert.equal(await row.locator('.threadTitle').innerText(), '点别处保存')
  await renamed('笔记检查', 'Enter')
  await page.locator('header .title').getByText('笔记检查').waitFor()
  // On the row's menu button it only opens the menu.
  await row.hover()
  await row.locator('.threadMore').dblclick()
  assert.equal(await nameBox.count(), 0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('搜索会话').fill('写入测试文件')
  await page.locator('.hit').first().waitFor()
  await snap('search')
  await page.keyboard.press('Escape')
  // The sidebar is cut down: no menu, back, forward or archive, and Settings sits at the foot.
  assert.deepEqual(await page.locator('.side .bar button').evaluateAll((b) => b.map((x) => x.title)), [
    '收起侧栏',
  ])
  await row.click({ button: 'right' })
  assert.equal(await page.locator('.rowMenu [role=menuitem]').filter({ hasText: '归档' }).count(), 0)
  await page.keyboard.press('Escape')
  await row.click({ button: 'right' })
  await page.keyboard.press('Backspace')
  await text('删除会话？').waitFor()
  await snap('delete')
  await page.keyboard.press('Escape')
  await text('删除会话？').waitFor({ state: 'hidden' })

  step('drag a conversation onto another project: Claude keeps the context and works there')
  const group = (name) => page.locator('.side .threads .ant-menu-submenu').filter({ hasText: name })
  const moved = path.join(tmp, 'notes-moved')
  await mkdir(moved)
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, moved)
  await nav('新建项目').click()
  await picked.filter({ hasText: 'notes-moved' }).waitFor()
  const dragging = page.locator('.threadRow').filter({ hasText: '笔记检查' })
  const target = group('notes-moved').locator('.groupRow')
  await dragging.hover()
  await page.mouse.down()
  const spot = await target.boundingBox()
  await page.mouse.move(spot.x + 40, spot.y + 4, { steps: 4 })
  await page.mouse.move(spot.x + 44, spot.y + 8, { steps: 4 })
  await page.locator('.side .dropping').filter({ hasText: 'notes-moved' }).waitFor()
  await snap('dragging')
  await page.mouse.up()
  await group('notes-moved').locator('.thread').filter({ hasText: '笔记检查' }).click()
  await picked.filter({ hasText: 'notes-moved' }).waitFor()
  assert.equal(await page.locator('.side .dropping').count(), 0)
  assert.equal(
    await group('notes-desktop').locator('.thread').filter({ hasText: '笔记检查' }).count(),
    0,
  )
  await stream.locator('.notice').filter({ hasText: 'Claude 记得上面的对话' }).waitFor()
  await snap('moved')
  await area.fill('搬家后的问题')
  await area.press('Enter')
  await stream.locator('article.user').filter({ hasText: '搬家后的问题' }).waitFor()
  await idle()
  const after = requests.findLast((r) => JSON.stringify(r.messages.at(-1)).includes('搬家后的问题'))
  assert.match(JSON.stringify(after.messages), /排版示例/)
  assert.ok(JSON.stringify(after).includes(moved), 'Claude is told the new folder')

  step('a conversation outside any project gets a folder with its first message')
  const scratches = path.join(documents, 'Kiln')
  // They are listed under 最近, below the projects.
  const recents = page
    .locator('.side .ant-menu-item-group')
    .filter({ has: page.locator('[data-section=recents]') })
  const loose = recents.locator('.thread')
  // Below the box, a conversation with messages has the folder menu.
  await picked.click()
  assert.deepEqual(await names('.folderMenu [role=menuitem]'), [
    '更改项目',
    process.platform === 'darwin' ? '在访达中显示' : '在资源管理器中显示',
    '复制路径',
    '在终端中打开',
    '添加文件夹…',
  ])
  await page.keyboard.press('Escape')
  assert.deepEqual(await names('.side .sectionRow'), ['项目', '最近'])
  await recents.locator('.sectionRow').hover()
  await recents.getByTitle('新建无项目会话').click()
  await picked.filter({ hasText: '选择项目' }).waitFor()
  await snap('loose')
  await assert.rejects(access(scratches))
  assert.equal(await loose.count(), 1)
  await pick('notes-moved')
  assert.equal(await group('notes-moved').locator('.thread').count(), 2)
  assert.equal(await loose.count(), 0)
  // A project's + starts in that project; 新建 never does.
  await group('notes-desktop').locator('.groupRow').hover()
  await group('notes-desktop').getByTitle('在 notes-desktop 中新建').click()
  await picked.filter({ hasText: 'notes-desktop' }).waitFor()
  await nav('新建会话').click()
  await picked.filter({ hasText: '选择项目' }).waitFor()
  await area.fill('随便聊聊')
  await area.press('Enter')
  await stream.locator('article.user').filter({ hasText: '随便聊聊' }).waitFor()
  await idle()
  const [day] = await readdir(scratches)
  assert.match(day, /^\d{4}-\d\d-\d\d$/)
  assert.deepEqual(await readdir(path.join(scratches, day)), ['随便聊聊'])

  step('move it into a project from its row menu')
  await loose.first().click({ button: 'right' })
  // It stays while the mouse passes over it and beyond.
  await page.locator('.rowMenu').getByText('重命名', { exact: true }).hover()
  await page.mouse.move(700, 400)
  await page.waitForTimeout(400)
  await page.locator('.rowMenu').getByText('移动到项目', { exact: true }).hover({ timeout: 2000 })
  await page
    .locator('.placeMenu')
    .getByRole('menuitem', { name: 'notes-desktop', exact: true })
    .waitFor()
  await snap('move-menu')
  await page.locator('.placeMenu').getByRole('menuitem', { name: 'notes-desktop', exact: true }).click()
  await picked.filter({ hasText: 'notes-desktop' }).waitFor()
  assert.equal(await loose.count(), 0)
  // Nothing was put in its folder, so the folder goes too.
  assert.deepEqual(await readdir(scratches), [])

  step('drag it back out of the project')
  await page.locator('.threadRow').filter({ hasText: '随便聊聊' }).hover()
  await page.mouse.down()
  const from = await page.locator('.threadRow').filter({ hasText: '随便聊聊' }).boundingBox()
  await page.mouse.move(from.x + 50, from.y + 12, { steps: 4 })
  const out = page.locator('.side .moveOut')
  await out.waitFor()
  const exit = await out.boundingBox()
  await page.mouse.move(exit.x + 60, exit.y + 10, { steps: 6 })
  // The first move onto an element only enters it; the next one is over it.
  await page.mouse.move(exit.x + 64, exit.y + 14, { steps: 2 })
  await page.locator('.side .moveOut.dropping').waitFor()
  await snap('move-out')
  await page.mouse.up()
  await loose.filter({ hasText: '随便聊聊' }).waitFor()
  await out.waitFor({ state: 'hidden' })
  await picked.filter({ hasText: '无项目' }).waitFor()
  await snap('loose-listed')
  assert.equal((await readdir(scratches)).length, 1)

  step('double-click a conversation that is not open: it opens, and the name box keeps the focus')
  await group('notes-moved').locator('.threadTitle').filter({ hasText: '笔记检查' }).dblclick()
  await page.locator('header .title').getByText('笔记检查').waitFor()
  await page.waitForTimeout(300)
  assert.ok(await nameBox.evaluate((e) => e === document.activeElement))
  await snap('rename')
  await page.keyboard.press('Escape')
  await nameBox.waitFor({ state: 'hidden' })
  await loose.filter({ hasText: '随便聊聊' }).click()

  step('projects fold, and past five the rest wait behind 显示更多')
  const projects = page.locator('.side .threads .ant-menu-submenu')
  for (const n of [1, 2, 3, 4]) {
    const dir = path.join(tmp, 'extra-' + n)
    await mkdir(dir)
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, dir)
    await nav('新建项目').click()
    await picked.filter({ hasText: 'extra-' + n }).waitFor()
  }
  assert.equal(await projects.count(), 5)
  assert.equal(await group('notes-desktop').count(), 0)
  await page.locator('.side .moreRow').click()
  await group('notes-desktop').waitFor()
  await page.locator('.side .moreRow').filter({ hasText: '显示更少' }).click()
  await group('notes-desktop').waitFor({ state: 'detached' })
  for (const n of [1, 2, 3])
    await group('extra-' + n)
      .locator('.groupRow')
      .click()
  await group('extra-1').locator('.thread').waitFor({ state: 'hidden' })
  await page.locator('header.head').hover()
  await page.waitForTimeout(400)
  await snap('sections')
  // Every project looks alike, folded or open, and none is scrolled sideways.
  const looks = await projects
    .locator('.ant-menu-submenu-title')
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('svg').getBoundingClientRect().x,
        row.querySelector('.threadTitle').getBoundingClientRect().x,
        getComputedStyle(row).color,
        row.scrollWidth - row.clientWidth,
      ]),
    )
  for (const look of looks) assert.deepEqual(look, looks[0])
  assert.equal(looks[0][3], 0)

  step('projects are put in order by dragging, or moved to the top from their menu')
  const order = () => projects.locator('.groupRow .threadTitle').allInnerTexts()
  assert.deepEqual((await order()).slice(0, 4), ['extra-4', 'extra-3', 'extra-2', 'extra-1'])
  const lifted = await group('extra-1').locator('.groupRow').boundingBox()
  await page.mouse.move(lifted.x + 40, lifted.y + 8)
  await page.mouse.down()
  const landing = await group('extra-3').locator('.groupRow').boundingBox()
  await page.mouse.move(landing.x + 40, landing.y + 12, { steps: 4 })
  await page.mouse.move(landing.x + 44, landing.y + 2, { steps: 4 })
  await page.locator('.side .gapAbove').filter({ hasText: 'extra-3' }).waitFor()
  await snap('sorting')
  await page.mouse.up()
  await page.locator('.side .gapAbove').waitFor({ state: 'detached' })
  assert.deepEqual((await order()).slice(0, 4), ['extra-4', 'extra-1', 'extra-3', 'extra-2'])
  await group('extra-2').locator('.groupRow').click({ button: 'right' })
  await snap('project-order')
  await page.locator('.rowMenu [role=menuitem]').filter({ hasText: '移到最上面' }).click()
  assert.deepEqual((await order()).slice(0, 4), ['extra-2', 'extra-4', 'extra-1', 'extra-3'])
  const stored = await page.evaluate(() => window.desktop.call('init'))
  assert.deepEqual(
    stored.projects.slice(0, 4).map((dir) => path.basename(dir)),
    ['extra-2', 'extra-4', 'extra-1', 'extra-3'],
  )

  step('light or dark is chosen in 设置: everything changes at once, the bare window too')
  await page.locator('.side .foot .prefs').click()
  // Playwright's own default, light, would win over the app's.
  await page.emulateMedia({ colorScheme: null })
  const look = page.locator('.settings .look')
  // Light first, so that dark is a change whatever this machine is set to.
  await look.getByText('亮色', { exact: true }).click()
  await page.locator('html[data-theme=light]').waitFor()
  for (const [name, mode, colour] of [
    ['暗色', 'dark', '#191919'],
    ['亮色', 'light', '#FAF9F5'],
    ['暗色', 'dark', '#191919'],
  ]) {
    // What still fades once the colours are in; the knob of the control slides on.
    const fading = page.evaluate(
      (mode) =>
        new Promise((done) => {
          const root = document.documentElement
          new MutationObserver((_, watch) => {
            if (root.dataset.theme !== mode) return
            watch.disconnect()
            requestAnimationFrame(() =>
              done(
                document
                  .getAnimations()
                  .filter((a) => /color|background|shadow/.test(a.transitionProperty))
                  .map((a) => a.transitionProperty + ' ' + a.effect.target.className),
              ),
            )
          }).observe(root, { attributeFilter: ['data-theme'] })
        }),
      mode,
    )
    await look.getByText(name, { exact: true }).click()
    assert.deepEqual(await fading, [])
    assert.equal(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor()),
      colour,
    )
    await look.locator('.ant-segmented-thumb').waitFor({ state: 'detached' })
    assert.equal(await look.locator('.ant-segmented-item-selected').innerText(), name)
  }
  await snap('dark')

  step('switch the language to English from 设置: the window reloads in English, still in 设置')
  await page.locator('.settings .language').getByText('English', { exact: true }).click()
  await page
    .locator('.nav [role=menuitem]')
    .filter({ hasText: english('搜索') })
    .waitFor()
  assert.deepEqual(
    (await names('.nav [role=menuitem]')).map((s) => s.replace(/\s*(Ctrl|⌘) ?\w$/, '')),
    [english('新建会话'), english('新建项目'), english('搜索'), english('定时任务'), 'Bot'],
  )
  await page.locator('.settings .language').waitFor()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await snap('english')
  await page.reload()
  await page.locator('.nav [role=menuitem]').first().waitFor()
  assert.equal(await page.locator('.settings').count(), 0)
  assert.deepEqual(errors, [])
  console.log('frame checks passed')
} catch (e) {
  // What the window showed when a check failed.
  await page?.screenshot({ path: 'test-results/frame-failure.png' }).catch(() => {})
  throw e
} finally {
  await restoreClip().catch(() => {})
  // After a failure something may still run, and closing would ask about it.
  await app?.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1)).catch(() => {})
  await app?.close()
  server.close()
  await rm(tmp, { recursive: true, force: true }).catch(() => {})
}

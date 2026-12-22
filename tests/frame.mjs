// The main frame (sidebar, header, composer) against the real desktop process and SDK. A local
// gateway stands in for the Messages API, so nothing leaves the machine and nothing is billed.
import { _electron as electron } from 'playwright-core'
import { mkdir, writeFile, mkdtemp, readFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import assert from 'node:assert/strict'
import { gateway } from './gateway.mjs'
import { t as english, setLanguage } from '../src/shared/i18n.mjs'

// The checks below name things in Chinese, so the window is switched to Chinese after the first step
// checks that a new install starts in English. english('中文') gives the English a text should show.
setLanguage('en')

const tmp = await mkdtemp(path.join(tmpdir(), 'ember-frame-'))
const project = path.join(tmp, 'notes-desktop')
// No expected answers: the first tool result switches the gateway to plain text replies.
const { server, url, requests } = await gateway(undefined, [])
const errors = []
let app, page
const step = (name) => console.log('·', name)
try {
  await mkdir(project)
  await mkdir('test-results', { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: project })
  await writeFile(path.join(project, 'example.ts'), 'export const example = 42\n')
  // A project skill, to keep loaded for the conversation from its settings panel.
  await mkdir(path.join(project, '.claude', 'skills', 'terse'), { recursive: true })
  await writeFile(
    path.join(project, '.claude', 'skills', 'terse', 'SKILL.md'),
    '---\nname: terse\ndescription: 回答尽量简短\n---\n每次回答不超过三句话（技能标记 TERSE-SKILL）。\n',
  )
  app = await electron.launch({
    args: ['--user-data-dir=' + path.join(tmp, 'profile'), '.'],
    // New conversations go to the mock gateway, never to the real Claude service.
    env: { ...process.env, KILN_TEST_GATEWAY: url },
    timeout: 22000,
  })
  app.process().stderr.on('data', (s) => console.log(String(s).slice(0, 300)))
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
    ['新建会话', '新建项目', '搜索', 'Bot', '更多'],
  )
  const actions = page.locator('header.head')
  const box = async (s) => (await actions.getByTitle(s).boundingBox()) ?? assert.fail(s)
  // The title bar keeps two icons: 文件, then 设置 for this conversation.
  const [files, settingsBox] = [await box('文件'), await box('设置')]
  assert.ok(files.x + files.width <= settingsBox.x)
  assert.equal(await actions.getByText('添加指令').count(), 0)

  // The folder is a fresh repository, so the composer shows its (unborn) branch beside the folder.
  assert.match(await page.locator('.composer .gitbranch .name').innerText(), /^(main|master|\S+)$/)

  step('the 更多 sheet and the + menu follow the preview; missing features say so')
  await nav('更多').click()
  const more = page.getByRole('dialog', { name: '更多' })
  assert.deepEqual(await more.locator('.ant-modal-body button').allInnerTexts(), [
    '技能',
    '项目',
    '您的资料库',
    '插件',
  ])
  await snap('more')
  await more.getByText('插件', { exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByText('Kiln 暂不支持插件。').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.entry [title="添加"]').click()
  assert.deepEqual(await names('.ant-dropdown.options.plus [role=menuitem]'), [
    '添加文件或照片',
    '添加文件夹',
    '导入 GitHub 议题',
    '斜杠命令',
    '插件',
    '权限模式',
  ])
  await page.keyboard.press('Escape')
  // The folder under the box has Claude desktop's menu; there is no 本地 button beside it.
  await page.locator('.composer .projectpick').click()
  assert.deepEqual(await names('.folderMenu [role=menuitem]'), [
    process.platform === 'darwin' ? '在访达中显示' : '在资源管理器中显示',
    '复制路径',
    '更改文件夹…',
    '添加文件夹…',
    '在终端中打开',
  ])
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.composer .underbar').getByText('本地').count(), 0)

  step('设置 is a page with its sections, and offers neither an API nor colour themes')
  await page.locator('.side .bar .prefs').click()
  const prefsPage = page.locator('.center.settings')
  assert.deepEqual(await prefsPage.locator('.prefsNav button').allInnerTexts(), [
    '通用',
    '权限',
    'Claude Code',
  ])
  assert.equal(await prefsPage.getByText('自定义 API').count(), 0)
  await snap('settings')
  await prefsPage.locator('.prefsNav button').filter({ hasText: 'Claude Code' }).click()
  await prefsPage.locator('.prefRow .path').waitFor()
  // The conversation from opening the project is still blank, so 新建 goes back to it however often
  // it is pressed, in automatic mode (which shows no tag).
  await nav('新建会话').click()
  await nav('新建会话').click()
  // Nothing under the box names the access method any more; the gateway's model shows it.
  await page
    .locator('.modelpick')
    .filter({ hasText: /sonnet.?4.6/i })
    .waitFor()
  assert.equal(await page.locator('.thread').count(), 1)
  assert.equal(await page.locator('.composer .tag').count(), 0)
  await snap('custom')

  step('switch the model from the composer')
  await page.locator('.modelpick').click()
  await page
    .locator('.options.model [role=menuitem]')
    .filter({ hasText: 'Sonnet 4.6' })
    .filter({ hasText: '默认' })
    .waitFor()
  await page.locator('.options.model [aria-disabled=true]').getByText('启用快速模式').waitFor()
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

  step('add instructions for the conversation')
  // 设置 opens a panel with the conversation's instructions and the skills kept loaded for it.
  await actions.getByTitle('会话设置').click()
  const sessionPanel = page.locator('.sessionPanel')
  await sessionPanel.getByLabel('会话指令').fill('回答时先给结论')
  await sessionPanel.getByRole('button', { name: '保存' }).click()
  await sessionPanel.getByRole('button', { name: '保存' }).and(page.locator('[disabled]')).waitFor()
  // Only skills in use are listed; another is found by its description and added from the results.
  await sessionPanel.getByPlaceholder('搜索并添加技能').fill('简短')
  const option = sessionPanel.locator('.skill.option').filter({ hasText: 'terse' })
  await option.getByText('回答尽量简短').waitFor({ timeout: 30000 })
  await option.click()
  await sessionPanel.locator('.skill.on').filter({ hasText: 'terse' }).waitFor()
  assert.equal(await sessionPanel.locator('.skill.option').count(), 0)
  await snap('session-settings')
  await actions.getByTitle('会话设置').click()
  await sessionPanel.waitFor({ state: 'hidden' })

  step('commands come from the SDK')
  await area.fill('/rew')
  await page.locator('.options.slash').getByText('/rewind', { exact: true }).waitFor({ timeout: 30000 })
  await snap('commands')
  await area.fill('')

  step('answer a question card')
  // The first turn that neither writes nor edits gets a question from the gateway.
  const stream = page.locator('.stream')
  await area.fill('请先问我一个问题')
  await area.press('Enter')
  const choice = stream.locator('.question').getByRole('button', { name: /甲/ })
  await choice.waitFor({ timeout: 40000 })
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
  await page.locator('.composer .entry .stop').click()
  await idle()
  await stream.locator('.live').waitFor({ state: 'hidden' })
  assert.equal(await stream.locator('.notice').count(), 0)
  const halted = stream.locator('article.user').last()
  await halted.hover()
  assert.equal(await halted.getByRole('button', { name: '编辑' }).isEnabled(), true)
  assert.equal(await halted.getByRole('button', { name: '从此处分叉' }).isEnabled(), true)

  step('a reply that asks yes or no gets quick answers')
  await area.fill('用是非问句回答')
  await area.press('Enter')
  const quick = stream.locator('.quick')
  await quick.waitFor({ timeout: 40000 })
  await snap('quick')
  await quick.getByRole('button', { name: '先不用' }).click()
  await stream.locator('article.user').filter({ hasText: '先不用' }).waitFor()
  await quick.waitFor({ state: 'hidden' })
  await idle()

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
  await card.getByTitle('更多选项').click()
  await page.getByRole('menuitem', { name: /允许并切换到自动模式/ }).waitFor()
  await page.keyboard.press('Escape')
  await snap('permission')
  await card.getByRole('button', { name: '拒绝', exact: true }).click()
  await card.waitFor({ state: 'hidden', timeout: 20000 })
  await idle()
  await stream.locator('.tools').filter({ hasText: '已拒绝' }).last().waitFor()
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
  assert.match(JSON.stringify(first.system), /回答时先给结论/)
  assert.match(JSON.stringify(first.system), /TERSE-SKILL/)
  await snap('turn')
  // The changed file opens as this turn's diff, from the copies kept when the tool ran, not from git.
  const changes = stream.locator('.changes').last()
  await changes.getByText('已更改 1 个文件').waitFor()
  await changes.locator('.row').filter({ hasText: 'note.txt' }).click()
  const pane = page.locator('.files')
  await pane.getByRole('tab', { name: '± note.txt' }).waitFor()
  await pane.locator('.monaco-diff-editor').first().waitFor()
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
  await actions.getByTitle('文件').click()
  const panel = page.locator('.files')
  const nodes = panel.locator('.tree .ant-tree-node-content-wrapper')
  await nodes.filter({ hasText: 'example.ts' }).click()
  await page.locator('.monaco-editor').first().waitFor()
  // Beside the conversation the panel is too narrow for both: the file takes the tree's place.
  const filter = panel.getByPlaceholder('筛选，或输入 ? 搜索')
  await filter.waitFor({ state: 'hidden' })
  await panel.getByTitle('最大化').click()
  await panel.getByTitle('显示文件树').click()
  await filter.waitFor()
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
  await filter.fill('?const example')
  await panel.getByText('1 处匹配').waitFor()
  await snap('files')
  await panel.locator('.tree .hit').first().click()
  await page.locator('.monaco-editor').first().waitFor()
  await filter.fill('')
  await panel.locator('.ant-tree-treenode-selected').filter({ hasText: 'example.ts' }).waitFor()
  await panel.getByText('变更', { exact: true }).click()
  await nodes.first().click()
  await page.locator('.monaco-diff-editor').first().waitFor()
  await panel.getByText('行内', { exact: true }).click()
  await snap('diff')

  // The preview toolbar has no copy button; copying a path goes through the clipboard without an error.
  assert.equal(await panel.getByTitle('复制文件').count(), 0)
  const saved = await app.evaluate(({ clipboard }) => clipboard.readText())
  await app.evaluate(({ clipboard }) => clipboard.writeText(''))
  await nodes.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: '复制路径' }).click()
  await page.waitForFunction(() => !document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden)'))
  assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /\S/)
  assert.equal(await page.locator('.ant-message-error').count(), 0)
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), saved)
  await panel.getByTitle('还原').click()

  await panel.getByTitle('关闭侧栏').click()
  await panel.waitFor({ state: 'hidden' })

  step('the Bot area: add a Bot, then hand it a turn with @')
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
  await area.fill('@review 检查 @exa')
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

  step('the sidebar menu, search and delete dialog')
  const row = page.locator('.thread').first()
  await row.click({ button: 'right' })
  await page.locator('.rowMenu').getByText('重命名').waitFor()
  await snap('row-menu')
  await page.keyboard.press('r')
  await page.getByLabel('会话名称').fill('笔记检查')
  await page.getByLabel('会话名称').press('Enter')
  await page.locator('header .title').getByText('笔记检查').waitFor()
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('搜索会话').fill('写入测试文件')
  await page.locator('.hit').first().waitFor()
  await snap('search')
  await page.keyboard.press('Escape')
  // The sidebar is cut down: no menu, back, forward or archive, and Settings sits at the top.
  assert.deepEqual(await page.locator('.side .bar button').evaluateAll((b) => b.map((x) => x.title)), [
    '设置',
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

  step('move a conversation that has turns to another folder')
  const moved = path.join(tmp, 'notes-moved')
  await mkdir(moved)
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, moved)
  await page.locator('.composer .projectpick').click()
  await page.locator('.folderMenu [role=menuitem]').filter({ hasText: '更改文件夹' }).click()
  await page.locator('.composer .projectpick').filter({ hasText: 'notes-moved' }).waitFor()
  await page.locator('.stream .notice').filter({ hasText: '之后的消息从新的上下文开始' }).waitFor()

  step('switch the language to English from 设置: the window reloads in English')
  await page.locator('.side .bar .prefs').click()
  await page.locator('.settings .language').getByText('English', { exact: true }).click()
  await page
    .locator('.nav [role=menuitem]')
    .filter({ hasText: english('搜索') })
    .waitFor()
  assert.deepEqual(
    (await names('.nav [role=menuitem]')).map((s) => s.replace(/\s*(Ctrl|⌘) ?\w$/, '')),
    [english('新建会话'), english('新建项目'), english('搜索'), 'Bot', english('更多')],
  )
  await snap('english')
  assert.deepEqual(errors, [])
  console.log('frame checks passed')
} catch (e) {
  // What the window showed when a check failed.
  await page?.screenshot({ path: 'test-results/frame-failure.png' }).catch(() => {})
  throw e
} finally {
  await app?.close()
  server.close()
  await rm(tmp, { recursive: true, force: true }).catch(() => {})
}

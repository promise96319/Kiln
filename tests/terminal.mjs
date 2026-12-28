// The terminal under the conversation, in the real app with a real shell. It is a file of its own so
// that it can run beside frame.mjs.
import { _electron as electron } from 'playwright-core'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { gateway } from './gateway.mjs'
import { launchOptions } from './launch.mjs'

const tmp = await realpath(await mkdtemp(path.join(tmpdir(), 'kiln-terminal-')))
const project = path.join(tmp, 'notes-desktop')
const other = path.join(tmp, 'other-project')
const { server, url } = await gateway(undefined, [])
const errors = []
let app, page
const step = (name) => console.log('·', name)
try {
  await mkdir(project)
  await mkdir(other)
  await mkdir('test-results', { recursive: true })
  // A bare zsh: the user's own settings are slow to load, and their history is not for tests.
  // Its usual keys are set by name: npm sets EDITOR to vi, for which zsh would take vi's.
  await writeFile(path.join(tmp, '.zshrc'), "PS1='$ '\nunset HISTFILE\nbindkey -e\n")
  app = await electron.launch(
    launchOptions(path.join(tmp, 'profile'), {
      KILN_TEST_GATEWAY: url,
      SHELL: '/bin/zsh',
      ZDOTDIR: tmp,
    }),
  )
  page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  const watch = () =>
    page.evaluate(() => window.addEventListener('fault', (e) => console.error('fault:', e.detail)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.evaluate(() => localStorage.setItem('language', '"zh"'))
  await page.reload()
  await watch()
  const pick = (dir) =>
    app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, dir)
  await pick(project)
  await page.getByText('打开项目', { exact: true }).first().click()
  const area = page.locator('.composer textarea')
  const panel = page.locator('.shellpane')
  const rows = panel.locator('.xterm-rows')
  const shows = (text) => rows.filter({ hasText: text }).waitFor()
  const snap = (s) => page.screenshot({ path: 'test-results/terminal-' + s + '.png' })
  const run = async (command) => {
    await page.keyboard.type(command)
    await page.keyboard.press('Enter')
  }
  await area.waitFor()

  step('Ctrl + ` opens a shell in the project folder, ready to type in')
  await area.focus()
  await page.keyboard.press('Control+Backquote')
  await shows('$')
  await run('echo sum-$((40+2)) "$PWD" 中文')
  await shows('sum-42 ' + project.slice(0, 20))
  await snap('open')

  step('keys that mean something to a shell stay in it')
  await page.keyboard.type('XYZ')
  // Back one, delete to the end of the line: Kiln would hide the sidebar and open the search.
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Control+a')
  await run('echo kept-')
  await shows('kept-XY')
  assert.equal(await page.locator('.side').count(), 1)
  assert.equal(await page.locator('.ant-modal-wrap:visible').count(), 0)
  await page.keyboard.press('Control+f')
  assert.equal(await page.locator('.findbar').count(), 0)

  step('tabs: a new one starts where the last one is, and is named after it or what runs there')
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control+Shift'
  const tabs = panel.locator('.ant-tabs-tab')
  const shown = panel.locator('.ant-tabs-tab-active')
  const names = () => tabs.locator('.name').allInnerTexts()
  await tabs.filter({ hasText: 'notes-desktop' }).waitFor()
  await run('mkdir -p src; cd src; printf "one\\ntwo\\nthree\\n" > a.ts')
  await tabs.filter({ hasText: 'src' }).waitFor()
  await page.keyboard.press(mod + '+t')
  await shown.filter({ hasText: 'src' }).waitFor()
  assert.equal(await tabs.count(), 2)
  await shows('$')
  assert.equal(await rows.filter({ hasText: 'kept-XY' }).count(), 0)
  await run('basename "$PWD"; sleep 30')
  await shown.filter({ hasText: 'sleep 30' }).waitFor()
  assert.deepEqual(await names(), ['src', 'sleep 30'])
  await snap('tabs')
  await page.keyboard.press('Shift+' + mod.replace('+Shift', '') + '+BracketLeft')
  await shows('kept-XY')
  // The one shown is ready to type in.
  await run('echo typed-$((2+3))')
  await shows('typed-5')

  step('it is light or dark with the system')
  // Of the text's own ground and of what lies under it, which shows around the text.
  const light = () =>
    panel.evaluate((e) =>
      ['.xterm-scrollable-element', '.xterm-viewport', '.ant-tabs-tab-active'].map((name) => {
        for (let at = e.querySelector(name); at; at = at.parentElement) {
          const [r, g, b, a = 1] = getComputedStyle(at)
            .backgroundColor.match(/[\d.]+/g)
            .map(Number)
          if (a) return r + g + b > 382
        }
      }),
    )
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForTimeout(500)
  assert.deepEqual(await light(), [true, true, true])
  await run(
    'clear; print -P "%F{red}red %F{green}green %F{yellow}yellow %F{blue}blue %F{magenta}magenta %F{cyan}cyan %F{white}white %F{8}faint %F{15}bright%f"; echo',
  )
  await page.waitForTimeout(300)
  await snap('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(500)
  assert.deepEqual(await light(), [false, false, false])
  await snap('dark')
  await page.emulateMedia({ colorScheme: null })

  step('a file named in the output opens in the file panel at its line')
  await run('clear; echo "error in (a.ts:2:1) here"')
  const at = async (text) => {
    const box = await rows.locator('> div').filter({ hasText: text }).last().boundingBox()
    return { x: box.x + 90, y: box.y + box.height / 2 }
  }
  await page.waitForTimeout(500)
  const link = await at('error in (a.ts')
  await page.mouse.move(link.x, link.y - 1)
  await page.mouse.move(link.x + 6, link.y)
  await panel.locator('.xterm-cursor-pointer').waitFor()
  await page.mouse.click(link.x + 6, link.y)
  await page.locator('.files .ant-tabs-tab').filter({ hasText: 'a.ts' }).waitFor()
  await page.locator('.files .monaco-editor').getByText('two').waitFor()
  await snap('file')
  await page.keyboard.press('Alt+Backslash')
  await page.locator('.files').waitFor({ state: 'hidden' })

  step('find in the terminal: from the latest match upwards, Esc goes back to typing')
  await panel.locator('.xterm').click()
  await run('clear; seq 1 300 | sed s/^/row-/')
  await shows('row-300')
  await page.keyboard.press(mod + '+f')
  const findbar = panel.locator('.findbar')
  await findbar.locator('input').fill('row-7')
  await findbar.getByText('11/11').waitFor()
  await shows('row-79')
  await snap('find')
  await page.keyboard.press('Shift+Enter')
  await findbar.getByText('10/11').waitFor()
  await page.keyboard.press('Enter')
  await findbar.getByText('11/11').waitFor()
  await page.keyboard.press('Escape')
  await findbar.waitFor({ state: 'hidden' })
  await run('clear; cd ..; echo sum-42 "$PWD" 中文')
  await tabs.filter({ hasText: 'notes-desktop' }).waitFor()

  step('closing a tab asks first while a command runs there')
  await tabs.nth(1).click()
  await shows('src')
  const answer = (response) =>
    app.evaluate(({ dialog }, response) => {
      dialog.showMessageBox = async (_w, o) => ((globalThis.asked = o.message), { response })
    }, response)
  await answer(0)
  await page.keyboard.press(mod + '+w')
  await page.waitForTimeout(300)
  assert.equal(await app.evaluate(() => globalThis.asked), '关闭这个终端会停止里面正在运行的命令')
  assert.equal(await tabs.count(), 2)
  await answer(1)
  await page.keyboard.press(mod + '+w')
  await shows('sum-42')
  assert.equal(await tabs.count(), 1)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)

  step('what is selected goes to the message')
  const line = await rows.locator('> div').filter({ hasText: 'sum-42' }).last().boundingBox()
  await page.mouse.click(line.x + 30, line.y + line.height / 2, { clickCount: 3 })
  await snap('selected')
  await panel.getByRole('button', { name: '添加到对话' }).click()
  assert.match(await area.inputValue(), /^终端输出：\n```\nsum-42 [^\n]*[\s\S]*中文\n```\n$/)
  assert.equal(await area.evaluate((e) => e === document.activeElement), true)
  await area.fill('')

  step('a hidden terminal goes on running, and every conversation of the project has the same one')
  await panel.locator('.xterm').click()
  await run('sleep 1; echo later-$((1+1))')
  await page.keyboard.press('Control+Shift+Backquote')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await area.evaluate((e) => e === document.activeElement), true)
  await page.waitForTimeout(1200)
  await page.getByTitle('显示终端').click()
  await shows('later-2')
  // A long output does not stall it.
  await page.waitForTimeout(100)
  await run('seq 1 200000 | tail -200000; echo done-$((3+4))')
  await shows('done-7')

  step('another project has its own, and the first is as it was on coming back')
  await pick(other)
  await page.locator('.nav [role=menuitem]').filter({ hasText: '新建项目' }).click()
  await page.locator('.composer').getByText('other-project').first().waitFor()
  assert.equal(await panel.count(), 0)
  await page.getByTitle('显示终端').click()
  await shows('$')
  await run('basename "$PWD"')
  await shows('other-project')
  assert.equal(await rows.filter({ hasText: 'done-7' }).count(), 0)
  await page
    .locator('.side .threads .ant-menu-submenu')
    .filter({ hasText: 'notes-desktop' })
    .locator('.thread')
    .first()
    .click()
  await shows('done-7')

  step('a conversation moved to another project shows the terminal only if that one has it open')
  const move = async (from, to) => {
    await page.locator('.composer').getByText(from).first().click()
    await page.locator('.folderMenu').getByRole('menuitem', { name: to, exact: true }).click()
    await page.locator('.composer').getByText(to).first().waitFor()
  }
  const third = path.join(tmp, 'third-project')
  await mkdir(third)
  await pick(third)
  await page.locator('.nav [role=menuitem]').filter({ hasText: '新建项目' }).click()
  await page.locator('.composer').getByText('third-project').first().waitFor()
  await move('third-project', 'notes-desktop')
  await shows('done-7')
  await move('notes-desktop', 'third-project')
  await panel.waitFor({ state: 'hidden' })
  await page.getByTitle('显示终端').waitFor()
  await page
    .locator('.side .threads .ant-menu-submenu')
    .filter({ hasText: 'other-project' })
    .locator('.thread')
    .first()
    .click()
  await shows('other-project')
  await move('other-project', 'notes-desktop')
  await shows('done-7')

  step('tabs outlive a reload too, with the one shown still shown')
  await panel.getByRole('button', { name: '新建终端' }).click()
  await shows('$')
  await run('echo second-$((6+6))')
  await shows('second-12')
  await page.reload()
  await watch()
  await shows('second-12')
  assert.equal(await tabs.count(), 2)
  await panel.locator('.xterm').click()
  await run('exit')
  await shows('done-7')
  assert.equal(await tabs.count(), 1)

  step('it outlives a reload of the window, and nothing is typed into it by that')
  await panel.locator('.xterm').click()
  // Asks the terminal what it is; the answer must not be given again when this is written again.
  await run("printf '\\e[c'; sleep 0.3; read -t 1 -k 7 answer; clear; echo asked-$((5+5))")
  await shows('asked-10')
  await page.reload()
  await watch()
  await shows('asked-10')
  await page.waitForTimeout(500)
  assert.match((await rows.innerText()).trim(), /asked-10\s+\$$/)

  // On macOS the window only goes away when it is closed; quitting is what ends the command.
  const mac = process.platform === 'darwin'
  step((mac ? 'quitting' : 'closing the window') + ' asks first while a command runs')
  await panel.locator('.xterm').click()
  const busy = () =>
    app.evaluate(({ app, BrowserWindow, dialog }) => {
      let asked = ''
      dialog.showMessageBoxSync = (_w, o) => ((asked = o.message), 0)
      const stay = (e) => e.preventDefault()
      const win = BrowserWindow.getAllWindows()[0]
      app.emit('before-quit')
      win.on('close', stay)
      win.close()
      win.off('close', stay)
      return asked
    })
  assert.equal(await busy(), '')
  await run('sleep 30')
  await page.waitForTimeout(400)
  assert.equal(
    await busy(),
    mac ? '退出 Kiln 会停止终端里正在运行的命令' : '关闭窗口会停止终端里正在运行的命令',
  )
  if (mac) {
    // Staying was the answer, so the window can be put away again, and the command goes on meanwhile.
    const visible = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())
    const asked = await app.evaluate(({ app, BrowserWindow, dialog }) => {
      let asked = false
      dialog.showMessageBoxSync = () => ((asked = true), 0)
      BrowserWindow.getAllWindows()[0].close()
      return asked
    })
    assert.equal(asked, false)
    assert.equal(await visible(), false)
    await page.waitForTimeout(300)
    await app.evaluate(({ app }) => void app.emit('activate'))
    assert.equal(await visible(), true)
    assert.equal(await panel.locator('.xterm').count(), 1)
    assert.notEqual(await busy(), '', 'the command still runs')
  }
  await panel.locator('.xterm').click()
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(300)

  step('leaving the shell closes the panel, and the next one is new')
  await page.waitForTimeout(2000)
  await run('exit')
  await panel.waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+Backquote')
  await shows('$')
  assert.equal(await rows.filter({ hasText: 'asked-10' }).count(), 0)
  assert.deepEqual(errors, [])
  console.log('terminal checks passed')
} catch (e) {
  await page?.screenshot({ path: 'test-results/terminal-failure.png' }).catch(() => {})
  console.error(errors)
  throw e
} finally {
  // After a failed check a command may still run, and nobody is there to answer whether to stop it.
  await app?.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1)).catch(() => {})
  await app?.close()
  server.close()
  await rm(tmp, { recursive: true, force: true }).catch(() => {})
}

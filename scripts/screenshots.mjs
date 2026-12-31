// The README's screenshots: the built app on an invented project, once in each interface language.
// A local server plays Claude from the scripts below, so nothing reaches the real service, but the
// files are really edited and the tests really run. Run `npm run build` first.
import { _electron as electron } from 'playwright-core'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setLanguage, t } from '../src/shared/i18n.mjs'

const model = 'claude-opus-5-6'
const out = path.resolve('docs/images')

const top = `export type Tile = { z: number; x: number; y: number }

const server = 'https://tiles.example.org'
`
const middle = `
// The tiles that cover the view, row by row.
export function visibleTiles(z: number, left: number, top: number) {
  const tiles: Tile[] = []
  for (let y = top; y < top + 4; y++)
    for (let x = left; x < left + 6; x++) tiles.push({ z, x, y })
  return tiles
}
`
const bottom = `  const response = await fetch(\`\${server}/\${z}/\${x}/\${y}.png\`)
  if (!response.ok) throw new Error('No tile: ' + response.status)
  return response.blob()
}
`
const store = `
// The tiles in memory, least recently used first.
const cache = new Map<string, Promise<Blob>>()
export const limit = 200
`
const download = `// Downloads one map tile.
export async function loadTile({ z, x, y }: Tile) {
`
const cached = `// One map tile, from memory when it was used recently.
export function loadTile(tile: Tile) {
  const key = [tile.z, tile.x, tile.y].join('/')
  const image = cache.get(key) ?? download(tile)
  cache.delete(key)
  cache.set(key, image)
  if (cache.size > limit) cache.delete([...cache.keys()][0])
  image.catch(() => cache.delete(key))
  return image
}

async function download({ z, x, y }: Tile) {
`
const test = `import test from 'node:test'
import assert from 'node:assert/strict'
import { limit, loadTile } from '../src/tiles.ts'

let requests = 0
globalThis.fetch = async () => {
  requests++
  return new Response('png')
}

test('a tile seen twice is downloaded once', async () => {
  requests = 0
  await loadTile({ z: 1, x: 0, y: 0 })
  await loadTile({ z: 1, x: 0, y: 0 })
  assert.equal(requests, 1)
})

test('the oldest tile goes when the cache is full', async () => {
  for (let x = 0; x <= limit; x++) await loadTile({ z: 9, x, y: 0 })
  requests = 0
  await loadTile({ z: 9, x: 0, y: 0 })
  assert.equal(requests, 1)
})
`
const files = {
  'package.json':
    JSON.stringify(
      { name: 'trailmap', private: true, type: 'module', scripts: { test: 'node --test' } },
      null,
      2,
    ) + '\n',
  'README.md': '# Trailmap\n\nHiking routes on an offline map.\n',
  'src/tiles.ts': `${top}${middle}
${download}${bottom}`,
  'src/map.ts': `import { loadTile, visibleTiles } from './tiles.ts'

export function draw(z: number, left: number, top: number) {
  return Promise.all(visibleTiles(z, left, top).map(loadTile))
}
`,
  'src/route.ts': 'export type Point = { lat: number; lon: number; height: number }\n',
  'src/elevation.ts': `import type { Point } from './route.ts'

export const climb = (points: Point[]) =>
  points.reduce((sum, p, i) => sum + Math.max(0, i ? p.height - points[i - 1].height : 0), 0)
`,
  'styles/map.css': '.map {\n  position: absolute;\n  inset: 0;\n}\n',
}

const words = {
  en: {
    ask: 'Map tiles download again every time I pan back. Cache them, but keep memory in check.',
    title: 'Cache map tiles',
    look: 'I’ll look at how tiles are loaded first.',
    edit: '`loadTile` goes to the network on every call. I’ll put a small cache in front of it.',
    then: 'Now `loadTile` looks there first, with tests for both cases.',
    done: `Panning back no longer downloads anything: tiles are kept in memory and reused.

- **Bounded.** The cache holds 200 tiles and drops the least recently used one.
- **No duplicate requests.** Two calls for the same tile share one download.
- **Failures are not kept**, so a tile that failed is tried again next time.

| Pan away and back | Before | After |
| --- | --- | --- |
| Requests | 48 | 24 |

I added two tests, and they pass. To change the size, edit \`limit\` in \`src/tiles.ts\`.`,
    next: 'Keep the cache on disk for offline use',
    short: 'Done.',
    choose: {
      say: 'GPX files often hold several tracks, and the app shows one route at a time.',
      question: 'What should happen when a file has more than one track?',
      header: 'Tracks',
      options: [
        {
          label: 'Let me pick',
          description: 'List the tracks with their length, then import the chosen one',
        },
        { label: 'Import them all', description: 'Each track becomes a route of its own' },
        { label: 'Join them', description: 'One route, in the order the file has them' },
      ],
    },
    trailmap: ['Import routes from GPX files', 'Elevation profile is off by one'],
    others: { 'notes-site': ['Move the blog to Astro'], 'invoice-api': ['Add idempotency keys'] },
    loose: ['Compare SQLite and DuckDB', 'Plan the 1.0 announcement'],
  },
  zh: {
    ask: '地图每次拖回来，瓦片都会重新下载。加个缓存，但别占太多内存。',
    title: '缓存地图瓦片',
    look: '我先看看瓦片是怎么加载的。',
    edit: '`loadTile` 每次调用都会请求网络，我在它前面加一层小缓存。',
    then: '接着让 `loadTile` 先查缓存，再给两种情况各写一个测试。',
    done: `现在拖回来不会再下载：瓦片留在内存里重复使用。

- **有上限**：最多缓存 200 张，超出时丢掉最久没用的一张。
- **不重复请求**：同时要同一张瓦片时，共用一次下载。
- **失败不缓存**：下载失败的瓦片下次会重新请求。

| 拖走再拖回 | 之前 | 现在 |
| --- | --- | --- |
| 请求数 | 48 | 24 |

我加了两个测试，都通过了。想调整上限，改 \`src/tiles.ts\` 里的 \`limit\`。`,
    next: '把缓存存到磁盘，离线也能用',
    short: '完成了。',
    choose: {
      say: 'GPX 文件里常常有好几条轨迹，而应用一次只显示一条路线。',
      question: '一个文件里有多条轨迹时怎么处理？',
      header: '轨迹',
      options: [
        { label: '让我选', description: '列出每条轨迹和长度，导入选中的那条' },
        { label: '全部导入', description: '每条轨迹各成一条路线' },
        { label: '合并成一条', description: '按文件里的顺序连成一条路线' },
      ],
    },
    trailmap: ['从 GPX 文件导入路线', '海拔图少算了一个点'],
    others: { 'notes-site': ['把博客迁到 Astro'], 'invoice-api': ['接口加上幂等键'] },
    loose: ['比较 SQLite 和 DuckDB', '准备 1.0 发布说明'],
  },
}

// Plays Claude: the main request is answered step by step, the first of the project's others with a
// question, and anything else with a short line. The second gets no answer, so it stays at work.
async function claude(w, root) {
  const [asking, held] = w.trailmap
  const file = (name) => path.join(root, name)
  const use = (name, input) => ({ type: 'tool_use', name, input })
  const say = (text) => ({ type: 'text', text })
  const steps = [
    [
      say(w.look),
      use('Read', { file_path: file('src/tiles.ts') }),
      use('Read', { file_path: file('src/map.ts') }),
    ],
    [
      say(w.edit),
      use('Edit', { file_path: file('src/tiles.ts'), old_string: top, new_string: top + store }),
    ],
    [
      say(w.then),
      use('Edit', { file_path: file('src/tiles.ts'), old_string: download, new_string: cached }),
      use('Write', { file_path: file('tests/tiles.test.ts'), content: test }),
    ],
    [use('Bash', { command: 'npm test', description: 'Run the tests' })],
    [say(w.done)],
  ]
  let count = 0
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = (value) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (req.url.startsWith('/v1/models'))
      return json({ data: [{ id: model, display_name: 'Opus 5.6' }] })
    if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens'))
      return json({ input_tokens: 1 })
    const input = JSON.parse(body)
    const texts = (m) =>
      typeof m.content === 'string' ? m.content : m.content.map((b) => b.text ?? '').join('\n')
    const from = input.messages.findLastIndex((m) => m.role === 'user' && texts(m).includes(w.ask))
    const last = texts(input.messages.at(-1))
    const about = (text) => input.tools?.length && input.messages.some((m) => texts(m).includes(text))
    if (about(held)) return
    const turn = input.messages
      .slice(from)
      .filter((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result')).length
    const content = last.includes('SUGGESTION MODE')
      ? [say(w.next)]
      : from >= 0 && input.tools?.length
        ? steps[Math.min(turn, steps.length - 1)]
        : about(asking)
          ? [
              say(w.choose.say),
              use('AskUserQuestion', { questions: [{ ...w.choose, multiSelect: false }] }),
            ]
          : [say(w.short)]
    const blocks = content.map((b) => (b.type === 'tool_use' ? { ...b, id: 'toolu_' + ++count } : b))
    const stop_reason = blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'
    const message = {
      id: 'msg_' + ++count,
      type: 'message',
      role: 'assistant',
      model: input.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 25, output_tokens: 10 },
    }
    if (!input.stream) return json({ ...message, content: blocks, stop_reason })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const emit = (type, extra) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...extra })}\n\n`)
    emit('message_start', { message })
    blocks.forEach((b, index) => {
      const text = b.type === 'text'
      emit('content_block_start', {
        index,
        content_block: text ? { type: 'text', text: '' } : { ...b, input: {} },
      })
      emit('content_block_delta', {
        index,
        delta: text
          ? { type: 'text_delta', text: b.text }
          : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) },
      })
      emit('content_block_stop', { index })
    })
    emit('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 10 } })
    emit('message_stop')
    res.end()
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return server
}

async function shoot(language) {
  // Both languages are shot at once and t() has one language at a time, so the names are read first.
  setLanguage(language)
  const label = {
    panel: t('显示文件面板'),
    files: t('文件'),
    changes: t('变更'),
    maximise: t('最大化'),
    beside: t('并排'),
    restore: t('还原'),
  }
  const w = words[language]
  const tmp = await realpath(await mkdtemp(path.join(tmpdir(), 'kiln-shots-')))
  const root = path.join(tmp, 'trailmap')
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await writeFile(path.join(root, name), text)
  }
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root })
  git('init', '-qb', 'main')
  git('add', '.')
  git('commit', '-qm', 'First version')
  const server = await claude(w, root)
  const app = await electron.launch({
    args: ['--user-data-dir=' + path.join(tmp, 'profile'), '.'],
    env: {
      ...process.env,
      KILN_TEST_UNSEEN: '1',
      KILN_TEST_GATEWAY: 'http://127.0.0.1:' + server.address().port,
    },
    colorScheme: 'dark', // Playwright's own default, light, would win over the app's
  })
  try {
    await app.evaluate(
      ({ app, ipcMain, nativeTheme, BrowserWindow }, documents) => {
        app.setPath('documents', documents)
        nativeTheme.themeSource = 'dark'
        // The mock account has no plan, so the usage ring gets sample numbers.
        const windows = [
          { key: 'five_hour', used: 35, resets: new Date(Date.now() + 2 * 3600e3).toISOString() },
          { key: 'seven_day', used: 20, resets: new Date(Date.now() + 4 * 86400e3).toISOString() },
        ]
        const real = ipcMain._invokeHandlers.get('workspace')
        ipcMain.removeHandler('workspace')
        ipcMain.handle('workspace', (e, op, ...args) =>
          op === 'usage' ? { value: { available: true, windows } } : real(e, op, ...args),
        )
        BrowserWindow.getAllWindows()[0]?.setContentSize(1600, 940)
      },
      path.join(tmp, 'documents'),
    )
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    const call = (...args) => page.evaluate((args) => window.desktop.call(...args), args)
    const size = (width, height) =>
      app.evaluate(
        ({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(...s),
        [width, height],
      )
    const status = async (id, wanted) => {
      let chat
      for (let i = 0; i < 100; i++) {
        chat = (await call('init')).chats.find((c) => c.id === id)
        if (wanted.includes(chat.status)) return
        // Running the tests needs approval.
        const asked = chat.events.find((e) => e.kind === 'request' && !e.reply)
        if (asked?.name === 'Bash') await call('answer', id, asked.id, { action: 'allow' })
        await page.waitForTimeout(200)
      }
      throw Error(
        `Still ${chat.status}, not ${wanted}: ${JSON.stringify(chat.events.slice(-3)).slice(0, 1500)}`,
      )
    }
    // A conversation with its first message; the sidebar lists the newest first.
    async function talk(folder, text, wanted = ['done', 'idle']) {
      const { id } = await call('create', folder)
      await call('update', id, { model, mode: 'acceptEdits' })
      await call('send', id, text)
      await status(id, wanted)
      return id
    }
    async function project(folder) {
      await mkdir(folder, { recursive: true })
      await app.evaluate(({ dialog }, dir) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
      }, folder)
      return call('folder')
    }
    await page.evaluate((l) => localStorage.setItem('language', JSON.stringify(l)), language)
    for (const text of w.loose) await call('update', await talk('', text), { read: true })
    for (const [name, list] of Object.entries(w.others)) {
      const folder = await project(path.join(tmp, name))
      for (const text of list) await talk(folder, text)
    }
    await project(root)
    await talk(root, w.trailmap[1], ['busy'])
    await talk(root, w.trailmap[0], ['waiting'])
    const id = await talk(root, w.ask)
    await call('update', id, { title: w.title, read: true })
    await page.evaluate((root) => {
      localStorage.setItem('fold3', JSON.stringify({ [root]: false }))
      localStorage.setItem('width', '770')
      localStorage.setItem('treeWidth', '200')
    }, root)
    await page.reload()
    const thread = (title) => page.locator('.side .thread').filter({ hasText: title }).click()
    await thread(w.title)
    // The page draws everything but the window's own buttons, which are added in their place.
    const buttons = () =>
      page.evaluate(() => {
        if (!document.documentElement.classList.contains('inset')) return
        const row = document.body.appendChild(document.createElement('div'))
        row.style.cssText = 'position:fixed;left:16px;top:16px;display:flex;gap:8px;z-index:9999'
        for (const colour of ['#ff5f57', '#febc2e', '#28c840'])
          row.appendChild(document.createElement('i')).style.cssText =
            'width:12px;height:12px;border-radius:50%;background:' + colour
      })
    await buttons()
    const snap = async (name) => {
      // Away from anything that reacts to the pointer.
      await page.mouse.move(700, 4)
      await page.waitForTimeout(900)
      await page.screenshot({ path: path.join(out, `${name}.${language}.png`) })
    }
    const panel = page.locator('.files')
    const list = panel.locator('.fileTree')
    const pick = (name) => panel.locator('.tree').getByText(name, { exact: true }).click()
    await size(1600, 940)
    await page.locator('header.head').getByTitle(label.panel, { exact: true }).click()
    await list.getByText(label.changes, { exact: true }).click()
    await pick('tiles.ts')
    await panel.locator('.monaco-diff-editor').waitFor()
    await list.getByText(label.files, { exact: true }).click()
    for (const folder of ['src', 'styles', 'tests']) await pick(folder)
    await snap('overview')

    await size(1180, 720)
    await list.getByText(label.changes, { exact: true }).click()
    await panel.getByTitle(label.maximise).click()
    await panel.getByTitle(label.beside).click()
    await snap('changes')

    await panel.getByTitle(label.restore).click()
    await thread(w.trailmap[0])
    await page.locator('.question').getByText(w.choose.options[0].label).waitFor()
    await snap('question')
  } catch (e) {
    await (
      await app.firstWindow()
    )
      .screenshot({ path: `test-results/screenshots-failure-${language}.png` })
      .catch(() => {})
    throw e
  } finally {
    // The conversations still at work are stopped first, or their Claude Code would outlive the app.
    const page = await app.firstWindow()
    await page
      .evaluate(async () => {
        const { call } = window.desktop
        const active = async () =>
          (await call('init')).chats.filter((c) => ['busy', 'waiting'].includes(c.status))
        for (const c of await active()) await call('stop', c.id)
        for (let i = 0; i < 50 && (await active()).length; i++)
          await new Promise((r) => setTimeout(r, 100))
      })
      .catch(console.error)
    await page.waitForTimeout(1000)
    const gone = new Promise((done) => app.process().once('exit', done))
    app.process().kill('SIGKILL')
    await gone
    server.closeAllConnections()
    server.close()
    // Its helper processes can still be writing for a moment.
    await new Promise((done) => setTimeout(done, 1000))
    await rm(tmp, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
  }
}

// Each one cleans up after itself, also when the other fails.
const failed = (await Promise.allSettled(['en', 'zh'].map(shoot))).filter((r) => r.reason)
for (const { reason } of failed) console.error(reason)
if (failed.length) process.exit(1)
console.log('Screenshots are in docs/images')
process.exit()

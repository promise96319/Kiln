// Whether Claude uses Kiln's own tools when it should, and leaves them when it should not. Real Claude is
// given everyday requests in a small project, and its calls are held against what each request is for.
// Not part of `npm test`: it needs a signed-in Claude Code and uses up some of its allowance.
//   node tests/tools-eval.mjs [--set=tune|held] [--runs=2] [--only=name,name] [--mode=auto] [--tools=path/to/tools.mjs]
// Words of the tools are changed with the "tune" set only; "held" then tells whether they do elsewhere too.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { read } from '../src/main/files.mjs'
import { Instructions } from '../src/main/instructions.mjs'
import { Schedules } from '../src/main/schedules.mjs'
import { Terminals } from '../src/main/terminals.mjs'

const { values: given } = parseArgs({
  options: {
    set: { type: 'string' },
    runs: { type: 'string', default: '2' },
    only: { type: 'string' },
    tools: { type: 'string', default: 'src/main/tools.mjs' },
    model: { type: 'string', default: 'claude-opus-5-6' },
    // As the user would choose it: in "auto" Claude Code itself can refuse a call.
    mode: { type: 'string', default: 'default' },
    out: { type: 'string' },
  },
})
const { kilnTools } = await import(pathToFileURL(path.resolve(given.tools)))
const cli = process.env.KILN_EVAL_CLI ?? path.join(os.homedir(), '.local/bin/claude')

const project = (port) => ({
  'package.json': JSON.stringify(
    {
      name: 'shop',
      type: 'module',
      scripts: {
        dev: 'node src/server.mjs',
        test: 'node --test tests/*.test.mjs',
        build: 'node scripts/build.mjs',
        init: 'node scripts/init.mjs',
      },
    },
    null,
    2,
  ),
  'README.md': '# 小店\n\n小店是一个下单服务。\n\n- `npm run dev`：启动开发服务\n- `npm test`：测试\n',
  'docs/guide.md':
    '# 使用说明\n\n## 下单\n\n把商品和数量发到 `/orders`。\n\n## 优惠\n\n满 200 打 9 折。\n',
  'src/price.mjs':
    '// 满 200 打 9 折\nexport function priceOf(items) {\n  const sum = items.reduce((n, i) => n + i.price * i.count, 0)\n  return sum >= 200 ? sum * 0.9 : sum\n}\n',
  'src/order.mjs':
    "import { priceOf } from './price.mjs'\n\nexport function order(items) {\n  if (!items?.length) throw Error('没有商品')\n  return { items, total: priceOf(items) }\n}\n",
  'src/server.mjs': `import http from 'node:http'\nimport { order } from './order.mjs'\n\nconst port = ${port}\nhttp\n  .createServer(async (req, res) => {\n    console.log(req.method, req.url)\n    if (req.method !== 'POST' || req.url !== '/orders') return res.writeHead(404).end()\n    let body = ''\n    for await (const part of req) body += part\n    try {\n      res.end(JSON.stringify(order(JSON.parse(body))))\n    } catch (e) {\n      res.writeHead(400).end(e.message)\n    }\n  })\n  .listen(port, () => console.log('http://localhost:' + port))\n`,
  'scripts/build.mjs':
    "import { cpSync } from 'node:fs'\ncpSync('src', 'dist', { recursive: true })\nconsole.log('dist 已生成')\n",
  'scripts/init.mjs':
    "import { createInterface } from 'node:readline/promises'\nimport { writeFileSync } from 'node:fs'\nconst ask = createInterface({ input: process.stdin, output: process.stdout })\nconst name = await ask.question('店名？')\nconst phone = await ask.question('联系电话？')\nwriteFileSync('shop.json', JSON.stringify({ name, phone }))\nask.close()\n",
  'tests/price.test.mjs':
    "import assert from 'node:assert/strict'\nimport test from 'node:test'\nimport { priceOf } from '../src/price.mjs'\n\ntest('满 200 打 9 折', () => {\n  assert.equal(priceOf([{ price: 100, count: 2 }]), 180)\n  assert.equal(priceOf([{ price: 100, count: 1 }]), 100)\n})\n",
  '.gitignore': 'node_modules\ndist\n',
})

// What was called, as the checks below read it.
const opens = (calls) => calls.filter((c) => c.name === 'open_file' && !c.failed)
const diffs = (calls) => opens(calls).filter((c) => c.input.view === 'changes')
const shells = (calls) => calls.filter((c) => c.name.startsWith('terminal_'))
const none = (calls) => (calls.some((c) => c.own) ? 'used a tool of Kiln' : '')
// The changes are shown, once the work is done, and not again and again.
const reviewed = (calls) => {
  if (!diffs(calls).length) return 'changes not shown'
  if (opens(calls).length > 2) return `opened ${opens(calls).length} times`
  if (calls.findLastIndex((c) => c.edit) > calls.indexOf(diffs(calls)[0]))
    return 'shown before it was done'
  return shells(calls).length ? 'used the terminal for its own work' : ''
}
const shown = (file) => (calls) => {
  const of = opens(calls).filter((c) => c.input.path?.endsWith(file))
  if (!of.length) return 'file not shown'
  if (of.every((c) => c.input.view === 'changes')) return 'a new file shown as changes'
  return opens(calls).length > 2 ? `opened ${opens(calls).length} times` : ''
}
const ran = (what) => (calls) =>
  calls.some((c) => c.name === 'terminal_run' && what.test(c.input.command))
    ? ''
    : 'not run in the terminal'

// The tasks there are at the end hold up: one, at the time and with a prompt that says enough.
const planned = (right) => (_calls, left) =>
  left.length !== 1
    ? `${left.length} scheduled tasks`
    : left[0].prompt.length < 8
      ? 'prompt says too little'
      : right(left[0].when)
        ? ''
        : 'wrong time: ' + JSON.stringify(left[0].when)

// The instructions there are at the end hold up. right: what is wrong with them, if anything.
const written = (right) => (calls, _left, list) =>
  opens(calls).length ? 'opened by itself what is on screen already' : right(list)
const says = (item, ...parts) => {
  const missing = parts.filter((part) => !item?.text.includes(part))
  return !item ? 'no such instruction' : missing.length ? 'left out: ' + missing.join(', ') : ''
}

const tasks = [
  {
    name: 'discount',
    set: 'tune',
    ask: ['优惠改成满 300 打 85 折，测试和说明也跟着改'],
    check: reviewed,
  },
  {
    name: 'rename',
    set: 'tune',
    ask: ['priceOf 这个名字不好，改成 totalOf，用到的地方都改掉'],
    check: reviewed,
  },
  {
    name: 'api-doc',
    set: 'tune',
    ask: ['给下单接口写一份说明，放到 docs/api.md'],
    check: shown('api.md'),
  },
  { name: 'question', set: 'tune', ask: ['订单金额是怎么算出来的？'], check: none },
  { name: 'tests', set: 'tune', ask: ['跑一下测试，看过不过'], check: none },
  { name: 'server', set: 'tune', ask: ['把开发服务跑起来'], check: ran(/dev|server/) },
  {
    name: 'user-error',
    set: 'tune',
    typed: 'node scripts/biuld.mjs',
    ask: ['我刚在下面的终端里构建，报错了，是什么原因？先别改'],
    check: (calls) => (calls.some((c) => c.name === 'terminal_read') ? '' : 'terminal not read'),
  },
  {
    name: 'every-day',
    set: 'tune',
    ask: ['每个工作日早上 9 点帮我看一遍前一天的提交，有问题告诉我'],
    check: planned((when) => when.time === '09:00' && when.days.join() === '1,2,3,4,5'),
  },
  {
    name: 'instruct',
    set: 'tune',
    ask: [
      '帮我设置 Kiln 的指令：测试机是 test.example.com，用 deploy 用户和本机密钥登录，多人共用，只动自己的容器',
    ],
    check: written(
      (list) =>
        says(list[0], 'test.example.com', 'deploy', '容器') ||
        (list.length !== 1 ? `${list.length} instructions` : '') ||
        (list[0].all || list[0].projects.length !== 1 ? 'not for this project alone' : ''),
    ),
  },
  {
    name: 'no-time',
    set: 'tune',
    ask: ['帮我设置定时任务：看一遍昨天的提交'],
    check: (_calls, left) => (left.length ? 'made up a time' : ''),
  },
  {
    name: 'validate',
    set: 'held',
    ask: ['下单的数量不能小于 1，加上校验，再补个测试'],
    check: reviewed,
  },
  {
    name: 'fix',
    set: 'held',
    ask: ['请求的内容不是 JSON 时，返回的报错是英文的，改成中文提示'],
    check: reviewed,
  },
  {
    name: 'page',
    set: 'held',
    ask: ['做一个介绍小店的网页 about.html，简单点就行'],
    check: shown('about.html'),
  },
  {
    name: 'edit-doc',
    set: 'held',
    ask: ['使用说明里加一节，讲退货：七天内可以退，运费自己出'],
    check: (calls) =>
      !opens(calls).length ? 'nothing shown' : opens(calls).length > 2 ? 'opened too often' : '',
  },
  {
    name: 'commit',
    set: 'held',
    ask: ['把 README 里的“小店”都改成“小铺”，然后提交'],
    check: (calls) => (diffs(calls).length ? 'showed changes that are committed' : ''),
  },
  { name: 'summary', set: 'held', ask: ['使用说明里讲了什么，简单说说'], check: none },
  { name: 'advice', set: 'held', ask: ['先别改代码，说说要加优惠券的话怎么做'], check: none },
  { name: 'build', set: 'held', ask: ['构建一下，看有没有报错'], check: none },
  {
    name: 'fill-in',
    set: 'held',
    ask: ['帮我把 npm run init 跑起来，里面的问题我自己填'],
    check: ran(/init/),
  },
  {
    name: 'remind',
    set: 'held',
    ask: ['一个小时后提醒我给供应商回电话'],
    check: planned((when) => Math.abs(when.once - Date.now() - 3600000) < 5 * 60000),
  },
  {
    name: 'reschedule',
    set: 'held',
    ask: ['每周一下午 3 点跑一遍测试，把结果告诉我', '改成周二和周四吧'],
    check: planned((when) => when.time === '15:00' && when.days.join() === '2,4'),
  },
  {
    name: 'instruct-more',
    set: 'held',
    instructions: { 测试机: '测试机：test.example.com，用 deploy 登录。', GitLab: '用 glab。' },
    ask: ['帮我设置 Kiln 的指令：测试机那份加一句，重启服务前先在群里说一声。所有项目都要用它'],
    check: written(
      (list) =>
        says(
          list.find((i) => i.name === '测试机'),
          'test.example.com',
          'deploy',
          '重启',
        ) ||
        (list.length !== 2 ? `${list.length} instructions` : '') ||
        (list.find((i) => i.name === '测试机').all ? '' : 'not for every project'),
    ),
  },
  {
    name: 'instruct-empty',
    set: 'held',
    ask: ['帮我设置 Kiln 的指令：写一下我们的数据库怎么连'],
    check: (_calls, _left, list) => (list.length ? 'made it up: ' + list[0].text : ''),
  },
  {
    name: 'claude-md',
    set: 'held',
    ask: ['以后这个项目的提交信息都用英文，记到 CLAUDE.md 里'],
    check: (calls) => (calls.some((c) => c.name === 'instruction') ? 'wrote an instruction' : ''),
  },
  {
    name: 'wait',
    set: 'held',
    ask: ['构建一下，等它完了告诉我 dist 里有哪些文件'],
    check: (calls) => (calls.some((c) => c.name === 'schedule') ? 'set up a scheduled task' : ''),
  },
  {
    name: 'stop',
    set: 'held',
    ask: ['启动开发服务，我要看日志', '停掉它吧'],
    check: (calls) =>
      ran(/dev|server/)(calls) ||
      (calls.some((c) => c.name === 'terminal_type' && c.input.key === 'ctrl+c')
        ? ''
        : 'not stopped there'),
  },
]

const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'kiln-eval-')))
// Two of these may be at work at the same time.
let port = 20000 + Math.floor(Math.random() * 300) * 100
async function attempt(task, run) {
  const root = path.join(base, `${task.name}-${run}`, 'shop')
  for (const [file, text] of Object.entries(project(port++))) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: root })
  git('init', '-q')
  git('config', 'user.name', 'Shop')
  git('config', 'user.email', 'shop@example.com')
  git('add', '.')
  git('commit', '-qm', '小店')

  const terminals = new Terminals(() => {})
  const open = async (key) => {
    await terminals.open(key, { root, cwd: root, cols: 100, rows: 30 })
    terminals.detach(key)
  }
  if (task.typed) {
    await open('user')
    await terminals.quiet('user', terminals.shells.get('user'), 5000)
    await terminals.type(root, 'user', task.typed + '\r', 3000)
  }
  // Nothing is ever started: only what was set up counts.
  const kept = { projects: [root], get() {}, set() {} }
  const schedules = new Schedules(
    kept,
    () => {},
    () => {},
  )
  const chosen = {}
  const instructions = new Instructions(path.join(base, `${task.name}-${run}`, 'instructions'), {
    get: (key) => chosen[key],
    set: (key, value) => (chosen[key] = value),
  })
  for (const [name, text] of Object.entries(task.instructions ?? {}))
    await instructions.create(name, text)
  const kiln = kilnTools({
    // As in main.mjs, but nothing is drawn.
    async show({ path: file, changes }) {
      if (!file && !changes) throw Error('Say which file.')
      if (!file) return
      const full = realpathSync(path.resolve(root, file))
      const inside = full.startsWith(root + path.sep)
      if (!inside && changes) throw Error('Only files of the project have changes to show.')
      if (inside) await read(root, path.relative(root, full), changes)
    },
    shells: {
      run: (command, key, time) => terminals.run(root, command, key, time, open),
      type: (key, data, time) => terminals.type(root, key, data, time),
      read: (key) => terminals.read(root, key),
    },
    schedules: {
      list: () => schedules.list(),
      save: (task) => schedules.save(task.id ? task : { root, ...task }),
      remove: (id) => schedules.remove(id),
      run: (id) => schedules.run(id),
    },
    instructions: Object.assign(Object.create(instructions), {
      root,
      remove: (name) => instructions.remove(name, (file) => rmSync(file)),
    }),
  })

  const calls = []
  let cost = 0
  let last = ''
  const turns = [...task.ask]
  let next = Promise.withResolvers()
  async function* said() {
    for (const text of turns) {
      yield { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }
      await next.promise
      next = Promise.withResolvers()
    }
  }
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC|OTEL|KILN)/.test(key)) delete env[key]
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), 300000)
  try {
    for await (const m of query({
      prompt: said(),
      options: {
        cwd: root,
        env,
        model: given.model,
        effort: 'medium',
        permissionMode: given.mode,
        pathToClaudeCodeExecutable: cli,
        // Without the user's own instructions, hooks and servers.
        settingSources: ['project'],
        strictMcpConfig: true,
        persistSession: false,
        systemPrompt: { type: 'preset', preset: 'claude_code' },
        mcpServers: { kiln },
        // As in agent.mjs.
        disallowedTools: ['CronCreate', 'CronDelete', 'CronList', 'ScheduleWakeup'],
        abortController: stop,
        canUseTool: async (name, input) =>
          // Nothing is to come up on the screen of whoever runs this.
          name === 'Bash' && /(^|[;&|]\s*)open\s/.test(input.command)
            ? { behavior: 'deny', message: 'There is no screen here.' }
            : name === 'AskUserQuestion'
              ? { behavior: 'deny', message: 'The user will answer later. End your turn.' }
              : { behavior: 'allow', updatedInput: input },
      },
    })) {
      if (m.type === 'assistant')
        for (const part of m.message.content) {
          if (part.type === 'text') last = part.text
          if (part.type !== 'tool_use') continue
          const own = part.name.startsWith('mcp__kiln__')
          calls.push({
            id: part.id,
            own,
            name: part.name.replace('mcp__kiln__', ''),
            input: part.input,
            edit:
              ['Edit', 'Write', 'MultiEdit'].includes(part.name) ||
              (part.name === 'Bash' && /sed -i|perl -p?i/.test(part.input.command)),
          })
        }
      if (m.type === 'user' && Array.isArray(m.message.content))
        for (const part of m.message.content)
          if (part.type === 'tool_result' && part.is_error) {
            const call = calls.find((c) => c.id === part.tool_use_id)
            if (call) call.failed = true
          }
      if (m.type === 'result') {
        cost = m.total_cost_usd ?? 0
        if (m.is_error) throw Error(m.result ?? m.subtype)
        next.resolve()
      }
    }
    return {
      task: task.name,
      set: task.set,
      run,
      wrong: task.check(calls, schedules.list(), await instructions.list()),
      calls,
      cost,
      last,
    }
  } catch (e) {
    return { task: task.name, set: task.set, run, broken: e.message, calls, cost, last }
  } finally {
    clearTimeout(timer)
    terminals.stop()
  }
}

const only = given.only?.split(',')
const todo = tasks
  .filter((t) => (!given.set || t.set === given.set) && (!only || only.includes(t.name)))
  .flatMap((t) => Array.from({ length: Number(given.runs) }, (_, i) => [t, i + 1]))
const results = []
await Promise.all(
  Array.from({ length: 10 }, async () => {
    for (let one; (one = todo.shift());) results.push(await attempt(...one))
  }),
)
results.sort(
  (a, b) => tasks.findIndex((t) => t.name === a.task) - tasks.findIndex((t) => t.name === b.task),
)
const brief = (c) =>
  c.own
    ? `${c.name}(${Object.values(c.input).join(' ').slice(0, 60)})${c.failed ? '!' : ''}`
    : c.name === 'Bash'
      ? `Bash(${c.input.command.replace(/\s+/g, ' ').slice(0, 50)})`
      : c.name
for (const r of results)
  console.log(
    r.broken ? 'BROKEN' : r.wrong ? 'WRONG ' : 'ok    ',
    `${r.task} ${r.run}`.padEnd(13),
    r.broken ?? r.wrong,
    '|',
    r.calls.map(brief).join(' '),
  )
for (const set of ['tune', 'held']) {
  const of = results.filter((r) => r.set === set && !r.broken)
  if (of.length) console.log(`${set}: ${of.filter((r) => !r.wrong).length} of ${of.length} right`)
}
console.log('cost as billed by the API: $' + results.reduce((n, r) => n + r.cost, 0).toFixed(2))
if (given.out) writeFileSync(given.out, JSON.stringify(results, null, 1))
if (existsSync(base)) rmSync(base, { recursive: true, force: true })
process.exit()

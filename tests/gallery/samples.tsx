import type { ReactNode } from 'react'
import {
  Changes,
  Message,
  QuickReplies,
  Restored,
  Rewound,
  Todos,
  Working,
  changed,
} from '../../src/renderer/Cards'
import { RunHeader } from '../../src/renderer/Bots'
import type { Item, Row, Todo } from '../../src/renderer/types'

export type Sample = {
  id: string
  title: string
  about?: string
  view: ReactNode
  // Keeps the actions under a message in view.
  show?: boolean
  // Buttons pressed once the sample is up, by their label, to open what they open.
  press?: string[]
}
export type Part = { name: string; list: Sample[] }

const now = Date.now()
const minute = 60000
const none = () => {}
let serial = 0
function Show({
  items,
  locked = false,
  final = false,
  all = false,
}: {
  items: Item[]
  locked?: boolean
  final?: boolean
  // Tool calls unfolded.
  all?: boolean
}) {
  return (
    <Message
      chat="gallery"
      root="/Users/me/kiln"
      items={items}
      locked={locked}
      final={final}
      end={final ? 1 : undefined}
      view={all ? 'verbose' : 'normal'}
    />
  )
}
const user = (text: string, more: Partial<Item> = {}): Item => ({
  kind: 'user',
  text,
  time: now - 3 * minute,
  checkpoint: 'c' + serial++,
  ...more,
})
const said = (text: string, more: Partial<Item> = {}): Item => ({
  kind: 'assistant',
  text,
  time: now - minute,
  ...more,
})
const tool = (name: string, input: object, output = '', more: Partial<Item> = {}): Item => ({
  kind: 'tool',
  id: 't' + serial++,
  name,
  text: JSON.stringify(input, null, 2),
  output,
  state: 'done',
  time: now - 2 * minute,
  ended: now - minute,
  file: (input as { file_path?: string }).file_path,
  ...more,
})
const request = (name: string, input: object, more: Partial<Item> = {}): Item => ({
  kind: 'request',
  id: 'r' + serial++,
  name,
  input: input as Item['input'],
  ...more,
})
const reply = (text: string) => <Show items={[said(text)]} />

const code = (language: string, text: string) => '```' + language + '\n' + text + '\n```'
const typescript = `// 读取会话并按更新时间排序
export async function sessions(root: string): Promise<Chat[]> {
  const list = await store.all({ root, archived: false })
  const limit = 20
  return list
    .filter((c) => c.events.length > 0 && !/^草稿/.test(c.title))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, limit)
}`
const long = Array.from(
  { length: 40 },
  (_, i) => `line ${String(i + 1).padStart(2, '0')}  const value${i} = compute(${i})`,
).join('\n')

const read = tool(
  'Read',
  { file_path: 'src/main/files.mjs' },
  '1\timport fs from "node:fs/promises"\n2\timport path from "node:path"',
)
const edit = tool(
  'Edit',
  {
    file_path: 'src/renderer/Cards.tsx',
    old_string: 'return <span>{children}</span>',
    new_string: 'return <Link href={href}>{children}</Link>',
  },
  'The file src/renderer/Cards.tsx has been updated.',
  { added: 17, removed: 1, kept: 'edited' },
)
const write = tool(
  'Write',
  { file_path: 'docs/guide.md', content: '# 使用指南\n\n从这里开始。' },
  'File created successfully at: docs/guide.md',
  { added: 48, kept: 'created' },
)
const run = tool(
  'Bash',
  { command: 'npm test 2>&1 | tail -20', description: '运行单元测试' },
  '# tests 36\n# pass 36\n# fail 0\n# duration_ms 4210',
)
const bare = tool(
  'Bash',
  { command: 'cd /Users/me/kiln && git status --short && git log --oneline -5' },
  ' M src/renderer/Cards.tsx\nab0541b Write shortcuts the way the system does',
)
const search = tool('Grep', { pattern: 'setWindowOpenHandler', path: 'src' }, 'src/main/main.mjs:892')
const web = tool('WebSearch', { query: 'MCP Apps 规范' }, 'Links: [...]')
const diagrams = [
  'flowchart LR\n  A[收到消息] --> B{要改文件？}\n  B -->|是| C[请求批准]\n  B -->|否| D[直接回复]\n  C --> D\n  subgraph 主进程\n    C\n  end',
  'sequenceDiagram\n  participant U as 用户\n  participant K as Kiln\n  participant C as Claude\n  U->>K: 发送消息\n  activate K\n  K->>C: 转发\n  C-->>K: 流式回复\n  K-->>U: 显示\n  deactivate K\n  Note over K,C: 同一个会话',
  'stateDiagram-v2\n  [*] --> 空闲\n  空闲 --> 运行中: 发送\n  运行中 --> 等待批准\n  等待批准 --> 运行中\n  运行中 --> [*]',
  'pie title 改动分布\n  "样式" : 45\n  "组件" : 35\n  "测试" : 20',
  'mindmap\n  root((Kiln))\n    界面\n      对话\n      文件面板\n    主进程\n      会话\n      检查点',
  'gitGraph\n  commit\n  branch dev\n  commit\n  commit\n  checkout main\n  merge dev',
]
const agent = tool(
  'Agent',
  {
    description: '核对官方文档',
    prompt:
      '阅读以下页面并总结：\n\n- `hooks` 有哪些触发时机\n- 插件可以包含什么\n\n' +
      '每一条都要写明出处，拿不准的单独列出来，不要用推测代替原文。'.repeat(14),
    subagent_type: 'web-fetch',
  },
  '已读完三个页面。',
)
const mcp = tool(
  'mcp__claude_ai_Google_Drive__search_files',
  { query: '周报', pageSize: 10 },
  '{"files":[]}',
)
const failed = tool(
  'Bash',
  { command: 'gh pr list', description: '查看合并请求' },
  'Exit code 127\nzsh: command not found: gh',
  { state: 'error' },
)
const refused = tool('Bash', { command: 'git push --force', description: '强制推送' }, '', {
  state: 'error',
  refused: true,
})
const stopped = tool('Bash', { command: 'npm run build', description: '构建应用' }, '', {
  state: 'stopped',
})

const row = (sign: string, a: number | undefined, b: number | undefined, text: string): Row => ({
  sign,
  a,
  b,
  text,
})
const editRows: Row[] = [
  row('', 890, 890, "      win.on('leave-full-screen', () => full(false))"),
  row('-', 892, undefined, "      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))"),
  row('+', undefined, 892, '      win.webContents.setWindowOpenHandler(({ url }) => {'),
  row(
    '+',
    undefined,
    893,
    '        if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(() => {})',
  ),
  row('+', undefined, 894, "        return { action: 'deny' }"),
  row('+', undefined, 895, '      })'),
  row('', 893, 896, "      win.webContents.on('will-navigate', (e) => e.preventDefault())"),
  { gap: true },
  row('', 920, 923, '    })'),
]
const plan = `# 让对话里的网址可以点击

## 目标

回复中的网址和邮箱显示为链接，点击后在系统浏览器中打开。

## 步骤

1. 在 \`Cards.tsx\` 中为 http、https、mailto 画出链接
2. 在 \`main.mjs\` 中把窗口打开请求交给系统
3. 补充主流程测试，核对打开的地址

## 验证

- 类型检查和单元测试通过
- 主流程测试覆盖两种写法`
const todos: Todo[] = [
  { id: '1', text: '找到链接没有显示的原因', status: 'completed' },
  { id: '2', text: '修改渲染和主进程', status: 'completed' },
  { id: '3', text: '运行主流程测试', doing: '正在运行主流程测试', status: 'in_progress' },
  {
    id: '4',
    text: '更新日志，说明网址现在可以点击，以及哪些类型的链接仍然不会打开，避免用户误以为是故障',
    status: 'pending',
  },
]
const question = {
  header: '卡片样式',
  question: '提交结果要用哪种样式显示？',
  options: [
    { label: '卡片（推荐）', description: '显示提交说明、文件数和是否已推送，点击查看差异。' },
    { label: '一行文字', description: '只显示提交号和说明，占用空间最小。' },
    { label: '不显示', description: '' },
  ],
}
const change = (file: string, added: number, removed: number, made = false) =>
  tool(made ? 'Write' : 'Edit', { file_path: file }, made ? 'File created' : 'updated', {
    added,
    removed,
    kept: made ? 'created' : 'edited',
  })
const files = [
  change('src/renderer/Cards.tsx', 17, 1),
  change('src/main/main.mjs', 5, 1),
  change('docs/guide.md', 48, 0, true),
]
const botRun = (name: string, state: string) => ({
  id: name,
  name,
  avatar: name === 'review' ? '🔍' : '',
  model: 'claude-opus-5-6',
  state,
})
const by = { name: 'review', id: 'review', avatar: '🔍' }

export const parts: Part[] = [
  {
    name: '你发的消息',
    list: [
      { id: 'user-short', title: '短消息', view: <Show items={[user('提交代码')]} /> },
      {
        id: 'user-actions',
        title: '鼠标停在消息上',
        about: '平时不显示，这里一直开着。',
        show: true,
        view: <Show items={[user('帮我看下整个对话渲染还有哪些问题')]} />,
      },
      {
        id: 'user-rich',
        title: '带网址、行内代码、代码块和列表',
        view: (
          <Show
            items={[
              user(
                '参考 https://code.claude.com/docs 改一下 `Cards.tsx`：\n\n1. 链接能点\n2. **颜色**要明显\n\n```ts\nconst open = true\n```',
              ),
            ]}
          />
        ),
      },
      {
        id: 'user-long',
        title: '粘贴一大段内容',
        view: (
          <Show
            items={[
              user(
                '这是报错，帮我看下：\n' +
                  Array.from(
                    { length: 26 },
                    (_, i) => `    at step${i} (/Users/me/kiln/src/main/agent.mjs:${900 + i}:15)`,
                  ).join('\n'),
              ),
            ]}
          />
        ),
      },
      {
        id: 'user-reference',
        title: '引用文件、斜杠命令、点名 Bot',
        view: (
          <>
            <Show items={[user('@src/renderer/Cards.tsx 这个文件太长了，拆一下')]} />
            <Show items={[user('/code-review high')]} />
            <Show items={[user('@review 看看这次改动')]} />
          </>
        ),
      },
      {
        id: 'user-pictures',
        title: '带图片',
        about: '最后一张是图片已经不在的情况。',
        view: (
          <Show
            items={[
              user('这几张图里的间距不一致', {
                images: [
                  { id: '210', name: 'a.png', type: 'image/png' },
                  { id: '20', name: 'b.png', type: 'image/png' },
                  { id: 'gone', name: 'c.png', type: 'image/png' },
                ],
              }),
            ]}
          />
        ),
      },
      {
        id: 'user-picture',
        title: '只有图片',
        view: <Show items={[user('', { images: [{ id: '150', name: 'a.png', type: 'image/png' }] })]} />,
      },
      {
        id: 'user-steer',
        title: '运行中插入的消息',
        view: <Show items={[user('先别管测试，把样式改完', { steer: 'pending' })]} locked />,
      },
      {
        id: 'user-edit',
        title: '正在编辑',
        press: ['编辑'],
        view: <Show items={[user('帮我看下整个对话渲染还有哪些问题，列一个清单给我')]} />,
      },
    ],
  },
  {
    name: '回复正文',
    list: [
      {
        id: 'text',
        title: '段落和行内样式',
        view: reply(
          '这是一段普通的正文，里面有**加粗**、*斜体*、~~删除线~~、`行内代码`，也有**加粗里的 `代码`**。中文和 English 混排，数字 1,280 和单位 736px 都在同一行里，看看行高和字距是否舒服。\n\n第二段用来看段落之间的距离。\n这里是单个换行，应当另起一行。',
        ),
      },
      {
        id: 'links',
        title: '链接',
        about: '网页、直接写出的网址、邮箱、项目文件、写在代码里的文件名。',
        view: reply(
          '见[官方文档](https://code.claude.com/docs)，或直接打开 https://example.com/pool?a=1。邮箱是 [hi@example.com](mailto:hi@example.com)。\n\n改动在 [Cards.tsx](src/renderer/Cards.tsx#L97) 和 `src/main/main.mjs:892`，标题也可以是链接：**[更新日志](CHANGELOG.md)**，还有 [`带代码的链接`](src/main/files.mjs)。',
        ),
      },
      {
        id: 'headings',
        title: '一到六级标题',
        view: reply(
          [
            '# 一级标题',
            '一级标题下的正文。',
            '## 二级标题',
            '二级标题下的正文。',
            '### 三级标题',
            '三级标题下的正文。',
            '#### 四级标题',
            '四级标题下的正文。',
            '##### 五级标题',
            '五级标题下的正文。',
            '###### 六级标题',
            '六级标题下的正文。',
            '## 标题里有 `代码` 和[链接](https://example.com)',
            '紧跟着正文。',
          ].join('\n\n'),
        ),
      },
      {
        id: 'lists',
        title: '无序和有序列表，多层嵌套',
        view: reply(
          '改动分三块：\n\n- 渲染层\n  - 网址显示为链接\n    - 遇到中文标点就结束\n    - 只放行网页和邮箱\n  - 文件链接不变\n- 主进程\n- **测试**：主流程测试新增一步，核对点击后交给系统的地址，这一条故意写得长一些，用来看换行后是否和上一行对齐\n\n1. 第一步\n2. 第二步\n   1. 子步骤一\n   2. 子步骤二\n3. 第三步\n\n有两位数编号时：\n\n8. 第八项\n9. 第九项\n10. 第十项\n11. 第十一项',
        ),
      },
      {
        id: 'tasks',
        title: '任务清单',
        view: reply(
          '发布前检查：\n\n- [x] 类型检查\n- [x] 单元测试\n- [ ] 重新打包\n- [ ] 重启后确认链接能点',
        ),
      },
      {
        id: 'list-blocks',
        title: '列表里带段落、代码块和表格',
        view: reply(
          '1. **安装依赖**\n\n   需要 Node.js 22.12 或更高版本。\n\n   ' +
            code('bash', 'npm ci').replace(/\n/g, '\n   ') +
            '\n\n2. **对照结果**\n\n   | 项目 | 结果 |\n   | --- | --- |\n   | 类型检查 | 通过 |\n\n3. **启动**',
        ),
      },
      {
        id: 'quotes',
        title: '引用',
        view: reply(
          '普通引用：\n\n> 提前一周打电话确认开馆时间。\n> 第二行接在后面。\n\n里面有列表和代码的引用：\n\n> **注意**\n>\n> - 不要删除 `node_modules`\n> - 先备份\n>\n> > 嵌套的引用\n\nGitHub 的提示写法：\n\n> [!WARNING]\n> 这个操作不能撤销。',
        ),
      },
      {
        id: 'tables',
        title: '普通表格',
        view: reply(
          '| 方案 | 做法 | 代价 |\n| --- | :---: | ---: |\n| **A** | 只改 `CLAUDE.md` | 低 |\n| B | 加一张卡片，显示提交说明、文件和是否已推送，点击后查看这次提交的差异 | 中等 |\n| C | 见[设计文档](docs/design.md) | 高 |',
        ),
      },
      {
        id: 'table-wide',
        title: '列很多的宽表格',
        view: reply(
          '| 名称 | 版本 | 发布日期 | 平台 | 安装包大小 | 状态 | 负责人 | 说明 |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| kiln-desktop | 0.1.0 | 2026-12-22 | macOS arm64 | 128.4 MB | 已发布 | promise96319 | 首个公开版本 |\n| kiln-desktop | 0.2.0 | 未定 | macOS arm64、Windows x64 | — | 开发中 | promise96319 | 链接、文件面板和侧栏的改进 |',
        ),
      },
      { id: 'rule', title: '分隔线', view: reply('上面一段。\n\n---\n\n下面一段。') },
      {
        id: 'images',
        title: '回复里的图片',
        view: reply(
          '截图如下：\n\n![设置页的截图](https://example.com/settings.png)\n\n图片后面的文字。',
        ),
      },
      {
        id: 'extras',
        title: '脚注、公式、HTML 标签',
        about: 'Claude 偶尔会写，看看退化成什么样。',
        view: reply(
          '这句话带一个脚注[^1]。\n\n公式：$E = mc^2$，以及\n\n$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$\n\n按 <kbd>⌘</kbd> + <kbd>K</kbd> 搜索。\n\n<details><summary>展开详情</summary>隐藏的内容</details>\n\n[^1]: 脚注的内容。',
        ),
      },
      {
        id: 'unbroken',
        title: '很长的路径和字符串',
        view: reply(
          '文件在 `/Users/me/Library/Application Support/Ember/workspace/versions/03b47297-4b12-4f17-8af2-2d9eea9456b3/toolu_01ABCDEFGHIJKLMN.after` 里。\n\nhttps://example.com/very/long/path/that/keeps/going/and/going/and/going/without/any/space?token=abcdefghijklmnopqrstuvwxyz0123456789',
        ),
      },
      {
        id: 'reply-actions',
        title: '回复末尾的操作',
        about: '平时停在回复上才显示，这里一直开着。',
        show: true,
        view: <Show items={[said('已经改好了，类型检查和测试都通过。')]} final />,
      },
    ],
  },
  {
    name: '代码块',
    list: [
      {
        id: 'code',
        title: '有语言的代码',
        view: reply('修改后的函数：\n\n' + code('ts', typescript) + '\n\n代码后面的正文。'),
      },
      {
        id: 'code-short',
        title: '一行命令、JSON、没写语言',
        view: reply(
          code('bash', 'npm run package') +
            '\n\n' +
            code('json', '{\n  "name": "kiln",\n  "private": true,\n  "version": "0.1.0"\n}') +
            '\n\n' +
            code('', '没有写语言的内容\n├── src\n└── tests'),
        ),
      },
      {
        id: 'code-diff',
        title: '差异代码块',
        view: reply(
          code(
            'diff',
            '@@ -890,3 +890,6 @@\n   win.on("leave-full-screen", () => full(false))\n-  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))\n+  win.webContents.setWindowOpenHandler(({ url }) => {\n+    shell.openExternal(url)\n+  })',
          ),
        ),
      },
      {
        id: 'code-wide',
        title: '很长的一行',
        view: reply(
          code(
            'ts',
            "const message = 'this is a very long line that does not fit in the column, so it has to wrap or scroll: ' + JSON.stringify({ a: 1, b: 2, c: 3 })\nnext()",
          ),
        ),
      },
      { id: 'code-long', title: '很高的代码块', view: reply(code('js', long)) },
      {
        id: 'code-other',
        title: '其他语言',
        view: reply(code('swift', 'let open = true\nprint("hi \\(open)")')),
      },
      {
        id: 'diagram',
        title: '流程图、时序图等（Mermaid）',
        view: reply(diagrams.map((d) => code('mermaid', d)).join('\n\n')),
      },
      {
        id: 'diagram-bad',
        title: '画不出来的 Mermaid',
        view: reply(code('mermaid', 'flowchart LR\n  A[没写完 --> B')),
      },
    ],
  },
  {
    name: '工具调用',
    list: [
      {
        id: 'tool-one',
        title: '单个调用',
        view: (
          <>
            <Show items={[read]} />
            <Show items={[edit]} />
            <Show items={[bare]} />
          </>
        ),
      },
      {
        id: 'tool-group',
        title: '一组调用',
        view: (
          <>
            <Show items={[read, search, run]} />
            <Show items={[read, read, edit, write, run, bare, search, web, agent, mcp]} />
          </>
        ),
      },
      {
        id: 'tool-ends',
        title: '失败、拒绝和停止',
        view: (
          <>
            <Show items={[failed]} />
            <Show items={[refused]} />
            <Show items={[stopped]} />
            <Show items={[run, failed, refused, stopped]} />
          </>
        ),
      },
      { id: 'tool-open', title: '展开后：读、写、编辑', view: <Show items={[read, edit, write]} all /> },
      { id: 'tool-run', title: '展开后：命令、失败的命令', view: <Show items={[run, failed]} all /> },
      {
        id: 'tool-other',
        title: '展开后：搜索、子任务、MCP',
        view: <Show items={[search, agent, mcp]} all />,
      },
      {
        id: 'tool-between',
        title: '夹在正文之间',
        view: (
          <>
            <Show items={[said('我先看一下链接是怎么画出来的。')]} />
            <Show items={[read, search]} />
            <Show items={[said('原因找到了，现在修改。')]} />
            <Show items={[edit, run]} />
            <Show items={[said('改好了，测试全部通过。')]} final />
          </>
        ),
      },
    ],
  },
  {
    name: '已更改的文件',
    list: [
      {
        id: 'changes',
        title: '最新一轮',
        view: <Changes files={changed(files)} chat="gallery" turn={user('')} latest open={none} />,
      },
      {
        id: 'changes-one',
        title: '只有一个文件、已撤销',
        view: (
          <>
            <Changes
              files={changed(files.slice(0, 1))}
              chat="gallery"
              turn={user('')}
              latest={false}
              open={none}
            />
            <Changes
              files={changed(files.slice(0, 1))}
              chat="gallery"
              turn={user('', { reverted: true })}
              latest
              open={none}
            />
          </>
        ),
      },
      {
        id: 'changes-many',
        title: '很多文件',
        view: (
          <Changes
            files={changed(
              Array.from({ length: 14 }, (_, i) =>
                change(`src/renderer/panels/section-${i + 1}/index.tsx`, 3 + i * 7, i * 2, i % 5 === 0),
              ),
            )}
            chat="gallery"
            turn={user('')}
            latest={false}
            open={none}
          />
        ),
      },
    ],
  },
  {
    name: '提问',
    list: [
      {
        id: 'ask',
        title: '单选',
        view: <Show items={[request('AskUserQuestion', { questions: [question] }, { id: 'q-one' })]} />,
      },
      {
        id: 'ask-many',
        title: '多题、多选',
        view: (
          <Show
            items={[
              request(
                'AskUserQuestion',
                {
                  questions: [
                    {
                      header: '范围',
                      question: '这次调整哪些地方？',
                      multiSelect: true,
                      options: [
                        { label: '会话列表', description: '左侧的会话行和分组' },
                        { label: '对话正文', description: '段落、列表、表格和代码块' },
                        { label: '文件面板', description: '文件树和差异' },
                      ],
                    },
                  ],
                },
                { id: 'q-multi' },
              ),
            ]}
          />
        ),
      },
      {
        id: 'ask-steps',
        title: '一次问几题',
        view: (
          <Show
            items={[
              request(
                'AskUserQuestion',
                { questions: [question, { ...question, question: '放在哪里？' }] },
                { id: 'q-steps' },
              ),
            ]}
          />
        ),
      },
      {
        id: 'ask-preview',
        title: '选项带预览',
        view: (
          <Show
            items={[
              request(
                'AskUserQuestion',
                {
                  questions: [
                    {
                      ...question,
                      options: [
                        {
                          label: '卡片',
                          description: '信息完整',
                          preview:
                            '┌──────────────────────┐\n│ 已提交 ab0541b       │\n│ 10 个文件  +46 −17   │\n└──────────────────────┘',
                        },
                        { label: '一行文字', description: '占用空间小', preview: '已提交 ab0541b' },
                      ],
                    },
                  ],
                },
                { id: 'q-preview' },
              ),
            ]}
          />
        ),
      },
      {
        id: 'ask-other',
        title: '自己填写回答',
        view: (
          <Show items={[request('AskUserQuestion', { questions: [question] }, { id: 'q-other' })]} />
        ),
      },
      {
        id: 'ask-done',
        title: '已回答、已跳过',
        view: (
          <>
            <Show
              items={[
                request(
                  'AskUserQuestion',
                  {
                    questions: [
                      question,
                      { ...question, question: '这次调整哪些地方？', multiSelect: true },
                    ],
                  },
                  {
                    reply: '已批准',
                    answers: {
                      '提交结果要用哪种样式显示？': '卡片（推荐）',
                      '这次调整哪些地方？': '会话列表, 文件面板',
                    },
                  },
                ),
              ]}
            />
            <Show
              items={[request('AskUserQuestion', { questions: [question] }, { reply: '跳过此问题' })]}
            />
          </>
        ),
      },
      {
        id: 'quick',
        title: '是非问句下的快捷回复',
        view: (
          <>
            <Show items={[said('要我现在重新打一个 Mac 包吗？')]} final />
            <QuickReplies chat="gallery" stamp={1} />
          </>
        ),
      },
    ],
  },
  {
    name: '审批和计划',
    list: [
      {
        id: 'allow-run',
        title: '运行命令',
        view: (
          <Show
            items={[
              request(
                'Bash',
                { command: 'rm -rf dist && npm run build', description: '清理后重新构建' },
                { always: '在此项目中不再询问 npm run build' },
              ),
            ]}
          />
        ),
      },
      {
        id: 'allow-edit',
        title: '编辑文件',
        view: <Show items={[request('Edit', { file_path: 'src/main/main.mjs' }, { diff: editRows })]} />,
      },
      {
        id: 'allow-write',
        title: '新建文件',
        view: (
          <Show
            items={[
              request(
                'Write',
                { file_path: 'docs/guide.md' },
                {
                  diff: ['# 使用指南', '', '从这里开始。', '', '- 新建会话', '- 打开项目'].map(
                    (text, i) => row('+', undefined, i + 1, text),
                  ),
                },
              ),
            ]}
          />
        ),
      },
      {
        id: 'allow-other',
        title: '其他工具',
        view: (
          <Show
            items={[
              request('mcp__claude_ai_Google_Drive__search_files', { query: '周报', pageSize: 10 }),
            ]}
          />
        ),
      },
      {
        id: 'allow-note',
        title: '写备注',
        press: ['添加备注'],
        view: <Show items={[request('Bash', { command: 'git push --force' })]} />,
      },
      {
        id: 'allow-done',
        title: '拒绝并写了备注之后',
        view: (
          <Show
            items={[
              request(
                'Bash',
                { command: 'git push --force' },
                { reply: '不要强制推送，先拉取远程的改动' },
              ),
            ]}
          />
        ),
      },
      {
        id: 'plan',
        title: '等待确认的计划',
        view: <Show items={[request('ExitPlanMode', { plan })]} />,
      },
      {
        id: 'plan-done',
        title: '批准和未批准的计划',
        about: '点开能看到计划全文。',
        view: (
          <>
            <Show items={[request('ExitPlanMode', { plan }, { reply: '已批准' })]} />
            <Show items={[request('ExitPlanMode', { plan }, { reply: '先不改主进程' })]} />
          </>
        ),
      },
    ],
  },
  {
    name: '运行中和停下时',
    list: [
      {
        id: 'run-think',
        title: '思考、回复、执行、等你回答',
        view: (
          <>
            <Working events={[user('')]} waiting={false} />
            <Working events={[user(''), said('')]} waiting={false} />
            <Working
              events={[
                user(''),
                tool('Bash', { command: 'npm run test:ui', description: '运行主流程测试' }, '', {
                  state: undefined,
                  time: now - 72000,
                }),
              ]}
              waiting={false}
            />
            <Working events={[]} waiting />
          </>
        ),
      },
      {
        id: 'run-detail',
        title: '展开正在执行的命令',
        press: ['正在运行命令'],
        view: (
          <Working
            events={[
              user(''),
              tool(
                'Bash',
                { command: 'cd /tmp/kiln && npm run test:ui > ui.log 2>&1; tail -12 ui.log' },
                '',
                { state: undefined, time: now - 5000 },
              ),
            ]}
            waiting={false}
          />
        ),
      },
      {
        id: 'run-plan',
        title: '带计划',
        view: (
          <div className="live">
            <Todos list={todos} />
            <Working events={[user(''), run]} waiting={false} />
          </div>
        ),
      },
      { id: 'halted', title: '中途停下的计划', view: <Todos list={todos} still /> },
    ],
  },
  {
    name: '提示',
    list: [
      {
        id: 'notice',
        title: '提示和错误',
        view: (
          <>
            <Show
              items={[
                {
                  kind: 'notice',
                  text: '已移到项目 kiln。Claude 记得上面的对话，之后在 /Users/me/kiln 中工作。',
                },
              ]}
            />
            <Show items={[{ kind: 'notice', text: '上次运行中断，可发送消息继续。' }]} />
            <Show
              items={[
                {
                  kind: 'notice',
                  text: 'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"},"request_id":"req_011CSHoEeqs5C35K2UUqR7Fy"}',
                },
              ]}
            />
          </>
        ),
      },
      {
        id: 'compact',
        title: '上下文压缩',
        view: <Show items={[said('上下文已压缩，之前的对话仍可在上方查看。')]} />,
      },
      {
        id: 'rewound',
        title: '回退和撤销回退',
        view: (
          <>
            <Rewound chat="gallery" files={2} locked={false} />
            <Rewound chat="gallery" files={0} locked={false} />
            <Restored chat="gallery" redo={{ uuid: 'x' }} locked={false} />
          </>
        ),
      },
    ],
  },
  {
    name: 'Bot',
    list: [
      {
        id: 'bot',
        title: '一次点名两个 Bot，其中一个失败',
        view: (() => {
          const prompt = user('@review @test 看看这次改动', {
            runs: [botRun('review', 'done'), botRun('test', 'error')],
            parallel: true,
          })
          return (
            <>
              <Show items={[prompt]} />
              <RunHeader bot={by} groups={[[prompt], [said('')]]} index={1} />
              <Show items={[said('没有发现会阻碍合并的问题。', { author: by })]} final />
              <RunHeader
                bot={{ name: 'test', id: 'test', avatar: '' }}
                groups={[[prompt], [said('')]]}
                index={1}
              />
              <Show items={[{ kind: 'notice', text: '测试环境没有启动。' }]} />
            </>
          )
        })(),
      },
    ],
  },
  {
    name: '完整的一轮',
    list: [
      {
        id: 'whole',
        title: '从提问到结束',
        about: '把各部分放在一起，看整体的疏密和轻重。',
        view: (
          <>
            <Show items={[user('现在对话里显示的链接是纯文本，不是可点击的链接')]} />
            <Show items={[said('这是显示问题，我先看链接是怎么画出来的。')]} />
            <Show items={[read, search, bare]} />
            <Show items={[said('原因找到了：只有指向项目文件的链接能点，网址被画成了普通文字。')]} />
            <Show items={[...files, run]} />
            <Show
              items={[
                said(
                  '修好了，网址现在显示成蓝色链接，点击会在浏览器里打开。\n\n**验证情况**\n- 类型检查和 36 项单元测试通过\n- 主流程测试新增了一步，核对打开的地址\n\n| 写法 | 效果 |\n| --- | --- |\n| `[文字](网址)` | 显示文字，停留时显示地址 |\n| 直接写网址 | 遇到中文标点就结束 |\n\n' +
                    code('ts', 'if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)') +
                    '\n\n改动还没有提交。要我现在提交吗？',
                ),
              ]}
              final
            />
            <Changes files={changed(files)} chat="gallery" turn={user('')} latest open={none} />
            <QuickReplies chat="gallery2" stamp={1} />
          </>
        ),
      },
    ],
  },
]

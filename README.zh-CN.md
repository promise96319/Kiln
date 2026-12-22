<p align="center">
  <img src="docs/images/icon.png" width="96" alt="Kiln 图标">
</p>

<h1 align="center">Kiln</h1>

<p align="center">
  <a href="https://docs.anthropic.com/en/docs/claude-code/overview">Claude Code</a> 的桌面客户端：
  所有项目和会话都在一个窗口里，用 <code>@</code> 把一轮交给 Bot，Claude 改过的文件就在对话旁边。
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

![Kiln 的对话界面](docs/images/conversation.png)

> Kiln 是独立项目，不是 Anthropic 出品，也没有得到 Anthropic 的认可或支持。它调用的是你本机已经安装并登录好的 Claude Code。

## 为什么做 Kiln

Claude Code 在终端里很好用，但同时在几个仓库里跑长任务时，有一个能把所有会话摆在眼前的窗口会清楚得多。Kiln 沿用你现有的 Claude Code，包括登录、设置、权限规则和 hooks，在此之上增加：

- **按项目整理会话**：侧栏按文件夹分组列出会话，可以置顶、重命名、分叉、删除，也能按标题或内容搜索全部会话。会话可以拖到别的项目，Claude 仍记得前面的内容；也可以不选项目直接开始。
- **对话里的 Bot**：可以定义审查、测试、写文档等角色，各自有人格、模型、工具、技能和 MCP 服务。输入 `@review 检查错误处理` 就把这一轮交给它，多个 Bot 可以依次执行或并行执行。
- **文件和差异就在旁边**：文件栏有目录树、按文件名或内容搜索，以及相对 Git `HEAD` 的变更，用 Monaco 查看。一轮改过的文件可以并排看差异。
- **执行中继续发消息**：执行中发出的消息会在 Claude 做完当前这一步后送到；也可以先排队，等这一轮结束再发。提问和权限请求以卡片形式出现，点选即可作答。
- **回退和分叉**：可以回到任意一条消息，恢复对话、文件或两者；也可以从任意位置分出一个新会话。
- **套餐用量一目了然**：5 小时和每周额度是侧栏左下角的一个圆环（上弧是 5 小时，下弧是每周），悬停看剩余多少，超过 75% 标黄、超过 85% 标红，到 95% 暂停发送。

## 使用要求

- macOS 13 及以上（Apple 芯片或 Intel），或 Windows 10 及以上。
- 已在终端里安装并登录 [Claude Code](https://docs.anthropic.com/en/docs/claude-code/setup)。macOS 上请用官方脚本装到 `~/.local/bin`，因为从访达打开的应用读不到终端里的 `PATH`。
- 从源码构建需要 Node.js 22.12 及以上和 npm。

## 开始使用

Kiln 目前还没有发布签名的安装包，需要在自己的电脑上构建：

```bash
git clone https://github.com/promise96319/Kiln.git
cd Kiln
npm ci
npm run package
```

macOS 上会生成 `release/Kiln-<芯片架构>/Kiln.app`，Windows 上生成 `release/Kiln-x64/Kiln.exe`。macOS 版只做了本机临时签名，在哪台 Mac 上构建就在哪台用，可以拖进「应用程序」。

然后：

1. 点「打开项目」，选择你信任的文件夹。和在终端里一样，项目里的 Claude Code 设置（包括 hooks）都会生效。
2. 输入任务后按 Enter 发送，Shift + Enter 换行。
3. 输入框下方可以切换模型、思考强度和权限模式。

## 日常使用

| 操作                           | macOS     | Windows    |
| ------------------------------ | --------- | ---------- |
| 新建会话（在输入框上方选项目） | ⌘N        | Ctrl N     |
| 搜索会话                       | ⌘K        | Ctrl K     |
| 显示或隐藏侧栏                 | ⌘B        | Ctrl B     |
| 打开文件栏                     | ⌘P        | Ctrl P     |
| 在对话中查找                   | ⌘F        | Ctrl F     |
| Claude 执行中把消息排队        | ⌘Enter    | Ctrl Enter |
| 切换权限模式                   | Shift Tab | Shift Tab  |

- **权限模式**：「自动」由 Claude Code 的分类器放行低风险操作；「接受编辑」自动通过文件修改；「计划」先探索并给出方案再动手；「手动」每次都询问；「跳过权限」不再询问任何操作，需要先在设置里开启，只适合可以随时丢弃的环境。
- **Bot**（侧栏的「Bot」）：每个 Bot 可以设置人格、运行配置（模型、思考强度、权限模式和内置工具）、技能（来自 `~/.claude/skills` 和项目的 `.claude/skills`），以及 MCP 服务（来自 `~/.claude.json`、`.mcp.json` 或粘贴的 JSON）。
- **设置**（左上角的齿轮）：界面语言（English 或简体中文）、系统通知、是否允许「跳过权限」，以及检测到的 Claude Code。亮色和暗色跟随系统。

## 数据与隐私

所有数据都只保存在你的电脑上。会话、工具输出和 Bot 定义存在应用数据目录下的 SQLite 数据库里（macOS 上是 `~/Library/Application Support/Ember/workspace`，沿用了 Kiln 改名前的目录名）。Bot 专属的 MCP 配置用 Electron 的 `safeStorage` 加密，其他内容不额外加密。Claude Code 也会照常保存自己的会话历史。

Kiln 只读取你打开的项目里的文件。Claude 能执行哪些操作由 Claude Code 的权限系统决定，项目文件夹并不是沙盒。

## 开发

```bash
npm ci            # 安装依赖（会下载 Electron 运行时）
npm run dev       # 类型检查、构建界面并启动 Electron
npm test          # 用 Node 自带的测试运行器跑单元测试和集成测试
npm run test:ui   # 用模拟接口端到端地操作构建好的应用
npm run i18n:check
npm run package   # 为当前平台构建应用，输出到 release/
```

`npm run test:ui` 会用临时配置启动 Electron，并让新会话连接本地模拟的 Anthropic 接口，不会请求真实服务，截图保存在 `test-results/`。

代码结构见 [docs/architecture.md](docs/architecture.md)，提交 PR 前请先读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 后续计划

- 签名并公证的 macOS 和 Windows 安装包。
- 让并行工作的会话和 Bot 使用独立的 Git worktree。
- 在 Claude Code 之外接入其他编程 Agent。

## 许可证

[MIT](LICENSE) © promise96319

文件图标来自 [File Icons](https://github.com/file-icons/vscode)，适用[各自的许可证](src/renderer/icons/LICENSE.md)。

Claude 和 Claude Code 是 Anthropic, PBC 的商标。Kiln 依赖的 [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) 按 Anthropic 自己的条款发布。

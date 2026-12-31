<p align="center">
  <img src="docs/images/icon.png" width="96" alt="Kiln 图标">
</p>

<h1 align="center">Kiln</h1>

<p align="center">
  <a href="https://docs.anthropic.com/en/docs/claude-code/overview">Claude Code</a> 的桌面客户端。<br>
  所有项目和会话都在一个窗口里，文件和差异就在对话旁边。
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT 许可证"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg" alt="macOS 和 Windows">
  <a href="https://github.com/promise96319/Kiln/actions/workflows/ci.yml"><img src="https://github.com/promise96319/Kiln/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

![Kiln 的界面：左侧是按项目分组的会话，中间是对话，右侧是差异和文件树](docs/images/overview.zh.png)

Kiln 直接使用你电脑上已有的 Claude Code，登录、设置、权限规则和 hooks 都沿用，不用填 API key，也不用重新配置。

> Kiln 是独立项目，不是 Anthropic 出品，也没有得到 Anthropic 的认可或支持。

## 为什么做 Kiln

在终端里用 Claude Code，会话一多就不好管理：哪个在跑、哪个做完了、哪个在等我回答，得一个个去看。想检查它改了什么，又要切到别处看差异，看完再切回来接着说。

我也试过 Claude 官方的桌面版，但有些地方不合我的习惯，比如查看差异的方式，想自己调整又很难。

所以我做了 Kiln：会话、文件和差异都在一个窗口里，哪里不顺手就改哪里。Kiln 自己也是在 Kiln 里开发的。代码是开源的，你也可以把它改成适合自己的样子。

## 能做什么

### 所有会话都在眼前

会话按项目分组，圆点标出哪些在执行、哪些已完成、哪些在等你。Claude 提问或需要权限时，在对话里的卡片上点选就能回答。

![一个会话正在等待回答 Claude 的提问](docs/images/question.zh.png)

### 在对话旁边检查改动

可以浏览目录树，按文件名或内容搜索，逐处查看相对 Git `HEAD` 的改动，单栏或并排都行。每一轮对话还会列出它改过的文件。

![并排显示的差异和变更文件列表](docs/images/changes.zh.png)

### 还有

- **执行中插话**：Claude 工作时可以继续发消息，也可以先排队，等这一轮结束再发。
- **回退和分叉**：回到任意一条消息，恢复对话、文件或两者；也可以从那里分出一个新会话。
- **随时调整归属**：把会话拖到别的项目，Claude 仍记得前面的内容；也可以不选项目直接开始。
- **定时任务**：让 Kiln 每个工作日早上、每隔几小时或在某个时间，自己开一个会话去做事。
- **查看套餐用量**：侧栏的圆环显示 5 小时和每周额度各剩多少。

## 安装

需要先安装并登录 [Claude Code](https://docs.anthropic.com/en/docs/claude-code/setup)。macOS 上请用官方安装脚本：从访达打开的应用读不到终端里的 `PATH`，Kiln 会到 `~/.local/bin` 里找它。

### 下载 Mac 版

适用于 Apple 芯片、macOS 13 及以上：

1. 从[最新版本](https://github.com/promise96319/Kiln/releases/latest)下载 `.dmg`，打开后把 Kiln 拖进「应用程序」。
2. 打开 Kiln。因为还没有经过 Apple 公证，macOS 会提示无法验证，先关掉提示。
3. 到「系统设置 → 隐私与安全性」，往下找到并点「仍要打开」。每次下载新版本后要做一次。

### 自己构建

Intel 芯片的 Mac，以及 Windows 10 及以上，需要在自己的电脑上构建。还需要：

- Node.js 22.12 及以上，以及 npm

```bash
git clone https://github.com/promise96319/Kiln.git
cd Kiln
npm ci
npm run package
```

| 系统    | 构建结果                                                      |
| ------- | ------------------------------------------------------------- |
| macOS   | `release/Kiln-<芯片架构>/Kiln.app`，可以拖进「应用程序」      |
| Windows | `release/Kiln-x64/Kiln.exe`，需要和同一文件夹里的文件放在一起 |

打开 Kiln，点「打开项目」，选一个你信任的文件夹，输入任务就可以开始。快捷键、权限模式和设置见[使用指南](docs/guide.zh-CN.md)。

## 隐私

Kiln 没有自己的服务器，数据都存在你的电脑上。Claude Code 会像在终端里一样和 Anthropic 通信。Kiln 的文件栏只能打开项目里的文件，但项目文件夹不是沙盒：Claude 能做什么，由 Claude Code 的权限决定。[数据存放位置](docs/guide.zh-CN.md#数据存放位置)

## 开发

```bash
npm ci
npm run dev       # 类型检查、构建并启动
npm test          # 单元测试和集成测试
npm run test:ui   # 用模拟接口操作构建好的应用
```

代码结构见[架构说明](docs/architecture.md)。提交 PR 前请先读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 后续计划

- 签名并公证的 macOS 和 Windows 安装包
- 并行工作的会话各用一个独立的 Git worktree
- 在 Claude Code 之外接入其他编程 Agent

## 许可证

[MIT](LICENSE) © promise96319。文件图标来自 [File Icons](https://github.com/file-icons/vscode)，适用[各自的许可证](src/renderer/icons/LICENSE.md)。Kiln 依赖的 [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) 按 Anthropic 自己的条款发布。Claude 和 Claude Code 是 Anthropic, PBC 的商标。

// English for the desktop process: errors, notices it writes into a session, dialogs and
// notifications; see src/shared/i18n.mjs. Keys are the Chinese source texts.
/** @type {Record<string, string | ((v: Record<string, any>) => string)>} */
export default {
  // Connection and Claude Code (agent.mjs)
  '请使用 HTTPS 地址或本机 HTTP 地址': 'Use an HTTPS address, or HTTP on this computer.',
  '请在设置中配置 API Key 和模型': 'Add an API key and a model in Settings.',
  '未支持的 Agent': 'This agent isn’t supported.',
  '未找到本机 Claude Code，请安装原生 CLI 或选择自定义 API':
    'Claude Code isn’t installed on this computer. Install the native CLI or use a custom API.',
  '未找到本机 Claude Code': 'Claude Code isn’t installed on this computer.',
  从检查点恢复对话或文件: 'Restore the conversation or files from a checkpoint',
  没有会话记录: 'This session has no history yet.',
  没有对应的会话检查点: 'Couldn’t find the checkpoint for this message.',
  'SDK 无法恢复此文件检查点': 'Couldn’t restore files from this checkpoint.',
  '变更范围已更新，请重新预览': 'The changes have been updated. Preview them again.',
  文件恢复失败: 'Couldn’t restore files.',
  '部分文件已恢复，SDK 跳过了 {count} 个路径，请检查文件。': (v) =>
    'Some files were restored, but ' +
    v.count +
    (v.count === 1 ? ' path was' : ' paths were') +
    ' skipped. Check your files.',
  '模型列表请求失败（{status}），可手动输入模型 ID':
    'Couldn’t load models ({status}). You can enter a model ID instead.',
  '此服务未返回模型列表，可手动输入模型 ID':
    'This service didn’t return a model list. You can enter a model ID instead.',
  此请求已失效: 'This request is no longer active.',
  '切换到 {mode} 模式': 'Switch to {mode} mode',
  '、': ', ',
  请回答所有问题: 'Answer every question to continue.',
  对话正在运行: 'This session is already running.',
  图片: 'Image',
  '上下文已压缩，之前的对话仍可在上方查看。':
    'Context compacted. Earlier messages are still shown above.',
  连接意外中断: 'The connection was interrupted.',

  // Instructions (instructions.mjs)
  新指令: 'New instruction',
  请填写指令名称: 'Give the instruction a name.',
  '指令名称不能超过 80 个字，不能以点开头或结尾，也不能包含 \\ / : * ? " < > |':
    'A name can have up to 80 characters, can’t start or end with a period, and can’t contain \\ / : * ? " < > |',
  这份指令已不存在: 'This instruction no longer exists.',
  这份指令已在别处改过: 'This instruction was changed elsewhere.',
  已有同名的指令: 'There is already an instruction with this name.',

  // Notifications, dialogs and session notices (main.mjs)
  已完成: 'Finished',
  等待你的回答: 'Needs your input',
  执行失败: 'Failed',
  图片无效: 'This image isn’t valid.',
  '同项目还有运行中的任务，请稍后再试':
    'Another session in this folder is running. Try again when it finishes.',
  '同项目还有运行中的任务，请稍后恢复文件':
    'Another session in this folder is running. Restore files when it finishes.',
  '未能检查或恢复文件改动，只回退了对话：{error}':
    'Couldn’t check or restore file changes, so only the conversation was rewound: {error}',
  '文件恢复未完成，可以撤销回退：{error}':
    'Files weren’t fully restored. You can undo the rewind: {error}',
  '排队的消息未能发送：{error}': 'Couldn’t send the queued message: {error}',
  '服务地址已改变。请新建对话或恢复之前的地址，以免历史消息发往其他服务。':
    'The API address has changed. Start a new session or switch back to the previous address, so this session’s history isn’t sent to another service.',
  请选择回退方式: 'Choose what to rewind.',
  请等待当前操作结束: 'Wait for the current action to finish.',
  '上一轮缺少 SDK 消息 ID，无法定位分支起点':
    'Couldn’t find where to fork: the previous turn has no message ID.',
  请先预览文件变更: 'Preview the file changes first.',
  '已通过 SDK 恢复检查点文件。请刷新文件栏查看。':
    'Files were restored from the checkpoint. Refresh the file panel to see them.',
  这个对话还没有内容: 'This session has no messages yet.',
  '第一轮还没结束，没有可以分叉的内容，请直接新建会话':
    'The first turn is still running, so there is nothing to fork yet. Start a new session instead.',
  只能从一轮的结尾分叉: 'You can only fork from the end of a turn.',
  只能撤销最近一轮的文件改动: 'Only the latest turn’s file changes can be undone.',
  没有可以恢复的文件改动: 'There are no file changes to restore.',
  执行期间显示上一次的统计: 'While Claude is working, the last breakdown is shown.',
  无效的记录: 'This record isn’t valid.',
  '请选择自定义 API': 'Choose a custom API first.',
  '请先选择或添加 MCP 服务': 'Select or add an MCP server first.',
  选择信任的项目文件夹: 'Choose a project folder you trust',
  请等待文件恢复结束: 'Wait for files to finish restoring.',
  '任务未能停止，请稍后再删除': 'Couldn’t stop the session. Try deleting it again later.',
  '对话已删除，但本机会话历史未能清除：{error}':
    'Session deleted, but its local history couldn’t be cleared: {error}',
  当前无法发送: 'Can’t send right now.',
  '排队的消息太多，请先处理一些': 'Too many queued messages. Send or remove some first.',
  这条消息已经发送或移除: 'This message was already sent or removed.',
  没有可以撤销的回退: 'There’s no rewind to undo.',
  图片已不存在: 'Image no longer available',
  找不到文件: 'File not found',
  '只能预览 HTML 文件': 'Only HTML files can be previewed',
  '一次最多发送 20 张图片': 'You can send up to 20 images at a time.',
  '仅支持 PNG、JPEG、GIF 和 WebP 图片': 'Unsupported file type. Use a PNG, JPEG, GIF or WebP image.',
  '单张图片不能超过 5 MB': 'Each image must be 5 MB or smaller.',
  '请在 Bot 名称后输入任务': 'Type a task after the Bot’s name.',
  取消: 'Cancel',
  继续发送: 'Send anyway',
  '本轮 Bot 配置了不同的模型服务': 'A Bot in this turn uses a different model service',
  '部分对话历史、任务和相关文件内容会发给另一服务，回复也会带回原服务。自定义 API 地址为 {url}。确认继续？':
    'Some of the conversation history, the task and related file contents will be sent to another service, and its replies will come back here. The custom API address is {url}. Continue?',
  已取消发送: 'Sending canceled.',
  '继续操作会停止 {count} 个后台任务': (v) =>
    v.count === 1 ? 'This will stop the background task' : `This will stop ${v.count} background tasks`,
  停止并继续: 'Stop and continue',
  '已取消，后台任务继续运行': 'Canceled. The background tasks go on.',
  '退出 Kiln 会停止正在运行的后台任务': 'Quitting Kiln stops the tasks running in the background',
  关闭窗口会停止正在运行的后台任务: 'Closing the window stops the tasks running in the background',
  当前对话或文件恢复正在运行: 'This session or a file restore is still running.',
  '请输入模型和密钥，更换服务地址时需重新填写密钥':
    'Enter a model and an API key. Changing the address needs the key again.',
  文件资源管理器: 'File Explorer',
  未知的打开方式: 'Unknown app.',
  '已移到项目 {name}。Claude 记得上面的对话，之后在 {folder} 中工作。':
    'Moved to {name}. Claude remembers the conversation above and now works in {folder}.',
  '已移出项目。Claude 记得上面的对话，之后在 {folder} 中工作。':
    'Moved out of its project. Claude remembers the conversation above and now works in {folder}.',
  未知请求: 'Unknown request.',
  关闭窗口会停止所有正在运行的对话: 'Closing the window stops every running session',
  关闭窗口会停止终端里正在运行的命令: 'Closing the window stops the command running in the terminal',
  '退出 Kiln 会停止所有正在运行的对话': 'Quitting Kiln stops every running session',
  '退出 Kiln 会停止终端里正在运行的命令': 'Quitting Kiln stops the command running in the terminal',
  关闭这个终端会停止里面正在运行的命令: 'Closing this terminal stops the command running in it',
  继续运行: 'Keep running',
  停止并关闭: 'Stop and close',
  停止并退出: 'Stop and quit',

  // Bot resources and checks (bot-resources.mjs, bots.mjs)
  '无法解析 {file}': 'Couldn’t read {file}.',
  '请检查 MCP JSON 格式': 'Check the MCP JSON format.',
  'MCP 配置应为服务名称与配置的 JSON 对象':
    'MCP config should be a JSON object of server names and their settings.',
  'MCP 服务名或配置无效': 'An MCP server name or config isn’t valid.',
  '{name} 需要有效的 command 和 args': '{name} needs a valid command and args.',
  '{name} 需要 HTTP 或 SSE 服务地址': '{name} needs an HTTP or SSE server URL.',
  '{name} 的环境变量和请求头应为字符串': '{name}’s environment variables and headers must be strings.',
  '{name} 的 SKILL.md 超过 400 KB': '{name}’s SKILL.md is larger than 400 KB.',
  '无法读取 {name}': 'Couldn’t read {name}.',
  '已选 MCP 服务缺失或配置变化，请重新选择':
    'A selected MCP server is missing or has changed. Select it again.',
  'MCP 服务重名 {name}': 'Two MCP servers are named {name}.',
  '@{bot} 的 Skill 在此项目中不可用，请重新选择':
    'A skill of @{bot} isn’t available in this project. Select it again.',
  '存在已失效的工具，请检查 @{bot} 的运行配置':
    'Some tools are no longer available. Check @{bot}’s run settings.',
  '名称限 1–32 个汉字、字母、数字、下划线或短横线':
    'Names can have 1–32 letters, numbers, Chinese characters, underscores or hyphens.',
  '该 Bot 名称已存在': 'A Bot with this name already exists.',
  '请填写 1–12000 字的 Bot 职责': 'Describe the Bot’s role in 1–12,000 characters.',
  '模型 ID 不能包含空白字符，最多 160 字符':
    'Model IDs can’t contain spaces and can be up to 160 characters.',
  请选择有效的推理强度: 'Choose a valid effort.',
  运行配置无效: 'The run settings aren’t valid.',
  请检查基本信息: 'Check the basic details.',
  请检查技能与工具选择: 'Check the selected skills and tools.',
  '请填写专属 Skill 名称和内容，每项最多 10 万字':
    'Give each Bot skill a name and content, up to 100,000 characters each.',
  '专属 Skill 名称重复': 'Two Bot skills have the same name.',

  // Files (files.mjs, undo.mjs)
  请使用项目内的相对路径: 'Use a path relative to the project.',
  '无法访问项目之外的路径或 Git 内部目录': 'Paths outside the project or inside .git can’t be opened.',
  正则表达式无效: 'Invalid regular expression.',
  '文件超过 {size} MB，请在外部编辑器中查看': 'File is larger than {size} MB. Open it in an editor.',
  暂不支持该二进制格式: 'This file type can’t be previewed.',
  这一轮的改动记录已不存在: 'The record of this turn’s changes is gone.',
  '改动超过 2 MB，请在外部编辑器中查看': 'The change is larger than 2 MB. Open it in an editor.',
  这个文件没有未提交的变更: 'This file has no uncommitted changes.',
  '仅支持预览 {size} MB 以内的文件': 'Only files up to {size} MB can be previewed.',
  '备份已丢失：{file}': 'Backup is missing: {file}',

  // Sessions (store.mjs)
  '上次运行中断，可发送消息继续。': 'The last run was interrupted. Send a message to continue.',
  'Bot 已不存在': 'This Bot no longer exists.',
  请先添加项目: 'Add the project first.',
  新对话: 'New session',
  '{title}（分叉）': '{title} (fork)',
  '找不到文件夹：{folder}': 'Couldn’t find the folder: {folder}',
  找不到对话: 'Couldn’t find this session.',

  // Scheduled tasks (schedules.mjs)
  '间隔要在 {least} 分钟到 30 天之间': 'Choose an interval between {least} minutes and 30 days.',
  请选择日期和时间: 'Choose a date and time.',
  请选择时间: 'Choose a time.',
  请至少选择一天: 'Choose at least one day.',
  这个定时任务已不存在: 'This scheduled task no longer exists.',
  请填写名称: 'Enter a name.',
  请写清楚要做什么: 'Say what is to be done.',
  未知的权限模式: 'Unknown permission mode.',
  '这个时间已经过去，请换一个': 'This time has passed. Choose another one.',
  '上一次还没结束，这次没有运行': 'the run before it had not finished yet',
}

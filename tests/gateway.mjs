import { createServer } from 'node:http'
const questions = [
  {
    question: '选哪个？',
    header: '选择',
    multiSelect: false,
    options: [
      { label: '甲', description: '第一项' },
      { label: '乙', description: '第二项' },
    ],
  },
]
// A reply using the Markdown Claude writes most, to look at the conversation's typesetting.
const typesetting = [
  '这种情况挺常见的，主要有这几方面考虑：',
  '1. **冬天是淡季，开着不划算**\n年底到春节前后，来游泳的人很少。人少的时候还开着，收入覆盖不了成本。',
  '2. **恒温泳池冬天成本特别高**\n要把整池水加热，冬天的电费、燃气费是一年里最高的。',
  '## 对你有什么影响',
  '- **现在报名的话，课程会被打断**：上一两节就停一个月，前面学的动作容易生疏。\n- **开年再报更划算**：可以用 `early-bird` 价格。',
  '时间表见[官网](https://example.com/times?q=a)，也可以看 https://example.com/pool。周末照常。',
  '> 提前一周打电话确认开馆时间。',
  '| 时段 | 说明 |\n| --- | --- |\n| 上午 | `lane`：分道<br>`coach`：教练<br/>写法是 `<br>`，<b>不是</b>别的 |',
  '```mermaid\nflowchart LR\n  A[报名] --> B{开馆？}\n  B -->|是| C[上课]\n```',
  '```ts\nconst open = true\nexport default open\n```',
  '```sh\nnpm test\n```',
].join('\n\n')
export async function gateway(list = questions, expected = ['甲'], writeTarget) {
  let answered = false
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          data: [
            { id: 'claude-sonnet-4-6', display_name: 'Sonnet 4.6' },
            { id: 'claude-opus-4-6', display_name: 'Opus 4.6' },
          ],
        }),
      )
      return
    }
    if (!req.url.startsWith('/v1/messages')) {
      res.writeHead(404)
      res.end('{}')
      return
    }
    const input = JSON.parse(body)
    requests.push(input)
    if (body.includes('tool_result') && expected.every((value) => body.includes(value))) answered = true
    const last = JSON.stringify(input.messages?.at(-1) ?? '')
      .split('当前任务')
      .at(-1)
    const docs = JSON.stringify(input.system ?? '').includes('你是 @docs')
    const reply = last.includes('分别检查模块')
      ? docs
        ? '并行文档结论'
        : '并行审查结论'
      : last.includes('依次检查模块')
        ? docs
          ? '串行文档结论'
          : '串行审查结论'
        : last.includes('用是非问句回答')
          ? '改好了。要我顺便补上测试吗？'
          : last.includes('排版示例')
            ? typesetting
            : '选择已收到'
    // A prompt can ask for one file to be written: the write comes first, a line of text after it.
    const said = (m) =>
      typeof m?.content === 'string' ? m.content : (m?.content ?? []).map((b) => b.text ?? '').join('')
    const results = (m) => Array.isArray(m?.content) && m.content.some((b) => b.type === 'tool_result')
    const asked = (input.messages ?? []).findLast((m) => m.role === 'user' && !results(m))
    const target = said(asked).match(/写入测试文件 (\S+)/)?.[1]
    // Or for one to be edited, which the test refuses.
    const edit = said(asked).match(/编辑测试文件 (\S+)/)?.[1]
    // Or for a command to be left running in the background for some seconds.
    const seconds = said(asked).match(/后台运行 (\d+) 秒/)?.[1]
    // (After a stop, the next prompt comes with a notice too: that the command was cut off.)
    const told = said(asked).includes('<status>completed</status>')
    // Or for one of Kiln's own tools, with what it takes: 用工具 open_file {"path":"a.md"}
    const [, own, given] = said(asked).match(/用工具 (\w+) (\{.*\})/) ?? []
    const done = told || (target || edit || seconds || own ? results(input.messages.at(-1)) : answered)
    const block = told
      ? { type: 'text', text: '后台命令已跑完' }
      : own
        ? done
          ? { type: 'text', text: '工具用过了' }
          : {
              type: 'tool_use',
              id: 'toolu_own' + input.messages.length,
              name: 'mcp__kiln__' + own,
              input: JSON.parse(given),
            }
        : seconds
          ? done
            ? { type: 'text', text: '命令已在后台运行' }
            : {
                type: 'tool_use',
                id: 'toolu_background' + input.messages.length,
                name: 'Bash',
                input: {
                  command: said(asked).includes('报数')
                    ? `for i in $(seq ${seconds}); do echo tick $i; sleep 1; done`
                    : `sleep ${seconds}`,
                  description: '等一会儿',
                  run_in_background: true,
                },
              }
          : edit
            ? done
              ? { type: 'text', text: '编辑已处理' }
              : {
                  type: 'tool_use',
                  id: 'toolu_edit' + input.messages.length,
                  name: 'Edit',
                  input: { file_path: edit, old_string: 'example = 42', new_string: 'example = 43' },
                }
            : target
              ? done
                ? { type: 'text', text: '文件已写好' }
                : {
                    type: 'tool_use',
                    id: 'toolu_write' + input.messages.length,
                    name: 'Write',
                    input: { file_path: target, content: 'one\ntwo\n' },
                  }
              : answered
                ? { type: 'text', text: reply }
                : writeTarget
                  ? {
                      type: 'tool_use',
                      id: 'toolu_test',
                      name: 'Write',
                      input: { file_path: writeTarget, content: 'checkpoint test\n' },
                    }
                  : {
                      type: 'tool_use',
                      id: 'toolu_test',
                      name: 'AskUserQuestion',
                      input: { questions: list },
                    }
    // A prompt can ask for a slow answer, which leaves time to say something more meanwhile.
    if (said(asked).includes('慢速回答')) await new Promise((resolve) => setTimeout(resolve, 2500))
    const stop_reason = done ? 'end_turn' : 'tool_use'
    const msg = {
      id: 'msg_test' + Number(done),
      model: input.model,
      role: 'assistant',
      type: 'message',
      usage: { input_tokens: 25, output_tokens: 10 },
      content: [],
      stop_reason: null,
      stop_sequence: null,
    }
    if (!input.stream) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ...msg, content: [block], stop_reason }))
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const emit = (type, extra = {}) =>
      res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...extra }) + '\n\n')
    emit('message_start', { message: msg })
    emit('content_block_start', {
      index: 0,
      content_block: done ? { type: 'text', text: '' } : { ...block, input: {} },
    })
    emit('content_block_delta', {
      index: 0,
      delta: done
        ? { type: 'text_delta', text: block.text }
        : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
    })
    emit('content_block_stop', { index: 0 })
    emit('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 10 } })
    emit('message_stop')
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, requests, url: 'http://127.0.0.1:' + server.address().port }
}

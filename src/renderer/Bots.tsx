import type React from 'react'
import { useState, useEffect } from 'react'
import {
  Bot,
  Check,
  BookOpen,
  Settings2,
  Blocks,
  Sparkles,
  ChevronRight,
  Plus,
  Trash2,
} from 'lucide-react'
import {
  Alert,
  AutoComplete,
  Button,
  Card,
  Checkbox,
  Collapse,
  Flex,
  Form,
  Input,
  Popconfirm,
  Radio,
  Segmented,
  Select,
  Space,
  Tabs,
  Tag,
  Typography,
} from 'antd'
import { Mark } from './Markdown'
import { call, pretty, type Chat, type Item, type BotProfile } from './types'
import { t } from './i18n'

// The prompts become the Bot's persona, which Claude reads, so they stay Chinese in every language.
const templates = [
  {
    name: 'review',
    label: t('代码审查'),
    // i18n: zh — part of the Bot's prompt
    prompt:
      '审查指定代码及相关变更，优先定位可复现的缺陷和回归风险。按严重程度列出文件、行号、原因和修复建议。如果没有发现问题，说明检查范围和未验证的部分。未经要求不修改文件。',
  },
  {
    name: 'test',
    label: t('测试'),
    // i18n: zh — part of the Bot's prompt
    prompt:
      '阅读项目现有的测试约定，围绕用户要求补充回归测试，覆盖关键路径和边界条件。运行相关测试并报告实际结果。',
  },
  {
    name: 'docs',
    label: t('文档'),
    // i18n: zh — part of the Bot's prompt
    prompt: '根据仓库中的实现更新技术文档，沿用现有写作风格。核实命令、配置和示例，标出仍需确认的内容。',
  },
]
export function BotBadge({ name, avatar }: { name: string; avatar?: string }) {
  return (
    <Tag className="botBadge" icon={avatar ? <span>{avatar}</span> : <Bot />}>
      @{name}
    </Tag>
  )
}
// The line above a Bot's part of the conversation: which Bot, on which model, in what state.
export function Byline({ children }: { children: React.ReactNode }) {
  return (
    <Flex align="center" gap={8} className="byline">
      {children}
    </Flex>
  )
}
export const states: Record<string, string> = {
  queued: t('等待中'),
  waiting: t('待确认'),
  busy: t('执行中'),
  done: t('已完成'),
  error: t('失败'),
  skipped: t('已跳过'),
  idle: t('已停止'),
}
export function RunHeader({
  bot,
  groups,
  index,
}: {
  bot: NonNullable<Item['author']>
  groups: Item[][]
  index: number
}) {
  const run = groups
    .slice(0, index)
    .reverse()
    .find((g) => g[0].kind === 'user')?.[0]
    .runs?.find((r) => r.id === bot.id)
  return (
    <Byline>
      <BotBadge {...bot} />
      <Typography.Text type="secondary">{pretty(run?.model) || run?.model}</Typography.Text>
      <Typography.Text type={run?.state === 'error' ? 'danger' : 'secondary'}>
        {states[run?.state || '']}
      </Typography.Text>
    </Byline>
  )
}

type Entry = { id: string; name: string; source: string; content?: string; detail?: string }
type Catalog = { skills: Entry[]; servers: Entry[]; tools: string[]; warnings: string[]; custom: string }
const toggled = (list: string[], key: string) =>
  list.includes(key) ? list.filter((v) => v !== key) : [...list, key]
// Skills or MCP servers found in the user's and the project's Claude Code configuration.
function Resources({
  entries,
  chosen,
  change,
}: {
  entries: Entry[]
  chosen: string[]
  change: (v: string[]) => void
}) {
  return (
    <Flex vertical gap={6} className="resources">
      {entries.map((e) => (
        <Card size="small" key={e.id}>
          <Checkbox checked={chosen.includes(e.id)} onChange={() => change(toggled(chosen, e.id))}>
            {e.name} <Tag>{t(e.source + '##source')}</Tag>
          </Checkbox>
          {e.detail && (
            <Typography.Text type="secondary" ellipsis className="detail">
              {e.detail}
            </Typography.Text>
          )}
          {e.content && (
            <Collapse
              ghost
              size="small"
              items={[{ key: 'md', label: t('查看 SKILL.md'), children: <pre>{e.content}</pre> }]}
            />
          )}
        </Card>
      ))}
      {chosen
        .filter((id) => !entries.some((e) => e.id === id))
        .map((id) => (
          <Alert
            key={id}
            type="warning"
            showIcon
            title={t('此项目缺少已选配置 {id}', { id })}
            action={
              <Button size="small" onClick={() => change(toggled(chosen, id))}>
                {t('移除')}
              </Button>
            }
          />
        ))}
    </Flex>
  )
}
const efforts = ['low', 'medium', 'high', 'xhigh', 'max'].map((value, i) => ({
  value,
  label: [t('低'), t('中'), t('高'), t('很高'), t('最高')][i],
}))
const statuses: Record<string, string> = {
  connected: t('已连接'),
  failed: t('失败'),
  pending: t('连接超时'),
  disabled: t('已禁用'),
  'needs-auth': t('需要登录'),
}

export function BotEditor({
  bot,
  done,
  close,
  models,
  chat,
}: {
  bot: BotProfile | null
  done: (bots: BotProfile[]) => void
  close: () => void
  models: string[]
  chat?: Chat
}) {
  const [profile, set] = useState<BotProfile>(
    bot ?? { id: '', name: '', prompt: '', effort: '', model: '' },
  )
  const {
    avatar = '',
    name,
    prompt,
    model,
    effort,
    tools = null,
    skills = [],
    servers = [],
    ownSkills = [],
    provider = '',
    mode = '',
  } = profile
  const [page, select] = useState('basic')
  const [catalog, loaded] = useState<Catalog>()
  const [custom, json] = useState('')
  const [preview, show] = useState(false)
  const [saving, wait] = useState(false)
  const [checking, check] = useState(false)
  const [error, fail] = useState('')
  const [results, report] = useState<{ name: string; status: string; tools: string[] }[]>([])
  const [choices, setChoices] = useState(models)
  function patch(v: Partial<BotProfile>) {
    set({ ...profile, ...v })
    fail('')
    if ('servers' in v || 'provider' in v) report([])
  }
  useEffect(() => {
    call('botResources', chat?.id, bot?.id)
      .then((res: Catalog) => {
        loaded(res)
        json(res.custom)
      })
      .catch((e) => fail(e.message))
  }, [])
  async function test() {
    check(true)
    fail('')
    report([])
    try {
      report(await call('checkServers', chat?.id, provider, servers, custom))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      check(false)
    }
  }
  async function commit(remove = false) {
    wait(true)
    try {
      done(remove ? await call('deleteBot', bot!.id) : await call('saveBot', { ...profile, custom }))
    } catch (e) {
      fail((e as Error).message)
      wait(false)
    }
  }
  const all = catalog?.tools ?? []
  const ready = !!name.trim() && !!prompt.trim() && !!catalog && !saving && !checking
  const warnings = catalog?.warnings.map((w) => <Alert key={w} type="warning" title={w} />)
  const basic = (
    <Form layout="vertical" component="div">
      {!bot && (
        <Form.Item label={t('从模板开始')}>
          <Space wrap>
            {templates.map((t) => (
              <Button
                key={t.name}
                type={prompt === t.prompt ? 'primary' : 'default'}
                onClick={() => patch({ name: t.name, prompt: t.prompt, display: t.label })}
              >
                {t.label}
              </Button>
            ))}
          </Space>
        </Form.Item>
      )}
      <Form.Item label={t('头像')}>
        <Radio.Group
          optionType="button"
          value={avatar}
          onChange={(e) => patch({ avatar: e.target.value })}
          options={['', '🎨', '💻', '🔎', '🧪', '📐', '📚', '🦊'].map((v) => ({
            value: v,
            label: v || <Bot />,
            title: v || t('默认头像'),
          }))}
        />
      </Form.Item>
      <Flex gap={16}>
        <Form.Item label={t('显示名称')} htmlFor="bot-display" className="grow">
          <Input
            id="bot-display"
            autoFocus
            maxLength={48}
            placeholder={t('例如 前端专家')}
            value={profile.display || ''}
            onChange={(e) => patch({ display: e.target.value })}
          />
        </Form.Item>
        <Form.Item label={t('调用标识')} htmlFor="bot-name" className="grow">
          <Input
            id="bot-name"
            prefix="@"
            maxLength={32}
            value={name}
            placeholder="frontend"
            onChange={(e) => patch({ name: e.target.value })}
          />
        </Form.Item>
      </Flex>
      <Form.Item
        label={t('简介')}
        htmlFor="bot-description"
        extra={t('在当前对话中输入 @{name} 调用。只有你主动提及时才会生效。', {
          name: name || t('标识'),
        })}
      >
        <Input
          id="bot-description"
          maxLength={160}
          value={profile.description || ''}
          placeholder={t('在 @ 列表中展示它擅长的工作')}
          onChange={(e) => patch({ description: e.target.value })}
        />
      </Form.Item>
      <Button icon={<Sparkles />} iconPlacement="start" onClick={() => select('role')}>
        {prompt ? t('查看人格定义') : t('继续填写人格定义')}
        <ChevronRight />
      </Button>
    </Form>
  )
  const role = (
    <Flex vertical gap={10}>
      <Flex align="center" gap={8}>
        <Typography.Text strong className="grow">
          {t('人格与工作方式')}
        </Typography.Text>
        <Segmented
          value={preview ? 'preview' : 'edit'}
          onChange={(v) => show(v === 'preview')}
          options={[
            { value: 'edit', label: t('编辑') },
            { value: 'preview', label: t('预览') },
          ]}
        />
      </Flex>
      <Typography.Text type="secondary">
        {t('用 Markdown 描述角色、工作流程、输出规范和行为边界。')}
      </Typography.Text>
      {preview ? (
        <Card size="small" className="persona">
          <Mark text={prompt || t('还没有填写人格。')} />
        </Card>
      ) : (
        <Input.TextArea
          aria-label={t('人格定义')}
          autoFocus
          showCount
          autoSize={{ minRows: 14, maxRows: 28 }}
          maxLength={12000}
          value={prompt}
          placeholder={t('# 角色\n你是…\n\n## 工作方式\n- …\n\n## 输出格式\n- …')}
          onChange={(e) => patch({ prompt: e.target.value })}
        />
      )}
    </Flex>
  )
  const run = (
    <Form layout="vertical" component="div">
      <Flex gap={16}>
        <Form.Item label={t('权限模式')} className="grow">
          <Select
            value={mode}
            onChange={(v) => patch({ mode: v })}
            options={[
              { value: '', label: t('跟随对话') },
              { value: 'default', label: t('默认审批') },
              { value: 'plan', label: t('计划模式') },
            ]}
          />
        </Form.Item>
      </Flex>
      <Flex gap={16}>
        <Form.Item label={t('模型 ID')} htmlFor="bot-model" className="grow">
          <AutoComplete
            id="bot-model"
            value={model}
            placeholder={t('跟随服务或对话')}
            options={choices.map((m) => ({ value: m }))}
            filterOption={(input, option) => !!option?.value.includes(input.trim())}
            onChange={(v) => patch({ model: v })}
          />
        </Form.Item>
        <Form.Item label={t('推理强度')} className="grow">
          <Select
            value={effort}
            onChange={(v) => patch({ effort: v })}
            options={[{ value: '', label: t('跟随对话') }, ...efforts]}
          />
        </Form.Item>
      </Flex>
      <Form.Item extra={t('当前对话的计划模式优先。切换服务会在发送前请求确认。')}>
        {chat && (
          <Button
            onClick={async () => {
              try {
                setChoices(await call('botModels', chat.id, provider))
                fail('')
              } catch (e) {
                fail((e as Error).message)
              }
            }}
          >
            {t('获取可用模型')}
          </Button>
        )}
      </Form.Item>
      <Flex align="center" gap={8} className="toolbar">
        <Typography.Text strong className="grow">
          {t('内置工具')}
        </Typography.Text>
        <Button
          size="small"
          type={tools === null ? 'primary' : 'default'}
          onClick={() => patch({ tools: null })}
        >
          {t('默认')}
        </Button>
        <Button
          size="small"
          onClick={() => patch({ tools: ['Read', 'Grep', 'Glob', 'AskUserQuestion'] })}
        >
          {t('只读组合')}
        </Button>
        <Button size="small" onClick={() => patch({ tools: [] })}>
          {t('清空')}
        </Button>
      </Flex>
      <Checkbox.Group
        className="tools"
        value={tools ?? all}
        options={all}
        onChange={(v) => patch({ tools: v as string[] })}
      />
    </Form>
  )
  const skillPage = (
    <Flex vertical gap={10}>
      <Typography.Text strong>{t('已有 Skills')}</Typography.Text>
      <Typography.Text type="secondary">
        {t('从用户和当前项目的 .claude/skills 读取。勾选后，每次调用都会带上所选技能的 Markdown 内容。')}
      </Typography.Text>
      <Resources
        entries={catalog?.skills ?? []}
        chosen={skills}
        change={(skills) => patch({ skills })}
      />
      {catalog && !catalog.skills.length && (
        <Typography.Text type="secondary">
          {t('未发现可用的 SKILL.md，可在下方直接编写。')}
        </Typography.Text>
      )}
      <Flex align="center" className="toolbar">
        <Typography.Text strong className="grow">
          {t('专属 Skills')}
        </Typography.Text>
        <Button
          size="small"
          icon={<Plus />}
          onClick={() => patch({ ownSkills: [...ownSkills, { name: '', content: '' }] })}
        >
          {t('添加 Skill')}
        </Button>
      </Flex>
      {ownSkills.map((entry, i) => {
        const edit = (v: Partial<typeof entry>) =>
          patch({ ownSkills: ownSkills.map((s, j) => (j === i ? { ...s, ...v } : s)) })
        return (
          <Card
            size="small"
            key={i}
            title={
              <Input
                variant="borderless"
                value={entry.name}
                placeholder={t('Skill 名称')}
                onChange={(e) => edit({ name: e.target.value })}
              />
            }
            extra={
              <Button
                type="text"
                size="small"
                onClick={() => patch({ ownSkills: ownSkills.filter((_, j) => j !== i) })}
              >
                {t('移除')}
              </Button>
            }
          >
            <Input.TextArea
              autoSize={{ minRows: 4, maxRows: 16 }}
              value={entry.content}
              placeholder={t('编写或粘贴 SKILL.md')}
              onChange={(e) => edit({ content: e.target.value })}
            />
          </Card>
        )
      })}
      {warnings}
    </Flex>
  )
  const mcp = (
    <Flex vertical gap={10}>
      <Typography.Text strong>{t('已有 MCP 服务')}</Typography.Text>
      <Typography.Text type="secondary">
        {t('只加载选中的服务和下方专属配置。测试或调用时会启动服务，请确认来源可信。')}
      </Typography.Text>
      <Resources
        entries={catalog?.servers ?? []}
        chosen={servers}
        change={(servers) => patch({ servers })}
      />
      {catalog && !catalog.servers.length && (
        <Typography.Text type="secondary">
          {t('未在 Claude Code 的用户或项目配置中发现服务。')}
        </Typography.Text>
      )}
      <Form layout="vertical" component="div">
        <Form.Item
          label={t('专属 MCP 配置 · JSON')}
          htmlFor="bot-mcp"
          extra={t('支持 stdio、HTTP 和 SSE。专属配置在本机加密保存。')}
        >
          <Input.TextArea
            id="bot-mcp"
            className="code"
            spellCheck={false}
            autoSize={{ minRows: 6, maxRows: 20 }}
            value={custom}
            placeholder={
              '{\n  "mcpServers": {\n    "docs": { "type": "http", "url": "https://example.com/mcp" }\n  }\n}'
            }
            onChange={(e) => {
              json(e.target.value)
              report([])
            }}
          />
        </Form.Item>
      </Form>
      <Button disabled={!chat} loading={checking} onClick={test} className="start">
        {checking ? t('正在连接…') : chat ? t('测试连接并查看工具') : t('打开项目后可测试连接')}
      </Button>
      {results.map((r) => (
        <Card
          size="small"
          key={r.name}
          title={r.name}
          extra={<Tag>{statuses[r.status] ?? r.status}</Tag>}
        >
          <Typography.Text type="secondary">{r.tools.join(' · ') || t('没有工具')}</Typography.Text>
        </Card>
      ))}
      {warnings}
    </Flex>
  )
  return (
    <div className="botEditor">
      <Tabs
        tabPlacement="start"
        activeKey={page}
        onChange={(k) => {
          select(k)
          fail('')
        }}
        items={[
          { key: 'basic', label: t('基本信息'), icon: <Bot />, children: basic },
          { key: 'role', label: t('人格定义'), icon: <Sparkles />, children: role },
          { key: 'run', label: t('运行配置'), icon: <Settings2 />, children: run },
          { key: 'skills', label: 'Skills', icon: <BookOpen />, children: skillPage },
          { key: 'mcp', label: t('MCP 服务'), icon: <Blocks />, children: mcp },
        ]}
      />
      {error && <Alert type="error" showIcon title={error} />}
      <Flex align="center" gap={8} className="footer">
        {bot && (
          <Popconfirm
            title={t('删除 @{name}？', { name: bot.name })}
            description={t('删除后将不能再提及它，历史消息会保留。')}
            okText={t('确认删除')}
            okButtonProps={{ danger: true, loading: saving }}
            onConfirm={() => commit(true)}
          >
            <Button danger type="text" icon={<Trash2 />}>
              {t('删除')}
            </Button>
          </Popconfirm>
        )}
        <span className="grow" />
        <Typography.Text type="secondary">
          {!name.trim() ? t('请填写调用标识') : !prompt.trim() ? t('请填写人格定义') : ''}
        </Typography.Text>
        <Button onClick={close}>{t('取消')}</Button>
        <Button type="primary" icon={<Check />} disabled={!ready} onClick={() => commit()}>
          {bot ? t('保存更改') : t('创建 Bot')}
        </Button>
      </Flex>
    </div>
  )
}

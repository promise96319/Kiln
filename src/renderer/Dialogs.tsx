import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Button, Flex, Modal as AntModal, Radio, Segmented, Spin, Switch, Typography } from 'antd'
import { PanelLeft } from 'lucide-react'
import { call, report, save, type Chat, type Item, type Settings } from './types'
import { t, language, languages, chooseLanguage } from './i18n'
import { InstructionList } from './Instructions'
// The settings page and the rewind dialog.
type Section = 'general' | 'instructions' | 'permissions' | 'cli'
type Look = NonNullable<Settings['look']>
const Row = ({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) => (
  <div className="prefRow">
    <span className="grow">
      <span className="prefLabel">{label}</span>
      {help && <span className="prefHelp">{help}</span>}
    </span>
    {children}
  </div>
)
// Settings: a page with its sections on the left, as in Claude desktop. Every change applies at once.
export function SettingsPage({
  settings,
  update,
  side,
  showSide,
  instructions,
  askInstruction,
}: {
  settings: Settings
  update: (s: Settings) => void
  side: boolean
  showSide: () => void
  // Set to start at the instructions, at the one it names if any.
  instructions?: { name?: string }
  askInstruction: ReactNode
}) {
  const [section, open] = useState<Section>(instructions ? 'instructions' : 'general')
  const prefs = (v: object) => call('prefs', v).then(update).catch(report)
  const sections: [Section, string][] = [
    ['general', t('通用')],
    ['instructions', t('指令')],
    ['permissions', t('权限')],
    ['cli', 'Claude Code'],
  ]
  return (
    <div className="center settings">
      <Flex component="header" className="head" align="center" gap={4}>
        {!side && <Button type="text" title={t('显示侧栏')} icon={<PanelLeft />} onClick={showSide} />}
        <Typography.Text strong className="title">
          {t('设置')}
        </Typography.Text>
      </Flex>
      <div className="body">
        <div className="scroll">
          <div className="prefsLayout">
            <nav className="prefsNav" aria-label={t('设置')}>
              {sections.map(([key, name]) => (
                <button key={key} className={section === key ? 'on' : ''} onClick={() => open(key)}>
                  {name}
                </button>
              ))}
            </nav>
            <section className="prefsPane">
              {section === 'general' && (
                <>
                  <h2>{t('通用')}</h2>
                  <div className="prefGroup">
                    <Row
                      label={t('语言')}
                      help={t('切换语言后窗口会重新加载。Claude 的回复语言不受影响。')}
                    >
                      <Segmented<string>
                        className="language"
                        aria-label={t('语言')}
                        value={language()}
                        onChange={chooseLanguage}
                        options={languages.map((l) => ({ value: l.value, label: l.label }))}
                      />
                    </Row>
                    <Row label={t('外观')}>
                      <Segmented<Look>
                        className="look"
                        aria-label={t('外观')}
                        value={settings.look}
                        onChange={(look) => prefs({ look })}
                        options={[
                          { value: 'system', label: t('跟随系统') },
                          { value: 'light', label: t('亮色') },
                          { value: 'dark', label: t('暗色') },
                        ]}
                      />
                    </Row>
                    <Row
                      label={t('系统通知')}
                      help={t('Kiln 不在前台时，对话完成、出错或等待回答会弹出通知。')}
                    >
                      <Switch
                        aria-label={t('系统通知')}
                        checked={!settings.quiet}
                        onChange={(on) => prefs({ quiet: !on })}
                      />
                    </Row>
                  </div>
                </>
              )}
              {section === 'instructions' && (
                <InstructionList start={instructions?.name} ask={askInstruction} />
              )}
              {section === 'permissions' && (
                <>
                  <h2>{t('权限')}</h2>
                  <div className="prefGroup">
                    <Row
                      label={t('允许「跳过权限」模式')}
                      help={t('开启后可在权限模式里选择它。该模式下 Claude 的所有操作都不再询问。')}
                    >
                      <Switch
                        aria-label={t('允许「跳过权限」模式')}
                        checked={!!settings.bypass}
                        onChange={(on) => prefs({ bypass: on })}
                      />
                    </Row>
                  </div>
                </>
              )}
              {section === 'cli' && (
                <>
                  <h2>Claude Code</h2>
                  <div className="prefGroup">
                    <Row
                      label={settings.cli ? t('已检测到本机 Claude Code') : t('未找到本机 Claude Code')}
                      help={
                        settings.cli ? (
                          <code className="path">{settings.cli}</code>
                        ) : (
                          t('请安装后重启 Kiln。')
                        )
                      }
                    >
                      <span className={'dot ' + (settings.cli ? 'ok' : 'missing')} />
                    </Row>
                    <Row
                      label={t('在 Chrome 中操作网页')}
                      help={t(
                        'Claude 会用你平时的 Chrome 和登录状态。需要先装好 Claude in Chrome 扩展。改动从下一条消息起生效。',
                      )}
                    >
                      <Switch
                        aria-label={t('在 Chrome 中操作网页')}
                        checked={!!settings.chrome}
                        onChange={(on) => prefs({ chrome: on })}
                      />
                    </Row>
                  </div>
                  <p className="prefNote">
                    {t('使用本机登录和项目配置。请只打开信任的项目，项目设置可能包含可执行的钩子。')}
                  </p>
                </>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
type Preview = { filesChanged?: string[]; insertions?: number; deletions?: number }
export function Rewind({
  chat,
  close,
  activate,
  start,
}: {
  chat: Chat
  close: () => void
  activate: (c: Chat) => void
  // A turn already picked elsewhere, such as the composer's rewind list.
  start?: Item
}) {
  const turns = chat.events.filter((e) => e.kind === 'user' && e.checkpoint).reverse()
  const [selected, choose] = useState<Item>()
  const [preview, set] = useState<Preview>()
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [applying, apply] = useState(false)
  const [mode, select] = useState('chat')
  const [done, finish] = useState(false)
  useEffect(() => {
    if (start) void inspect(start)
  }, [])
  const changed = preview?.filesChanged ?? []
  const index = selected ? chat.events.indexOf(selected) : -1
  const canBranch =
    index === 0 ||
    !!chat.events
      .slice(0, index)
      .reverse()
      .find((e) => e.kind === 'user')?.tail
  async function inspect(turn: Item) {
    choose(turn)
    set(undefined)
    fail('')
    wait(true)
    select('chat')
    try {
      set(await call('rewind', chat.id, turn.checkpoint, 'preview'))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function confirm() {
    apply(true)
    fail('')
    try {
      const result = await call('rewind', chat.id, selected?.checkpoint, mode, preview)
      if (result?.chat) {
        save('draft:' + result.chat.id, result.draft)
        activate(result.chat)
      } else finish(true)
    } catch (e) {
      fail((e as Error).message)
      set(undefined)
      select('chat')
    } finally {
      apply(false)
    }
  }
  // Restoring the conversation needs the previous turn's message ID; restoring files needs changes.
  const modes = [
    canBranch && { value: 'chat', label: t('只恢复对话，保留当前文件') },
    !!changed.length && { value: 'files', label: t('只恢复文件') },
    !!changed.length && canBranch && { value: 'both', label: t('恢复对话和文件') },
  ].filter((m) => !!m)
  const footer = done ? (
    <Button type="primary" onClick={close}>
      {t('完成')}
    </Button>
  ) : selected ? (
    <>
      <Button disabled={pending || applying} onClick={() => choose(undefined)}>
        {t('返回')}
      </Button>
      <span className="grow" />
      <Button
        type="primary"
        loading={applying}
        disabled={pending || (!canBranch && mode !== 'files')}
        onClick={confirm}
      >
        {applying ? t('正在恢复…') : mode === 'chat' ? t('创建对话分支') : t('确认恢复文件')}
      </Button>
    </>
  ) : null
  return (
    <AntModal
      open
      title={t('回退到提问之前')}
      width={560}
      rootClassName="rewindModal ownKeys"
      maskClosable={!applying}
      keyboard={!applying}
      closable={!applying}
      onCancel={close}
      footer={footer}
    >
      {done ? (
        <p>{t('已恢复检查点文件，对话保持不变。请刷新文件栏查看。')}</p>
      ) : !selected ? (
        <>
          <p>
            {turns.length
              ? t('选择要重新开始的那一轮。原对话会保留。')
              : t('还没有可用的检查点。更新前的消息没有记录检查点，请从下一轮提问开始使用。')}
          </p>
          <div className="turns">
            {turns.map((turn, i) => (
              <Button
                type="text"
                block
                key={turn.checkpoint}
                title={turn.text}
                onClick={() => inspect(turn)}
              >
                <Typography.Text type="secondary">#{turns.length - i}</Typography.Text>
                <Typography.Text ellipsis>{turn.text}</Typography.Text>
              </Button>
            ))}
          </div>
        </>
      ) : (
        <>
          <Typography.Title level={5} ellipsis={{ tooltip: selected.text }}>
            {selected.text}
          </Typography.Title>
          {pending ? (
            <p>
              <Spin size="small" /> {t('正在检查文件变更…')}
            </p>
          ) : (
            <p>
              {changed.length
                ? t('将恢复 {count} 个文件，可能覆盖后续编辑或删除新文件。', { count: changed.length })
                : selected.away
                  ? t('这条消息发送时，会话还在别的文件夹里，所以不恢复文件。')
                  : preview
                    ? t('SDK 未发现可恢复的文件变更。')
                    : ''}
            </p>
          )}
          {!!changed.length && <pre className="changedFiles">{changed.join('\n')}</pre>}
          {error && <Alert type="error" showIcon title={error} />}
          {!canBranch && <Alert type="info" title={t('上一轮没有记录消息 ID，无法从这里恢复对话。')} />}
          {!!modes.length && (
            <Radio.Group
              vertical
              disabled={applying}
              value={mode}
              onChange={(e) => select(e.target.value)}
              options={modes}
            />
          )}
          <p>
            {t(
              '恢复对话会创建分支，把选中的提问放回输入框。文件仅限 SDK 追踪的编辑，不保证撤销终端命令。',
            )}
          </p>
        </>
      )}
    </AntModal>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Checkbox, Empty, Flex, Input, Popconfirm, Spin, Switch, Typography } from 'antd'
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { basename, call, report, type Instruction } from './types'
import { t } from './i18n'
// The user's own instructions for Claude (instructions.mjs): the section of the settings where they are
// written, and the list in the file panel where a project picks those it needs.

// Read again when Claude has changed them, and on coming back to the window, as they are plain files that
// can change elsewhere.
function useInstructions() {
  const [list, set] = useState<Instruction[]>()
  const reload = () => call('instructions').then(set).catch(report)
  useEffect(() => {
    void reload()
    window.addEventListener('focus', reload)
    const off = window.desktop.instructions(reload)
    return () => {
      window.removeEventListener('focus', reload)
      off()
    }
  }, [])
  // Makes a change, then shows what there is now.
  const change = (op: string, ...args: unknown[]) =>
    call(op, ...args)
      .catch(report)
      .then(reload)
  // Picks one for a project, or with null for every one. It shows at once.
  const use = (name: string, root: string | null, on: boolean) => {
    set((now) =>
      now?.map((i) => {
        if (i.name !== name) return i
        if (root === null) return { ...i, all: on }
        const others = i.projects.filter((r) => r !== root)
        return { ...i, projects: on ? [...others, root] : others }
      }),
    )
    return change('instructionUse', name, root, on)
  }
  return { list, set, reload, change, use }
}

// ask: where Claude is told to write one.
export function InstructionList({ start, ask }: { start?: string; ask: ReactNode }) {
  const { list, set, reload, change, use } = useInstructions()
  const [open, show] = useState(start)
  // Counts the times one was opened. It stays the same as the one open gets another name.
  const [visit, enter] = useState(0)
  const found = list?.find((i) => i.name === open)
  const create = () =>
    call('instructionCreate')
      .then(async (made: Instruction) => {
        await reload()
        enter((n) => n + 1)
        show(made.name)
      })
      .catch(report)
  if (!list) return <Spin className="loading" />
  if (found)
    return (
      <Editor
        key={visit}
        item={found}
        fresh={open !== start && !found.text}
        back={() => {
          show(undefined)
          void reload()
        }}
        renamed={async (name) => {
          const now = await call('instructions')
          set(now)
          show(name)
        }}
        use={(on) => use(found.name, null, on)}
        remove={() => change('instructionRemove', found.name).then(() => show(undefined))}
      />
    )
  const places = (i: Instruction) =>
    i.projects.map((root) => (root ? basename(root) : t('无项目'))).join('\n')
  return (
    <>
      <Flex align="center" className="instructionsHead">
        <h2 className="grow">{t('指令')}</h2>
        <Button icon={<Plus />} onClick={create}>
          {t('新建指令')}
        </Button>
      </Flex>
      {ask}
      {list.length ? (
        <div className="prefGroup">
          {list.map((i) => (
            <div key={i.name} className="prefRow">
              <button
                type="button"
                className="instruction grow"
                onClick={() => {
                  enter((n) => n + 1)
                  show(i.name)
                }}
              >
                <span className="prefLabel">{i.name}</span>
                <span className="prefHelp" title={i.all ? undefined : places(i)}>
                  {i.all
                    ? t('所有项目都用')
                    : i.projects.length
                      ? t('{count} 个项目在用', { count: i.projects.length })
                      : t('还没有项目使用')}
                </span>
              </button>
              <Switch
                aria-label={t('{name}：所有项目都用', { name: i.name })}
                title={t('所有项目都用')}
                checked={i.all}
                onChange={(on) => use(i.name, null, on)}
              />
            </div>
          ))}
        </div>
      ) : (
        <Empty
          className="instructionsNone"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={t(
            '把常用的说明写在这里，比如服务器怎么连、GitLab 怎么用，以后就不用再对 Claude 讲一遍。',
          )}
        />
      )}
      <p className="prefNote">
        {t(
          '打开开关，所有项目都用；只给某个项目用的，在那个项目的文件面板里勾选。改动从下一条消息起生效。',
        )}
      </p>
      <p className="prefNote">{t('内容会随消息发给 Claude，请不要写密码和令牌。')}</p>
    </>
  )
}

function Editor({
  item,
  fresh,
  back,
  renamed,
  use,
  remove,
}: {
  item: Instruction
  // Just made: its name comes first.
  fresh: boolean
  back: () => void
  renamed: (name: string) => Promise<void>
  use: (on: boolean) => void
  remove: () => void
}) {
  const [name, title] = useState(item.name)
  // The name it is kept under, for a save that comes after a change of it.
  const kept = useRef(item.name)
  const [text, write] = useState(item.text)
  // The file differs from what was read here: whose text stays is for the user to say.
  const [clash, meet] = useState(false)
  // What the file holds as far as is known here, and what it is to hold.
  const base = useRef(item.text)
  const wanted = useRef(item.text)
  const work = useRef<Promise<unknown>>(Promise.resolve())
  const timer = useRef<number>(undefined)
  // One save after another, each with the latest text.
  const save = () => {
    clearTimeout(timer.current)
    work.current = work.current.then(async () => {
      const next = wanted.current
      if (next === base.current) return
      try {
        await call('instructionWrite', kept.current, next, base.current)
        base.current = next
      } catch (e) {
        const now = ((await call('instructions').catch(() => [])) as Instruction[]).find(
          (i) => i.name === kept.current,
        )
        if (now && now.text !== base.current) meet(true)
        else report(e)
      }
    })
    return work.current
  }
  // Saved as it is written, and when leaving in any way.
  useEffect(() => {
    const leave = () => void save()
    window.addEventListener('blur', leave)
    return () => {
      window.removeEventListener('blur', leave)
      void save()
    }
  }, [])
  // Changed elsewhere while nothing was being written here.
  useEffect(() => {
    if (item.text === base.current) return
    if (wanted.current === base.current) {
      base.current = wanted.current = item.text
      write(item.text)
    }
  }, [item.text])
  async function settle(mine: boolean) {
    const now = ((await call('instructions')) as Instruction[]).find((i) => i.name === item.name)
    if (!now) return back()
    base.current = now.text
    if (!mine) write((wanted.current = now.text))
    meet(false)
    if (mine) await save()
  }
  const rename = async () => {
    const next = name.trim()
    if (next === item.name) return title(next)
    await save()
    await call('instructionRename', item.name, next).then(
      (made: Instruction) => {
        kept.current = made.name
        title(made.name)
        return renamed(made.name)
      },
      (e) => {
        report(e)
        title(item.name)
      },
    )
  }
  return (
    <div className="instructionEditor">
      <Flex align="center" gap={8}>
        <Button
          type="text"
          title={t('返回全部指令')}
          icon={<ArrowLeft />}
          onClick={() => void save().then(back)}
        />
        <Input
          className="grow"
          variant="borderless"
          aria-label={t('指令名称')}
          maxLength={80}
          autoFocus={fresh}
          onFocus={(e) => fresh && e.target.select()}
          value={name}
          onChange={(e) => title(e.target.value)}
          onBlur={() => void rename()}
          onPressEnter={(e) => !e.nativeEvent.isComposing && e.currentTarget.blur()}
        />
        <Popconfirm
          title={t('删除“{name}”？', { name: item.name })}
          description={t('文件会移到废纸篓，用到它的项目不再使用它。')}
          okText={t('删除')}
          okButtonProps={{ danger: true }}
          onConfirm={async () => {
            wanted.current = base.current
            await work.current
            remove()
          }}
        >
          <Button danger type="text" title={t('删除指令')} icon={<Trash2 />} />
        </Popconfirm>
      </Flex>
      {clash && (
        <Flex className="instructionClash" align="center" gap={8} wrap>
          <span className="grow">{t('这份指令已在别处改过，你在这里的修改还没有保存。')}</span>
          <Button size="small" onClick={() => settle(false).catch(report)}>
            {t('用别处的')}
          </Button>
          <Button size="small" onClick={() => settle(true).catch(report)}>
            {t('用这里的')}
          </Button>
        </Flex>
      )}
      <Input.TextArea
        aria-label={t('指令内容')}
        autoSize={{ minRows: 16 }}
        placeholder={t(
          '用自己的话写就行，支持 Markdown。例如：\n\n测试机：test.example.com，用本机密钥登录。\n多人共用，只动自己的容器。',
        )}
        value={text}
        onChange={(e) => {
          write((wanted.current = e.target.value))
          clearTimeout(timer.current)
          if (!clash) timer.current = window.setTimeout(save, 600)
        }}
      />
      <Flex className="instructionUse" align="center" gap={12}>
        <span className="grow">{t('所有项目都用')}</span>
        <Switch aria-label={t('所有项目都用')} checked={item.all} onChange={use} />
      </Flex>
      <p className="prefNote">
        {t('自动保存在 {file}。内容会随消息发给 Claude，请不要写密码和令牌。', { file: item.path })}
      </p>
    </div>
  )
}

// root: the project, or '' for conversations outside any. manage: opens the settings, at one of them.
export function InstructionPicks({ root, manage }: { root: string; manage: (name?: string) => void }) {
  const { list, use } = useInstructions()
  if (!list) return <Spin className="hint" />
  return (
    <div className="instructionPicks">
      {!list.length && (
        <Typography.Text type="secondary" className="hint">
          {t('还没有指令。在设置里写好后，可以在这里选用；也可以直接让 Claude 写一份。')}
        </Typography.Text>
      )}
      {list.map((i) => (
        <Flex key={i.name} align="center" className="pick">
          <Checkbox
            className="grow"
            checked={i.all || i.projects.includes(root)}
            disabled={i.all}
            onChange={(e) => use(i.name, root, e.target.checked)}
          >
            <span className="name">{i.name}</span>
            {i.all && <span className="everywhere">{t('所有项目都用')}</span>}
          </Checkbox>
          <Button
            type="text"
            size="small"
            title={t('编辑“{name}”', { name: i.name })}
            icon={<Pencil />}
            onClick={() => manage(i.name)}
          />
        </Flex>
      ))}
      <Button type="link" size="small" className="manage" onClick={() => manage()}>
        {t('管理全部指令')}
      </Button>
    </div>
  )
}

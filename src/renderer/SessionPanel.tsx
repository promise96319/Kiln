import { useEffect, useState } from 'react'
import { Button, Card, Flex, Input, Spin, Typography } from 'antd'
import { Search, X } from 'lucide-react'
import { call, report, type Chat } from './types'
import { t } from './i18n'

type Skill = { id: string; name: string; source: string; content: string }
// A skill's one-line description, from the description field of its SKILL.md front matter.
function describe(content: string) {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? ''
  return /^description:\s*["']?(.*?)["']?\s*$/m.exec(head)?.[1] ?? ''
}
// The panel that 会话设置 in the title bar opens down the right: this conversation's instructions,
// then the skills kept loaded for it. Both go with the system prompt from the next turn on. Only the
// skills in use are listed; others are found by name or description and added from the results.
export function SessionPanel({ chat, close }: { chat: Chat; close: () => void }) {
  const [text, write] = useState(chat.instructions ?? '')
  const [skills, list] = useState<Skill[] | null>(null)
  const [query, filter] = useState('')
  useEffect(() => write(chat.instructions ?? ''), [chat.id, chat.instructions])
  useEffect(() => {
    list(null)
    call('botResources', chat.id)
      .then((found: { skills: Skill[] }) => list(found.skills))
      .catch((e) => {
        report(e)
        list([])
      })
  }, [chat.id, chat.root])
  const chosen = chat.skills ?? []
  const term = query.trim().toLowerCase()
  const inUse = (skills ?? []).filter((s) => chosen.includes(s.id))
  const found = term
    ? (skills ?? [])
        .filter((s) => !chosen.includes(s.id))
        .filter((s) => [s.name, describe(s.content)].some((v) => v.toLowerCase().includes(term)))
        .slice(0, 8)
    : []
  const row = (s: Skill, on: boolean) => (
    <div
      key={s.id}
      className={'skill ' + (on ? 'on' : 'option')}
      role={on ? undefined : 'button'}
      tabIndex={on ? undefined : 0}
      onClick={on ? undefined : () => (choose(s.id, true), filter(''))}
      onKeyDown={on ? undefined : (e) => e.key === 'Enter' && (choose(s.id, true), filter(''))}
    >
      <span className="grow">
        <span className="name">{s.name}</span>
        {describe(s.content) && (
          <span className="detail" title={describe(s.content)}>
            {describe(s.content)}
          </span>
        )}
      </span>
      {on && (
        <Button
          type="text"
          size="small"
          title={t('移除 {name}', { name: s.name })}
          icon={<X />}
          onClick={() => choose(s.id, false)}
        />
      )}
    </div>
  )
  const choose = (id: string, on: boolean) =>
    call('update', chat.id, { skills: on ? [...chosen, id] : chosen.filter((s) => s !== id) }).catch(
      report,
    )
  return (
    <Card
      size="small"
      className="environment sessionPanel"
      title={t('会话设置')}
      extra={<Button type="text" size="small" title={t('关闭设置')} icon={<X />} onClick={close} />}
    >
      <section>
        <h4>{t('指令')}</h4>
        <Input.TextArea
          aria-label={t('会话指令')}
          placeholder={t('为当前会话添加指令')}
          autoSize={{ minRows: 4, maxRows: 12 }}
          value={text}
          onChange={(e) => write(e.target.value)}
        />
        <Flex justify="flex-end">
          <Button
            type="primary"
            size="small"
            disabled={text.trim() === (chat.instructions ?? '')}
            onClick={() => call('update', chat.id, { instructions: text.trim() }).catch(report)}
          >
            {t('保存')}
          </Button>
        </Flex>
      </section>
      <section>
        <h4>{t('技能')}</h4>
        <p className="hint">{t('选中的技能每一轮都会交给 Claude，不用等它自己决定是否使用。')}</p>
        {skills === null ? (
          <Spin size="small" />
        ) : skills.length ? (
          <>
            {inUse.length > 0 && <div className="skills">{inUse.map((s) => row(s, true))}</div>}
            <Input
              allowClear
              prefix={<Search />}
              placeholder={t('搜索并添加技能')}
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
            {term &&
              (found.length ? (
                <div className="skills">{found.map((s) => row(s, false))}</div>
              ) : (
                <p className="hint">{t('没有匹配的技能')}</p>
              ))}
            {!term && (
              <p className="hint">
                {t('共 {count} 个可用技能', { count: skills.length - inUse.length })}
              </p>
            )}
          </>
        ) : (
          <p className="hint">{t('没有可用的技能。技能放在项目或用户目录的 .claude/skills 中。')}</p>
        )}
      </section>
    </Card>
  )
}

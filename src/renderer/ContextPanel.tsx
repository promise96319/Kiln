import { useEffect, useState } from 'react'
import { call, running, type Chat } from './types'
import { t, language, locale } from './i18n'

type Category = { id?: string; name: string; tokens: number; kind: string }
type Usage = {
  categories: Category[]
  totalTokens: number
  limit: number
  groups: Record<string, { name: string; tokens: number }[]>
}
const labels = (): Record<string, string> => ({
  messages: t('消息'),
  system_prompt: t('系统提示词'),
  system_tools: t('系统工具'),
  skills: 'Skills',
  mcp_tools: t('MCP 工具'),
  mcp_instructions: t('MCP 服务器指令'),
  custom_agents: t('自定义 Agent'),
  memory_files: t('记忆文件'),
  free_space: t('可用空间'),
  autocompact_buffer: t('自动压缩缓冲区'),
  compact_buffer: t('压缩缓冲区'),
  mcp_tools_deferred: t('MCP 工具（延迟加载）'),
  system_tools_deferred: t('系统工具（延迟加载）'),
})
const colors: Record<string, string> = {
  messages: '#388de5',
  system_tools: '#e16b2b',
  mcp_tools: '#0caa92',
  skills: '#ce9409',
  free_space: 'var(--line)',
}
const format = (n: number) =>
  language() === 'zh'
    ? n >= 10000
      ? Number((n / 10000).toFixed(1)) + '万' // i18n: zh — the Chinese unit of ten thousand
      : n.toLocaleString(locale())
    : n.toLocaleString(locale(), {
        notation: n >= 10000 ? 'compact' : 'standard',
        maximumFractionDigits: 1,
      })
export function ContextPanel({ chat }: { chat: Chat }) {
  const [data, set] = useState<Usage>()
  const [error, fail] = useState('')
  const busy = running(chat)
  useEffect(() => {
    let live = true
    set(undefined)
    fail('')
    if (!busy)
      call('contextUsage', chat.id)
        .then((v) => {
          if (live) set(v)
        })
        .catch(() => {
          if (live) fail(t('无法读取明细，显示上次响应的估算值。'))
        })
    return () => {
      live = false
    }
  }, [chat.id, busy])
  const total = data?.totalTokens ?? chat.context!.total_tokens
  const limit = data?.limit || chat.context!.raw_max_tokens
  const pct = (n: number) => (limit ? Math.min(100, (n / limit) * 100) : 0)
  const rows = data?.categories.filter((c) => c.tokens > 0) ?? []
  return (
    <div className="usage">
      <b>{t('上下文')}</b>
      <div className="usage-title">
        <strong>{t('已使用 {percent}', { percent: limit ? Math.round(pct(total)) + '%' : '' })}</strong>
        <span>
          {format(total)}
          {limit ? ' / ' + format(limit) : ' tokens'}
        </span>
      </div>
      <div className="usage-bar">
        {rows.length ? (
          rows
            .filter((c) => c.kind !== 'deferred' && c.kind !== 'free')
            .map((c, i) => (
              <i
                key={i}
                style={{ width: pct(c.tokens) + '%', background: colors[c.id || ''] || 'var(--muted)' }}
              />
            ))
        ) : (
          <i style={{ width: pct(total) + '%' }} />
        )}
      </div>
      {!data && (
        <p className="hint">
          {busy ? t('执行期间显示最近一次的统计。') : error || t('正在读取上下文明细…')}
        </p>
      )}
      {rows.map((c, i) => (
        <div className="usage-line" key={i}>
          <i style={{ background: colors[c.id || ''] || 'var(--muted)' }} />
          <span className="grow">{labels()[c.id || ''] || t(c.name)}</span>
          <span>{format(c.tokens)}</span>
          <strong>{c.kind === 'deferred' ? '—' : pct(c.tokens).toFixed(1) + '%'}</strong>
        </div>
      ))}
      {Object.entries(data?.groups ?? {}).map(
        ([name, items]) =>
          items.length > 0 && (
            <details key={name}>
              <summary>
                {t(name)}
                <span>{items.length}</span>
              </summary>
              {items.map((v, i) => (
                <div key={i} className="usage-line">
                  <span className="grow cut" title={v.name}>
                    {v.name}
                  </span>
                  {Number.isFinite(v.tokens) ? format(v.tokens) : ''}
                </div>
              ))}
            </details>
          ),
      )}
    </div>
  )
}

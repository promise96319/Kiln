import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { BUILTIN_TOOL_NAMES } from '@anthropic-ai/claude-agent-sdk'
import { t } from '../shared/i18n.mjs'

const digest = (s) => createHash('sha256').update(s).digest('hex')
const record = (v) => v && typeof v === 'object' && !Array.isArray(v)
async function json(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return {}
    throw Error(t('无法解析 {file}', { file }))
  }
}

export function parseServers(text) {
  let data
  try {
    data = JSON.parse(text?.trim() || '{}')
  } catch {
    throw Error(t('请检查 MCP JSON 格式'))
  }
  const list = data?.mcpServers ?? data
  if (!record(list)) throw Error(t('MCP 配置应为服务名称与配置的 JSON 对象'))
  for (const [name, s] of Object.entries(list)) {
    if (!/^[\w.-]+$/.test(name) || Object.hasOwn(Object.prototype, name) || !record(s))
      throw Error(t('MCP 服务名或配置无效'))
    if (!s.type || s.type === 'stdio') {
      if (
        typeof s.command !== 'string' ||
        !s.command.trim() ||
        (s.args !== undefined && (!Array.isArray(s.args) || s.args.some((a) => typeof a !== 'string')))
      )
        throw Error(t('{name} 需要有效的 command 和 args', { name }))
    } else if (
      !['http', 'sse'].includes(s.type) ||
      typeof s.url !== 'string' ||
      !/^https?:\/\//i.test(s.url) ||
      !URL.canParse(s.url)
    )
      throw Error(t('{name} 需要 HTTP 或 SSE 服务地址', { name }))
    for (const field of [s.env, s.headers])
      if (
        field !== undefined &&
        (!record(field) || Object.values(field).some((v) => typeof v !== 'string'))
      )
        throw Error(t('{name} 的环境变量和请求头应为字符串', { name }))
  }
  return list
}

export async function resources(
  root,
  home = process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'),
) {
  const skills = [],
    servers = [],
    warnings = []
  // i18n: zh. Where a skill or server comes from is stored in Chinese, as it is part of a server's id;
  // the Bot editor translates it for display.
  const dirs = [['用户', home], ...(root ? [['项目', path.join(root, '.claude')]] : [])]
  for (const [source, dir] of dirs) {
    const base = path.join(dir, 'skills')
    for (const name of await readdir(base).catch(() => [])) {
      const file = path.join(base, name, 'SKILL.md')
      try {
        if ((await stat(file)).size > 400000) {
          warnings.push(t('{name} 的 SKILL.md 超过 400 KB', { name }))
          continue
        }
        const content = await readFile(file, 'utf8')
        skills.push({ name, source, id: digest(file), content, file })
      } catch (e) {
        if (!['ENOTDIR', 'ENOENT'].includes(e.code)) warnings.push(t('无法读取 {name}', { name }))
      }
    }
  }
  function collect(source, collection) {
    if (!record(collection)) return
    for (const [name, config] of Object.entries(collection)) {
      if (!record(config)) continue
      // i18n: zh, the stored source (see dirs above)
      const id = digest(JSON.stringify([source, source === '用户' ? '' : root, name, config]))
      const detail = config.command || (URL.canParse(config.url) ? new URL(config.url).origin : '')
      servers.push({ id, name, source, detail: String(detail), config })
    }
  }
  const read = async (file) =>
    json(file).catch((e) => {
      warnings.push(e.message)
      return {}
    })
  const user = await read(home + '.json')
  // i18n: zh, the stored source (see dirs above)
  collect('用户', user.mcpServers)
  if (root) {
    const local = Object.entries(user.projects ?? {}).find(
      ([key]) => path.resolve(key).toLowerCase() === root.toLowerCase(),
    )?.[1]
    // i18n: zh, the stored source (see dirs above)
    collect('本地', local?.mcpServers)
    // i18n: zh, the stored source (see dirs above)
    collect('项目', (await read(path.join(root, '.mcp.json'))).mcpServers)
  }
  return { skills, servers, tools: BUILTIN_TOOL_NAMES, warnings }
}
export function selectedServers(ids, custom, catalog) {
  const selected = parseServers(custom)
  for (const id of ids ?? []) {
    const server = catalog.servers.find((v) => v.id === id)
    if (!server) throw Error(t('已选 MCP 服务缺失或配置变化，请重新选择'))
    if (Object.hasOwn(selected, server.name))
      throw Error(t('MCP 服务重名 {name}', { name: server.name }))
    Object.assign(selected, parseServers(JSON.stringify({ [server.name]: server.config })))
  }
  return selected
}

// Skills as text that goes with the system prompt, so they hold for every turn.
// i18n: zh, for Claude
export const skillText = (skills) =>
  skills
    .map((s) =>
      ['## Skill ' + s.name, s.file ? '资源目录 ' + path.dirname(s.file) : '', s.content]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')
export function prepareBot(bot, custom, catalog) {
  const skills = (bot.skills ?? [])
    .map((id) => {
      const entry = catalog.skills.find((s) => s.id === id)
      if (!entry) throw Error(t('@{bot} 的 Skill 在此项目中不可用，请重新选择', { bot: bot.name }))
      return entry
    })
    .concat(bot.ownSkills ?? [])
  const instructions = skillText(skills)
  if (bot.tools?.some((name) => !BUILTIN_TOOL_NAMES.includes(name)))
    throw Error(t('存在已失效的工具，请检查 @{bot} 的运行配置', { bot: bot.name }))
  return {
    ...bot,
    prompt: [bot.prompt, instructions].filter(Boolean).join('\n\n'),
    mcpServers: selectedServers(bot.servers, custom, catalog),
  }
}

import { t } from './i18n.mjs'
// Used in both the renderer (preview) and main process (authoritative routing). A name in code or in a
// quoted line calls no one.
export function routeBot(text, bots) {
  const byName = new Map(bots.map((bot) => [bot.name.toLowerCase(), bot]))
  const mentioned = new Set()
  const task = text
    .replace(
      /```[\s\S]*?(?:```|$)|`[^`\n]*`|(?<=^|\n)>[^\n]*|(^|[\s，。；：？！、])@([\p{L}\p{N}_-]+)(?=[\s，。；：？！、,;:!?]|$)/gu,
      (match, prefix, name) => {
        const bot = name && byName.get(name.toLowerCase())
        if (!bot) return match
        mentioned.add(bot)
        return prefix
      },
    )
    .trim()
  const selected = [...mentioned]
  return {
    bot: selected[0],
    selected,
    task,
    multiple: selected.length > 1,
    explicit: selected.length > 0,
  }
}

export function fileReference(path, bots) {
  return (routeBot('@' + path, bots).explicit ? '@./' : '@') + path
}

export function validateBot(input, bots) {
  const name = String(input.name ?? '').trim()
  const prompt = String(input.prompt ?? '').trim()
  const model = String(input.model ?? '').trim()
  const effort = input.effort || ''
  if (!/^[\p{L}\p{N}_-]{1,32}$/u.test(name))
    throw Error(t('名称限 1–32 个汉字、字母、数字、下划线或短横线'))
  if (bots.some((b) => b.id !== input.id && b.name.toLowerCase() === name.toLowerCase()))
    throw Error(t('该 Bot 名称已存在'))
  if (!prompt || prompt.length > 12000) throw Error(t('请填写 1–12000 字的 Bot 职责'))
  if (model.length > 160 || /\s/.test(model)) throw Error(t('模型 ID 不能包含空白字符，最多 160 字符'))
  if (!['', 'low', 'medium', 'high', 'xhigh', 'max'].includes(effort))
    throw Error(t('请选择有效的推理强度'))
  const {
    provider = '',
    mode = '',
    avatar = '',
    display = '',
    description = '',
    tools = null,
    skills = [],
    ownSkills = [],
    servers = [],
    mcpSecret = '',
  } = input
  if (!['', 'custom', 'local'].includes(provider) || !['', 'plan', 'default'].includes(mode))
    throw Error(t('运行配置无效'))
  if (
    typeof avatar !== 'string' ||
    avatar.length > 16 ||
    typeof display !== 'string' ||
    display.length > 48 ||
    typeof description !== 'string' ||
    description.length > 160
  )
    throw Error(t('请检查基本信息'))
  for (const list of [skills, servers, ...(tools === null ? [] : [tools])]) {
    if (!Array.isArray(list) || list.some((v) => typeof v !== 'string' || !v))
      throw Error(t('请检查技能与工具选择'))
  }
  if (
    !Array.isArray(ownSkills) ||
    ownSkills.some((v) => !v.name?.trim() || !v.content?.trim() || v.content.length > 100000)
  )
    throw Error(t('请填写专属 Skill 名称和内容，每项最多 10 万字'))
  if (new Set(ownSkills.map((v) => v.name.trim())).size !== ownSkills.length)
    throw Error(t('专属 Skill 名称重复'))
  return {
    name,
    prompt,
    model,
    effort,
    provider,
    mode,
    avatar,
    display: display.trim(),
    description: description.trim(),
    tools,
    skills,
    ownSkills,
    servers,
    mcpSecret,
  }
}

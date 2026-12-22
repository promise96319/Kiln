// Ember's interface language. The Chinese text in the code is the source; each English entry is keyed
// by it, worded as Claude desktop words the same thing. A text without an entry shows in Chinese, which
// `npm test` reports (tests/i18n.test.mjs). Placeholders are written {name}; an English entry may be a
// function of them where English needs plurals. The same Chinese used for two things that read
// differently in English gets a context after ##, e.g. '项目##source'; Chinese shows the part before.
//
// Only the interface is translated. What Ember writes for Claude (system prompts, Bot and skill
// wrappers, conversation history) stays Chinese, so Claude keeps answering in Chinese.
import en from './locales/en.mjs'

export const languages = [
  { value: 'en', label: 'English' },
  { value: 'zh', label: '简体中文' },
]
export const fallbackLanguage = 'en'
let current = fallbackLanguage

export function setLanguage(value) {
  current = languages.some((l) => l.value === value) ? value : fallbackLanguage
  return current
}
export const language = () => current

function fill(text, vars) {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (all, key) => (key in vars ? String(vars[key]) : all))
}
/** @param {string} text @param {Record<string, unknown>} [vars] @returns {string} */
export function t(text, vars) {
  const entry = current === 'en' ? en[text] : undefined
  if (typeof entry === 'function') return entry(vars ?? {})
  return fill(entry ?? text.split('##')[0], vars)
}
// Whether a stored text is this source text in either language, e.g. a default title saved earlier.
export const either = (stored, text) => stored === text || stored === en[text]

import { t } from './i18n.mjs'

// The message that takes comments on Claude's replies along: what was typed comes first, where a command
// or a Bot's name has to be, then each comment under the words it is about.
export const withNotes = (text, notes) =>
  [
    text.trim(),
    ...notes.map(
      (note, i) =>
        t('评论 {number}：', { number: i + 1 }) +
        '\n' +
        note.quote.replace(/^/gm, '> ') +
        '\n\n' +
        note.text,
    ),
  ]
    .filter(Boolean)
    .join('\n\n')

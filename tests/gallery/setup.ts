// Stands in for the desktop process and the system's appearance. Imported before the app's own
// modules, which read both as they load.
const picture = (hue: number) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="hsl(${hue} 45% 45%)"/><circle cx="460" cy="130" r="60" fill="hsl(${hue} 60% 70%)"/><path d="M0 400 220 180 400 330 500 250 640 400Z" fill="hsl(${hue} 45% 28%)"/></svg>`,
  )
const answers: Record<string, (...args: any[]) => unknown> = {
  image: (id: string) => {
    if (id === 'gone') throw Error('gone')
    return picture(Number(id))
  },
  rewind: () => ({
    filesChanged: ['src/main/files.mjs', 'src/renderer/Cards.tsx'],
    insertions: 24,
    deletions: 6,
  }),
}
Object.assign(window, {
  desktop: {
    call: async (op: string, ...args: unknown[]) => answers[op]?.(...args),
    pathFor: () => '',
    subscribe: () => () => {},
    opened: () => () => {},
  },
})

const params = new URLSearchParams(location.search)
localStorage.setItem('language', JSON.stringify(params.get('lang') ?? 'zh'))
// Answers already picked on some of the question cards.
localStorage.setItem(
  'choices:q-multi',
  JSON.stringify([{ selected: ['会话列表', '文件面板'], other: '' }]),
)
localStorage.setItem('choices:q-preview', JSON.stringify([{ selected: ['卡片'], other: '' }]))
localStorage.setItem(
  'choices:q-other',
  JSON.stringify([{ selected: [], other: '先只改亮色，暗色下周再看' }]),
)

const real = window.matchMedia.bind(window)
const scheme = Object.assign(new EventTarget(), {
  matches: (params.get('theme') ?? localStorage.getItem('gallery:theme') ?? 'dark') === 'dark',
})
window.matchMedia = ((query: string) =>
  query.includes('prefers-color-scheme') ? scheme : real(query)) as typeof window.matchMedia
export const isDark = () => scheme.matches
export function setDark(value: boolean) {
  scheme.matches = value
  localStorage.setItem('gallery:theme', value ? 'dark' : 'light')
  scheme.dispatchEvent(new Event('change'))
}

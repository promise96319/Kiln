// Ember's colours: a light and a dark palette, used as chosen in Settings. The dark one is given in
// full; the light one gives the main roles and the rest are worked out from them.

import { grounds } from '../shared/look.mjs'
import { t } from './i18n'

export type Mode = 'light' | 'dark'
export type Family = 'ember'

// Colours for code: Monaco's token kinds, by role.
type Syntax = {
  comment: string
  keyword: string
  string: string
  number: string
  type: string
  func: string
  variable: string
  tag: string
  attr: string
  regexp: string
  italic?: boolean // comments in italics
}

// The roles a family member names itself.
type Base = {
  mode: Mode
  window: string // body, conversation
  sidebar: string
  popup: string // menus and dialogs
  raised: string // the composer entry, its menus, the find bar, question cards
  card: string // approval, plan and question cards
  code: string // code blocks, diffs
  text: string
  secondary: string // small print
  line: string // borders of the composer and cards
  rule: string // header, footer and panel rules
  pick: string // the highlighted command, checks, the primary colour
  check: string // the tick beside a chosen option, links
  send: string // the send button, the working dots
  onSend: string
  danger: string
  warning: string
  success: string
  // The plan's usage as it runs out: yellow, red, then a deeper red that leans to crimson.
  usageWarm: string
  usageHot: string
  usageCritical: string
  syntax?: Syntax // none: Monaco's own vs / vs-dark colours
}
// Roles worked out from the base unless a member gives them.
type Derived = {
  field: string // text areas and inputs
  panel: string // the file panel, the plan card
  bubble: string // the user's messages
  block: string // code blocks, table heads and diffs in the conversation, set off from the page
  blockEdge: string // the line around them
  inline: string // code within a sentence
  inlineText: string
  chip: string // grey tags
  raisedHover: string
  strong: string // text that stands out more than text
  muted: string
  quiet: string
  faint: string
  lineHover: string
  lineActive: string
  edge: string // the file panel's edge
  frame: string // the faint edge of menus and dialogs
  boxEdge: string // check boxes in question cards
  hover: string
  rowHover: string
  chosen: string
  current: string // the highlighted row of a composer menu
  track: string // the empty part of a ring
  thumb: string // scrollbars
  onPick: string
  sendHover: string
  error: string // the background of a dangerous button
  waiting: string // the sidebar's dot for a conversation waiting for an answer
  waitingBg: string
  tagBg: string // the orange composer tag
  tagText: string
  addedBg: string
  addedText: string
  removedBg: string
  removedText: string
  shadow: string
  mask: string
  onPrimary: string // text on a primary button, which takes the text colour
  primaryHover: string
  primaryActive: string
}
export type Palette = Base &
  Derived & { id: string; name: string; family: Family; ink: string; monaco: string }

// #rgb, #rrggbb or #rrggbbaa as numbers.
function rgb(c: string) {
  let h = c.slice(1)
  if (h.length === 3) h = [...h].map((x) => x + x).join('')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
}
const two = (n: number) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0')
// a, moved a share t of the way to b.
export function mix(a: string, b: string, t: number) {
  const x = rgb(a)
  const y = rgb(b)
  return '#' + x.map((v, i) => two(v + (y[i] - v) * t)).join('')
}
// c with opacity a (0–1).
export const alpha = (c: string, a: number) => '#' + rgb(c).map(two).join('') + two(a * 255)

function member(id: string, name: string, family: Family, base: Base, own: Partial<Derived> = {}) {
  const dark = base.mode === 'dark'
  const ink = dark ? '#ffffff' : '#000000'
  const worked: Derived = {
    field: dark ? base.sidebar : base.card,
    panel: mix(base.window, base.sidebar, 0.5),
    bubble: mix(base.window, base.text, dark ? 0.06 : 0.05),
    block: mix(base.window, ink, dark ? 0.06 : 0.035),
    blockEdge: mix(base.window, ink, dark ? 0.13 : 0.11),
    inline: alpha(ink, dark ? 0.1 : 0.065), // see-through, as it also stands on cards and bubbles
    inlineText: base.text,
    chip: mix(base.raised, base.text, dark ? 0.08 : 0.07),
    raisedHover: mix(base.raised, base.text, 0.1),
    strong: ink,
    muted: mix(base.text, base.secondary, 0.6),
    quiet: mix(base.secondary, base.window, 0.2),
    faint: mix(base.secondary, base.window, 0.3),
    lineHover: mix(base.line, base.text, 0.12),
    lineActive: mix(base.line, base.text, 0.24),
    edge: mix(base.rule, base.line, 0.3),
    frame: alpha(ink, dark ? 0.1 : 0.08),
    boxEdge: alpha(ink, dark ? 0.2 : 0.25),
    hover: alpha(ink, dark ? 0.063 : 0.05),
    rowHover: alpha(ink, dark ? 0.043 : 0.035),
    chosen: alpha(ink, dark ? 0.125 : 0.08),
    current: mix(base.raised, base.text, dark ? 0.17 : 0.1),
    track: alpha(ink, dark ? 0.12 : 0.1),
    thumb: mix(base.window, base.text, dark ? 0.28 : 0.25),
    onPick: '#ffffff',
    sendHover: mix(base.send, ink, 0.12),
    error: base.danger,
    waiting: base.warning,
    waitingBg: mix(base.window, base.warning, 0.1),
    tagBg: mix(base.window, base.warning, dark ? 0.22 : 0.14),
    tagText: base.warning,
    addedBg: alpha(base.success, dark ? 0.2 : 0.14),
    addedText: base.success,
    removedBg: alpha(base.danger, dark ? 0.2 : 0.12),
    removedText: base.danger,
    shadow: dark ? '#00000066' : '#00000024',
    mask: dark ? '#00000077' : '#00000040',
    onPrimary: base.window,
    primaryHover: mix(base.text, dark ? '#ffffff' : base.window, dark ? 0.5 : 0.15),
    primaryActive: mix(base.text, base.window, dark ? 0.1 : 0.25),
  }
  return { ...worked, ...own, ...base, id, name, family, ink, monaco: 'theme-' + id } as Palette
}

const emberDark = member(
  'ember-dark',
  t('Ember 暗色'),
  'ember',
  {
    mode: 'dark',
    window: grounds.dark,
    sidebar: '#202020',
    popup: '#282828',
    raised: '#303030',
    card: '#2c2c2c',
    code: '#1e1e1e',
    text: '#eeeeee',
    secondary: '#aaaaaa',
    line: '#444444',
    rule: '#333333',
    pick: '#2675ce',
    check: '#55adff',
    send: '#d97757',
    onSend: '#191919',
    danger: '#fa9793',
    warning: '#efad50',
    success: '#96d9b5',
    usageWarm: '#f0c04a',
    usageHot: '#ff5c47',
    usageCritical: '#ff2e55',
  },
  {
    field: '#202020',
    panel: '#1b1b1b',
    bubble: '#252525',
    chip: '#383838',
    raisedHover: '#454545',
    muted: '#bbbbbb',
    quiet: '#999999',
    faint: '#888888',
    lineHover: '#555555',
    lineActive: '#666666',
    edge: '#353535',
    frame: '#ffffff19',
    boxEdge: '#ffffff32',
    hover: '#ffffff10',
    rowHover: '#ffffff0b',
    chosen: '#ffffff20',
    current: '#505050',
    track: '#ffffff1f',
    thumb: '#555555',
    onPick: '#eeeeee',
    sendHover: '#e08a6d',
    error: '#d14540',
    waitingBg: '#2c2419',
    tagBg: '#493321',
    tagText: '#eda257',
    addedBg: '#204b3a77',
    addedText: '#96d9b5',
    removedBg: '#60282655',
    removedText: '#ffb2ab',
    onPrimary: '#222222',
    primaryHover: '#ffffff',
    primaryActive: '#dddddd',
  },
)
// Ember's light look is its own: warm paper, the same orange send button.
const light: Base = {
  mode: 'light',
  window: grounds.light,
  sidebar: '#f2f0e8',
  popup: '#ffffff',
  raised: '#ffffff',
  card: '#ffffff',
  code: '#f3f1ea',
  text: '#1f1e1d',
  secondary: '#6b6a65',
  line: '#dcdad1',
  rule: '#e6e4dc',
  pick: '#2c84db',
  check: '#1f6fc0',
  send: '#d97757',
  onSend: '#ffffff',
  danger: '#c0453a',
  warning: '#a8620b',
  success: '#2f7d4a',
  usageWarm: '#c48a00',
  usageHot: '#dc4a2f',
  usageCritical: '#a50d3a',
  // Monaco's own light colours are pure blue and green, louder than anything else on the paper.
  syntax: {
    comment: '#767469',
    keyword: '#94397f',
    string: '#3d7336',
    number: '#9a5a08',
    type: '#1f6a82',
    func: '#2a62a6',
    variable: '#1f1e1d',
    tag: '#a8402f',
    attr: '#85560a',
    regexp: '#a8402f',
  },
}
const emberLight = member('ember-light', t('Ember 亮色'), 'ember', light, {
  quiet: '#706f69',
  faint: '#797871',
  waiting: '#c87400', // the warning colour is dark enough for text, and looks brown as a dot
})
// Documents in the file panel are read on white in both looks: there, code and tables stand out from the
// text more than they can on a dark ground.
export const paper = member(
  'paper',
  '',
  'ember',
  {
    ...light,
    window: '#ffffff',
    sidebar: '#f5f6f8',
    code: '#f5f6f8',
    text: '#24292f',
    secondary: '#57606a',
    line: '#d8dee4',
    rule: '#e1e4e8',
    check: '#0b62c4',
    syntax: { ...light.syntax!, comment: '#6b7280', variable: '#24292f' },
  },
  {
    block: '#f5f6f8',
    blockEdge: '#e1e4e8',
    inline: '#eef0f3',
    inlineText: '#a8324a',
    strong: '#0d1117',
    muted: '#57606a',
  },
)
// The light or the dark palette.
export const resolve = (dark: boolean) => (dark ? emberDark : emberLight)

// The palette as CSS variables (--e-window, --e-raised-hover, …) for layout.css and antd.css.
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
export function variables(p: Palette) {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(p))
    if (typeof v === 'string' && v.startsWith('#')) out['--e-' + kebab(k)] = v
  return out
}

// Monaco's theme for a palette: the family's syntax colours on the palette's code background.
export function monacoTheme(p: Palette) {
  const base = p.mode === 'dark' ? ('vs-dark' as const) : ('vs' as const)
  const s = p.syntax
  const hex = (c: string) => c.slice(1)
  const rules = s
    ? [
        { token: '', foreground: hex(p.text) },
        { token: 'comment', foreground: hex(s.comment), fontStyle: s.italic ? 'italic' : '' },
        { token: 'keyword', foreground: hex(s.keyword) },
        { token: 'string', foreground: hex(s.string) },
        { token: 'string.escape', foreground: hex(s.regexp) },
        { token: 'number', foreground: hex(s.number) },
        { token: 'constant', foreground: hex(s.number) },
        { token: 'type', foreground: hex(s.type) },
        { token: 'type.identifier', foreground: hex(s.type) },
        { token: 'predefined', foreground: hex(s.func) },
        { token: 'annotation', foreground: hex(s.func) },
        { token: 'variable', foreground: hex(s.variable) },
        { token: 'variable.predefined', foreground: hex(s.func) },
        { token: 'tag', foreground: hex(s.tag) },
        { token: 'metatag', foreground: hex(s.tag) },
        { token: 'attribute.name', foreground: hex(s.attr) },
        { token: 'attribute.value', foreground: hex(s.string) },
        { token: 'regexp', foreground: hex(s.regexp) },
        { token: 'identifier', foreground: hex(p.text) },
        { token: 'delimiter', foreground: hex(p.text) },
        { token: 'operator', foreground: hex(p.text) },
        { token: 'key', foreground: hex(s.attr) },
      ]
    : []
  // Ember's dark look keeps Monaco's own vs-dark, as before themes.
  const colors: Record<string, string> =
    p.id === 'ember-dark'
      ? {}
      : {
          'editor.background': p.code,
          'editor.foreground': p.text,
          'editorGutter.background': p.code,
          'editorLineNumber.foreground': p.faint,
          'editorLineNumber.activeForeground': p.secondary,
          'editor.selectionBackground': alpha(p.pick, 0.3),
          'editor.lineHighlightBackground': '#00000000',
          'editor.lineHighlightBorder': '#00000000',
          'diffEditor.insertedTextBackground': alpha(p.success, 0.22),
          'diffEditor.removedTextBackground': alpha(p.danger, 0.22),
          'diffEditor.insertedLineBackground': alpha(p.success, 0.12),
          'diffEditor.removedLineBackground': alpha(p.danger, 0.12),
          'scrollbarSlider.background': alpha(p.thumb, 0.6),
        }
  return { base, inherit: true, rules, colors }
}

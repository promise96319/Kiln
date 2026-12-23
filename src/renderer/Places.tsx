import { type MenuProps } from 'antd'
import { basename, type Chat } from './types'
import { t } from './i18n'

// Where a conversation belongs: its project's folder, or '' for one outside any project.
export const place = (c: Chat) => (c.loose ? '' : c.root)
export const placeName = (root: string) => (root ? basename(root) : t('无项目'))

type Items = NonNullable<MenuProps['items']>
// The places a conversation can move to, for the sidebar's row menu and the menu under the composer.
export const placeItems = (projects: string[], current: string): Items => [
  ...['', ...projects].map((root) => ({
    key: 'to:' + root,
    label: placeName(root),
    title: root,
    disabled: root === current,
  })),
  { type: 'divider' },
  { key: 'to', label: t('打开其他文件夹…') },
]
// The place a picked item stands for: undefined asks for a folder, null is an item of another kind.
export const placeOf = (key: string) =>
  key === 'to' ? undefined : key.startsWith('to:') ? key.slice(3) : null

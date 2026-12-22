// The interface language, chosen in Settings and kept on this computer; English unless chosen
// otherwise. Changing it reloads the window, so texts computed once (menus, labels) follow too.
// The desktop process is told as well, for its errors, dialogs and notifications.
import enUS from 'antd/locale/en_US'
import zhCN from 'antd/locale/zh_CN'
import { t, setLanguage, language, languages, fallbackLanguage, either } from '../shared/i18n.mjs'
import { call, save, saved } from './types'

setLanguage(saved('language', fallbackLanguage))
call('language', language()).catch(() => {})

export { t, language, languages, either }
export const antdLocale = () => (language() === 'zh' ? zhCN : enUS)
// For dates and numbers.
export const locale = () => (language() === 'zh' ? 'zh-CN' : 'en-US')
export function chooseLanguage(value: string) {
  if (value === language()) return
  save('language', value)
  call('language', value)
    .then(() => call('reload'))
    .catch(() => location.reload())
}

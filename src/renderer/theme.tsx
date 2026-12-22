import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { App as AntApp, ConfigProvider } from 'antd'
import { StyleProvider } from '@ant-design/cssinjs'
import { config } from './tokens'
import { resolve, variables, type Palette } from './themes'
import { antdLocale } from './i18n'

const Look = createContext<{ palette: Palette }>({ palette: resolve(true) })
// The palette in use.
export const useLook = () => useContext(Look)

const system = matchMedia('(prefers-color-scheme: dark)')

// Ant Design, given the chosen palette (themes.ts, tokens.ts). Its styles go into the antd layer,
// below the unlayered layout.css. The page root carries the palette as --e-… variables and the App
// container carries Ant Design's as --ant-…; layout.css uses both. Light or dark follows the
// system's appearance as it changes, as Claude desktop does.
export function Theme({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(system.matches)
  useEffect(() => {
    const follow = () => setDark(system.matches)
    system.addEventListener('change', follow)
    return () => system.removeEventListener('change', follow)
  }, [])
  const palette = resolve(dark)
  useLayoutEffect(() => {
    const root = document.documentElement
    for (const [k, v] of Object.entries(variables(palette))) root.style.setProperty(k, v)
    root.dataset.theme = palette.mode
    root.style.colorScheme = palette.mode
  }, [palette])
  const look = useMemo(() => ({ palette }), [palette])
  const theme = useMemo(() => config(palette), [palette])
  return (
    <Look.Provider value={look}>
      <StyleProvider layer>
        <ConfigProvider locale={antdLocale()} button={{ autoInsertSpace: false }} theme={theme}>
          <AntApp className="root">{children}</AntApp>
        </ConfigProvider>
      </StyleProvider>
    </Look.Provider>
  )
}

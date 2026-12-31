import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { App as AntApp, ConfigProvider } from 'antd'
import { StyleProvider } from '@ant-design/cssinjs'
import { config } from './tokens'
import { paper, resolve, variables, type Palette } from './themes'
import { antdLocale } from './i18n'

const Look = createContext<{ palette: Palette }>({ palette: resolve(true) })
// The palette in use.
export const useLook = () => useContext(Look)

// Dark if so chosen in Settings, or by the system when Settings leaves it to that (nativeTheme in
// main.mjs).
const scheme = matchMedia('(prefers-color-scheme: dark)')

// Ant Design, given the chosen palette (themes.ts, tokens.ts). Its styles go into the antd layer,
// below the unlayered layout.css. The page root carries the palette as --e-… variables and the App
// container carries Ant Design's as --ant-…; layout.css uses both. Light and dark
// change over at once, wherever the change comes from.
export function Theme({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(scheme.matches)
  useEffect(() => {
    const follow = () => setDark(scheme.matches)
    scheme.addEventListener('change', follow)
    return () => scheme.removeEventListener('change', follow)
  }, [])
  const palette = resolve(dark)
  useLayoutEffect(() => {
    const root = document.documentElement
    for (const [k, v] of Object.entries(variables(palette))) root.style.setProperty(k, v)
    root.dataset.theme = palette.mode
    root.style.colorScheme = palette.mode
    // Controls fade between their own colours; left to it they would trail behind the page. The new
    // colours are worked out with fading off, and it is back on before anything is drawn.
    root.classList.add('recolouring')
    document.body.getBoundingClientRect()
    root.classList.remove('recolouring')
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

// A part of the window that is white whatever the look: it carries its own palette, for this app's
// styles and Ant Design's alike.
const onPaper = { palette: paper }
const paperTheme = config(paper)
const paperStyle = { ...variables(paper), colorScheme: 'light' } as CSSProperties
export const Paper = ({ className, children }: { className: string; children: ReactNode }) => (
  <Look.Provider value={onPaper}>
    <ConfigProvider theme={paperTheme}>
      <AntApp className={'paper ' + className} style={paperStyle}>
        {children}
      </AntApp>
    </ConfigProvider>
  </Look.Provider>
)

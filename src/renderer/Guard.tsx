import React from 'react'
import { Button, Result } from 'antd'
import { t } from './i18n'

// Catches an error while drawing what it wraps, so one broken part shows what went wrong and a way
// back instead of leaving the whole window blank. Around the whole window it reloads the page;
// around a part it draws that part again. React itself still reports the error to the console.
export class Guard extends React.Component<
  { children: React.ReactNode; whole?: boolean },
  { error?: Error }
> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const whole = !!this.props.whole
    return (
      <Result
        status="warning"
        className={whole ? 'guard whole' : 'guard'}
        title={whole ? t('界面出错了') : t('这里出错了')}
        subTitle={error.message}
        extra={
          <Button onClick={() => (whole ? location.reload() : this.setState({ error: undefined }))}>
            {whole ? t('重新加载') : t('重试')}
          </Button>
        }
      />
    )
  }
}

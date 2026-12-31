import { useState } from 'react'
import { Button, Flex, Input, Select } from 'antd'
import { ArrowUp } from 'lucide-react'
import { report } from './types'
import { placeName } from './Places'
import { t } from './i18n'

// Has Claude set something up from a few words: over the lists that also have a form for it. What is
// written starts a conversation, where Claude asks for what is missing and says what it did.
export function Ask({
  label,
  hint,
  root,
  projects,
  blocked,
  send,
}: {
  label: string
  hint: string
  // The project it is for, to start out with.
  root: string
  projects: string[]
  // Nothing can be sent now, and why.
  blocked?: string
  send: (root: string, text: string) => Promise<void>
}) {
  const [text, write] = useState('')
  const [place, choose] = useState(root)
  const [sending, wait] = useState(false)
  const off = sending || !!blocked || !text.trim()
  async function submit() {
    if (off) return
    wait(true)
    // What was written stays when it could not be sent; otherwise the conversation takes the page.
    await send(place, text.trim()).catch(report)
    wait(false)
  }
  return (
    <div className="ask">
      <Input.TextArea
        variant="borderless"
        aria-label={label}
        placeholder={hint}
        autoSize={{ minRows: 2, maxRows: 8 }}
        value={text}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          void submit()
        }}
      />
      <Flex align="center" justify="space-between" gap={8}>
        <Select
          variant="borderless"
          size="small"
          popupMatchSelectWidth={false}
          aria-label={t('用于哪个项目')}
          title={t('用于哪个项目')}
          value={place}
          options={['', ...projects].map((root) => ({
            value: root,
            label: placeName(root),
            title: root,
          }))}
          onChange={choose}
        />
        <Button
          type="primary"
          shape="circle"
          className="post"
          title={blocked ?? t('交给 Claude (Enter)')}
          disabled={off}
          icon={<ArrowUp />}
          onClick={() => void submit()}
        />
      </Flex>
    </div>
  )
}

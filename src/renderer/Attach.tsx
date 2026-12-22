import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button, Image, Typography } from 'antd'
import { fileReference } from '../shared/bots.mjs'
import { call, type BotProfile, type Picture } from './types'
import { t } from './i18n'

const kinds = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const limits = { count: 20, bytes: 5 * 1024 * 1024 }

const encode = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

// Pictures travel to the model as image content. Every other file is handed over as a
// path that Claude reads itself: an @reference inside the project, an absolute path outside.
export async function intake(files: File[], root: string, bots: BotProfile[]) {
  const pictures: Picture[] = [],
    paths: string[] = [],
    problems: string[] = []
  for (const file of files) {
    if (kinds.includes(file.type)) {
      if (file.size > limits.bytes) problems.push(t('{name} 超过 5 MB', { name: file.name }))
      else
        pictures.push({ name: file.name || t('粘贴的图片'), type: file.type, data: await encode(file) })
      continue
    }
    const location = window.desktop.pathFor(file)
    if (!location)
      problems.push(
        t('{name} 不是支持的图片，也没有可引用的文件路径', { name: file.name || t('该内容') }),
      )
    else if (location.toLowerCase().startsWith(root.toLowerCase() + '\\'))
      paths.push(fileReference(location.slice(root.length + 1).replaceAll('\\', '/'), bots))
    else if (location.toLowerCase().startsWith(root.toLowerCase() + '/'))
      paths.push(fileReference(location.slice(root.length + 1), bots))
    else paths.push(/\s/.test(location) ? '"' + location + '"' : location)
  }
  return { pictures, paths, problems }
}

// A picture in a prompt: a small square that opens full size, with a button to take it out when editing.
function Thumb({ picture, remove }: { picture: Picture; remove?: () => void }) {
  const [source, load] = useState(picture.data ? 'data:' + picture.type + ';base64,' + picture.data : '')
  const [missing, lose] = useState(false)
  useEffect(() => {
    if (picture.data || !picture.id) return
    let live = true
    call('image', picture.id)
      .then((v) => live && load(v))
      .catch(() => live && lose(true))
    return () => {
      live = false
    }
  }, [picture.id])
  return (
    <div className="thumb" title={picture.name}>
      {source ? (
        <Image src={source} alt={picture.name} width={76} height={76} />
      ) : (
        <Typography.Text type="secondary">{missing ? t('图片已不存在') : '…'}</Typography.Text>
      )}
      {remove && (
        <Button
          className="drop"
          size="small"
          shape="circle"
          title={t('移除图片')}
          icon={<X />}
          onClick={remove}
        />
      )}
    </div>
  )
}
export function Pictures({ list, remove }: { list?: Picture[]; remove?: (i: number) => void }) {
  if (!list?.length) return null
  return (
    <div className="thumbs">
      {list.map((p, i) => (
        <Thumb key={p.id ?? i + p.name} picture={p} remove={remove && (() => remove(i))} />
      ))}
    </div>
  )
}

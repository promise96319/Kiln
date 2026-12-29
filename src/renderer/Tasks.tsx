import { useEffect, useState } from 'react'
import { Button, Popover } from 'antd'
import { Activity } from 'lucide-react'
import { t } from './i18n'
import { Code } from './Markdown'
import { since, useNow } from './Cards'
import { call, report, type Task } from './types'

// The end of what a task has printed, read again while it is in view.
function Output({ chat, task }: { chat: string; task: Task }) {
  const [text, show] = useState('')
  useEffect(() => {
    if (task.agent) return
    let timer: ReturnType<typeof setTimeout>
    let gone = false
    const read = () =>
      call('taskOutput', chat, task.id)
        .then((now: string) => gone || show(now.trimEnd().split('\n').slice(-6).join('\n')))
        .catch(() => {})
        .finally(() => gone || (timer = setTimeout(read, 1500)))
    void read()
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [chat, task.id, task.agent])
  return text ? <pre className="printed">{text}</pre> : null
}
function List({ chat, tasks }: { chat: string; tasks: Task[] }) {
  const now = useNow()
  const [ending, end] = useState<string[]>([])
  const stop = (ids: string[], one?: string) => {
    end((list) => [...list, ...ids])
    call('endTasks', chat, one).catch((e: unknown) => {
      end((list) => list.filter((id) => !ids.includes(id)))
      report(e)
    })
  }
  return (
    <>
      <div className="tasksHead">
        <span>{t('后台任务')}</span>
        {tasks.length > 1 && (
          <Button type="text" size="small" onClick={() => stop(tasks.map((task) => task.id))}>
            {t('全部停止')}
          </Button>
        )}
      </div>
      {tasks.map((task) => (
        <section key={task.id} className="task">
          <div className="taskRow">
            <span className="what" title={task.text}>
              {task.text}
            </span>
            <span className="took">{since(now, task.time)}</span>
            <Button
              size="small"
              disabled={ending.includes(task.id)}
              onClick={() => stop([task.id], task.id)}
            >
              {t('停止')}
            </Button>
          </div>
          {task.command && <Code text={task.command} language="shell" />}
          <Output chat={chat} task={task} />
        </section>
      ))}
    </>
  )
}
// What Claude left running in the background, behind a button that is there only while something is.
export function Tasks({ chat, tasks }: { chat: string; tasks: Task[] }) {
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      arrow={false}
      rootClassName="tasks"
      destroyOnHidden
      content={<List chat={chat} tasks={tasks} />}
    >
      <Button
        type="text"
        className="tasksButton"
        title={t('{count} 个后台任务运行中', { count: tasks.length })}
        icon={<Activity />}
      >
        {tasks.length}
      </Button>
    </Popover>
  )
}

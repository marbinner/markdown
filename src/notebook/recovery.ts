import { body, dateTime, dialog, item, message, modal, notify } from '../ui/ui'
import type { Store } from './store'

export async function recover(store: Store, restore: (path: string, text: string) => void) {
  modal(
    'Recover notes and drafts',
    '<p>This browser keeps earlier texts of your notes. Open one as a separate copy.</p>',
  )
  const list = document.createElement('div')
  body.append(list)
  try {
    const history = await store.db.getAll('recovery')
    if (!history.length) body.querySelector('p')!.textContent = 'Nothing to recover yet.'
    for (const { path, text, time, deleted } of history.reverse()) {
      const button = item(path, dateTime(time) + (deleted ? ' · Deleted' : ''), () => {
        modal(
          'Restore ' + path + '?',
          '<pre class="draft-preview"></pre><div class="actions"><button class="outline">Back</button><button class="accent">Restore copy</button></div>',
        )
        body.querySelector('pre')!.textContent = text
        body.querySelector<HTMLButtonElement>('.outline')!.onclick = () => void recover(store, restore)
        const accept = body.querySelector<HTMLButtonElement>('.accent')!
        accept.onclick = () => {
          dialog.close()
          restore(path, text)
        }
        accept.focus()
      })
      list.append(button)
    }
    if (list.isConnected) list.querySelector('button')?.focus()
  } catch (error) {
    notify(message(error))
  }
}

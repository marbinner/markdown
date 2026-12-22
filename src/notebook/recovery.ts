import { body, dialog, message, modal, notify } from '../ui/ui'
import type { Store } from './store'

export async function recover(store: Store, restore: (path: string, text: string) => void) {
  modal('Recover local drafts', '<p>Restore a separate copy from this browser.</p>')
  const list = document.createElement('div')
  body.append(list)
  try {
    const history = await store.db.getAll('recovery')
    if (!history.length) list.textContent = 'No saved drafts yet.'
    for (const item of history.reverse()) {
      const button = document.createElement('button')
      button.className = 'item'
      button.textContent =
        item.path + ' · ' + new Date(item.time).toLocaleString() + (item.deleted ? ' · Deleted' : '')
      button.onclick = () => {
        modal(
          'Restore ' + item.path + '?',
          '<pre class="draft-preview"></pre><button class="outline">Back</button> <button class="accent">Restore copy</button>',
        )
        body.querySelector('pre')!.textContent = item.text
        body.querySelector<HTMLButtonElement>('.outline')!.onclick = () => void recover(store, restore)
        const accept = body.querySelector<HTMLButtonElement>('.accent')!
        accept.onclick = () => {
          dialog.close()
          restore(item.path, item.text)
        }
        accept.focus()
      }
      list.append(button)
    }
    if (list.isConnected) list.querySelector('button')?.focus()
  } catch (error) {
    notify(message(error))
  }
}

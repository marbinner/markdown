import type { Sync } from './sync'
import { visibleNotes } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import { downloadZip } from '../render/export'
import { $, actions, dialog, message, modal, notify, submit } from '../ui/ui'

/** A ZIP with all notes counts as a backup, too. */
export function downloadAll(sync: Sync, store: Store) {
  dialog.close()
  downloadZip(visibleNotes(store.notes)).then(
    () => sync.copied(),
    (e) => notify(message(e)),
  )
}

/** Remove everything from this browser. Say first what GitHub does not have. */
export function clearDevice(sync: Sync, store: Store) {
  const waiting = sync.waiting.length
  const missing = waiting
    ? `GitHub does not have the latest changes of ${waiting === 1 ? 'one note' : waiting + ' notes'}. They will be lost, unless you sync or download a copy first.`
    : ''
  modal(
    'Clear this device?',
    `<form>
      <p id="missing"></p>
      <p>This removes the notes, their comments, the recovery list, the agent chat and all sign-ins from this browser. Your private repository stays as it is.</p>
      ${waiting ? '<button type="button" class="outline" id="download">Download all notes as ZIP</button>' : ''}
      ${actions(waiting ? 'Clear anyway' : 'Clear this device', 'danger')}
    </form>`,
  )
  $('#missing').textContent = missing
  $('#missing').hidden = !missing
  if (waiting) $('#download').onclick = () => downloadAll(sync, store)
  submit(async () => {
    if (store.agentBusy) throw new Error('The agent is still working. Stop it first, then try again.')
    if (sync.waiting.length > waiting) return clearDevice(sync, store)
    if (store.clearing) return
    await sync.halt()
    try {
      await store.clear()
      sync.record.forget()
      location.reload()
    } catch (error) {
      sync.resume()
      throw new Error('Could not clear this device. ' + message(error))
    }
  })
}

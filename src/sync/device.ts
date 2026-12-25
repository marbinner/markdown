import type { Sync } from './sync'
import { visibleNotes } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import { downloadZip } from '../render/export'
import { $, actions, dialog, message, modal, notify, submit } from '../ui/ui'

/** A ZIP with all notes counts as a backup, too. */
export function downloadAll(sync: Sync, store: Store) {
  dialog.close()
  store.recordings
    .sounds()
    .catch(() => undefined)
    .then((sounds) => downloadZip(visibleNotes(store.notes), 'notes', sounds))
    .then(
      () => sync.copied(),
      (e) => notify(message(e)),
    )
}

/** Remove everything from this browser. Say first what GitHub does not have. */
export function clearDevice(sync: Sync, store: Store) {
  const waiting = sync.waiting.length
  const voices = store.recordings.pending().length
  const parts = [
    waiting && `the latest changes of ${waiting === 1 ? 'one note' : waiting + ' notes'}`,
    voices && (voices === 1 ? 'one voice message' : voices + ' voice messages'),
  ].filter(Boolean)
  const missing = parts.length
    ? `GitHub does not have ${parts.join(' and ')}. They will be lost, unless you sync or download a copy first.`
    : ''
  modal(
    'Clear this device?',
    `<form>
      <p id="missing"></p>
      <p>This removes the notes, their comments, your voice messages, the recovery list, the agent chat and all sign-ins from this browser. Your private repository stays as it is.</p>
      ${missing ? '<button type="button" class="outline" id="download">Download all notes as ZIP</button>' : ''}
      ${actions(missing ? 'Clear anyway' : 'Clear this device', 'danger')}
    </form>`,
  )
  $('#missing').textContent = missing
  $('#missing').hidden = !missing
  if (missing) $('#download').onclick = () => downloadAll(sync, store)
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

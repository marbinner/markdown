import { account } from './account'
import { conflicts } from '../notebook/conflicts'
import type { Note } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import type { Sync } from './sync'
import { icon, type Icon } from '../ui/icons'
import { $, dialog, message, modal, notify } from '../ui/ui'

export function showStatus(sync: Sync, store: Store, current: Note, saving: boolean) {
  const el = $('#status')
  let name: Icon = 'HardDrive',
    label = 'Saved locally'
  if (store.needsRetry) {
    name = 'TriangleAlert'
    label = 'Save failed'
  } else if (sync.missing.length) {
    name = 'TriangleAlert'
    label = 'Sync paused'
  } else if (conflicts(store.notes).length) {
    name = 'TriangleAlert'
    label = 'Conflict'
  } else if (!navigator.onLine) {
    name = 'CloudOff'
    label = 'Offline'
  } else if (sync.busy) {
    name = 'RefreshCw'
    label = 'Syncing'
  } else if (sync.problem) {
    name = 'TriangleAlert'
    label = 'Sync failed'
  } else if (sync.issues.size) {
    name = 'TriangleAlert'
    label = 'Sync issue'
  } else if (sync.repo && !sync.api) {
    name = 'CloudOff'
    label = 'Sign in to sync'
  } else if (saving && current.dirty) label = 'Saving…'
  else if (sync.api && sync.dirty) {
    name = 'CloudUpload'
    label = 'Backup pending'
  } else if (sync.api) {
    name = 'CloudCheck'
    label = current.example ? 'Local draft' : 'Synced'
  }
  const span = document.createElement('span')
  span.textContent = label
  el.classList.toggle('warning', name === 'TriangleAlert')
  el.replaceChildren(icon(name), span)
  const [issue] = sync.issues
  el.title = sync.problem || (issue ? issue.join(' · ') : label + ' · Backup details')
  $('#account span').textContent = sync.api ? 'Account' : 'Sign in'
  $('#account').title = sync.api ? 'GitHub account' : 'Sign in with GitHub'
  $('#account').setAttribute('aria-label', $('#account').title)
  $('#account').classList.toggle('connected', !!sync.api)
}

// Closing this dialog changes nothing. Sync stays paused and the question can wait.
function askMissing(sync: Sync) {
  modal(
    'Keep these notes?',
    `<p id="missing"></p>
     <p>The repository’s default branch may have changed, or somebody deleted the files there. Sync is paused and nothing changes on this device until you decide.</p>
     <button class="accent wide" id="keep-notes">Keep my notes and save them to GitHub again</button>
     <button class="danger wide" id="remove-notes">Remove them from this device too</button>`,
  )
  const { missing } = sync
  const names = missing.slice(0, 3).join(', ')
  const more = missing.length - 3
  $('#missing').textContent =
    'GitHub no longer has ' +
    missing.length +
    ' of your notes: ' +
    names +
    (more > 0 ? ` and ${more} more.` : '.')
  $('#keep-notes').onclick = () => {
    dialog.close()
    void sync.keepMissing()
  }
  $('#remove-notes').onclick = async () => {
    dialog.close()
    await sync.removeMissing()
    if (!sync.problem) notify('Removed ' + missing.length + ' notes. You can still recover them.')
  }
  $('#keep-notes').focus()
}

export function backupDetails(sync: Sync, store: Store) {
  if (sync.missing.length) askMissing(sync)
  else if (conflicts(store.notes).length) reviewConflicts(sync, store)
  else account(sync, store)
}

// The side-by-side view is rarely needed, so load it on demand.
export function reviewConflicts(sync: Sync, store: Store) {
  import('./review').then(
    ({ review }) => review(sync, store),
    (error) => notify('Could not open the review. ' + message(error)),
  )
}

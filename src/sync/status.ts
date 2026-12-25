import { account, backupSentence, showAccount, type Restore } from './account'
import { review } from './review'
import { conflicts } from '../notebook/conflicts'
import type { Note } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import type { Sync } from './sync'
import { icon, type Icon } from '../ui/icons'
import { $, dialog, modal, notify } from '../ui/ui'

/** A first backup or a new device can take a while. Say how far it is. */
function progress({ coming, waiting }: Sync) {
  if (coming >= few) return 'Downloading · ' + coming + ' left'
  return waiting.length >= few ? 'Backing up · ' + waiting.length + ' left' : 'Syncing'
}
const few = 10

/** How the whole notebook is doing. */
export function backupState(sync: Sync, store: Store): [icon: Icon, label: string] {
  if (store.needsRetry) return ['TriangleAlert', 'Save failed']
  if (sync.missing.length) return ['TriangleAlert', 'Sync paused']
  if (conflicts(store.notes).length) return ['TriangleAlert', 'Conflict']
  if (!navigator.onLine) return ['CloudOff', 'Offline']
  if (sync.active) return ['RefreshCw', progress(sync)]
  if (sync.problem) return ['TriangleAlert', 'Sync failed']
  if (sync.issues.size) return ['TriangleAlert', 'Sync issue']
  const { overdue, expired } = sync.record
  if (sync.repo && !sync.api)
    return [expired || overdue ? 'TriangleAlert' : 'CloudOff', 'Sign in to sync']
  if (!sync.api) return overdue ? ['TriangleAlert', 'Not backed up'] : ['HardDrive', 'Saved locally']
  if (sync.dirty || sync.voices.waiting.length) return ['CloudUpload', 'Backup pending']
  // Nobody knows in the meantime what other devices have saved.
  return sync.pausedUntil > Date.now() ? ['CloudOff', 'Waiting for GitHub'] : ['CloudCheck', 'Synced']
}

export function showStatus(sync: Sync, store: Store, current: Note, saving: boolean) {
  const el = $('#status')
  let [name, label] = backupState(sync, store)
  const [issue] = sync.issues
  let title = sync.problem || issue?.join(' · ') || label + ' · Backup details'
  if (!sync.repo) title = 'Your notes are only in this browser. Click to back them up.'
  else if (!sync.api) title = 'The backup has stopped. Click to sign in to GitHub again.'
  else if (['Synced', 'Waiting for GitHub', 'Backup pending'].includes(label))
    title = backupSentence(sync, store)
  if (['Saved locally', 'Backup pending', 'Synced'].includes(label) && saving && current.dirty) {
    name = 'HardDrive'
    label = 'Saving…'
  } else if (label === 'Synced' && current.example) {
    name = 'HardDrive'
    label = 'Example note'
    title = 'This example is not part of your backup. It is saved to GitHub once you edit it.'
  }
  const span = document.createElement('span')
  span.textContent = label
  el.classList.toggle('warning', name === 'TriangleAlert')
  el.replaceChildren(icon(name), span)
  el.title = title
  showAccount(sync, store)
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

export function backupDetails(sync: Sync, store: Store, restore: Restore) {
  if (sync.missing.length) askMissing(sync)
  else if (conflicts(store.notes).length) review(sync, store)
  else account(sync, store, restore)
}

/** Ask once a week, while nothing else is open, if new text has no copy anywhere. */
export function remind(sync: Sync, open: () => void) {
  if (sync.api || dialog.open || !sync.record.ask()) return
  notify(
    sync.repo
      ? 'The backup has stopped, so new changes are only in this browser.'
      : 'Your notes are only in this browser. If its data is cleared, they are gone.',
    { label: sync.repo ? 'Sign in again' : 'Back them up', run: open },
  )
}

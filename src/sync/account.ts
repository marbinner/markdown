import { clearDevice, downloadAll } from './device'
import { repositoryUrl } from './github'
import { restoreDay } from './restore'
import { connectDialog } from './setup'
import { backupState } from './status'
import { pauseText, type Sync } from './sync'
import type { Note } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import { $, ago, body, count, dialog, message, modal, notify } from '../ui/ui'

/** Save restored notes. Tells whether that worked. */
export type Restore = (notes: Pick<Note, 'path' | 'text'>[], open: string) => Promise<boolean>

export function account(sync: Sync, store: Store, restore: Restore) {
  if (!sync.api) return connectDialog(sync, store)
  const persistence = {
    saved: 'This browser stays signed in.',
    temporary:
      'This browser forgets the token on reload, and then the backup stops until you enter it again.',
    pending: 'Keep this tab open until the renewed sign-in is saved.',
  }
  modal(
    'Private backup',
    `<div id="backup"></div>
    <ul id="sync-issues"></ul>
    <button class="wide accent" id="sync">Sync now</button>
    <button class="wide outline" id="restore-day">Go back to an earlier day…</button>
    <button class="wide outline" id="download">Download all notes as ZIP</button>
    <button class="wide outline" id="another">Use another repository…</button>
    <hr>
    <p>${persistence[sync.persistence]}</p>
    <button class="wide outline" id="signout">Sign out and keep local notes</button>
    <button class="danger wide" id="disconnect">Sign out and clear local notes…</button>`,
  )
  showAccount(sync, store)
  $('#sync').onclick = () => void sync.run(true)
  $('#restore-day').onclick = () => restoreDay(sync, store, restore)
  $('#another').onclick = () => connectDialog(sync, store, { another: true })
  $('#download').onclick = () => downloadAll(sync, store)
  $('#disconnect').onclick = () => clearDevice(sync, store)
  $('#signout').onclick = async () => {
    const button = $<HTMLButtonElement>('#signout')
    button.disabled = true
    if (sync.busy) button.textContent = 'Signing out after this sync…'
    try {
      await sync.signOut()
      if (body.contains(button)) dialog.close()
      notify('Signed out. Your notes are still on this device.')
    } catch (e) {
      modal('Could not sign out', '<p></p>')
      $('dialog p').textContent = message(e)
    }
  }
  $('#sync').focus()
}

/** What the backup is doing, in a sentence. */
export function backupSentence(sync: Sync, store: Store) {
  const { issues } = sync
  // Notes that GitHub refused do not go by themselves.
  const notes = sync.waiting.filter(({ path }) => !issues.has(path)).length
  const voices = sync.voices.waiting.length
  const waiting = [notes && count(notes, 'note'), voices && count(voices, 'voice message')]
    .filter(Boolean)
    .join(' and ')
  const { synced } = sync.record
  if (sync.problem) return sync.problem
  if (!navigator.onLine)
    return waiting
      ? `You are offline. ${waiting} will be backed up once you are online.`
      : 'You are offline. Everything is backed up.'
  if (sync.pausedUntil > Date.now()) return pauseText(sync.pausedUntil)
  if (sync.coming) return `Downloading your notes. ${sync.coming} to go.`
  if (waiting) return waiting + (sync.active ? ' to go.' : ' will be backed up in a moment.')
  if (sync.waiting.length || sync.voices.pending.length) return 'Everything else is backed up.'
  if (!synced) return sync.active ? 'Looking for changes…' : backupState(sync, store)[1]
  return `Everything is backed up. Last checked ${ago(sync.checked || synced)}.`
}

/** Keep the open dialog up to date while notes go back and forth. */
export function showAccount(sync: Sync, store: Store) {
  const details = $('#backup')
  if (!details || !sync.api) return
  const link = document.createElement('a')
  link.href = repositoryUrl(sync.repo) ?? 'https://github.com'
  link.target = '_blank'
  link.rel = 'noreferrer'
  link.textContent = sync.repo ?? ''
  const where = document.createElement('p')
  where.append(link)
  const state = document.createElement('p')
  state.id = 'details'
  state.setAttribute('role', 'status')
  state.textContent = backupSentence(sync, store)
  const before = details.querySelector('#details')
  // A screen reader reads what changes in there, so change only that.
  if (before && details.querySelector('a')?.textContent === link.textContent) {
    if (before.textContent !== state.textContent) before.textContent = state.textContent
  } else details.replaceChildren(where, state)
  $('#sync-issues').replaceChildren(
    ...[...sync.issues].map(([path, reason]) => {
      const row = document.createElement('li')
      row.textContent = path + ' · ' + reason
      return row
    }),
  )
  $<HTMLButtonElement>('#sync').disabled = sync.busy
}

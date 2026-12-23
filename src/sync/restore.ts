import type { Restore } from './account'
import { blobId, NoteError, type Hash } from './reconcile'
import { dayName } from './history'
import type { Sync } from './sync'
import { visibleNotes } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import { $, count, dialog, message, modal, notify, submit } from '../ui/ui'

type Kind = 'deleted' | 'changed' | 'moved'
type Found = { path: string; sha: string; kind: Kind; now?: string }

const labels: Record<Kind, string> = {
  deleted: 'Deleted since then',
  changed: 'Changed since then',
  moved: 'Now called ',
}
/** A day as the date field has it, in the time zone of this device. */
const field = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')

/** Bring back notes as they were on a day. Everything that is there now stays recoverable. */
export function restoreDay(sync: Sync, store: Store, restore: Restore) {
  modal(
    'Go back to an earlier day',
    `<form>
      <label>Notes as they were at the end of<input type="date" name="day" required></label>
      <p id="day-info" role="status"></p>
      <fieldset id="day-notes" hidden></fieldset>
      <button type="submit" class="accent" disabled>Restore</button>
    </form>`,
  )
  const day = $<HTMLInputElement>('[name=day]')
  const info = $('#day-info')
  const list = $<HTMLFieldSetElement>('#day-notes')
  const button = $<HTMLButtonElement>('#body [type=submit]')
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  day.value = day.max = field(yesterday)
  let found: Found[] = []
  let round = 0

  const chosen = () => {
    const boxes = [...list.querySelectorAll<HTMLInputElement>('[data-note]')]
    return found.filter((_, i) => boxes[i]?.checked)
  }
  function update() {
    const { length } = chosen()
    button.disabled = !length
    button.textContent = length ? 'Restore ' + count(length, 'note') : 'Restore'
    const all = list.querySelector<HTMLInputElement>('[data-all]')
    if (!all) return
    all.checked = length === found.length
    all.indeterminate = length > 0 && length < found.length
  }
  function box(label: string, about: string, checked: boolean) {
    const row = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.checked = checked
    const text = document.createElement('span')
    text.textContent = label
    if (about) {
      const small = document.createElement('small')
      small.textContent = about
      text.append(small)
    }
    row.append(input, text)
    list.append(row)
    return input
  }
  async function compareWith(
    then: Map<string, string>,
    hash: Hash,
    renames: () => Promise<Map<string, string>>,
  ) {
    const now = new Map(visibleNotes(store.notes).map((note) => [note.path, note]))
    const names = new Map([...now.values()].flatMap(({ base, path }) => (base ? [[base, path]] : [])))
    const result: Found[] = []
    for (const [path, sha] of then) {
      const note = now.get(path)
      if (note) {
        const same = note.dirty ? (await blobId(note.text, hash)) === sha : note.base === sha
        if (!same) result.push({ path, sha, kind: 'changed' })
        continue
      }
      const other = names.get(sha)
      if (other && !then.has(other)) result.push({ path, sha, kind: 'moved', now: other })
      else result.push({ path, sha, kind: 'deleted' })
    }
    // Some of them only have another name, and have changed a little since.
    const gone = result.filter(({ kind }) => kind === 'deleted')
    const moved = gone.length ? await renames() : undefined
    for (const entry of gone) {
      const name = moved?.get(entry.path)
      if (name && now.has(name) && !then.has(name)) Object.assign(entry, { kind: 'moved', now: name })
    }
    const order: Kind[] = ['deleted', 'changed', 'moved']
    return result.sort(
      (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.path.localeCompare(b.path),
    )
  }
  async function look() {
    const mine = ++round
    found = []
    list.replaceChildren()
    list.hidden = true
    update()
    const end = new Date(day.value + 'T23:59:59')
    if (!day.validity.valid) return void (info.textContent = 'Choose a day that is over.')
    info.textContent = 'Looking through the backup…'
    try {
      const result = await sync.use(async (api) => {
        const [latest] = await api.history({ until: end, count: 1 })
        if (!latest) return undefined
        // Without this answer, renamed notes count as deleted.
        const renames = () => api.renames(latest.sha).catch(() => new Map<string, string>())
        return compareWith(await api.notesAt(latest.sha), api.hash, renames)
      })
      if (mine !== round || !list.isConnected) return
      if (!result) return void (info.textContent = 'There was no backup yet on this day.')
      found = result
      const name = dayName(end).replace(/^Yes/, 'yes')
      if (!found.length) return void (info.textContent = `Nothing was deleted or changed since ${name}.`)
      info.textContent = 'Choose what to bring back. Notes that are new since then stay as they are.'
      if (found.length > 1) {
        const all = box('All ' + count(found.length, 'note'), '', false)
        all.dataset.all = ''
        all.onchange = () => {
          for (const input of list.querySelectorAll<HTMLInputElement>('[data-note]'))
            input.checked = all.checked
          update()
        }
      }
      for (const { path, kind, now = '' } of found) {
        const input = box(path, labels[kind] + now, kind === 'deleted')
        input.dataset.note = ''
        input.onchange = update
      }
      list.hidden = false
      update()
    } catch (e) {
      if (mine === round && list.isConnected) info.textContent = message(e)
    }
  }
  day.onchange = () => void look()

  // What has arrived stays for the next try.
  const loaded = new Map<string, string>()
  submit(async () => {
    const wanted = chosen()
    const failed: string[] = []
    const queue = wanted.filter(({ sha }) => !loaded.has(sha))
    list.disabled = day.disabled = true
    try {
      // A few at a time, like a sync.
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          for (let next = queue.shift(); next && list.isConnected; next = queue.shift()) {
            info.textContent = `Loading. ${queue.length + 1} to go.`
            const { path, sha } = next
            try {
              loaded.set(sha, await sync.use((api) => api.read(sha)))
            } catch (error) {
              if (!(error instanceof NoteError)) throw error
              failed.push(path)
            }
          }
        }),
      )
    } catch (error) {
      const { length } = wanted.filter(({ sha }) => loaded.has(sha))
      info.textContent = `${length} of ${count(wanted.length, 'note')} are loaded. The next try loads the rest.`
      throw error
    } finally {
      list.disabled = day.disabled = false
    }
    if (!list.isConnected) return
    const texts = wanted.flatMap(({ path, sha }) => {
      const text = loaded.get(sha)
      return text === undefined ? [] : { path, text }
    })
    if (!texts.length) throw new Error('GitHub could not give back these notes.')
    dialog.close()
    if (!(await restore(texts, texts[0].path))) return
    const replaced = wanted.some(({ kind }) => kind === 'changed')
    notify(
      count(texts.length, 'note') +
        ' restored.' +
        (failed.length ? ` ${failed.length} could not be read.` : '') +
        (replaced ? ' The texts from before are in “Recover notes and drafts”.' : ''),
    )
  })
  void look()
}

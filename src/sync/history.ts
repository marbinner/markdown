import { compare } from './review'
import type { Sync } from './sync'
import { statusOf } from './request'
import { pagesOf, type Entry } from './versions'
import type { Store } from '../notebook/store'
import { visible } from '../notebook/notebook'
import { $, body, dialog, item, message, modal } from '../ui/ui'

type Actions = {
  /** Make this the text of the note. */
  replace(path: string, text: string): void
  /** Open it next to the note. */
  copy(path: string, text: string): void
  connect(): void
}
const time = (date: string) => new Date(date).toLocaleTimeString(undefined, { timeStyle: 'short' })
export function dayName(date: Date) {
  const days = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 864e5,
  )
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return date.toLocaleDateString(undefined, { dateStyle: 'full' })
}

export async function versions(sync: Sync, store: Store, path: string, actions: Actions) {
  const title = 'Version history'
  if (!sync.api) {
    modal(
      title,
      `<p>Older versions come from your backup on GitHub, which keeps all of them. For now, this browser has a few earlier texts in “Recover notes and drafts”.</p><button class="accent wide">${sync.repo ? 'Sign in to GitHub' : 'Set up the backup'}</button>`,
    )
    const connect = body.querySelector('button')!
    connect.onclick = actions.connect
    connect.focus()
    return
  }
  modal(
    title,
    '<p role="status">Loading versions…</p><div id="history"></div><button class="outline wide" id="older" hidden>Show older versions</button>',
  )
  const list = $('#history')
  const info = $('#body p')
  const older = $<HTMLButtonElement>('#older')
  // GitHub may not know the present name yet.
  const next = pagesOf(sync, store.notes.get(path)?.replaces ?? path)
  let day = ''
  let section: HTMLElement | undefined

  function add(entry: Entry) {
    const name = dayName(new Date(entry.date))
    if (name !== day) {
      day = name
      section = document.createElement('section')
      const heading = document.createElement('h3')
      heading.textContent = name
      section.append(heading)
      list.append(section)
    }
    // Who looks for a version wants to know when. Say what is special about it, too.
    const [title] = entry.message.split('\n')
    const about = /^Save /.test(title) ? 'Saved' : title
    section!.append(item(time(entry.date), about, () => void show(entry)))
  }
  async function more() {
    older.disabled = true
    try {
      const { entries, more } = await next()
      if (!list.isConnected) return
      const first = !list.childElementCount
      entries.forEach(add)
      info.textContent = list.childElementCount
        ? 'Choose a version to see what changed since then.'
        : 'GitHub has no version of this note yet. The first one appears after a sync.'
      older.textContent = 'Show older versions'
      older.hidden = !more
      if (first) list.querySelector('button')?.focus()
      else if (entries.length) list.querySelectorAll<HTMLElement>('button')[seen]?.focus()
      seen += entries.length
    } catch (e) {
      if (list.isConnected) info.textContent = message(e)
      older.textContent = 'Try again'
      older.hidden = false
    } finally {
      older.disabled = false
    }
  }
  let seen = 0
  older.onclick = () => void more()

  /** One version, compared with the text now. */
  async function show(entry: Entry) {
    // Come back to the list as it was.
    const place = [...body.childNodes]
    const scroll = dialog.scrollTop
    const focused = document.activeElement as HTMLElement | null
    function back() {
      $('#title').textContent = title
      body.replaceChildren(...place)
      dialog.scrollTop = scroll
      focused?.focus()
    }
    const when = dayName(new Date(entry.date)) + ', ' + time(entry.date)
    const view = document.createElement('div')
    view.innerHTML = `<p role="status">Loading…</p><div id="versions"></div>
      <div class="actions"><button class="outline" id="back">Back</button><button class="outline" id="copy" disabled>Open as a new note</button><button class="accent" id="replace" disabled>Go back to this version</button></div>`
    body.replaceChildren(view)
    $('#title').textContent = when
    $('#back').onclick = back
    $('#back').focus()
    const info = view.querySelector('p')!
    try {
      const text = await sync.use((api) => api.version(entry.path, entry.sha))
      if (!view.isConnected) return
      const note = visible(store.notes.get(path))
      const copy = $<HTMLButtonElement>('#copy')
      const replace = $<HTMLButtonElement>('#replace')
      copy.disabled = false
      copy.onclick = () => {
        dialog.close()
        actions.copy(path, text)
      }
      if (note?.text === text) {
        info.textContent = 'The note says the same now.'
        const preview = document.createElement('pre')
        preview.className = 'draft-preview'
        preview.textContent = text
        $('#versions').append(preview)
        return
      }
      info.remove()
      compare($('#versions'), ['Now', note?.text ?? ''], [when, text])
      replace.disabled = !note
      replace.onclick = () => {
        dialog.close()
        actions.replace(path, text)
      }
      replace.focus({ preventScroll: true })
    } catch (e) {
      if (view.isConnected)
        info.textContent = statusOf(e) === 404 ? 'The note was deleted at this time.' : message(e)
    }
  }
  await more()
}

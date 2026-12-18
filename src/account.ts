import { configured, login } from './auth'
import type { Sync } from './sync'
import type { Store } from './store'
import { $, modal, body, dialog, submit, message } from './ui'

export function account(sync: Sync, store: Store) {
  const info = sync.api
    ? '<p id="details"></p><button class="wide accent" id="sync">Sync now</button>'
    : ''
  const connect = `<p>Back up notes as Markdown in a dedicated private GitHub repository. Connecting will merge this device’s notes with the repository. Use a trusted browser. Notes stay on this device until cleared.</p>
    ${configured ? '<button class="primary wide" id="login">Continue with GitHub</button>' : ''}
    <details ${configured ? '' : 'open'}><summary>Connect with a temporary token</summary>
    <form>
      <p>Use a <a href="https://github.com/new" target="_blank" rel="noreferrer">private repo</a> initialized with a README. Create a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained token</a> for only that repo with read and write access to Contents.</p>
      <label>Repository<input name="repo" placeholder="owner/notes" required autocomplete="off"></label>
      <label>Temporary access token<input name="token" type="password" placeholder="github_pat_…" required autocomplete="off"></label>
      <p>Kept in memory for this tab until reload. Never saved with your notes.</p>
      <button type="submit" class="accent">Connect private repository</button>
    </form></details>`
  modal(
    sync.api ? 'Private backup' : 'Sign in to GitHub',
    info + (!sync.api || sync.problem ? connect : '') +
      (sync.repo
        ? '<hr><button id="disconnect" class="danger wide">Sign out and clear local notes…</button>'
        : ''),
  )
  if (sync.api) {
    $('#details').textContent =
      sync.repo +
      ' · ' +
      (sync.problem || $('#status').textContent) +
      '. Notes are cached on this device.'
    $('#sync').onclick = () => {
      dialog.close()
      void sync.run(true)
    }
  }
  if (!sync.api || sync.problem) {
    if (sync.repo) $<HTMLInputElement>('[name=repo]').value = sync.repo
    if (configured) $('#login').onclick = () => void login()
    submit((data) =>
      sync.connect(
        { repo: String(data.get('repo')).trim(), token: String(data.get('token')).trim() },
        false,
      ),
    )
  }
  if (sync.repo)
    $('#disconnect').onclick = () => {
      if (sync.busy || sync.dirty) {
        modal(
          'Local changes pending',
          '<p>Finish syncing before clearing this device. You can also export all notes to ZIP to keep a separate copy.</p>',
        )
        return
      }
      modal(
        'Clear this device?',
        '<p>This removes cached notes and credentials from this browser. Your private repository stays intact.</p><button class="danger" id="clear">Clear this device</button>',
      )
      $('#clear').onclick = async () => {
        if (sync.busy || sync.dirty) return
        sync.api = undefined
        const tx = store.db.transaction(['notes', 'meta'], 'readwrite')
        void tx.objectStore('notes').clear()
        void tx.objectStore('meta').clear()
        await tx.done
        localStorage.removeItem('lastNote')
        location.reload()
      }
    }
}

export async function versions(sync: Sync, path: string, restore: (text: string) => void) {
  const api = sync.api
  modal('Version history', '<p>Loading commits…</p>')
  if (!api) {
    body.textContent = 'Connect a private repository to browse the last 30 commits for this note.'
    return
  }
  const root = body.firstElementChild
  try {
    const entries = await api.history(path)
    if (body.firstElementChild !== root || !dialog.open) return
    body.textContent = entries.length
      ? 'Open a previous version as a new note.'
      : 'No saved commits yet.'
    for (const entry of entries) {
      const el = document.createElement('button')
      el.className = 'item'
      el.textContent = new Date(entry.date).toLocaleString() + ' · ' + entry.sha.slice(0, 7)
      el.title = entry.message
      el.onclick = async () => {
        try {
          const text = await api.version(path, entry.sha)
          if (!body.contains(el) || !dialog.open) return
          dialog.close()
          restore(text)
        } catch (e) {
          el.textContent = message(e)
        }
      }
      body.append(el)
    }
  } catch (e) {
    if (body.firstElementChild === root) body.textContent = message(e)
  }
}

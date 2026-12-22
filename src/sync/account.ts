import { configured, login } from './auth'
import { repositories, type Access } from './github'
import type { Sync } from './sync'
import type { Store } from '../notebook/store'
import { $, modal, body, dialog, submit, message, notify } from '../ui/ui'

export function account(sync: Sync, store: Store) {
  const persistence = {
    saved: 'This browser will reconnect automatically.',
    temporary: 'Your token will be forgotten on reload.',
    pending: 'Keep this tab open until the renewed sign-in is saved.',
  }
  const info = sync.api
    ? `<p id="details"></p>
       <ul id="sync-issues"></ul>
       <p>${persistence[sync.persistence]}</p>
       <button class="wide accent" id="sync">Sync now</button>
       <button class="wide outline" id="signout">Sign out and keep local notes</button>`
    : ''
  const connect = `<p>Sync this device’s notes with a private GitHub repository. Local copies stay in this browser.</p>
    ${configured ? '<button class="primary wide" id="login">Continue with GitHub</button><p id="login-info">Choose a repository after sign-in. This browser will stay signed in, so use a trusted device.</p>' : ''}
    ${configured ? '<details><summary>Use a personal access token</summary>' : ''}
    <form>
      <p>Initialize a <a href="https://github.com/new" target="_blank" rel="noreferrer">private repository</a> with a README. Create a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained token</a> with Contents read and write access for only that repository.</p>
      <label>Repository<input name="repo" placeholder="owner/notes" required autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label>Personal access token<input name="token" type="password" placeholder="github_pat_…" required autocomplete="off"></label>
      <label class="row">Keep me signed in on this device<input type="checkbox" name="remember" autocomplete="off" aria-describedby="remember-info"></label>
      <p id="remember-info">Leave unchecked to forget the token on reload. Only save it if you trust everyone using this browser profile.</p>
      <button type="submit" class="accent">Connect private repository</button>
    </form>${configured ? '</details>' : ''}`
  const signIn = !sync.api || (sync.problem && !sync.missing.length)
  modal(
    sync.api ? 'Private backup' : 'Sign in to GitHub',
    info +
      (signIn ? connect : '') +
      (sync.repo
        ? `<hr><button id="disconnect" class="danger wide">${sync.api ? 'Sign out and clear local notes…' : 'Clear local notes…'}</button>`
        : ''),
  )
  if (sync.api) {
    $('#details').textContent = sync.repo + ' · ' + (sync.problem || $('#status').textContent)
    for (const [path, reason] of sync.issues) {
      const row = document.createElement('li')
      row.textContent = path + ' · ' + reason
      $('#sync-issues').append(row)
    }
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
    $('#sync').onclick = () => {
      dialog.close()
      void sync.run(true)
    }
  }
  if (signIn) {
    if (sync.repo) {
      const repo = $<HTMLInputElement>('[name=repo]')
      repo.value = sync.repo
      repo.readOnly = true
    }
    if (!crypto.subtle) {
      $<HTMLInputElement>('[name=remember]').disabled = true
      $('#remember-info').textContent = 'This browser can only keep your token until reload.'
    }
    if (configured) {
      const info = $('#login-info')
      $('#login').onclick = () =>
        void login().catch(() => {
          info.textContent =
            'Could not start GitHub sign-in. Check browser storage or use a personal access token.'
        })
    }
    submit((data) =>
      sync.connect(
        { repo: String(data.get('repo')).trim(), token: String(data.get('token')).trim() },
        data.has('remember'),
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
        '<p>This removes cached notes, agent history and credentials from this browser. Your private repository stays intact.</p><button class="danger" id="clear">Clear this device</button>',
      )
      $('#clear').onclick = async () => {
        if (store.agentBusy)
          return modal('Agent is running', '<p>Stop the agent before clearing this device.</p>')
        if (sync.busy || sync.dirty || store.clearing) return
        const api = sync.api
        sync.api = undefined
        try {
          await store.clear()
          location.reload()
        } catch (error) {
          sync.api = api
          notify('Could not clear this device. ' + message(error))
        }
      }
    }
}

// Keep the OAuth result in this dialog until the user confirms a destination.
export async function chooseRepository(sync: Sync, access: Access) {
  modal(
    'Choose a repository',
    `
    <p id="repo-info" role="status">Loading private repositories…</p>
    <form id="repo-picker" hidden>
      <input id="repo-search" type="search" aria-label="Filter repositories" placeholder="Filter repositories" autocomplete="off" hidden>
      <div id="repo-list" role="radiogroup" aria-label="Private repositories"></div>
      <p id="repo-empty" hidden>No matching repositories.</p>
      <button type="submit" class="accent" disabled>Sync notes</button>
    </form>
    <div class="repo-actions">
      <a href="https://github.com/settings/installations" target="_blank" rel="noreferrer">Manage GitHub access</a>
      <button id="refresh-repos" disabled>Refresh list</button>
    </div>`,
  )
  const info = $('#repo-info')
  const refresh = $<HTMLButtonElement>('#refresh-repos')
  refresh.onclick = () => void chooseRepository(sync, access)
  try {
    const choices = (await repositories(access.token)).filter((repo) => sync.accepts(repo))
    if (!dialog.open || !body.contains(info)) return
    if (!choices.length) {
      info.textContent = sync.repo
        ? 'This notebook is linked to ' +
          sync.repo +
          '. Give the GitHub App access to that repository, then refresh the list.'
        : 'No writable private repositories found. Give the GitHub App access to a private, non-fork repository with a README, then refresh the list.'
      return
    }
    info.textContent = sync.repo
      ? 'Reconnect this notebook to its original repository to resume sync.'
      : 'Choose a private repository with a README. Syncing merges its Markdown files with the notes on this device.'
    const form = $('#repo-picker')
    const list = $('#repo-list')
    const search = $<HTMLInputElement>('#repo-search')
    const connect = $<HTMLButtonElement>('#repo-picker button')
    form.hidden = false
    search.hidden = choices.length < 5
    function filter() {
      const term = search.value.trim().toLowerCase()
      list.replaceChildren()
      connect.disabled = true
      for (const { repo, id } of choices) {
        if (!repo.toLowerCase().includes(term)) continue
        const row = document.createElement('label')
        const input = document.createElement('input')
        input.type = 'radio'
        input.name = 'destination'
        input.value = String(id)
        input.onchange = () => {
          connect.disabled = false
        }
        row.append(input, repo)
        list.append(row)
      }
      $('#repo-empty').hidden = !!list.childElementCount
    }
    search.oninput = filter
    filter()
    if (!search.hidden) search.focus()
    submit(async (data) => {
      const selected = choices.find(({ id }) => String(id) === data.get('destination'))
      if (!selected) throw new Error('Choose a repository to sync.')
      refresh.disabled = true
      list.inert = search.disabled = true
      try {
        await sync.connect({ ...access, ...selected }, true)
      } finally {
        list.inert = search.disabled = refresh.disabled = false
      }
    })
  } catch (e) {
    info.textContent = message(e)
  } finally {
    refresh.disabled = false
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

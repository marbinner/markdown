import { logProblem } from '../core/problems'
import { Cancelled, configured, login, returned } from './auth'
import { clearDevice, downloadAll } from './device'
import type { Access, Session } from './github'
import { repositories, type Repository } from './repositories'
import { SignInRequired, statusOf } from './request'
import { decrypt, encrypt } from './session'
import { Abandoned, Unsure, type Sure, type Sync } from './sync'
import { appName } from '../../worker/public'
import type { Store } from '../notebook/store'
import { forgetful } from '../ui/ownWindow'
import { $, actions, body, count, dialog, message, modal, notify, submit } from '../ui/ui'

const external = (address: string, label: string, look = '') =>
  `<a href="${address}" target="_blank" rel="noreferrer"${look && ` class="${look}"`}>${label}</a>`

// GitHub fills in its forms from the address.
const newRepository =
  'https://github.com/new?' +
  new URLSearchParams({ name: 'notes', description: 'My notes', visibility: 'private', owner: '@me' })
const newToken =
  'https://github.com/settings/personal-access-tokens/new?' +
  new URLSearchParams({
    name: 'Markdown editor',
    description: 'Lets the editor save my notes',
    contents: 'write',
    expires_in: '366',
  })
const installation = `https://github.com/apps/${import.meta.env.VITE_APP_NAME || appName}/installations/new`

/** Connect, and ask first where that could be a mistake. */
async function connectTo(sync: Sync, session: Session, remember: boolean, sure: Sure = {}) {
  const form = body.querySelector('form')
  // Who closes the dialog does not want this any more.
  const wanted = () => dialog.open && body.contains(form)
  try {
    await sync.connect(session, remember, sure, wanted)
  } catch (error) {
    if (error instanceof Abandoned || !wanted()) return
    if (!(error instanceof Unsure)) throw error
    const { about } = error
    modal(
      about === 'move' ? 'Use another repository?' : 'Is this the right repository?',
      `<form><p></p>${actions(about === 'move' ? 'Use this repository' : 'Use it anyway', about === 'move' ? 'accent' : 'danger')}</form>`,
    )
    $('dialog form p').textContent = error.message
    submit(() => connectTo(sync, session, remember, { ...sure, [about]: true }))
  }
}

type Options = {
  /** Leave the repository that the notebook belongs to. */
  another?: boolean
  /** What just happened. */
  news?: string
  /** The notes are elsewhere and should come here. This imports them from a file. */
  importFile?: () => void
}

/** Connect this notebook to GitHub, or sign in to it again. */
export function connectDialog(
  sync: Sync,
  store: Store,
  { another = false, news = '', importFile }: Options = {},
) {
  const repo = another ? undefined : sync.repo
  const { overdue, quiet } = sync.record
  modal(
    another
      ? 'Use another repository'
      : repo
        ? 'Sign in to GitHub again'
        : importFile
          ? 'Get your notes'
          : 'Back up your notes',
    `<p id="why"></p>
    ${configured ? '<button class="primary wide" id="login">Continue with GitHub</button><p id="login-info" role="status"></p>' : ''}
    ${configured ? '<details><summary>Use an access token instead</summary>' : ''}
    <form>
      <ol class="steps">
        ${repo || importFile ? '' : `<li>${external(newRepository, 'Create a private repository')} on GitHub. The form is filled in, so just confirm it.</li>`}
        <li>${external(newToken, 'Create an access token')}. Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick ${repo || importFile ? 'your repository' : 'the new one'}. Leave the rest as it is.</li>
        <li>Copy the token and paste it here.</li>
      </ol>
      <label>Repository<input name="repo" placeholder="your-name/notes" required autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label>Access token<input name="token" type="password" placeholder="github_pat_…" required autocomplete="off"></label>
      <label class="row">Stay signed in on this device<input type="checkbox" name="remember" autocomplete="off" aria-describedby="remember-info" checked></label>
      <p id="remember-info">Turn this off on a device that others use, too. You then enter the token again after each reload.</p>
      <button type="submit" class="accent">Connect</button>
    </form>${configured ? '</details>' : ''}
    ${
      another
        ? ''
        : importFile
          ? '<hr><button class="outline wide" id="import-file">Import a file</button>'
          : `<hr>
    <button class="outline wide" id="download">Download all notes as ZIP</button>
    ${repo ? '<button class="danger wide" id="disconnect">Clear local notes…</button>' : ''}
    ${overdue && !quiet ? '<button class="wide" id="hush">Don’t remind me</button>' : ''}`
    }`,
  )
  $('#why').textContent = [
    news,
    another ? moving(store) : repo ? again(sync, repo) : importFile ? fetching : reasons(),
  ]
    .join(' ')
    .trim()
  const input = $<HTMLInputElement>('[name=repo]')
  input.value = repo ?? ''
  if (!crypto.subtle) {
    const remember = $<HTMLInputElement>('[name=remember]')
    remember.disabled = true
    remember.checked = false
    $('#remember-info').textContent = 'This browser can only keep your token until reload.'
  }
  if (configured) {
    const info = $('#login-info')
    info.textContent = repo
      ? 'You come right back here.'
      : importFile
        ? 'You sign in there, and then choose the repository with your notes.'
        : 'You sign in or create an account there, and then choose where your notes go.'
    $('#login').onclick = () => {
      if (!navigator.onLine)
        return (info.textContent = 'You are offline. Connect to the internet first.')
      return void login(another).catch(() => {
        info.textContent = 'Could not open GitHub. Check that this site may store data, or use a token.'
      })
    }
    $('#login').focus()
    if (repo && sync.record.token) {
      $('dialog details').setAttribute('open', '')
      $('[name=token]').focus()
    }
  }
  if (importFile) $('#import-file').onclick = importFile
  else if (!another) $('#download').onclick = () => downloadAll(sync, store)
  if (repo) $('#disconnect').onclick = () => clearDevice(sync, store)
  const hush = document.querySelector<HTMLElement>('#hush')
  if (hush)
    hush.onclick = () => {
      sync.record.hush()
      dialog.close()
      notify('No more reminders. The status bar still tells whether your notes are backed up.')
    }
  submit(async (data) => {
    const session = {
      repo: String(data.get('repo'))
        .trim()
        .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
        .replace(/(\.git)?\/?$/i, ''),
      token: String(data.get('token')).trim(),
    }
    try {
      // A browser cannot even send some characters.
      if (!/^[\x21-\x7e]+$/.test(session.token)) throw new SignInRequired()
      await connectTo(sync, session, data.has('remember'))
    } catch (e) {
      if (e instanceof SignInRequired)
        throw new Error(
          'GitHub does not know this token. Copy all of it, and check that it has not expired.',
        )
      if (statusOf(e) === 404)
        throw new Error(
          `This token cannot find ${session.repo}. Check the name, and that you picked this repository for the token.`,
        )
      throw e
    }
  })
}
const moving = ({ recordings }: Store) =>
  'All your notes will be copied to the other repository, and new changes go only there. The old one keeps what it has.' +
  (recordings.list().length ? ' Voice messages that are not on this device stay only there.' : '')
const fetching =
  'If they are backed up to GitHub, sign in with the same account. All of them then come here by themselves.'
function reasons() {
  const risk = forgetful()
    ? 'Safari deletes them if you don’t open this page for a week.'
    : 'If its data is cleared, they are gone.'
  return `Your notes are only in this browser. ${risk} Keep a private copy on GitHub, which is free. It also brings your notes, settings and comments to your other devices. Keys never go there.`
}
function again(sync: Sync, repo: string) {
  const waiting = sync.waiting.length
  const news = waiting
    ? `${count(waiting, 'note')} with newer changes ${waiting === 1 ? 'is' : 'are'} only on this device.`
    : 'All of them are there.'
  return `Your notes are backed up in ${repo}. ${news} Sign in to go on.`
}

// A phone can throw this page away while someone creates the repository in
// another tab. Keep the sign-in until the notes have a place.
const context = 'setup'
let keeping = Promise.resolve()
function keepAccess({ db }: Store, access?: Access) {
  // One after the other, since a quick close must not be overtaken.
  keeping = keeping.then(async () => {
    try {
      if (access) await db.put('meta', await encrypt(context, JSON.stringify(access)), 'setup')
      else await db.delete('meta', 'setup')
    } catch (error) {
      logProblem('The sign-in could not be kept for the setup', error)
    }
  })
  return keeping
}
async function keptAccess(store: Store): Promise<Access | undefined> {
  try {
    const saved = await store.db.get('meta', 'setup')
    if (!saved || !('ciphertext' in saved)) return undefined
    const access: Access = JSON.parse(await decrypt(context, saved))
    if (!access.expires || access.expires > Date.now() + 60000) return access
  } catch {
    // Signing in again takes a moment only.
  }
  await keepAccess(store)
  return undefined
}

const notebook = /note|journal|diary|wiki/i

/** Choose where the notes go, after signing in. */
export async function chooseRepository(sync: Sync, store: Store, access: Access) {
  const { link } = sync
  modal(
    'Where should your notes go?',
    `<p id="repo-info" role="status">Looking for your private repositories…</p>
    <button type="button" class="accent wide" id="repo-retry" hidden></button>
    <ol class="steps" id="repo-steps" hidden>
      <li>${external(newRepository, 'Create a private repository')} on GitHub. The form is filled in, so just confirm it.</li>
      <li>${external(installation, 'Let the editor use it', 'manage')}. Choose <b>Only select repositories</b>, pick the new one and confirm.</li>
      <li>Come back here. The repository then shows up by itself.</li>
    </ol>
    <p id="other-way" hidden>GitHub shows an error instead? <button type="button" class="link">Use an access token</button></p>
    <form id="repo-picker" hidden>
      <input id="repo-search" type="search" aria-label="Filter repositories" placeholder="Filter repositories…" autocomplete="off" hidden>
      <div id="repo-list" role="radiogroup" aria-label="Private repositories"></div>
      <p id="repo-empty" hidden>No matching repositories.</p>
      <button type="submit" class="accent" disabled>Back up here</button>
      <p>Not in the list? ${external(newRepository, 'Create one')}, or ${external(installation, 'choose which ones the editor may use', 'manage')}.</p>
    </form>`,
  )
  void keepAccess(store, access)
  const info = $('#repo-info')
  const form = $('#repo-picker')
  const list = $('#repo-list')
  const search = $<HTMLInputElement>('#repo-search')
  const connect = $<HTMLButtonElement>('#repo-picker button')
  const retry = $('#repo-retry')
  const here = () => dialog.open && body.contains(info)
  const connected = !!sync.api
  let choices: Repository[] | undefined
  let unfit = new Set<number>()
  let chosen = link?.id
  let ended = false

  function draw() {
    const term = search.value.trim().toLowerCase()
    const shown = (choices ?? []).filter(({ repo }) => repo.toLowerCase().includes(term))
    if (!shown.some(({ id }) => id === chosen)) chosen = undefined
    list.replaceChildren(
      ...shown.map(({ repo, id }) => {
        const row = document.createElement('label')
        const input = document.createElement('input')
        input.type = 'radio'
        input.name = 'destination'
        input.value = String(id)
        input.checked = id === chosen
        input.onchange = () => {
          chosen = id
          connect.disabled = false
        }
        row.append(input, repo)
        return row
      }),
    )
    connect.disabled = chosen === undefined
    $('#repo-empty').hidden = shown.length > 0
  }
  async function look() {
    const found = await repositories(access.token)
    if (!here()) return
    retry.hidden = true
    if (found.manage)
      for (const link of body.querySelectorAll<HTMLAnchorElement>('.manage')) link.href = found.manage
    const before = choices
    choices = found.choices.sort((a, b) => Number(notebook.test(b.repo)) - Number(notebook.test(a.repo)))
    const none = !choices.length
    // Say why a repository is missing, if it could be the one that someone made for this.
    const fresh = found.unfit.filter(({ id }) => !unfit.has(id))
    const missing =
      (before && fresh[0]) ??
      (none
        ? (found.unfit.find(({ repo }) => notebook.test(repo)) ??
          (found.unfit.length === 1 ? found.unfit[0] : undefined))
        : undefined)
    unfit = new Set(found.unfit.map(({ id }) => id))
    const same = JSON.stringify(before) === JSON.stringify(choices)
    if (missing) info.textContent = missing.reason
    if (same) return
    // One that was just created is the one to use.
    const added = before && choices.filter(({ id }) => !before.some((old) => old.id === id))
    const [first] = added?.length ? added : choices.length === 1 ? choices : []
    chosen = first?.id ?? chosen
    $('#repo-steps').hidden = $('#other-way').hidden = !none
    form.hidden = none
    search.hidden = choices.length < 5
    info.textContent =
      missing?.reason ??
      (none
        ? 'Your notes need a private repository, which is a folder on GitHub that only you can see.'
        : 'Choose the private repository for your notes. Notes that are already there appear in the editor, too.')
    draw()
    if (before || none) return
    // Not the button, which the next space would press.
    const row = list.querySelector<HTMLElement>('input:checked, input')
    ;(search.hidden ? row : search)?.focus()
  }
  /** Say what went wrong, with the way on. */
  function fail(error: unknown) {
    if (!here()) return
    ended = error instanceof SignInRequired
    form.hidden = ended || !choices?.length
    info.textContent = ended ? 'Your sign-in has ended. Sign in again to go on.' : message(error)
    retry.textContent = ended ? 'Sign in again' : 'Try again'
    retry.hidden = false
    retry.focus()
    if (ended) void keepAccess(store)
  }
  retry.onclick = () => {
    if (ended) return void login(true).catch(fail)
    info.textContent = 'Looking for your private repositories…'
    void look().catch(fail)
  }
  search.oninput = draw
  $('#other-way button').onclick = () => {
    connectDialog(sync, store)
    $('dialog details').setAttribute('open', '')
    $('[name=repo]').focus()
  }
  submit(async () => {
    const selected = choices?.find(({ id }) => id === chosen)
    if (!selected) throw new Error('Choose a repository.')
    list.inert = search.disabled = true
    try {
      await connectTo(sync, { ...access, ...selected }, true)
    } catch (error) {
      if (error instanceof SignInRequired) fail(error)
      throw error
    } finally {
      list.inert = search.disabled = false
    }
  })
  // People create the repository in another tab and come back.
  const back = () => {
    if (!here() || document.hidden || list.inert || ended) return
    // They may also have finished there.
    if (sync.api && !connected) dialog.close()
    else void look().catch((error) => choices || fail(error))
  }
  window.addEventListener('focus', back)
  window.addEventListener('online', back)
  document.addEventListener('visibilitychange', back)
  dialog.addEventListener('close', function close() {
    // Another dialog may ask something in the meantime.
    if (dialog.open) return
    dialog.removeEventListener('close', close)
    window.removeEventListener('focus', back)
    window.removeEventListener('online', back)
    document.removeEventListener('visibilitychange', back)
    void keepAccess(store)
    if (!sync.api && !ended) offer(sync, store, access)
  })
  await look().catch(fail)
}
/** Leave the choice for later. */
function offer(sync: Sync, store: Store, access: Access) {
  const { link } = sync
  const news = !link
    ? 'You are signed in, but nothing is backed up yet.'
    : `Nothing has changed. ${sync.api ? 'Your notes still go to' : 'The backup has stopped in'} ${link.repo}.`
  notify(news, {
    label: 'Choose a repository',
    run: () => void chooseRepository(sync, store, access),
  })
}

/** Go on where GitHub has sent the user back, or where a setup stopped. */
export async function resumeSetup(sync: Sync, store: Store) {
  const back = returned()
  if (!back) {
    const access = await keptAccess(store)
    if (!access) return false
    if (sync.api) void keepAccess(store)
    else void chooseRepository(sync, store, access)
    return !sync.api
  }
  const { choose, finish } = back
  // Take the keyboard before someone starts to write.
  modal('Signing in to GitHub', '<p role="status">One moment…</p>')
  const info = $('#body p')
  // Who closes this goes on writing, so nothing may open over the text.
  const watched = () => dialog.open && body.contains(info)
  try {
    const access = await finish()
    if (!choose && sync.link?.id) await reconnect(sync, store, access, watched())
    else if (watched()) await chooseRepository(sync, store, access)
    else offer(sync, store, access)
  } catch (error) {
    // Someone went back to the page of GitHub and all is well here.
    if (sync.api && !choose) {
      if (watched()) dialog.close()
      return false
    }
    if (!watched()) return true
    if (error instanceof Cancelled)
      connectDialog(sync, store, { another: choose && !!sync.link, news: error.message })
    else {
      modal('Could not sign in', '<p></p><button class="accent wide">Try again</button>')
      $('#body p').textContent = message(error)
      const again = $('#body button')
      again.onclick = () => void login(choose)
      again.focus()
    }
  }
  return true
}

/** A linked notebook needs no choice. */
async function reconnect(sync: Sync, store: Store, access: Access, watched = true) {
  const link = sync.link!
  const place = body.firstElementChild
  const open = () => watched && dialog.open && body.contains(place)
  try {
    await sync.connect({ ...access, ...link }, true)
    if (open()) dialog.close()
  } catch (error) {
    if (!open()) {
      notify(message(error), {
        label: 'Try again',
        run: () => void reconnect(sync, store, access, false),
      })
      return
    }
    modal(
      'Could not open your repository',
      `<p></p>
      <button class="accent wide" id="retry">Try again</button>
      <button class="outline wide" id="another">Use another repository…</button>
      <p>The editor may no longer use <b></b>. ${external(installation, 'Check that on GitHub', 'manage')}. Your account there may also be a different one.</p>`,
    )
    $('#body p').textContent = message(error)
    $('#body b').textContent = link.repo
    void repositories(access.token).then(
      ({ manage }) => manage && body.querySelector('.manage')?.setAttribute('href', manage),
      () => {},
    )
    $('#retry').onclick = () => {
      $('#body p').textContent = 'One moment…'
      void reconnect(sync, store, access)
    }
    $('#retry').focus()
    $('#another').onclick = () => void chooseRepository(sync, store, access)
  }
}

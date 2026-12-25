import { hasOwnWindow } from '../core/address'
import { touch } from '../core/config'
import { homeScreen, isAppleTouch, type Way } from './homeScreen'
import { icon, type Icon } from './icons'
import { $, body, dialog, modal, notify } from './ui'
import './styles/install.css'

type Install = Event & { prompt: () => Promise<unknown> }

// Chrome and Edge tell when they can install the page, and ask people once each time.
let install: Install | undefined
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install = e as Install
})
window.addEventListener('appinstalled', () => (install = undefined))

/** Whether the app on the home screen of this device has a storage of its own. */
export const ownStorage = () => isAppleTouch(navigator)
const apple = () =>
  ownStorage() || (!('onbeforeinstallprompt' in window) && navigator.vendor.startsWith('Apple'))
/** Safari deletes what a page has stored if nobody opens it for a week. An installed app is safe. */
export const forgetful = () => apple() && !hasOwnWindow()

export const ownWindowLabel = () => (touch() ? 'Install as an app' : 'Open in its own window')
/** Whether the browser asks by itself, or people have to do it. */
export const asks = () => !!install
/** A browser that asks by itself does not do so once the app is there. */
export const canInstall = () =>
  !hasOwnWindow() && (asks() || ownStorage() || !('onbeforeinstallprompt' in window))

/** What to know of the notes before they should be in an app. */
export type Home = {
  /** Whether someone has notes here, apart from the example. */
  written: () => boolean
  /** Whether GitHub has them. */
  backedUp: () => boolean
  /** Open the setup of the backup. */
  backUp: () => void
  /** Save all notes in one file. */
  save: () => void
}
let home: Home | undefined
export const knowHome = (known: Home) => (home = known)

type Saved = {
  /** When someone first opened the editor here. */
  since?: number
  /** Someone knows about the app, so nobody has to offer it. */
  answered?: boolean
  /** Someone wants the app and is setting up a backup for it. */
  backup?: boolean
}
const key = 'folio:' + import.meta.env.BASE_URL + 'install'
export const progress = {
  get(): Saved {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}
    } catch {
      return {}
    }
  },
  set(changes: Saved) {
    try {
      localStorage.setItem(key, JSON.stringify({ ...progress.get(), ...changes }))
    } catch {
      // Without storage, the next visit starts over.
    }
  },
}

/** Leave the tabs and the address bar behind. */
export function openOwnWindow() {
  if (hasOwnWindow()) return notify('The editor has its own window already.')
  progress.set({ answered: true, backup: false })
  if (install) {
    const { prompt } = install
    void prompt.call(install)
    install = undefined
    return
  }
  if (touch()) return installOnPhone()
  const how =
    'onbeforeinstallprompt' in window
      ? 'Click the icon at the right end of the address bar. It says <b>Install</b> the first time and <b>Open in app</b> after that. If it is not there yet, wait half a minute and click somewhere in the page.'
      : apple()
        ? 'In the menu bar of Safari, choose <b>File</b>, then <b>Add to Dock</b>.'
        : undefined
  if (how)
    return modal(
      ownWindowLabel(),
      `<p>${how}</p><p>From then on, you can also open it like any other app. ${
        apple()
          ? 'The app has a storage of its own, so your notes are not there at first. Back them up to GitHub before, and sign in there, too. They then come by themselves.'
          : 'Your notes and settings stay the same.'
      }</p>`,
    )
  // Firefox shows the address, but nothing else.
  const opened = window.open(location.href, '', `popup,width=${outerWidth},height=${outerHeight}`)
  if (!opened)
    notify('The browser did not allow another window. Allow pop-ups for this page, then try again.')
}

function installOnPhone() {
  const way = homeScreen(navigator)
  const { other } = way
  if (!other && !ownStorage())
    return showSteps(way, 'Your notes are in the app, too. It also works without internet.')
  if (home?.backedUp())
    showSteps(
      then(
        way,
        other
          ? 'Sign in with GitHub there. All your notes then come by themselves.'
          : 'Open the app and tap <b>Get my notes</b>. Sign in with GitHub, and all of them come by themselves.',
      ),
    )
  else if (home?.written()) takeAlong(way, home)
  else
    showSteps(
      way,
      `${other ?? 'The app'} keeps its own notes, apart from those here. So it is best to do this before you write.`,
    )
}
const then = (way: Way, step: string): Way => ({ ...way, steps: [...way.steps, step] })

/** Nobody should find an empty app after writing for a while. */
function takeAlong(way: Way, { backUp, save }: Home) {
  const { other } = way
  const there = other ? 'there' : 'in the app'
  modal(
    'Take your notes along',
    `<p>${other ?? 'The app'} keeps its own notes, so the ones that you have here would be missing. Back them up first, and you have them in both.</p>
    <button class="primary wide" id="back-up">Back up with GitHub</button>
    <p>It is free, and only you can see them. Sign in again ${there}, and all your notes come by themselves.</p>
    <hr>
    <button class="outline wide" id="save-notes">Export my notes</button>
    <p>This saves them in one file, which you then import ${there}.</p>`,
  )
  $('#back-up').onclick = () => {
    // GitHub opens in place of this page. The offer comes again once the notes are there.
    progress.set({ answered: false, backup: true })
    backUp()
  }
  $('#save-notes').onclick = () => {
    save()
    showSteps(
      then(
        way,
        other
          ? 'Tap the name of the note there, then <b>Import notes or a ZIP</b>. Choose the file that you have just saved.'
          : 'Open the app, tap <b>Get my notes</b>, then <b>Import a file</b>. Choose the one that you have just saved.',
      ),
    )
  }
}

/** What the bar of the browser looks like, and where to tap. */
function drawBar({ icons, press }: NonNullable<Way['bar']>) {
  const bar = document.createElement('div')
  bar.id = 'browser-bar'
  bar.setAttribute('aria-hidden', 'true')
  for (const name of icons) {
    const part = document.createElement('span')
    if (name === 'address') part.append(location.host)
    else part.append(icon(name))
    part.className = name === 'address' ? name : name === press ? 'press' : ''
    bar.append(part)
  }
  return bar
}

function showSteps({ bar, steps, other }: Way, about = '') {
  modal(
    other ? `Open this page in ${other}` : ownWindowLabel(),
    `${other ? `<p>This page is open inside of another app, which cannot install it.</p>` : ''}
    <ol id="install-steps">${steps.map((step) => `<li><div>${step}</div></li>`).join('')}</ol>
    ${other ? '<button class="accent wide" id="copy-address">Copy the address</button>' : ''}
    ${about && `<p>${about}</p>`}`,
  )
  if (bar) body.prepend(drawBar(bar))
  for (const el of body.querySelectorAll<HTMLElement>('i[data-icon]'))
    el.append(icon(el.dataset.icon as Icon))
  const copy = document.querySelector<HTMLElement>('#copy-address')
  if (copy)
    copy.onclick = async () => {
      const address = location.origin + import.meta.env.BASE_URL
      try {
        await navigator.clipboard.writeText(address)
        dialog.close()
        notify(`Copied. Paste it into the address bar of ${other}.`)
      } catch {
        // Some of these apps do not let a page copy.
        copy.replaceWith(Object.assign(document.createElement('code'), { textContent: address }))
      }
    }
}

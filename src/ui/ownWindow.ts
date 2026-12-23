import { touch } from '../core/config'
import { modal, notify } from './ui'

type Install = Event & { prompt: () => Promise<unknown> }

// Chrome and Edge tell when they can install the page, and ask people once each time.
let install: Install | undefined
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install = e as Install
})
window.addEventListener('appinstalled', () => (install = undefined))

/** Whether the editor has a window without tabs and an address bar. */
export const hasOwnWindow = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true

const apple = () => !('onbeforeinstallprompt' in window) && navigator.vendor.startsWith('Apple')
/** Safari deletes what a page has stored if nobody opens it for a week. An installed app is safe. */
export const forgetful = () => apple() && !hasOwnWindow()

export const ownWindowLabel = () => (touch() ? 'Install as an app' : 'Open in its own window')

function steps() {
  if ('onbeforeinstallprompt' in window)
    return touch()
      ? 'Open the menu of the browser and choose <b>Add to Home screen</b> or <b>Install app</b>.'
      : 'Click the icon at the right end of the address bar. It says <b>Install</b> the first time and <b>Open in app</b> after that. If it is not there yet, wait half a minute and click somewhere in the page.'
  if (apple())
    return touch()
      ? 'Tap the share button of the browser, then <b>Add to Home Screen</b>.'
      : 'In the menu bar of Safari, choose <b>File</b>, then <b>Add to Dock</b>.'
  return undefined
}

/** Leave the tabs and the address bar behind. */
export function openOwnWindow() {
  if (hasOwnWindow()) return notify('The editor has its own window already.')
  if (install) {
    const { prompt } = install
    void prompt.call(install)
    install = undefined
    return
  }
  const how = steps()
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

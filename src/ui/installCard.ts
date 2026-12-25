import { hasOwnWindow } from '../core/address'
import { touch } from '../core/config'
import { asks, canInstall, knowHome, openOwnWindow, ownStorage, progress, type Home } from './ownWindow'
import { $, dialog } from './ui'

// On a phone, the editor offers once by itself to become an app. In the app on
// an iPhone, which starts without notes, it offers to get them.

type Offer = { title: string; text: string; label: string; run: () => void }
function showCard({ title, text, label, run }: Offer) {
  const card = document.createElement('section')
  card.id = 'offer'
  card.setAttribute('aria-labelledby', 'offer-title')
  card.innerHTML = `<img src="${import.meta.env.BASE_URL}document.svg" alt="" width="44" height="44">
    <div><h2 id="offer-title">${title}</h2><p>${text}</p></div>
    <div><button class="outline">Not now</button><button class="accent">${label}</button></div>`
  const [no, yes] = card.querySelectorAll('button')
  no.onclick = () => {
    progress.set({ answered: true })
    card.remove()
  }
  yes.onclick = () => {
    progress.set({ answered: true })
    card.remove()
    run()
  }
  $('footer').before(card)
  return card
}

type Notebook = Home & {
  /** Whether the notes of this app belong to a repository. */
  linked: () => boolean
  /** Get notes from GitHub or a file. */
  getNotes: () => void
  /** Whether something goes on that a question would disturb. */
  busy: () => boolean
}

/** Watch for a good moment to ask. Call this once the page is ready. */
export function offerApp({ linked, getNotes, busy, ...home }: Notebook) {
  knowHome(home)
  if (!touch()) return
  const { since, answered } = progress.get()
  if (!since) progress.set({ since: Date.now() })
  if (answered) return
  // Someone who comes back likes the editor. So does someone who has written something.
  const back = !!since && Date.now() - since > 3600000

  const inApp = hasOwnWindow()
  function offer(): Offer | undefined {
    if (inApp)
      return ownStorage() && !home.written() && !linked()
        ? {
            title: 'Do you have notes already?',
            text: 'Get them from GitHub or from a file.',
            label: 'Get my notes',
            run: getNotes,
          }
        : undefined
    if (!canInstall()) return undefined
    const { answered, backup } = progress.get()
    if (answered || (backup ? !home.backedUp() : !back && !home.written())) return undefined
    return {
      title: backup ? 'Your notes are backed up' : 'Your notes as an app',
      text: backup
        ? 'Now you can put the editor on your home screen.'
        : 'Open them from your home screen, also without internet.',
      label: asks() ? 'Install' : 'Show me how',
      run: openOwnWindow,
    }
  }

  let touched = Date.now()
  for (const event of ['pointerdown', 'touchmove', 'keydown', 'input'])
    window.addEventListener(event, () => (touched = Date.now()), { capture: true, passive: true })
  const calm = inApp ? 1500 : 10000
  const disturbs = () =>
    Date.now() - touched < calm ||
    document.hidden ||
    dialog.open ||
    $('#menu').matches(':popover-open') ||
    !!$('#toast button') ||
    document.documentElement.hasAttribute('data-keyboard') ||
    !!document.querySelector('#recorder:not([hidden]), #chat, .cm-search') ||
    // On a phone, these cover the note.
    (innerWidth <= 740 && !!document.querySelector('aside:not([hidden]), .side-panel:not([hidden])')) ||
    busy()
  let card: HTMLElement | undefined
  setInterval(() => {
    // Whatever it offers may have happened in the meantime.
    if (card?.isConnected) return offer() || card.remove()
    const next = disturbs() ? undefined : offer()
    if (next) card = showCard(next)
  }, 1000)
}

import './ui/style.css'
import { start } from './app'
import { registerPlugins } from './core/commands'
import { loadSettings } from './core/config'
import { explain, logProblem } from './core/problems'
import { plugins } from './plugins'
import { $, body, dialog, modal, notify } from './ui/ui'
import { showReport } from './ui/report'
import { installOffline } from './ui/update'
import { followKeyboard } from './ui/viewport'
import { appearance } from './ui/workspace'

const app = $('#app')
registerPlugins(plugins)
loadSettings(notify)
appearance()
followKeyboard()

function blocked(reason: string) {
  app.inert = true
  modal('Cannot open this notebook', '<p></p><button class="accent" id="retry">Try again</button>')
  $('dialog p').textContent = reason
  $('.dialog-head button').hidden = true
  dialog.oncancel = (e) => e.preventDefault()
  dialog.onclick = null
  $('#retry').onclick = () => location.reload()
}
async function boot() {
  if (location.search === '?trace') {
    app.hidden = true
    const { showTrace } = await import('./agent/trace')
    return showTrace()
  }
  if (!navigator.locks) return start()
  await navigator.locks.request(
    'folio:' + import.meta.env.BASE_URL,
    { mode: 'shared', ifAvailable: true },
    async (lock) => {
      if (!lock) return blocked('An older editor is open. Reload it before opening another window.')
      await start()
      await new Promise<void>((resolve) =>
        window.addEventListener('pagehide', () => resolve(), { once: true }),
      )
    },
  )
}
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
boot().catch((e) => {
  logProblem('The notebook could not open', e)
  const reason = explain(e)
  function show() {
    blocked(reason)
    const report = document.createElement('button')
    report.textContent = 'Copy problem report'
    report.onclick = () => {
      dialog.close()
      dialog.oncancel = null
      $('.dialog-head button').hidden = false
      showReport()
    }
    body.append(report)
  }
  show()
  dialog.addEventListener('close', () => dialog.open || show())
})
installOffline()

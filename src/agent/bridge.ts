import { $, dialog, message, notify } from '../ui/ui'
import type { Host, Opening } from './chat'

type EditorHost = Omit<Host, 'notes' | 'trace'>

// Keep the chat runtime off the startup path. The trace has its own read-only window.
export function connectAgent(host: EditorHost) {
  let traceWindow: Window | null = null
  function openTrace() {
    if (traceWindow && !traceWindow.closed) {
      traceWindow.focus()
      return
    }
    traceWindow = window.open(new URL('./?trace', location.href), '_blank', 'popup,width=820,height=850')
    if (!traceWindow) notify('Allow pop-ups for this site to open the agent trace.')
    else traceWindow.opener = null
  }
  let panel: Awaited<ReturnType<typeof import('./chat').createChat>> | undefined
  let chat: ReturnType<typeof import('./chat').createChat> | undefined
  async function open(opening?: Opening) {
    try {
      chat ??= import('./chat').then(({ createChat }) =>
        createChat({
          ...host,
          notes: host.store.notes,
          trace: openTrace,
        }),
      )
      panel = await chat
      if (!dialog.open) panel.open(opening)
    } catch (e) {
      chat = undefined
      notify('Could not open the agent. ' + message(e))
    }
  }
  $('#agent-status').onclick = () => void open()

  return {
    open,
    close: () => panel?.close(),
    trace: openTrace,
    configure: () => panel?.configure(),
    refreshAccess: () => panel?.refreshAccess(),
  }
}

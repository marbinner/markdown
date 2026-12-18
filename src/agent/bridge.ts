import type { EditorView } from '@codemirror/view'
import { $, dialog, message, notify } from '../ui'
import type { Host } from './chat'

type EditorHost = Omit<Host, 'notes' | 'context' | 'trace'> & { path: () => string }

// The editor can report cursor and account changes without loading the agent.
export function connectAgent(view: EditorView, host: EditorHost) {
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
  async function open(which?: import('./panels').Panel) {
    try {
      chat ??= import('./chat').then(({ createChat }) =>
        createChat({
          ...host,
          notes: host.store.notes,
          trace: openTrace,
          context(includeText = true) {
            const { doc, selection } = view.state
            const { from, to, head, empty } = selection.main
            return {
              path: host.path(),
              line: doc.lineAt(head).number,
              lines: empty ? undefined : doc.lineAt(from).number + '–' + doc.lineAt(to).number,
              selection:
                empty || !includeText
                  ? undefined
                  : doc.sliceString(from, Math.min(to, from + 12000)) +
                    (to - from > 12000 ? ' [truncated]' : ''),
            }
          },
        }),
      )
      panel = await chat
      if (!dialog.open) panel.open(which)
    } catch (e) {
      chat = undefined
      notify('Could not open agent. ' + message(e))
    }
  }
  $('#agent-status').onclick = () => void open()

  return {
    open,
    close: () => panel?.close(),
    trace: openTrace,
    note: () => panel?.note(),
    configure: () => panel?.configure(),
    refreshAccess: () => panel?.refreshAccess(),
  }
}

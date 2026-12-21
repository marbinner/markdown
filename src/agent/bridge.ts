import { cursorContext, type activity } from '../activity'
import { getCM } from '@replit/codemirror-vim'
import type { EditorView } from '@codemirror/view'
import { $, dialog, message, notify } from '../ui'
import type { Host } from './chat'

type EditorHost = Omit<Host, 'notes' | 'context' | 'trace'> & {
  path: () => string
  activity: () => ReturnType<ReturnType<typeof activity>['summary']>
}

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
            const { head } = selection.main
            const from = selection.ranges[0].from
            const to = selection.ranges.at(-1)!.to
            const empty = selection.ranges.length === 1 && selection.main.empty
            const vim = getCM(view)?.state.vim
            const pos = vim?.visualMode && vim.sel?.head
            const row = pos && doc.line(Math.max(1, Math.min(pos.line + 1, doc.lines)))
            const cursor = pos && row ? Math.min(row.to, row.from + pos.ch) : head
            const offset = Math.max(0, Math.min(cursor, doc.length))
            const line = doc.lineAt(offset)
            const detail = includeText
              ? {
                  offset,
                  column: offset - line.from + 1,
                  mode: vim ? vim.mode || 'normal' : 'text',
                  cursorContext: cursorContext(doc, offset),
                  ranges: empty
                    ? undefined
                    : selection.ranges.slice(0, 64).map(({ anchor, head }) => ({ anchor, head })),
                  ...host.activity(),
                }
              : {}
            return {
              path: host.path(),
              line: line.number,
              ...detail,
              lines: empty
                ? undefined
                : doc.lineAt(from).number + '–' + doc.lineAt(Math.max(from, to - 1)).number,
              selection:
                empty || !includeText
                  ? undefined
                  : selection.ranges
                      .slice(0, 64)
                      .map((r) => doc.sliceString(r.from, Math.min(r.to, r.from + 12000)))
                      .join('\n')
                      .slice(0, 12000) +
                    (selection.ranges.length > 64 ||
                    selection.ranges.reduce((n, r) => n + r.to - r.from, 0) > 12000
                      ? ' [truncated]'
                      : ''),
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

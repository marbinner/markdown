import type { activity, cursorContext } from '../activity'
import { $, modal } from '../ui'

export type Snapshot = Partial<ReturnType<ReturnType<typeof activity>['summary']>> & {
  path: string
  line: number
  column?: number
  lines?: string
  selection?: string
  cursorContext?: ReturnType<typeof cursorContext>
}

export function showContext(snapshot: Snapshot) {
  modal('Editor context', '<div id="agent-context"></div>')
  const panel = $('#agent-context')
  function add(tag: string, text: string, parent = panel) {
    const node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }
  add('p', 'This is the editor context for your next message. It updates as you type.')
  add('strong', snapshot.path + ' · Line ' + snapshot.line + ', column ' + snapshot.column)
  const caret = add('pre', snapshot.cursorContext?.before ?? '')
  add('mark', '│', caret).setAttribute('aria-label', 'Cursor')
  caret.append(snapshot.cursorContext?.after ?? '')
  if (snapshot.selection) {
    add('strong', 'Selection · ' + snapshot.lines)
    add('pre', snapshot.selection)
  }
  if (snapshot.recentActions?.length) {
    add('strong', 'Recent edits · newest first')
    for (const edit of snapshot.recentActions) {
      const row = add('pre', '')
      add('small', 'Line ' + edit.line + ', column ' + edit.column, row)
      if (edit.before) add('del', '− ' + edit.before, row)
      if (edit.after) add('ins', '+ ' + edit.after, row)
    }
  }
  if (snapshot.recentlyEdited?.length)
    add('p', 'Recently edited · ' + snapshot.recentlyEdited.join(', '))
}

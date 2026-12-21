import { Transaction } from '@codemirror/state'

type Edit = { path: string; line: number; action: string; inserted: number; removed: number; at: number }

// CodeMirror user events describe intent (input.type, input.paste, delete,
// undo...). Keep small summaries, never a keystroke log or deleted text.
export function activity() {
  const edits: Edit[] = []
  function record(path: string, tr: Transaction) {
    const action = tr.annotation(Transaction.userEvent) ?? 'edit'
    const now = Date.now()
    const line = tr.startState.doc.lineAt(tr.startState.selection.main.head).number
    let edit = edits[0]
    if (
      !edit ||
      edit.path !== path ||
      edit.action !== action ||
      edit.line !== line ||
      now - edit.at > 3000
    ) {
      edit = { path, line, action, inserted: 0, removed: 0, at: now }
      edits.unshift(edit)
      edits.length = Math.min(edits.length, 12)
    }
    edit.at = now
    tr.changes.iterChangedRanges((from, to, a, b) => {
      edit.removed += to - from
      edit.inserted += b - a
    })
  }
  return {
    record,
    summary: (recent: string[]) => ({
      recentlyViewed: recent.slice(0, 6),
      recentlyEdited: [...new Set(edits.map((e) => e.path))].slice(0, 5),
      recentActions: edits.slice(0, 6).map(({ at, ...e }) => ({
        ...e,
        secondsAgo: Math.max(0, Math.floor((Date.now() - at) / 1000)),
      })),
    }),
  }
}

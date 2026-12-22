import { changeInfo, touches } from '../core/changes.ts'
import { type ChangeDesc, type Text, type Transaction } from '@codemirror/state'

// Take bounded excerpts only when the user sends a message. A clipped credential
// or embedded image can otherwise fill the entire context window.
function excerpt(doc: Text, from: number, to: number) {
  if (from >= to) return ''
  const start = Math.max(0, from - 192)
  const text = doc.sliceString(start, Math.min(doc.length, to + 192))
  const skip =
    /data:image\/[^;\s]+;base64,[\w+/=]+|(?:sk-or-|gh[pousr]_|github_pat_)[\w-]+|(?:api[_-]?key|password|secret|token)\s*[:=]\s*(?:"[^"\r\n]*"?|'[^'\r\n]*'?|[^\s"']+)|[\w+/=]{160,}/gi
  let result = ''
  for (const match of text.matchAll(skip)) {
    const a = start + match.index,
      b = a + match[0].length
    if (a >= to) break
    if (b <= from) continue
    result += doc.sliceString(from, Math.max(from, a)) + '[omitted]'
    from = Math.min(b, to)
  }
  return result + doc.sliceString(from, to)
}

export function cursorContext(doc: Text, offset: number) {
  const line = doc.lineAt(offset).number
  const from = Math.max(doc.line(Math.max(1, line - 3)).from, offset - 480)
  const to = Math.min(doc.line(Math.min(doc.lines, line + 3)).to, offset + 480)
  return { before: excerpt(doc, from, offset), after: excerpt(doc, offset, to) }
}

type Edit = {
  path: string
  before: Text
  after: Text
  changes: ChangeDesc
  at: number
}

function changeText(doc: Text, from: number, to: number) {
  if (to - from <= 180) return excerpt(doc, from, to)
  return excerpt(doc, from, from + 90) + '…' + excerpt(doc, to - 90, to)
}

type Diff = {
  line: number
  column: number
  before: string
  after: string
  removed: number
  inserted: number
  secondsAgo: number
}

function diffs(edit: Edit, limit: number) {
  const result: Diff[] = []
  const secondsAgo = Math.max(0, Math.floor((Date.now() - edit.at) / 1000))
  edit.changes.iterChangedRanges((from, to, start, end) => {
    if (result.length >= limit) return
    const before = changeText(edit.before, from, to)
    const after = changeText(edit.after, start, end)
    if (before === after && to - from === end - start) return
    const line = edit.before.lineAt(from)
    result.push({
      line: line.number,
      column: from - line.from + 1,
      before,
      after,
      removed: to - from,
      inserted: end - start,
      secondsAgo,
    })
  })
  return result
}

export type ActivitySummary = { recentlyEdited: string[]; recentActions?: Diff[] }

const lifetime = 10 * 60 * 1000

export function activity() {
  // Compose adjacent typing, corrections and deletions into a single net edit.
  // CodeMirror text is immutable and shares unchanged lines across snapshots.
  const edits: Edit[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  function clear() {
    clearTimeout(timer)
    timer = undefined
    edits.length = 0
  }
  // Release old document references even when the editor stays idle.
  function expire() {
    const now = Date.now()
    while (edits.length && now - edits.at(-1)!.at >= lifetime) edits.pop()
    const oldest = edits.at(-1)
    if (!oldest) return clear()
    timer = setTimeout(expire, lifetime - (now - oldest.at))
    timer.unref?.()
  }
  function record(path: string, tr: Transaction) {
    if (!tr.docChanged) return
    const { origin, ranges } = changeInfo(tr)
    if (origin === 'agent' || origin === 'external') return
    const now = Date.now()
    const previous = edits[0]
    let merge = false
    if (previous?.path === path && previous.after === tr.startState.doc && now - previous.at <= 5000) {
      previous.changes.iterChangedRanges((_a, _b, from, to) => {
        if (!merge && touches(ranges, from, to)) merge = true
      })
    }
    if (merge) {
      previous.changes = previous.changes.composeDesc(tr.changes.desc)
      previous.after = tr.newDoc
      previous.at = now
    } else {
      edits.unshift({
        path,
        at: now,
        before: tr.startState.doc,
        after: tr.newDoc,
        changes: tr.changes.desc,
      })
      if (edits.length > 6) edits.pop()
      if (timer === undefined) expire()
    }
  }
  function summary(path: string, doc: Text): ActivitySummary {
    const recent = edits.filter((edit) => Date.now() - edit.at < lifetime)
    const recentActions = []
    for (const edit of recent) {
      if (edit.path !== path) continue
      // An agent edit or a replacement from another tab starts a new baseline.
      if (edit.after !== doc) break
      recentActions.push(...diffs(edit, 3 - recentActions.length))
      if (recentActions.length >= 3) break
      doc = edit.before
    }
    return {
      recentlyEdited: [...new Set(recent.map((e) => e.path))].slice(0, 3),
      recentActions: recentActions.length ? recentActions : undefined,
    }
  }
  return { record, summary, clear }
}

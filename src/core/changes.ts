import type { Transaction } from '@codemirror/state'

type Span = { from: number; to: number }

// CodeMirror keeps changes and selections sorted and non-overlapping. Find
// the first range ending at or after the start, including touching endpoints.
export function touches(ranges: readonly Span[], from: number, to: number) {
  let low = 0,
    high = ranges.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (ranges[middle].to < from) low = middle + 1
    else high = middle
  }
  return low < ranges.length && ranges[low].from <= to
}

function origin(tr: Transaction) {
  if (tr.isUserEvent('agent')) return 'agent'
  if (tr.isUserEvent('external')) return 'external'
  if (tr.isUserEvent('undo')) return 'undo'
  if (tr.isUserEvent('redo')) return 'redo'
  return 'user'
}

function analyze(tr: Transaction) {
  const ranges: Span[] = []
  let inserted = 0,
    removed = 0
  tr.changes.iterChangedRanges((from, to, start, end) => {
    ranges.push({ from, to })
    inserted += end - start
    removed += to - from
  })
  return {
    origin: origin(tr),
    from: ranges[0]?.from ?? 0,
    to: ranges.at(-1)?.to ?? 0,
    inserted,
    removed,
    rangeCount: ranges.length,
    length: tr.newDoc.length,
    ranges,
  }
}

// Live rendering, recent edits and event consumers share one scan. No
// reference to a transaction or its document survives through this cache.
const analyzed = new WeakMap<Transaction, ReturnType<typeof analyze>>()
export function changeInfo(tr: Transaction) {
  let info = analyzed.get(tr)
  if (!info) {
    info = analyze(tr)
    analyzed.set(tr, info)
  }
  return info
}

export function documentChange(path: string, tr: Transaction) {
  const { ranges: _ranges, ...summary } = changeInfo(tr)
  return { type: 'document.changed' as const, path, ...summary }
}

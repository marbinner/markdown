import { diff, presentableDiff } from '@codemirror/merge'
import { lineFeeds } from '../notebook/notebook.ts'
import { withoutImages } from './images.ts'

type Span = [from: number, to: number]
export type DiffLine = {
  kind: 'same' | 'added' | 'removed' | 'gap'
  text: string
  /** The place in the new text, counted from 1. */
  line: number
  /** What changed within the line, when most of it stayed. Empty where text only came or went. */
  marks?: Span[]
}

const context = 2
// Paragraphs are often one long line. Show the part that changed.
const longLine = 160
const around = 40
// Finding the changed words pays off for a few lines, not for a rewritten note.
const fewLines = 50
const limits = { timeout: 20 }

const read = (text: string) => (text ? withoutImages(lineFeeds(text)).split('\n') : [])

// Compare whole lines first by giving each its own character. A plain text diff
// would mix up neighboring lines that happen to share some words.
function changedRanges(old: string[], lines: string[]) {
  const codes = new Map<string, string>()
  const encode = (list: string[]) =>
    list
      .map((line) => {
        const code = codes.get(line) ?? String.fromCharCode(codes.size)
        codes.set(line, code)
        return code
      })
      .join('')
  const a = encode(old),
    b = encode(lines)
  if (codes.size < 0xd800) return diff(a, b, limits)
  return [{ fromA: 0, toA: old.length, fromB: 0, toB: lines.length }]
}

/** Split changes within a block of lines into the parts that fall on each line. */
function marksByLine(lines: string[], changes: Span[]) {
  let start = 0
  return lines.map((text) => {
    const from = start
    start += text.length + 1
    const marks = changes
      .map(([a, b]): Span => [Math.max(0, a - from), Math.min(text.length, b - from)])
      .filter(([a, b]) => a <= b)
    return { text, marks }
  })
}

const mostly = (text: string, marks: Span[]) =>
  marks.reduce((sum, [a, b]) => sum + b - a, 0) > text.trim().length * 0.8

function clip(text: string, marks: Span[]) {
  if (text.length <= longLine) return { text, marks }
  const from = Math.max(0, marks[0][0] - around)
  const to = Math.min(text.length, marks.at(-1)![1] + around)
  const start = from ? '…' : ''
  const shift = start.length - from
  return {
    text: start + text.slice(from, to) + (to < text.length ? '…' : ''),
    marks: marks.map(([a, b]): Span => [a + shift, b + shift]),
  }
}

/** The changed lines of a note with a little of the text around them. */
export function diffLines(before: string, after: string): DiffLine[] {
  const old = read(before),
    lines = read(after)
  const rows: DiffLine[] = []
  // Blank lines say nothing about where a change is.
  function same(from: number, to: number) {
    for (let i = from; i < to; i++)
      if (lines[i].trim()) rows.push({ kind: 'same', text: lines[i], line: i + 1 })
  }
  let end = 0
  for (const { fromA, toA, fromB, toB } of changedRanges(old, lines)) {
    const nearby = Math.min(end + context, fromB)
    const start = Math.max(rows.length ? nearby : 0, fromB - context)
    if (rows.length) {
      same(end, nearby)
      if (start > nearby) rows.push({ kind: 'gap', text: '', line: nearby + 1 })
    }
    same(start, fromB)

    const removed = old.slice(fromA, toA),
      added = lines.slice(fromB, toB)
    const changes =
      removed.length && added.length && removed.length + added.length <= fewLines
        ? presentableDiff(removed.join('\n'), added.join('\n'), limits)
        : []
    function list(kind: 'added' | 'removed', block: string[], spans: Span[]) {
      for (const [i, { text, marks }] of marksByLine(block, spans).entries()) {
        const line = fromB + 1 + (kind === 'added' ? i : 0)
        if (!marks.length || mostly(text, marks)) rows.push({ kind, text, line })
        else rows.push({ kind, line, ...clip(text, marks) })
      }
    }
    list(
      'removed',
      removed,
      changes.map((c) => [c.fromA, c.toA]),
    )
    list(
      'added',
      added,
      changes.map((c) => [c.fromB, c.toB]),
    )
    end = toB
  }
  if (rows.length) same(end, Math.min(end + context, lines.length))
  return rows
}

/** The line to open for a change, even if the note has moved on since. */
export function changedLine(rows: DiffLine[], after: string, current: string) {
  const line = rows.find(({ kind }) => kind === 'added' || kind === 'removed')?.line ?? 1
  const written = lineFeeds(after).split('\n')[line - 1]
  const lines = lineFeeds(current).split('\n')
  if (!written?.trim() || lines[line - 1] === written) return line
  return lines.indexOf(written) + 1 || line
}

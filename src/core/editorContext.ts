import type { EditorState, Text } from '@codemirror/state'
import { cursorContext, type ActivitySummary } from '../editor/activity.ts'
import { editorSchemaVersion } from './events.ts'

// CodeMirror ranges are half-open. Vim's visual cursor can be on the last
// included character, one position before the end of that range.
export function editorPosition(
  { doc, selection }: EditorState,
  path: string,
  mode: string,
  visualHead?: { line: number; ch: number },
) {
  let offset = selection.main.head
  if (visualHead) {
    const row = doc.line(Math.max(1, Math.min(visualHead.line + 1, doc.lines)))
    offset = Math.max(row.from, Math.min(row.to, row.from + visualHead.ch))
  }
  const line = doc.lineAt(offset)
  const ranges = selection.ranges
  const from = ranges[0].from
  const to = ranges.at(-1)!.to
  return {
    path,
    mode,
    offset,
    line: line.number,
    column: offset - line.from + 1,
    rangeCount: ranges.length,
    lines:
      ranges.length === 1 && selection.main.empty
        ? undefined
        : doc.lineAt(from).number + '–' + doc.lineAt(Math.max(from, to - 1)).number,
  }
}

export type EditorPosition = ReturnType<typeof editorPosition>

const maxRanges = 64
const maxSelection = 12000

// Share one character budget across all ranges, including their separators.
function selectedText(doc: Text, ranges: EditorState['selection']['ranges']) {
  let text = ''
  for (const [i, range] of ranges.entries()) {
    if (i === maxRanges || text.length === maxSelection) return text + ' [truncated]'
    if (i) text += '\n'
    const end = Math.min(range.to, range.from + maxSelection - text.length)
    text += doc.sliceString(range.from, end)
    if (end < range.to) return text + ' [truncated]'
  }
  return text
}

// Materialize text only for an explicit consumer such as /context or Send.
export function editorSnapshot(
  { doc, selection }: EditorState,
  position: EditorPosition,
  activity: ActivitySummary,
) {
  return {
    version: editorSchemaVersion,
    ...position,
    cursorContext: cursorContext(doc, position.offset),
    ranges: position.lines
      ? selection.ranges.slice(0, maxRanges).map(({ anchor, head }) => ({ anchor, head }))
      : undefined,
    selection: position.lines ? selectedText(doc, selection.ranges) : undefined,
    ...activity,
  }
}

export type EditorSnapshot = ReturnType<typeof editorSnapshot>

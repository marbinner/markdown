import { markdownLanguage } from '@codemirror/lang-markdown'

type Change = { from: number; to?: number; insert: string }

// Everything that can stand in front of the text of a list item.
const markers = /^(?:[ \t>]|(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$))*/

function lineAt(text: string, offset: number) {
  const start = text.slice(0, offset).lastIndexOf('\n') + 1
  return { start, line: text.slice(start).split('\n', 1)[0] }
}

/** The change that ticks or clears the box in a line of source. */
export function toggleBox(line: string, start: number): Change | undefined {
  const at = markers.exec(line)![0].length
  const [, tick] = /^\[([ xX])\](?=\s|$)/.exec(line.slice(at)) ?? []
  if (!tick) return undefined
  const from = start + at + 1
  return { from, to: from + 1, insert: tick === ' ' ? 'x' : ' ' }
}

/** The change for the list item around an offset. An item without a box gets one. */
export function toggleTask(text: string, offset: number): Change | undefined {
  const { start, line } = lineAt(text, offset)
  // One line can start several lists, as in "- - text". Its text is in the last.
  const words = start + markers.exec(line)![0].length
  let node = markdownLanguage.parser.parse(text).resolveInner(words, -1)
  while (node.name !== 'ListItem') {
    if (!node.parent) return undefined
    node = node.parent
  }
  const item = lineAt(text, node.from)
  const box = toggleBox(item.line, item.start)
  if (box) return box
  const [marker] = /^\s*\S+[ \t]*/.exec(item.line.slice(node.from - item.start))!
  return { from: node.from + marker.length, insert: /[ \t]$/.test(marker) ? '[ ] ' : ' [ ] ' }
}

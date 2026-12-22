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
  // The first word can be in a deeper list than the space in front of it.
  const word = start + line.search(/[^ \t>]|$/)
  let node = markdownLanguage.parser.parse(text).resolveInner(word, 1)
  while (node.name !== 'ListItem') {
    if (!node.parent) return undefined
    node = node.parent
  }
  const item = lineAt(text, node.from)
  const box = toggleBox(item.line, item.start)
  if (box) return box
  const [prefix] = markers.exec(item.line)!
  return { from: item.start + prefix.length, insert: /[ \t]$/.test(prefix) ? '[ ] ' : ' [ ] ' }
}

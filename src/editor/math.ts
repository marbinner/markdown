import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

/**
 * A formula in the source. The marks around it are `from` to `start` and `end`
 * to `to`. One that is still being typed isn't `closed` and ends with the text
 * that may belong to it.
 */
export type Formula = {
  from: number
  start: number
  end: number
  to: number
  display: boolean
  closed: boolean
}

// Find the block or phrase that Markdown takes literally. Ask the outer tree,
// since the languages in code fences have trees of their own.
function literal(state: EditorState, at: number, side: -1 | 1) {
  for (let node = syntaxTree(state).resolve(at, side); ;) {
    if (/^(?:InlineCode|FencedCode|CodeBlock|URL|HTMLBlock|CommentBlock)$/.test(node.name)) return node
    if (!node.parent) return
    node = node.parent
  }
}

/** The code around a cursor, if there is any. */
function codeAround(state: EditorState, at: number) {
  const node = literal(state, at, -1)
  if (!node || at < node.to) return node
  // At its end, code goes on only while nothing has closed it.
  const open =
    node.name === 'FencedCode' ? node.getChildren('CodeMark').length < 2 : node.name === 'CodeBlock'
  return open ? node : undefined
}

/** Whether the text before a cursor opens inline code that has no closing mark yet. */
function opensCode(state: EditorState, at: number) {
  const before = state.sliceDoc(state.doc.lineAt(at).from, at)
  if (!before.includes('`')) return false
  const rest = before.replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, '')
  // Two marks or one in a word are quotes and typos, not code.
  return /(?<![`\w])`(?!`)[^`]*$/.test(rest)
}
export const inCode = (state: EditorState, at: number) => !!codeAround(state, at) || opensCode(state, at)

/** What stands in front of a block inside quotes and lists. */
export const container = /^(?:[\s>]|[-*+]\s|\d+[.)]\s)*/

const near = 30_000
const closing = { $$: '$$', '\\[': '\\]', $: '$', '\\(': '\\)' }
type Mark = keyof typeof closing

/**
 * Display equations around an offset, found the way the renderer does. One
 * without closing marks can only be the last, since any later mark closes it.
 */
export function displayFormulas(state: EditorState, at: number) {
  const { doc } = state
  const top = doc.lineAt(Math.max(0, at - near)).from
  const text = doc.sliceString(top, doc.lineAt(Math.min(doc.length, at + near)).to)
  // Which mark opens and which closes depends on all marks before it. No
  // equation goes on past a heading, so it is a safe place to start and stop.
  const skipped = at > top ? text.lastIndexOf('\n#', at - top - 1) + 1 : 0
  const heading = text.indexOf('\n#', at - top)
  const section = text.slice(skipped, heading < 0 ? undefined : heading)
  const found: Formula[] = []
  let open: { from: number; mark: Mark } | undefined
  function add(end: number, closed: boolean) {
    const { from } = open!
    found.push({ from, start: from + 2, end, to: closed ? end + 2 : end, display: true, closed })
    open = undefined
  }
  for (const { 0: line, index } of section.matchAll(/^.*(?:\$\$|\\[[\]]).*$/gm)) {
    const from = top + skipped + index
    const end = from + line.trimEnd().length - 2
    const closes = () => line.trimEnd().endsWith(closing[open!.mark])
    if (open) {
      if (closes()) add(end, true)
      continue
    }
    const indent = container.exec(line)![0].length
    const mark = line.slice(indent, indent + 2)
    if (mark !== '$$' && mark !== '\\[') continue
    // Text after a second pair of dollars makes this an ordinary sentence.
    if (mark === '$$' && /\$\$.*\S/.test(line.slice(indent + 2))) continue
    if (literal(state, from + indent, 1)) continue
    open = { from: from + indent, mark }
    if (end >= from + indent + 2 && closes()) add(end, true)
  }
  if (open) {
    const { from } = open
    const rest = section.slice(from - top - skipped)
    const blank = rest.search(/\n\s*(?:\n|$)/)
    add(from + (blank < 0 ? rest.length : blank), false)
  }
  return found
}

const newBlock = /^\s*(?:$|[-*+>|#]|\d+[.)]\s|\$\$|\\\[|```|~~~)/

/** Formulas in the paragraph around an offset, by the rules of the renderer. */
export function inlineFormulas(state: EditorState, at: number) {
  const { doc } = state
  const here = doc.lineAt(at)
  let first = here
  let last = here
  while (first.number > Math.max(1, here.number - 50) && !newBlock.test(first.text)) {
    const above = doc.line(first.number - 1)
    if (/^\s*(?:$|\$\$|\\\]|```|~~~)/.test(above.text)) break
    first = above
  }
  while (last.number < Math.min(doc.lines, here.number + 50)) {
    const below = doc.line(last.number + 1)
    if (newBlock.test(below.text)) break
    last = below
  }
  const text = doc.sliceString(first.from, last.to)
  const cursor = at - first.from
  const found: Formula[] = []
  let open: { from: number; start: number; mark: Mark } | undefined
  function add(end: number, closed: boolean) {
    const { from, start, mark } = open!
    const to = closed ? end + mark.length : end
    const [a, b, c, d] = [from, start, end, to].map((offset) => first.from + offset)
    found.push({ from: a, start: b, end: c, to: d, display: false, closed })
    open = undefined
  }
  const space = (index: number) => /^\s?$/.test(text.charAt(index))
  for (const { 0: mark, index } of text.matchAll(/\\[^]|\$+/g)) {
    if (mark !== '$' && mark !== '\\(' && mark !== '\\)') continue
    if (open && (mark === '\\(' || (mark === '$') !== (open.mark === '$'))) continue
    if (literal(state, first.from + index, 1)) continue
    if (open) {
      // Behind a space at the cursor, someone still types.
      const ends = !space(index - 1) || index === cursor
      const closes = mark !== '$' || (ends && !/\w/.test(text.charAt(index + 1)))
      if (closes) {
        add(index, true)
        continue
      }
      // A dollar with space on both sides belongs to the formula. Any other
      // one means that the first was just a dollar.
      if (space(index - 1) && space(index + 1) && index !== cursor - 1) continue
      add(index, false)
    }
    if (mark === '\\)') continue
    const opens =
      mark === '\\(' ||
      (!/\w/.test(text.charAt(index - 1)) && (cursor === index + 1 || !space(index + 1)))
    if (opens) open = { from: index, start: index + mark.length, mark }
  }
  if (open) add(text.length, false)
  return found
}

const holds = (at: number) => (formula: Formula) => formula.start <= at && at <= formula.end

/** The formula around a cursor, even if its closing marks are still missing. */
export function formulaAt(state: EditorState, at: number): Formula | undefined {
  const code = codeAround(state, at)
  if (code) {
    const info = code.getChild('CodeInfo')
    if (code.name !== 'FencedCode' || !info || state.sliceDoc(info.from, info.to).trim() !== 'math')
      return
    const marks = code.getChildren('CodeMark')
    const closed = marks.length > 1
    const start = state.doc.lineAt(code.from).to + 1
    const end = closed ? state.doc.lineAt(marks[1].from).from - 1 : code.to
    if (at < start || at > end) return
    return { from: code.from, start, end, to: code.to, display: true, closed }
  }
  const display = displayFormulas(state, at).find(holds(at))
  if (display) return display
  if (opensCode(state, at)) return
  const inline = inlineFormulas(state, at).find(holds(at))
  // Two amounts such as "$5 and $6" are not a formula. Neither is one so far.
  const price = /^\d[\d,.]*(?:[)\]!?;:]|\s+[a-z]{2,}\b)/i
  if (inline && !inline.closed && price.test(state.sliceDoc(inline.start, at))) return
  return inline
}

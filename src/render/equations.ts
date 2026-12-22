import type { Block } from './render.ts'

// What the editor needs to know about equations at startup, without KaTeX.

export const equationsOf = ({ math, nested = [] }: Block) => (math ? [math] : nested)

// A \label{name} stands in a display equation, \ref{name} and \eqref{name}
// anywhere in the note.
// Leave out what TeX and HTML treat as special. A name appears in both.
const label = '([^{}\\\\<>&"\'$%#~^\\n]+)'
export const referencePattern = '\\\\(eqref|ref) *\\{' + label + '\\}'

const anchor = 'equation:'
/** The address of an equation within its note, as in `Note.md#equation:main`. */
export const equationAddress = (name: string) => anchor + name
export const labelOf = (address: string) =>
  address.startsWith(anchor) ? address.slice(anchor.length) : undefined

/** Find the name in the reference around an offset. */
export function referenceAt(text: string, offset: number) {
  const from = text.lastIndexOf('\n', offset - 1) + 1
  const [line] = text.slice(from).split('\n', 1)
  for (const { index, 0: whole, 2: name } of line.matchAll(new RegExp(referencePattern, 'g')))
    if (from + index <= offset && from + index + whole.length >= offset) return name
  return undefined
}

const token = new RegExp(
  '%[^\\n]*|\\\\(begin|end)(?![a-zA-Z])|\\\\label\\s*\\{' +
    label +
    '\\}|\\\\cr(?![a-zA-Z])|\\\\[^]|[{}]',
  'g',
)

/** List the labels in an equation with the row that each of them names. */
export function findLabels(source: string) {
  const labels: { name: string; row: number }[] = []
  if (!source.includes('\\label')) return labels
  // Only the outer environment has numbered rows, not a matrix inside it.
  let row = 0
  let depth = 0
  let braces = 0
  for (const [mark, edge, name] of source.matchAll(token)) {
    if (edge) depth += edge === 'begin' ? 1 : -1
    else if (name) labels.push({ name, row })
    else if (mark === '{') braces++
    else if (mark === '}') braces--
    else if ((mark === '\\\\' || mark === '\\cr') && depth < 2 && !braces) row++
  }
  return labels
}

/** What each label stands for: a number, a manual tag, or nothing to show. */
export type Labels = Map<string, string | undefined>

const link = /<(a|mtext)(?: class="[^"]*")? href="#(ref|eqref):([^"]+)">.*?<\/\1>/g
const title = ' title="No equation in this note has this label"'

/** Put the numbers into the references of a block, once all are known. */
export function fillReferences(block: Block, labels: Labels) {
  function text(command: string, name: string) {
    const number = labels.has(name) ? (labels.get(name) ?? name) : name + '?'
    return command === 'ref' ? number : '(' + number + ')'
  }
  function fill(html: string) {
    // Most markup has none. Looking first is faster.
    if (!html.includes('ref:')) return html
    return html.replace(link, (_, tag, command, name) => {
      const number = text(command, name)
      if (tag === 'mtext') return `<mtext>${number}</mtext>`
      return labels.has(name)
        ? `<a class="equation-link" href="#${equationAddress(name)}">${number}</a>`
        : `<span class="equation-link missing"${title}>${number}</span>`
    })
  }
  block.html = fill(block.html)
  for (const equation of equationsOf(block))
    if (equation.preview) equation.preview = fill(equation.preview)
  if (block.heading)
    block.heading.title = block.heading.title.replace(new RegExp(referencePattern, 'g'), (_, ...found) =>
      text(found[0], found[1]),
    )
}

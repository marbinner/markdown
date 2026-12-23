import type { Block } from './render.ts'

// What the editor needs to know about equations at startup, without KaTeX.

export const equationsOf = ({ math, nested = [] }: Block) => (math ? [math] : nested)

// A \label{name} stands in a display equation, \ref{name} and \eqref{name}
// anywhere in the note.
// Leave out what TeX and HTML treat as special. A name appears in both.
export const labelPattern = '([^{}\\\\<>&"\'$%#~^\\n]+)'
export const referencePattern = '\\\\(eqref|ref) *\\{' + labelPattern + '\\}'

const anchor = 'equation:'
/** The address of an equation within its note, as in `Note.md#equation:main`. */
export const equationAddress = (name: string) => anchor + name
export const labelOf = (address: string) =>
  address.startsWith(anchor) ? address.slice(anchor.length) : undefined

/** Find the reference around an offset. */
export function referenceAt(text: string, offset: number) {
  const start = text.lastIndexOf('\n', offset - 1) + 1
  const [line] = text.slice(start).split('\n', 1)
  for (const { index, 0: whole, 2: name } of line.matchAll(new RegExp(referencePattern, 'g'))) {
    const from = start + index
    const to = from + whole.length
    if (from <= offset && to >= offset) return { from, to, name }
  }
  return undefined
}

const token = new RegExp(
  '%[^\\n]*|\\\\(begin|end)(?![a-zA-Z])|\\\\label\\s*\\{' +
    labelPattern +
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

/** What the labels of a note stand for: a number, a manual tag, or nothing to show. */
export class Labels extends Map<string, string | undefined> {
  /** Names that a later label uses again. The first one counts. */
  readonly repeated = new Set<string>()
  /** Give a name its number. Returns false if the name is taken. */
  define(name: string, number?: string) {
    if (this.has(name)) {
      this.repeated.add(name)
      return false
    }
    this.set(name, number)
    return true
  }
}

/**
 * What labels of other notes stand for. `note` is the name of the one that has
 * the label, or empty if that goes without saying. Without it, several notes do.
 */
export type Elsewhere = ReadonlyMap<string, { note?: string; number?: string }>

type Answer = { number: string; place?: string; problem?: string; missing?: boolean }

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = (text: string) => text.replace(/[&<>"]/g, (mark) => escapes[mark])

const link = /<(a|mtext)(?: class="[^"]*")? href="#(ref|eqref):([^"]+)">(.*?)<\/\1>/g
const written = new RegExp(referencePattern, 'g')

// Fill in the references that have an answer and leave the others as they are.
function fill(block: Block, answer: (name: string) => Answer | undefined) {
  const shown = (command: string, number: string) => (command === 'ref' ? number : `(${number})`)
  function markup(html: string) {
    // Most markup has none. Looking first is faster.
    if (!html.includes('ref:')) return html
    return html.replace(link, (whole, tag, command, name, inner) => {
      const found = answer(name)
      if (!found) return whole
      const { place = '', problem, missing } = found
      const number = shown(command, found.number)
      if (tag === 'mtext') return `<mtext>${number + escape(place)}</mtext>`
      // A formula only has room for the number. The rest is in its title there.
      const inFormula = inner.startsWith('<')
      const note = place && !inFormula ? `<span class="elsewhere">${escape(place)}</span>` : ''
      const reason = problem ?? (inFormula ? place.trim() : '')
      const mark = problem ? ' missing' : reason && ' elsewhere'
      const type = `class="equation-link${mark}"${reason && ` title="${escape(reason)}"`}`
      return missing
        ? `<span ${type}>${number}</span>`
        : `<a ${type} href="#${equationAddress(name)}">${number + note}</a>`
    })
  }
  block.html = markup(block.html)
  for (const equation of equationsOf(block))
    if (equation.preview) equation.preview = markup(equation.preview)
  if (block.heading)
    block.heading.title = block.heading.title.replace(written, (whole, command, name) => {
      const found = answer(name)
      return found ? shown(command, found.number) + (found.place ?? '') : whole
    })
}

/** Put the numbers into the references of a block, once the note is counted. */
export function fillReferences(block: Block, labels: Labels) {
  const outside = new Set<string>()
  fill(block, (name) => {
    if (!labels.has(name)) return void outside.add(name)
    const problem = labels.repeated.has(name)
      ? 'This note has this label more than once. The number is that of the first.'
      : undefined
    return { number: labels.get(name) ?? name, problem }
  })
  if (outside.size) block.outside = [...outside]
}

/** Fill in the references that lead out of the note, or say why they cannot. */
export function fillOutside(block: Block, elsewhere?: Elsewhere): Block {
  if (!block.outside) return block
  const { heading, math, nested } = block
  // The one from the renderer stays, since the other notes can change.
  const filled: Block = {
    ...block,
    ...(heading && { heading: { ...heading } }),
    ...(math && { math: { ...math } }),
    ...(nested && { nested: nested.map((equation) => ({ ...equation })) }),
  }
  fill(filled, (name) => {
    const target = elsewhere?.get(name)
    if (!target) {
      const problem = elsewhere ? 'No note has this label.' : 'Nothing here has this label.'
      return { number: name + '?', problem, missing: true }
    }
    const { note, number = name } = target
    if (note !== undefined) return { number, place: note && ' in ' + note }
    const problem =
      'Several notes have this label. Follow it to choose one, or link to the one you mean.'
    return { number, place: ' in several notes', problem }
  })
  return filled
}

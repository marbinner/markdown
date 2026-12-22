import { headings, lineAt } from '../notebook/links.ts'

type Range = { from: number; to: number }
/** What to check, and the statement that it proves if that is not a part of it. */
export type Passage = Range & {
  what: 'selection' | 'proof' | 'section' | 'note'
  statement?: Range
}

type Callout = Range & { kind: string; title: string }
const opening = /^ {0,3}>[ \t]?\[!([^\]]+)\][-+]?(.*)$/
/** The callouts that someone proves. */
const statements = new Set(
  'theorem lemma proposition corollary claim fact conjecture example exercise problem'.split(' '),
)

/** Quotes that start with [!theorem], [!proof] or another word. */
function callouts(text: string) {
  const found: Callout[] = []
  let quote: Partial<Callout> | undefined
  let from = 0
  for (const line of text.split('\n')) {
    const to = from + line.length
    if (!/^ {0,3}>/.test(line)) quote = undefined
    else if (quote) quote.to = to
    else {
      const [, kind, title] = opening.exec(line) ?? []
      quote = { from, to, kind: kind?.trim().toLowerCase(), title }
      if (kind) found.push(quote as Callout)
    }
    from = to + 1
  }
  return found
}

/** What a proof names in its title, as in `[!proof] of Lemma \ref{lem:main}`, or what is above it. */
function statementOf(proof: Callout, text: string, all: Callout[]) {
  const [, label] = /\\(?:eq)?ref\s*\{([^}]+)\}/.exec(proof.title) ?? []
  if (label) return all.find(({ from, to }) => text.slice(from, to).includes('\\label{' + label + '}'))
  return all.findLast(({ from, kind }) => from < proof.from && statements.has(kind))
}

function proofAt(text: string, offset: number): Passage | undefined {
  const all = callouts(text)
  const here = all.find(({ from, to }) => from <= offset && offset <= to)
  if (!here) return undefined
  const found = (proof: Callout): Passage => ({
    what: 'proof',
    from: proof.from,
    to: proof.to,
    statement: statementOf(proof, text, all),
  })
  if (here.kind === 'proof') return found(here)
  // Some write the proof into the box of the theorem.
  if (text.slice(here.from, here.to).includes('[!proof]'))
    return { what: 'proof', from: here.from, to: here.to }
  const proof = all.find((other) => other.kind === 'proof' && statementOf(other, text, all) === here)
  return proof && found(proof)
}

/** The section around an offset, with its heading and everything below that. */
function sectionAt(text: string, offset: number): Passage {
  const all = headings(text)
  const line = lineAt(text, offset)
  const index = all.findLastIndex((heading) => heading.line <= line)
  const next = all.slice(index + 1).find(({ level }) => index < 0 || level <= all[index].level)
  const lines = text.split('\n')
  const start = (line?: number) =>
    line === undefined ? text.length : lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0)
  const from = index < 0 ? 0 : start(all[index].line)
  const to = start(next?.line)
  const title = index < 0 ? '' : lines[all[index].line - 1]
  // A title on its own is nothing to check.
  if (text.slice(from + title.length, to).trim() && (from || to < text.length))
    return { what: 'section', from, to }
  return { what: 'note', from: 0, to: text.length }
}

/** The selection, or else the proof at the cursor, or else the section around it. */
export function passageAt(text: string, offset: number, selection?: Range): Passage {
  if (!selection || !text.slice(selection.from, selection.to).trim())
    return proofAt(text, offset) ?? sectionAt(text, offset)
  const { statement } = proofAt(text, selection.from) ?? {}
  const inside = statement && selection.from <= statement.from && statement.to <= selection.to
  return { what: 'selection', ...selection, statement: inside ? undefined : statement }
}

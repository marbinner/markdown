import { lineFeeds } from '../../notebook/notebook'
import type { Lines } from '../../render/render'
import { label, opening } from '../theorems/syntax'

// A card is a block that says something under a name, such as a definition or a
// theorem. Its name is the question and its text the answer. Examples and
// exercises are there to be worked through, not to be recalled word by word.
export const kinds = new Set(
  'definition theorem lemma proposition corollary conjecture axiom card'.split(' '),
)

/** What tells one card from another. */
export type Identity = {
  path: string
  kind: string
  /** Asks the question, in Markdown. */
  title: string
  /** Stands for the text of the block. Empty if there is none. */
  print: string
}
/** Lines count from 0. The place is the number among the cards of the note, as in 2/5. */
export type Card = Identity & Lines & { proof?: number; place: string }
export type Found = {
  cards: readonly Card[]
  /** How many blocks would be cards if they had a name. */
  unnamed: number
}

/** A short code for a text, which is the same on every device. */
export function hash(text: string) {
  let value = 0x811c9dc5
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
  return (value >>> 0).toString(36).padStart(7, '0')
}

const quoteMark = /^ {0,3}>[ \t]*/
/** The first line of a code block, also in a list, or of a block with a kind. */
const start = /^ {0,3}(?:(?:(?:[-*+]|\d{1,9}[.)]) +)?(`{3,}|~{3,})(.*)|>[ \t]{0,4}\[!.*)$/gm
/** Where a quote ends. Its last lines can do without the quote mark. */
const quoteEnd = /\n(?=[ \t]*(?:\n|$)| {0,3}(?:```|~~~|#))/g
const reference = /\\ref\s*\{([^{}]+)\}/

/** Where the code ends that starts with these marks. In a list, they stand further in. */
function fenceEnd(text: string, marks: string, from: number) {
  const close = new RegExp(`^[ \\t]*${marks[0]}{${marks.length},}[ \\t]*$`, 'gm')
  close.lastIndex = from
  return close.test(text) ? close.lastIndex : text.length
}

function printOf(lines: readonly string[]) {
  const words = lines.map((line) => line.replace(quoteMark, '')).join(' ')
  const text = words.replace(/\s+/g, ' ').trim()
  return text && hash(text)
}

/** Find the cards in a note. It goes from block to block, since a note can be long. */
export function cardsIn({ path, text: source }: { path: string; text: string }): Found {
  const cards: Card[] = []
  let unnamed = 0
  // Most notes have none.
  if (!source.includes('[!')) return { cards, unnamed }
  const text = lineFeeds(source)
  const labels = new Map<string, Card>()
  /** The last block, with its card if it is one. */
  let above: { card?: Card; end: number } = { end: 0 }
  let line = 0
  let counted = 0
  start.lastIndex = 0
  for (let match = start.exec(text); match; match = start.exec(text)) {
    const { index, 0: first, 1: fence, 2: info } = match
    if (fence) {
      // Backticks in the same line make it code in a sentence.
      if (fence[0] === '~' || !info.includes('`'))
        start.lastIndex = fenceEnd(text, fence, start.lastIndex)
      continue
    }
    // Only the first line of a quote can name it.
    if (quoteMark.test(text.slice(text.lastIndexOf('\n', index - 2) + 1, index))) continue
    quoteEnd.lastIndex = index
    const end = quoteEnd.exec(text)?.index ?? text.length
    start.lastIndex = end
    const [, word, rest = ''] = opening.exec(first.replace(quoteMark, '')) ?? []
    if (!word) continue
    line += text.slice(counted, index).split('\n').length - 1
    counted = index
    const [, ...body] = text.slice(index, end).split('\n')
    const lines = { line, endLine: line + 1 + body.length }

    const kind = word.trim().toLowerCase()
    let card: Card | undefined
    if (kind === 'proof') {
      // It says what it proves, or it stands right below that.
      const name = reference.exec(rest)?.[1]
      const follows = !text.slice(above.end, index).trim()
      const proven = name ? labels.get(name) : follows ? above.card : undefined
      if (proven) proven.proof ??= line
    } else if (kinds.has(kind)) {
      const name = rest.replace(label, '').trim()
      const title = name.replace(/^\(([^()]*)\)$/, '$1')
      if (title) cards.push((card = { path, kind, title, print: printOf(body), ...lines, place: '' }))
      else unnamed++
      const known = label.exec(rest)?.[1]
      if (card && known && !labels.has(known)) labels.set(known, card)
    }
    above = { card, end }
  }
  cards.forEach((card, i) => (card.place = `${i + 1}/${cards.length}`))
  return { cards, unnamed }
}

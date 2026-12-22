import { scattered, span, typo } from './words.ts'

// Ignore conversational framing when looking up an action. Keep direction
// words such as "in" and "out" distinct for commands like zoom and sign in.
const filler = new Set([
  ...'a an the this my me i please how do can could would you like want'.split(' '),
  ...'to for of and is it where what are use'.split(' '),
  ...'make turn on off show hide display enable disable toggle'.split(' '),
])

export function paletteTerms(text: string) {
  const clean = text
    .toLowerCase()
    .replace(/\bswitch (?:back )?to\b/g, '')
    .replace(/\bautomatically\b/g, 'automatic')
  const words = clean.match(/[a-z0-9]+/g) ?? []
  const terms = words.filter((word) => !filler.has(word))
  return terms.length ? terms : words
}

// Index each row once when the palette opens. Search phrases never become
// executable names, and their offsets never leak into the visible label.
export function indexPhrases(label: string, phrases = '') {
  const names = [label, ...phrases.split(',')].map(paletteTerms)
  const joined = new Set(names.map((name) => name.join('')))
  const vocabulary = [...new Set(names.flat())]
  const visible = [...label.toLowerCase().matchAll(/[a-z0-9]+/g)]
  return (terms: string[]) => {
    if (!terms.length) return
    if (terms.length === 1 && !vocabulary.includes(terms[0]) && joined.has(terms[0]))
      return { score: 150, positions: [] }
    let penalty = 0
    for (const term of terms) {
      if (vocabulary.includes(term)) continue
      if (vocabulary.some((word) => word.startsWith(term) || word + 's' === term)) penalty += 10
      else if ((term === 'open' || term === 'set') && terms.length > 1) penalty += 15
      else if (vocabulary.some((word) => typo(term, word))) penalty += 35
      else return
    }
    const phrase = names.some(
      (name) => terms.length === name.length && terms.every((term, i) => name[i] === term),
    )
    const together = names.some((name) =>
      terms.every((term) => name.some((word) => word.startsWith(term))),
    )
    const positions = visible.flatMap((word) => {
      const term = terms.find((t) => word[0].startsWith(t))
      return term ? Array.from(term, (_, i) => word.index + i) : []
    })
    // Exact phrases outrank partial ones. Mixing words from different
    // aliases still works, below a match within one description.
    const score = (phrase ? 160 : together ? 125 : 105) - penalty + (positions.length ? 5 : 0)
    return { score, positions }
  }
}

/** Match part of a label, or its letters in order for abbreviations. */
export function fuzzy(label: string, term: string) {
  const lower = label.toLowerCase()
  const exact = lower.indexOf(term)
  const positions = exact >= 0 ? span(exact, term.length) : scattered(lower, term)
  if (!positions || !term) return positions && { score: 0, positions }
  let score = (exact >= 0 ? 70 : 20) - label.length / 10 + (lower === term ? 100 : 0)
  positions.forEach((pos, i) => {
    if (!pos || /[\s/_.-]/.test(lower[pos - 1])) score += 14
    if (i) score -= Math.min(12, pos - positions[i - 1] - 1)
  })
  return { score, positions }
}

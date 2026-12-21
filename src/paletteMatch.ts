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

// Allow one missed, extra, mistyped or transposed letter in a longer word.
function typo(a: string, b: string) {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i)
  if (b.length > a.length) return a.slice(i) === b.slice(i + 1)
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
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

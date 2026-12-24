import { fold } from '../search/words.ts'
import { isCommon } from './commonWords.ts'

// What can be wrong with a text that the agent wants to put into a note.

const listMark = /^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|>\s?)*/
const bare = (line: string) => line.replace(listMark, '').trim()
/** The lines of a text without the signs in front of them. */
export const plainLines = (text: string) => text.split('\n').map(bare).filter(Boolean)

/** Lines such as `\\begin{cases}` or a line of code marks, which say nothing by themselves. */
const syntax = /^(?:\\(?:begin|end)\{.*|`{3,}.*|~{3,}.*|\[!.*\]|\*\*[^*]*\*\*)$/
const same = (line: string) => fold(line).replace(/[.,;:!]+$/, '')
/** Lines of a text that a note has already. */
export function repeated(note: string, text: string) {
  // Whoever has done something can well want to do it again.
  const open = note.split('\n').filter((line) => !/^\s*[-*+]\s+\[[xX]\]/.test(line))
  const known = new Set(open.map((line) => same(bare(line))))
  return text
    .split('\n')
    .filter((line) => bare(line).length >= 8 || (listMark.exec(line)?.[0].trim() && bare(line)))
    .map(bare)
    .filter((line) => /[\p{L}\d]/u.test(line) && !syntax.test(line) && known.has(same(line)))
}

// In a note, these become numbers, dates and formulas.
const spoken = new Set(
  `zero one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty hundred thousand half first second
  third null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf zwanzig dreißig hundert tausend halb erste zweite
  monday tuesday wednesday thursday friday saturday sunday tomorrow yesterday tonight week next month wait montag dienstag
  mittwoch donnerstag freitag samstag sonntag morgen gestern woche nächste nächsten monat warte
  fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteen fourteen fifteen sixteen seventeen eighteen nineteen
  sixty seventy eighty ninety million vierte fünfte sechste siebte achte neunte zehnte sechzig siebzig achtzig neunzig
  january february march april june july august september october november december januar februar märz juni juli oktober dezember
  point percent euros kilometers kilometres minutes hours komma prozent euro kilometer minuten stunden uhr`
    .split(/\s+/)
    .map(fold),
)
const mathWords = new Set(
  `plus minus times equal equals smaller bigger less greater than limit tends infinity squared square cubed root sum integral
  derivative indicator absolute product power fraction divided norm epsilon delta alpha beta gamma lambda sigma omega theta phi psi rho tau mu nu pi prime hat
  bar tilde subset union intersection belongs arrow gleich kleiner größer grenzwert unendlich quadrat wurzel summe hoch durch
  sine cosine tangent logarithm exponential matrix sinus kosinus cosinus tangens logarithmus`
    .split(/\s+/)
    .map(fold),
)
/** The start of a word is enough, since the agent corrects typos and forms. Words without a meaning of their own do not count. */
function stem(word: string, math = false) {
  // Such as “that’s” or “don’t”.
  const [, front] = /^\P{L}*(\p{L}+?)(?:n?['’]\p{L}+)\P{L}*$/u.exec(fold(word)) ?? []
  if (front && isCommon(front)) return ''
  const letters = fold(word).replace(/[^\p{L}\d]/gu, '')
  if (
    letters.length < 3 ||
    isCommon(letters) ||
    spoken.has(letters) ||
    /^\d+(?:st|nd|rd|th)?$/.test(letters)
  )
    return ''
  return math && mathWords.has(letters) ? '' : letters.slice(0, 4)
}
export const stems = (text: string, math = false) =>
  new Set(
    text
      .split(/[\s/–—-]+/)
      .map((word) => stem(word, math))
      .filter(Boolean),
  )

// What people say between two thoughts.
const idle = new Set(
  fold(
    `ach ah ahm ähm aha cool danke don egal eh er erm fine good great guess haha hallo hello hey hi hm hmm huh interesting lol
    mind mhm moment naja nice point schade second sec sorry stop stopp super tada test testing thank thanks toll wait whatever
    wow yeah yep yup ugh god omg bad keep delete forget trying`,
  ).split(/\s+/),
)
/** Nobody misses words such as “ok so”. */
export const isFiller = (said: string) =>
  !/[\d$\\]/.test(said) &&
  (fold(said).match(/\p{L}{2,}/gu) ?? []).every((word) => isCommon(word) || idle.has(word))

/** How much of what someone said has some words, from 0 to 1, if there is enough to tell. */
export function covered(said: string, known: ReadonlySet<string>) {
  const own = said
    .split(/\s+/)
    .map((word) => stem(word, true))
    .filter(Boolean)
  return own.length < 25 ? 1 : own.filter((word) => known.has(word)).length / own.length
}

export type Gap = { text: string; score: number }
/**
 * The passages of what someone said that share no words with a text. The score
 * is the number of telling words. `math` means that the text has formulas.
 */
export function leftOut(said: string, known: ReadonlySet<string>, math = false) {
  const words = said.split(/\s+/).filter(Boolean)
  const found: Gap[] = []
  let best = { score: 0, from: 0, to: 0 }
  let [score, from] = [0, 0]
  function end() {
    if (best.score > 2)
      found.push({ text: words.slice(best.from, best.to).join(' '), score: best.score })
    best = { score: 0, from: 0, to: 0 }
  }
  words.forEach((word, i) => {
    // “P2-4” or “ng/ul” are several words in a note.
    const own = [...stems(word, math)]
    if (own.length) score += own.some((part) => known.has(part)) ? -2 : 1
    if (score <= 0) {
      end()
      score = 0
      from = i + 1
    } else if (score > best.score) best = { score, from, to: i + 1 }
  })
  end()
  return found
}

const plainNumber = (digits: string) => digits.replace(/^0+(?=\d)/, '')
/** People write 10,000 and 10 000, too. */
const joined = (text: string) => text.replace(/(?<=\d)[.,'’ ](?=\d{3}(?!\d))/g, '')
/**
 * Times, dates, codes and prices that a text lacks, with the words around them.
 * Those of one digit do not count, since they often become words.
 */
export function numbersLeftOut(said: string, known: string): Gap[] {
  // Both “P2-4 412 ng” and “22,000” can be read in two ways.
  const has = new Set((known + '\n' + joined(known)).match(/\d+/g)?.map(plainNumber))
  const words = joined(
    said
      .replace(listMark, '')
      .replace(/\$[^$]*\$|\\\(.*?\\\)|`[^`]*`|\bpicture-\d+|\]\([^)\s]*\)|\bhttps?:\S+/g, ' '),
  )
    .split(/\s+/)
    .filter(Boolean)
  const missing = words.flatMap((word, i) =>
    (word.match(/\d{2,}/g) ?? []).some((digits) => !has.has(plainNumber(digits))) ? i : [],
  )
  if (!missing.length) return []
  const text = words.slice(Math.max(0, missing[0] - 3), missing.at(-1)! + 3).join(' ')
  return [{ text, score: missing.length }]
}

/** TeX that stands outside of a formula, with a few letters around it. */
export function strayTex(text: string) {
  const blank = (part: string) => part.replace(/[^\n]/g, ' ')
  const plain = text
    .replace(/^ {0,3}(`{3,}|~{3,}).*\n(?:.*\n)*?\s*\1.*$/gm, blank)
    .replace(/(`+)[^`](?:.|\n)*?\1/g, blank)
    .replace(/\$\$(?:.|\n)*?\$\$|\\\[(?:.|\n)*?\\\]|\\\(.*?\\\)|\$(?!\s)[^$\n]+?\$/g, blank)
    .replace(/\]\([^)\n]*\)/g, blank)
  // References work without a formula around them.
  const at = plain.search(/\\(?!(?:eq|auto|c|page|name)?ref\b|label\b|cite)(?:[a-zA-Z]{2,}|[{}])/)
  return at < 0
    ? ''
    : text
        .slice(Math.max(0, at - 20), at + 40)
        .replace(/\s+/g, ' ')
        .trim()
}

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const german: Record<string, string> = { mär: 'mar', mai: 'may', okt: 'oct', dez: 'dec' }
const names =
  '(?:jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch)?|märz?|apr(?:il)?|may|mai|june?|juni|july?|juli|aug(?:ust)?' +
  '|sept?(?:ember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)'
const monthName = new RegExp(`^${names}$`, 'i')
function monthOf(name = '') {
  const short = name.slice(0, 3).toLowerCase()
  return monthName.test(name) ? months.indexOf(german[short] ?? short) + 1 : 0
}
/** Days as numbers that are higher for later days, such as 20261224. */
const numbered = (year: number, month: number, day: number) => (year * 100 + month) * 100 + day
export const dayNumber = (date: Date) =>
  numbered(date.getFullYear(), date.getMonth() + 1, date.getDate())

/**
 * The day that a heading or list item starts with, as a number. Without a year,
 * it is the last such day that is not after `latest`.
 */
export function dateOf(text: string, latest = 99991231): number | undefined {
  const start = text
    .replace(/^[\s#>*_(|-]*(?:\[[ xX]\]\s*)?[\s*_[(]*/, '')
    .replace(/^(\p{L}+)(?:[.,]+\s*|\s+(?=\d))/u, (whole, word) => (monthOf(word) ? whole : ''))
    // “17–18 October” starts on the first of these days.
    .replace(/^(\d{1,2})\.?\s?(?:[–/-]|and|und|to|bis)\s?\d{1,2}(?=\.?\s\p{L})/u, '$1')
  // “2. 6 Oct” is the second item of a list.
  const [, item] = /^\d+[.)]\s+(\d{4}-.*|\d{1,2}\.?\s+\p{L}.*)/u.exec(start) ?? []
  const inside = item && dateOf(item, latest)
  if (inside) return inside
  const day = (year: number | undefined, month: number, date: number) => {
    if (month < 1 || month > 12 || date < 1 || date > 31) return undefined
    if (year) return numbered(year, month, date)
    const last = Math.floor(latest / 10000)
    return numbered(numbered(last, month, date) > latest ? last - 1 : last, month, date)
  }
  const iso = /^(\d{4})-(\d\d)-(\d\d)(?!\d)/.exec(start)?.map(Number)
  if (iso) return day(iso[1], iso[2], iso[3])
  const plain = /^(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}))?(?!\d)/.exec(start)?.map(Number)
  if (plain) return day(plain[3] || undefined, plain[2], plain[1])
  const [, before, name, after, year] =
    /^(?:(\d{1,2})(?:\.|st|nd|rd|th)?\s+)?(\p{L}{3,9})\.?(?:\s+(\d{1,2})(?:st|nd|rd|th)?(?!\d))?(?:,?\s+(\d{4})(?!\d))?(?![\p{L}\d])/u.exec(
      start,
    ) ?? []
  const month = monthOf(name)
  if (!month || !(before || after)) return undefined
  return day(Number(year) || undefined, month, Number(before ?? after))
}
const monthFirst = new RegExp(`^${names}\\.?(?:\\s+\\d{4})?\\s*(?:[:*_|)–—-]|$)`, 'iu')
/** Whether an entry starts with a day, or with a month as in “Sept: less water”. */
export const isDated = (line: string) =>
  dateOf(line) !== undefined || monthFirst.test(line.replace(/^[\s#>*_(|-]*(?:\d+[.)]\s+)?[*_(]*/, ''))

const weekday =
  '(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:mon|diens|donners|frei|sams|sonn)tag|mittwoch'
const relative = new RegExp(
  `(?<![\\p{L}])(?:today|yesterday|tomorrow|tonight|heute|gestern|morgen|vorgestern|übermorgen|${weekday}` +
    '|(?:this|next|last) (?:week|weekend|month)(?! of\\b)|the weekend|end of the (?:week|month)' +
    '|(?:diese[sn]?|nächste[sn]?|letzte[sn]?) (?:woche|wochenende|monat)|(?:am|ende) (?:wochenende|des monats|der woche))(?!\\p{L})' +
    '|(?<=\\b(?:by|before|until|till|from|after|on) )the \\d{1,2}(?:st|nd|rd|th)(?=\\s*(?:[.,;:!?)]|$|(?:at|when|if|because|not)(?!\\p{L})))',
  'giu',
)
const someDate = new RegExp(
  '\\d{1,2}\\.\\s?\\d{1,2}\\.|\\d{4}-\\d\\d-\\d\\d' +
    `|\\d{1,2}(?:\\.|st|nd|rd|th)?\\s(?:of )?${names}(?!\\p{L})|(?<!\\p{L})${names}\\.?\\s\\d{1,2}(?!\\d)`,
  'iu',
)
const always = /(?<!\p{L})(?:always|immer)(?!\p{L})/iu
const quoted = /["“„«][^"“”„«»]*["“”»]|(?<!\p{L})['‘‚][^'‘’‚]*['‘’](?!\p{L})|^\s*>.*/gmu
/** Days such as “tomorrow” that nobody can place later, since the line gives no date. Quotes and longer prose stay as they are. */
export function vagueDays(text: string) {
  return text
    .replace(quoted, '')
    .split('\n')
    .flatMap((line) => {
      const isLong = !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) && line.trim().split(/\s+/).length > 25
      if (isLong || someDate.test(line)) return []
      return [...line.matchAll(relative)].flatMap(({ 0: words, index }) =>
        // “Jeden Morgen” is the time before noon, but a line can also start with “Morgen”.
        (words === 'Morgen' && /\p{L}\s+$/u.test(line.slice(0, index))) ||
        /(?:every|each|jede[nrs]?)\s$/i.test(line.slice(0, index)) ||
        always.test(line)
          ? []
          : words,
      )
    })
}

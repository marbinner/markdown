const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const german: Record<string, string> = { mär: 'mar', mai: 'may', okt: 'oct', dez: 'dec' }
function monthOf(name: string) {
  const short = name.slice(0, 3).toLowerCase()
  return months.indexOf(german[short] ?? short) + 1
}

/** The day that a heading or list item starts with, as a number that is higher for later days. */
export function dateOf(text: string) {
  const start = text
    .replace(/^[\s#>*_[(-]*(?:\[[ xX]\]\s*)?/, '')
    .replace(/^\p{L}+(?:,\s*|\s+(?=\d))/u, '')
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)(?!\d)/.exec(start)?.map(Number) ?? []
  if (year) return (year * 100 + month) * 100 + day
  const [, d, m, y] = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})/.exec(start)?.map(Number) ?? []
  if (y) return (y * 100 + m) * 100 + d
  const [, before, name, after, named] =
    /^(?:(\d{1,2})\.?\s+)?(\p{L}{3,9})\.?\s+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(\d{4})(?!\d)/u.exec(
      start,
    ) ?? []
  const number = name && monthOf(name)
  if (number && (before || after)) return (Number(named) * 100 + number) * 100 + Number(before ?? after)
  return undefined
}

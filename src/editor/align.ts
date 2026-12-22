import { diff } from '@codemirror/merge'

// Match rendered text with its Markdown, character by character. The renderer
// keeps no positions, but it also hardly changes the letters. Match those
// first, and then the few characters between them.

export type Span = { from: number; to: number }

// Letters and digits that never show: the addresses of links and images, the
// first line of a code block and the numbers of a list.
const hidden = new RegExp(
  [
    String.raw`\]\([^\s()]*(?:\([^\s()]*\)[^\s()]*)*(?:\s+(?:"[^"]*"|'[^']*'))?\)`,
    String.raw`\]\[[^\]\n]*\]`,
    '^[ \\t>]*(?:`{3}|~{3}).*',
    String.raw`^[ \t>]*(?:[-*+] +)*\d+[.)] `,
  ].join('|'),
  'gm',
)

/** What is left of the source without them, and where each character was. */
function visible(source: string, rendered: string) {
  let text = ''
  const offsets: number[] = []
  function keep(from: number, to: number) {
    text += source.slice(from, to)
    for (let at = from; at < to; at++) offsets.push(at)
  }
  let last = 0
  for (const { index, 0: mark } of source.matchAll(hidden)) {
    // A code block can show the same characters.
    if (rendered.includes(mark.trim())) continue
    keep(last, index)
    last = index + mark.length
  }
  keep(last, source.length)
  return { text, offsets }
}

function letters(text: string) {
  const at = Array.from(text.matchAll(/[\p{L}\p{N}]/gu), ({ index }) => index)
  return { at, text: at.map((i) => text[i]).join('') }
}

const typed: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '–': '-',
  '—': '-',
  '…': '.',
}
const plain = (text: string) => text.replace(/[‘’“”–—…]/g, (mark) => typed[mark]).replace(/\s/g, ' ')

/** Call back for each pair of characters that two texts have in common. */
function pairs(a: string, b: string, pair: (a: number, b: number) => void) {
  let i = 0
  let j = 0
  const end = { fromA: a.length, toA: 0, toB: 0 }
  for (const { fromA, toA, toB } of [...diff(a, b, { scanLimit: 500 }), end]) {
    while (i < fromA) pair(i++, j++)
    i = toA
    j = toB
  }
}

// One character can stand for several, as in ---, \* or &amp;.
function written(shown: string, before: string, source: string, from: number): Span {
  let to = from + 1
  if (/[–—…]/.test(shown)) while (source[to] === source[from]) to++
  if (shown === '&') to = from + (/^&#?\w+;/.exec(source.slice(from, from + 12))?.[0].length ?? 1)
  const escaped = source[from - 1] === '\\' && before !== '\\' && !/[\s\w]/.test(shown)
  return { from: escaped ? from - 1 : from, to }
}

/** Find the source of every character in the rendered text of a block. */
export function align(rendered: string, source: string): Span[] {
  const { text, offsets } = visible(source, rendered)
  const found: (number | undefined)[] = Array(rendered.length)
  const a = letters(rendered)
  const b = letters(text)
  pairs(a.text, b.text, (i, j) => (found[a.at[i]] = b.at[j]))
  for (let i = 0, j = 0; i < rendered.length; i++) {
    if (found[i] === undefined) {
      const start = i
      while (i < rendered.length && found[i] === undefined) i++
      const end = found[i] ?? text.length
      pairs(plain(rendered.slice(start, i)), plain(text.slice(j, end)), (x, y) => {
        found[start + x] = j + y
      })
    }
    j = (found[i] ?? text.length) + 1
  }
  const spans: Span[] = []
  let to = source.length
  for (let i = rendered.length - 1; i >= 0; i--) {
    const at = found[i]
    // Text of its own, such as © for &copy;, has the place in between.
    spans[i] =
      at === undefined ? { from: -1, to } : written(rendered[i], rendered[i - 1], source, offsets[at])
    if (at !== undefined) to = spans[i].from
  }
  let from = 0
  for (const [i, span] of spans.entries()) {
    if (span.from < 0) span.from = from
    if (found[i] === undefined && !rendered[i].trim()) span.to = from
    from = span.to
  }
  return spans
}

/** Whether a part of the source has the other half of a mark next to it. */
function completes(text: string, mark: string) {
  const count = (part: string) => text.split(part).length - 1
  if (mark.endsWith('[')) return count('](') > count('[')
  if (mark.startsWith(']')) return count('[') > count('](')
  return count(mark) % 2 === 1
}

/** Selecting to the edge of emphasis, code or a link includes its marks, if it goes on. */
export function withMarks(source: string, { from, to }: Span): Span {
  const text = source.slice(from, to)
  const first = /(?:\*+|_+|~~|`+|!?\[)$/.exec(source.slice(0, from))?.[0]
  const last = /^(?:\*+|_+|~~|`+|\]\([^\s()]*\))/.exec(source.slice(to))?.[0]
  return {
    from: first && completes(text, first) ? from - first.length : from,
    to: last && completes(text, last) ? to + last.length : to,
  }
}

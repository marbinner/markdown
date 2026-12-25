import { voiceIn } from '../notebook/voice.ts'

/** A piece of the stream that the agent files as one. Pieces of one block belong to the same paragraph. */
export type Thought = { text: string; from: number; to: number; block: number }

const fence = /^\s*(`{3,}|~{3,})/
const item = /^\s*(?:[-*+]|\d+[.)])\s/
const heading = /^#{1,6}\s/
const box = /^\s*[>|]/
const closing: Record<string, string> = { $$: '$$', '\\[': '\\]' }

const abbreviations = new Set(
  'approx al bzw ca cf ch def dr eg eq eqn esp etc evtl ex fig fr ggf hr ie incl inkl jr lem max min mio mr mrd mrs ms no nr nos pp prof prop resp sec st std str tel thm usw vs vgl'.split(
    ' ',
  ),
)
/** Whether a full stop after these words can end a sentence. */
function ends(before: string) {
  const [word] = /[\p{L}\d.]+$/u.exec(before) ?? ['']
  const letters = word.replaceAll('.', '').toLowerCase()
  // Such as “e.g.”, “z.B.” or the initial of a name.
  if (/^\p{L}(?:\.\p{L})*$/u.test(word) && word !== 'I') return false
  // Such as “14. Januar” or “22.1.”.
  if (/^\d{1,2}(?:\.\d{1,2})?$/.test(word)) return false
  // Such as the norm “|| . ||”.
  return !/\s$/.test(before) && !abbreviations.has(letters)
}

/** Whether “!” belongs to a number, such as in “(n-1)! times” or “3! = 6”. */
const factorial = (before: string, after: string) =>
  /(?:[\d)\]]|(?:^|[^\p{L}])\p{Ll})$/u.test(before) && !/^[\p{Lu}"'“‘([]/u.test(after)

/** What stands inside formulas, code and addresses never ends a sentence. */
const masked = (text: string) =>
  text.replace(/(`+)[^`].*?\1|\$[^$\n]+\$|\\\(.*?\\\)|\]\([^)\s]*\)/g, (part) => 'x'.repeat(part.length))

// Dictation has few full stops. These words often start something else.
const turns = new Set(
  'oh ok okay um uh uhm anyway also alright btw ach äh ähm achso übrigens außerdem'.split(' '),
)
const joints = new Set('and but so then because und aber dann weil'.split(' '))
const selves = new Set('i me ich mich'.split(' '))
/** The words after “okay”, if it answers what stands before it. */
const answer = /^(?:(?:i|we) (?:can|could)|(?:ich|wir) (?:kann|können)|(?:kann|können) (?:ich|wir))$/
/** Where a long passage without full stops comes apart, so that it can go to several notes. */
function breaths(text: string) {
  const words = [...text.matchAll(/\S+/g)]
  const starts = [0]
  if (words.length <= 50) return starts
  const plain = words.map(([word]) => word.toLowerCase().replace(/[^\p{L}]/gu, ''))
  let first = 0
  for (let i = 1; i < words.length - 7; i++) {
    const long = i - first
    const comma = words[i - 1][0].endsWith(',')
    // The name in “jonas and i want to …” belongs to what follows.
    if (joints.has(plain[i]) && !comma && selves.has(plain[i + 1])) continue
    if (/^ok(?:ay)?$/.test(plain[i]) && answer.test(plain.slice(i + 1, i + 3).join(' '))) continue
    const turn = turns.has(plain[i]) || (joints.has(plain[i]) && turns.has(plain[i + 1]))
    if (!(long >= 10 && turn) && !(long >= 24 && (comma || joints.has(plain[i])))) continue
    starts.push(words[i].index)
    first = i
  }
  return starts
}

/** What ends a formula that starts at the end of a line of words, if anything does. */
function unclosed(line: string) {
  const text = masked(line)
  if (text.split('$$').length % 2 === 0) return '$$'
  return text.lastIndexOf('\\[') > text.lastIndexOf('\\]') ? '\\]' : undefined
}

/** Where the sentences of a line start. */
function sentences(line: string) {
  const text = masked(line)
  const starts = [0]
  for (const { 0: whole, 1: mark, index } of text.matchAll(
    /([.!?…]+["'”’)\]]*)\s+(?=\S)|[。！？]+[」』”’）]*\s*(?=\S)/g,
  )) {
    const next = index + whole.length
    // A picture can be very long, and only a few letters matter.
    const [before, after] = [text.slice(Math.max(0, index - 40), index), text.slice(next, next + 40)]
    const hesitates = mark && /^(?:\.{2,}|…)$/.test(mark) && /^\p{Ll}/u.test(after)
    if (hesitates || (mark === '.' && !ends(before)) || (mark === '!' && factorial(before, after)))
      continue
    // A single word such as “Hmm.” belongs to what follows.
    if (!mark || /\s/.test(line.slice(starts.at(-1), index).trim())) starts.push(next)
  }
  return starts.flatMap((from, i) => breaths(text.slice(from, starts[i + 1])).map((at) => from + at))
}

/**
 * Take a stream of thought apart: into its sentences, lines and list items, and
 * into whole formulas, tables, quotes and blocks of code.
 */
export function thoughtsIn(text: string): Thought[] {
  const lines = text.split('\n')
  const starts: number[] = []
  let at = 0
  for (const line of lines) {
    starts.push(at)
    at += line.length + 1
  }
  const found: Thought[] = []
  let block = 0
  /** Whether the line above belongs to the same paragraph. */
  let touches = false
  function add(from: number, to: number) {
    const words = text.slice(from, to)
    const start = from + words.length - words.trimStart().length
    const end = start + words.trim().length
    if (end > start) found.push({ text: text.slice(start, end), from: start, to: end, block })
  }
  const lineEnd = (line: number) => starts[line] + lines[line].length
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const first = i
    if (!line.trim()) {
      if (touches) block++
      touches = false
      continue
    }
    const until = (last: (line: string) => boolean) => {
      while (i + 1 < lines.length && !last(lines[i + 1])) i++
    }
    const [, mark] = fence.exec(line) ?? []
    const start = line.trimStart().slice(0, 2)
    const close = closing[start]
    const own = mark || box.test(line) || item.test(line) || heading.test(line)
    if (own && !item.test(line) && touches) block++
    if (mark) {
      const last = (next: string) => next.trimStart().startsWith(mark)
      const closed = lines.slice(i + 1).some(last)
      // Someone may have forgotten the end.
      until(closed ? last : (next) => !next.trim())
      if (closed) i++
      add(starts[first], lineEnd(i))
    } else if (close) {
      if (!line.trim().slice(2).includes(close)) {
        const marks =
          lines
            .slice(i + 1)
            .join('\n')
            .split(close).length - 1
        // An even number means that this formula has no end, and that another one follows.
        const closed = close === '$$' ? marks % 2 === 1 : marks > 0
        until((next) => (closed ? next.includes(close) : !next.trim()))
        if (closed) i++
      }
      const above = touches ? found.at(-1) : undefined
      // A formula on lines of its own is a part of the sentence above it.
      if (above) {
        above.text = text.slice(above.from, lineEnd(i)).trimEnd()
        above.to = above.from + above.text.length
      } else add(starts[first], lineEnd(i))
    } else if (box.test(line)) {
      until((next) => !box.test(next))
      add(starts[first], lineEnd(i))
    } else if (item.test(line)) {
      until((next) => !/^\s+\S/.test(next) || item.test(next))
      add(starts[first], lineEnd(i))
    } else if (heading.test(line)) add(starts[first], lineEnd(i))
    else {
      const parts = sentences(line)
      const close = unclosed(line)
      let last = i
      if (close) {
        do last++
        while (lines[last]?.trim() && !lines[last].includes(close))
        if (!lines[last]?.trim()) last = i
      }
      i = last
      parts.forEach((from, n) =>
        add(starts[first] + from, n + 1 < parts.length ? starts[first] + parts[n + 1] : lineEnd(i)),
      )
    }
    touches = true
    if (own && !item.test(line)) {
      block++
      touches = false
    }
  }
  return found
}

/** How many of them the agent has to sort. A recording only goes along with its words. */
export const countThoughts = (text: string) =>
  thoughtsIn(text).filter(({ text }) => !voiceIn(text)).length

/** Cut a range out of a text, together with the space or the line that it leaves. */
function cut(text: string, from: number, to: number) {
  const above = text.slice(0, from).replace(/[ \t]+$/, '')
  const below = text.slice(to).replace(/^[ \t]+/, '')
  const starts = !above || above.endsWith('\n')
  const ends = !below || below.startsWith('\n')
  if (!starts) return text.slice(0, from) + (ends ? below : below.trimStart())
  if (!ends) return above + below
  // The line has gone as a whole. One blank line is enough where it was.
  const rest = below.replace(/^\n/, '')
  const blank = !above || /\n[ \t]*\n$/.test(above)
  return above + (blank ? rest.replace(/^(?:[ \t]*\n)+/, '') : rest)
}

/** Find a passage behind which someone has written on, but not inside of thoughts that are still open. */
function find(text: string, words: string, open: readonly Thought[]) {
  let at = -1
  // “Milk” is not in “Milkshake”.
  do at = text.indexOf(words, at + 1)
  while (
    at >= 0 &&
    (/[^\s。！？」』]/.test(text[at - 1] ?? ' ') ||
      /[\p{L}\d]/u.test(text[at + words.length] ?? ' ') ||
      open.some(({ from, to }) => from < at + words.length && at < to))
  )
  return at
}

/**
 * What is left of a stream without some passages, which are whole thoughts.
 * One that has changed since stays there, and so does what is still `open`.
 */
export function takeOut(text: string, passages: readonly string[], open: readonly string[] = []) {
  let left = text
  for (const words of passages) {
    const now = thoughtsIn(left)
    const whole = now.find((thought) => thought.text === words)
    const others = () => now.filter((thought) => open.includes(thought.text))
    const from = whole?.from ?? find(left, words, others())
    if (from >= 0) left = cut(left, from, from + words.length)
  }
  if (!left.trim()) return ''
  // Someone may be about to write on, also on a line of its own.
  return passages.some((words) => text.trimEnd().endsWith(words)) ? left.replace(/[ \t]+$/, '') : left
}

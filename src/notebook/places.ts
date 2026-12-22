import { ChangeSet } from '@codemirror/state'
import { diff } from '@codemirror/merge'
import { container } from '../editor/math'
import type { Moves } from './moves'

/** Where something will go once it is ready, while people write on or open another note. */
export type Place = { path: string; text: string; at: number; release(): void }

export function places() {
  const all = new Set<Place>()
  function add(path: string, text: string, at: number) {
    const place = { path, text, at, release: () => all.delete(place) }
    all.add(place)
    return place
  }
  /** Go along with the notes. */
  function move(moves: Moves) {
    for (const place of all) place.path = moves.get(place.path) ?? place.path
  }
  return { add, move }
}

/** The offset of a place in what the note says now. */
export function find({ text, at }: Pick<Place, 'text' | 'at'>, now: string) {
  const changes = diff(text, now, { timeout: 500 }).map(({ fromA, toA, fromB, toB }) => ({
    from: fromA,
    to: toA,
    insert: now.slice(fromB, toB),
  }))
  return ChangeSet.of(changes, text.length).mapPos(at, -1)
}

// Whatever needs lines of its own.
const block = /\n|^(?:#{1,6}\s|>|\$\$|\||!\[|[-*+]\s|\d+[.)]\s)/
// A rule or a mark around code or an equation, which breaks with more on its line.
const alone = /^[\s>]*(?:---|```|~~~)|(?:\$\$|\\\])\s*$/
const empty = /^[\s>]*$/
const heading = /^[\s>]*#{1,6}\s/
// The next item of a list ends a paragraph, too.
const ends = /^[\s>]*(?:$|#{1,6}\s|[-*+]\s|\d+[.)]\s)/

/**
 * Put Markdown into a note. A phrase goes right there, anything longer below the
 * paragraph, inside the same quote or list item. Tells where it starts.
 */
export function insertAt(text: string, at: number, markdown: string) {
  const start = text.slice(0, at).lastIndexOf('\n') + 1
  const [line, ...below] = text.slice(start).split('\n')
  if (!block.test(markdown) && !alone.test(line)) {
    const before = /[^\s([{]$/.test(text.slice(0, at)) ? ' ' : ''
    const after = /^[^\s)\]},.;:!?]/.test(text.slice(at)) ? ' ' : ''
    const from = at + before.length
    return {
      text: text.slice(0, from - before.length) + before + markdown + after + text.slice(at),
      from,
    }
  }
  const mark = container.exec(line)![0]
  const inside = mark.replace(/[^\s>]/g, ' ')
  // An empty line or list item is waiting for the text.
  const waiting = line === mark
  const rest = heading.test(line) ? 0 : below.findIndex((next) => ends.test(next))
  const lines = waiting ? [] : [line, ...below.slice(0, rest < 0 ? undefined : rest)]
  const tail = waiting ? below : below.slice(lines.length - 1)
  const above = text.slice(0, start).split('\n').slice(0, -1).concat(lines)
  // Paragraphs without a blank line between them become one.
  const gap = inside.trimEnd()
  if (above.length && !empty.test(above.at(-1)!) && (!waiting || mark === inside)) above.push(gap)
  const own = markdown.split('\n').map((next, i) => ((waiting && !i ? mark : inside) + next).trimEnd())
  if (tail.length && !empty.test(tail[0])) own.push(gap)
  return {
    text: [...above, ...own, ...tail].join('\n'),
    from: above.join('\n').length + (above.length && 1),
  }
}

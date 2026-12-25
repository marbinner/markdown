import { combineStreams } from './combineStreams.ts'
import { findLinks, relativePath } from './links.ts'
import { combiners } from './merge.ts'
import { lineFeeds, noteTitle, type Note } from './notebook.ts'
import { archivePath, clock, dayOf, isArchive, streamPath } from './stream.ts'
import { voiceIn, voiceLink, type Voice } from './voice.ts'

// What the archive of the stream of thought says. It is written for people, who
// can read and change it like any other note.

/** A place that some words went to. */
export type Destination = { path: string; heading?: { title: string; name: string } }
/** What became of a thought. */
export type Fate = {
  places: readonly Destination[]
  /** No note got it, or a part of it. */
  leftOut?: boolean
  /** Why that is. */
  reason?: string
  /** Words such as “ok so”, which nobody misses. */
  filler?: boolean
  /** This is no thought, but the recording of those that follow. */
  voice?: Voice
  /** The path of the recording in which someone said it. */
  from?: string
}
/** Words as someone wrote them, and what became of them. */
export type Passage = Fate & { words: string }

/**
 * Put thoughts that went to the same places back together, and those of one
 * line. What no note got stands alone, so that people can see what that was.
 */
export function passagesOf(
  said: string,
  thoughts: readonly { from: number; to: number }[],
  /** By number, counted from 1. Those that are still open have none. */
  fates: ReadonlyMap<number, Fate>,
): Passage[] {
  type Part = Passage & { start: number; end: number; last: number; filler: boolean }
  const found: Part[] = []
  const alike = (one: Fate) => JSON.stringify([one.places, !!one.leftOut, one.reason])
  thoughts.forEach(({ from, to }, i) => {
    const fate = fates.get(i + 1)
    if (!fate) return
    const words = said.slice(from, to)
    const filler = !fate.places.length && !!fate.filler
    const next = { ...fate, words, start: from, end: to, last: i, filler }
    const above = found.at(-1)
    if (above?.last !== i - 1 || above.voice || fate.voice || above.from !== fate.from)
      return void found.push(next)
    const together =
      alike(above) === alike(fate) ||
      (!said.slice(above.end, from).includes('\n') &&
        (filler ||
          above.filler ||
          (above.words.length < 400 && !above.places.length === !fate.places.length)))
    if (!together) return void found.push(next)
    const [some, less] = above.filler ? [next, above] : [above, next]
    const places = [...above.places, ...fate.places]
    Object.assign(above, {
      words: said.slice(above.start, to),
      places: [...new Map(places.map((place) => [JSON.stringify(place), place])).values()],
      leftOut: less.filler ? some.leftOut : some.leftOut || less.leftOut,
      reason: some.reason ?? (less.filler ? undefined : less.reason),
      end: to,
      last: i,
      filler: above.filler && filler,
    })
  })
  return found
}

/** What the archive calls a note. */
function nameOf(from: string, path: string) {
  const title = noteTitle(path)
  if (!/^\d{4}-\d\d-\d\d$/.test(title)) return title
  // A date alone could also be the archive itself.
  const folder = path.split('/').at(-2)
  return folder && title === noteTitle(from) ? folder + ' note' : path.replace(/\.md$/i, '')
}
/** A link to where some words went, as seen from the archive. */
function linkTo(from: string, { path, heading }: Destination, above?: Destination) {
  const name = path !== above?.path && nameOf(from, path)
  const text = [name, heading?.title].filter(Boolean).join(' · ') || nameOf(from, path)
  // Brackets inside of a link confuse some readers of Markdown.
  const plain = text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[[\]]/g, '')
    .replace(/\\+$/, '')
  const address = relativePath(from, path) + (heading ? '#' + encodeURIComponent(heading.name) : '')
  return `[${plain}](${address})`
}

/** The words of the stream as a quote in another folder, where their links still work. */
function quote(words: string, path: string) {
  let text = lineFeeds(words)
  for (const { href, target } of findLinks({ path: streamPath, text }, true).reverse()) {
    const address = text.slice(href.from, href.to)
    if ('url' in target || address.startsWith('#')) continue
    const [, hash = ''] = /(#.*)$/.exec(address) ?? []
    text = text.slice(0, href.from) + relativePath(path, target.path) + hash + text.slice(href.to)
  }
  return text
    .split('\n')
    .map((line) => ('> ' + line).trimEnd())
    .join('\n')
}

/** What the archive says about one time that thoughts were sorted. */
export function writeSession(time: Date, passages: readonly Passage[], path = archivePath(time)) {
  // What stands below a recording is what it says, so whatever someone typed comes first.
  const spoken = ({ voice, from }: Passage) => !!voice || !!from
  const order = [...passages.filter((one) => !spoken(one)), ...passages.filter(spoken)]
  const parts = order.map(({ words, places, leftOut, reason, voice }) => {
    if (voice) return voiceLink(voice, path)
    const links = places.map((place, i) => linkTo(path, place, places[i - 1])).join(', ')
    const why = (links ? 'Left out in part' : 'Left out') + (reason ? ': ' + reason : '')
    const went = [links && '→ ' + links, (leftOut || !links) && why].filter(Boolean)
    return quote(words, path) + '\n\n' + went.join(' · ')
  })
  return ['## ' + clock(time), ...parts].join('\n\n') + '\n'
}

type Section = { text: string; line: number }
/** Take the note of a day apart. What stands above the first time is in `top`. */
function sectionsOf(text: string) {
  const lines = text.split('\n')
  // The words in there are quotes, so that their headings never look like this.
  const starts = lines.flatMap((line, i) => (/^##\s/.test(line) ? i : []))
  const cut = (from: number, to?: number): Section => ({
    text: lines.slice(from, to).join('\n').trim(),
    line: from,
  })
  return {
    top: cut(0, starts[0]),
    all: starts.map((from, i) => cut(from, starts[i + 1])),
  }
}

/**
 * What tells one session from others in a note. A link in there can change when
 * its note gets another name, and the one of a recording can go, so only the
 * words count.
 */
export function sessionMark(session: string) {
  const text = session
    .trim()
    .replace(/^→ .*$/gm, '')
    .replace(/^\[[^\]\n]*\]\([^)\n]*\)(?:\n+|$)/gm, '')
    .replace(/\]\([^)\n]*\)/g, ']()')
    .trim()
  let [a, b] = [0x9e3779b9, 0x85ebca6b]
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x9e3779b1)
    b = Math.imul(b ^ text.charCodeAt(i), 0x5f356495)
  }
  return text.length.toString(36) + '-' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36)
}
const joined = (top: string, all: readonly Section[]) =>
  [top, ...all.map(({ text }) => text)].filter(Boolean).join('\n\n') + '\n'

/** Whether the note of a day still has a session as it was written. */
export const hasSession = (text: string, mark: string) =>
  sectionsOf(lineFeeds(text)).all.some((section) => sessionMark(section.text) === mark)

/** Add a session to its day, or write it anew while it goes on. */
export function putSession(text: string, time: Date, session: string, last?: string) {
  const { top, all } = sectionsOf(lineFeeds(text))
  const title = '# ' + time.toLocaleDateString(undefined, { dateStyle: 'full' })
  const own = all.find((section) => sessionMark(section.text) === last)
  if (own) own.text = session.trim()
  else all.push({ text: session.trim(), line: 0 })
  return joined(top.text || title, all)
}
/** Take a session out again. Nothing means that the note has no words any more. */
export function withoutSession(text: string, mark: string) {
  const { top, all } = sectionsOf(lineFeeds(text))
  // Someone can write the same twice in one minute.
  const own = all.findLast((section) => sessionMark(section.text) === mark)
  const rest = all.filter((section) => section !== own)
  return rest.length || /^(?!# ).*\S/m.test(top.text) ? joined(top.text, rest) : undefined
}

/** One time that thoughts were sorted, or something that someone added. Its line counts from 0. */
export type Session = {
  path: string
  text: string
  line: number
  /** The day, if the name of the note tells. */
  day?: Date
  /** The day with the time, if there is one. */
  date?: Date
}

/** Everything in the archive, the latest first. People can change these notes like any other. */
export function sessions(notes: Iterable<Pick<Note, 'path' | 'text'>>): Session[] {
  const found: Session[] = []
  for (const { path, text } of notes) {
    if (!isArchive(path)) continue
    const day = dayOf(path)
    const { top, all } = sectionsOf(lineFeeds(text))
    const above = top.text.replace(/^# .*\n*/, '').trim()
    if (above) found.push({ path, text: above, line: 0, day })
    for (const { text, line } of all) {
      const [head, ...rest] = text.split('\n')
      const [, hours, minutes, half] =
        /^##\s+(\d?\d):([0-5]\d)(?:\s*([ap])\.?m\.?)?\s*$/i.exec(head) ?? []
      const hour = half ? (Number(hours) % 12) + (/p/i.test(half) ? 12 : 0) : Number(hours)
      const date =
        day && hour < 24
          ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, Number(minutes))
          : undefined
      const words = date ? rest.join('\n').trim() : text
      if (words) found.push({ path, text: words, line, day, date })
    }
  }
  const order = new Map(found.map((session, i) => [session, i]))
  return found.sort(
    (a, b) =>
      (b.day?.getTime() ?? 0) - (a.day?.getTime() ?? 0) ||
      (a.path === b.path ? 0 : b.path.localeCompare(a.path)) ||
      order.get(b)! - order.get(a)!,
  )
}

/** The parts of a session that went to different places. A recording is a part of its own. */
export const passagesIn = (session: string) =>
  session.split(/\n\n(?=>)|\n\n(?=\[[^\]\n]*\]\([^)\n]*\)(?:\n\n|$))/)

/** The parts that fit, each below the recording in which someone said it. */
export function fittingPassages({ path, text }: Session, fits: (passage: string) => boolean) {
  const found: string[] = []
  let voice: string | undefined
  for (const part of passagesIn(text)) {
    // What follows belongs to it, up to the next one.
    if (voiceIn(part, path)) voice = part
    else if (fits(part)) {
      if (voice) found.push(voice)
      voice = undefined
      found.push(part)
    }
  }
  return found
}

/** The text of a note without the paragraphs that only lead to this recording. */
export function withoutVoice({ path, text }: Pick<Note, 'path' | 'text'>, recording: string) {
  const lines = lineFeeds(text).split('\n')
  const isBlank = (line?: string) => !line?.trim()
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!isBlank(lines[i - 1]) || !isBlank(lines[i + 1])) continue
    if (voiceIn(lines[i], path)?.path !== recording) continue
    lines.splice(i, 2)
    // A time with nothing below it is of no use.
    const next = lines.slice(i).find((line) => !isBlank(line))
    if (/^## /.test(lines[i - 2] ?? '') && (!next || /^## /.test(next))) lines.splice(i - 2, 2)
  }
  return lines.join('\n')
}

/** Combine two versions of a day, so that every session of both is there once. */
export function combineDays(original: string | undefined, mine: string, theirs: string) {
  const [old, own, other] = [original ?? '', mine, theirs].map((text) => sectionsOf(lineFeeds(text)))
  const has = ({ all }: typeof own, text: string) => all.some((section) => section.text === text)
  // Someone took back what was there before and is missing now.
  const kept = [...own.all, ...other.all.filter(({ text }) => !has(own, text))].filter(
    ({ text }) => !has(old, text) || (has(own, text) && has(other, text)),
  )
  const time = ({ text }: Section) => /^##\s+(\d\d:\d\d)\s*$/m.exec(text)?.[1] ?? ''
  const known = [old, own].flatMap(({ top }) => top.text.split('\n'))
  const isNews = (line: string) => line.trim() && !/^# /.test(line) && !known.includes(line)
  const news = other.top.text.split('\n').filter(isNews).join('\n')
  const top =
    own.top.text === old.top.text ? other.top.text : [own.top.text, news].filter(Boolean).join('\n\n')
  // Those without a time stay below the ones above them.
  let latest = ''
  const timed = kept.map((section) => ({ section, at: (latest = time(section) || latest) }))
  timed.sort((a, b) => a.at.localeCompare(b.at))
  return joined(
    top || own.top.text,
    timed.map(({ section }) => section),
  )
}

/** How to combine two versions of a note, if comparing lines is not enough. */
export const combinerOf = (path: string) =>
  combiners.get(path) ??
  (isArchive(path) ? combineDays : path === streamPath ? combineStreams : undefined)

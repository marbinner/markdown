import { arr, int, obj, opt, str } from '@earendil-works/pi-schema'
import type { UserMessage } from '@earendil-works/pi-ai'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import {
  hasSession,
  passagesOf,
  putSession,
  sessionMark,
  writeSession,
  type Destination,
  type Fate,
} from '../notebook/archive.ts'
import { namesIn } from '../notebook/labels.ts'
import { findLinks, relativePath, resolveLink } from '../notebook/links.ts'
import { folderOf } from '../notebook/moves.ts'
import { isFree, lineFeeds, noteTitle, visible, visibleNotes, type Note } from '../notebook/notebook.ts'
import { archivePath, isoDay, streamPath } from '../notebook/stream.ts'
import { saidAt, voiceIn, type Voice } from '../notebook/voice.ts'
import { fold } from '../search/words.ts'
import { dateOf, dayNumber, isDated, vagueDays } from './dates.ts'
import {
  covered,
  isFiller,
  leftOut,
  numbersLeftOut,
  plainLines,
  repeated,
  stems,
  strayTex,
  type Gap,
} from './filedText.ts'
import { addTo, akin, closeSections, isHeading, sameName, sectionsOf, sectionText } from './filing.ts'
import { prepared, ranges } from './filingArgs.ts'
import { formulaReport } from './formulaReport.ts'
import { withoutImages } from './images.ts'
import { cleanPath, type Change, type Filed, type Notebook } from './notebook.ts'
import { isApart, mapNotes } from './notesMap.ts'
import { fillPrompt, sortingPath } from './prompts.ts'
import sortText from './prompts/Stream of thought.md?raw'
import { takeOut, thoughtsIn } from './thoughts.ts'
import { tool } from './tool.ts'
import { notebookTools } from './tools.ts'

/** The note that says how the agent sorts. Without one, the original text counts. */
export function sortingNote(notes: readonly Pick<Note, 'path' | 'text'>[]) {
  const own = notes.find(({ path, text }) => path === sortingPath && text.trim())
  return { path: sortingPath, text: own?.text ?? sortText }
}

/** Where whatever belongs nowhere else goes: a note that may not be there yet, and how it starts. */
export type Fallback = { path: string; text: string }
const inbox: Fallback = { path: 'Inbox.md', text: '# Inbox\n' }

/** How much of the stream goes into one round. */
const longest = 12000
/** How many more turns the agent gets in a round to put right what went wrong. */
const patience = 4
const embedded = /data:image\/[\w.+-]+;base64,[\w+/=]{64,}/g
const item = /^\s*(?:[-*+]|\d+[.)])\s/
const isDay = (title: string) => /^\d{4}-\d\d-\d\d$/.test(title)
const fullDay = (date: Date) => date.toLocaleDateString('en', { dateStyle: 'full' })
/** How an entry of a list starts in which each has a date, if a text adds one without. */
function undated(section: string, own: string) {
  const entries = (text: string) => text.split('\n').filter((line) => /^(?:[-*+]|\d+[.)])\s/.test(line))
  const items = entries(section)
  const dated = items.filter(isDated)
  if (dated.length < 2 || 2 * dated.length <= items.length) return undefined
  const mine = entries(own)
  // A short line becomes an entry as well.
  const all = mine.length ? mine : own.includes('\n') || !/^[\p{L}\d“"]/u.test(own) ? [] : [own]
  // What comes along with a dated entry belongs to it.
  if (!all.length || all.some(isDated)) return undefined
  const [example] = plainLines(dated.at(-1)!)
  return example.length > 40 ? example.slice(0, 40) + '…' : example
}

/** Such as “So I need another room”. */
const dangling =
  /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[ \]\s+)?(so|then|dann)(?![\p{L}\d])(?!\s+(?:far|good|many|much|that|viel))/iu

type Options = {
  /** Marks the changes, so that one undo takes them all back. */
  run: string
  now?: Date
  fallback?: Fallback
  recent?: readonly string[]
  /** When someone wrote a line of the stream, if that is known. */
  written?: (line: string) => Date | undefined
  /** Resolves when nobody is in the middle of a word. */
  calm?: () => Promise<void>
}
/** Sort what the stream says now. */
export function sorting(
  book: Notebook,
  { run, now = new Date(), fallback = inbox, recent = [], written: timeOf, calm }: Options,
) {
  const { notes } = book
  const textOf = (path: string) => lineFeeds(visible(notes.get(path))?.text ?? '')
  const said = textOf(streamPath)
  const thoughts = thoughtsIn(said)
  /** Recordings among them. Each goes along with its words, which are the paragraph below it. */
  const voices = new Map<number, Voice & { words: number[] }>()
  const all: number[] = []
  let voice: (Voice & { words: number[] }) | undefined
  thoughts.forEach(({ text, from }, i) => {
    const next = voiceIn(text)
    if (next) return void voices.set(i + 1, (voice = { ...next, words: [] }))
    all.push(i + 1)
    // Whatever stands further down is a message of its own.
    if (voice?.words.length && /\n[ \t]*\n/.test(said.slice(thoughts[i - 1].to, from))) voice = undefined
    voice?.words.push(i + 1)
  })
  /** Recordings that have left the stream. */
  const gone = new Set<number>()
  /** When someone said or wrote it. */
  const voiceOf = (n: number) => [...voices.values()].find(({ words }) => words.includes(n))
  function dayOf(n: number) {
    const [line] = said.slice(said.lastIndexOf('\n', thoughts[n - 1].from - 1) + 1).split('\n')
    return saidAt(voiceOf(n)?.path ?? '') ?? timeOf?.(line) ?? now
  }
  const pictures: string[] = []
  /** What stands for a picture while the agent works. */
  const named = (text: string) =>
    text.replace(embedded, (data) => {
      if (!pictures.includes(data)) pictures.push(data)
      return 'picture-' + (pictures.indexOf(data) + 1)
    })
  const shown = thoughts.map(({ text }) => named(text))
  const wordsOf = (numbers: number[]) => numbers.map((n) => shown[n - 1]).join('\n')

  /** What became of each thought. */
  const fates = new Map<number, Fate>()
  const open = () => all.filter((n) => !fates.has(n))
  /** What the notes say of each thought now. */
  const filed = new Map<number, string>()
  /** What they do not say. */
  const gaps = new Map<number, Gap[]>()
  /** The thoughts that the agent skipped although no note says them. */
  const dropped = new Set<number>()
  /** The lines that each note got, and where they are. */
  const added = new Map<string, Map<string, Destination>>()

  /** The notes that the agent knows, and those that it sees for the first time in this turn. */
  const seen = new Set<string>()
  const fresh = new Set<string>()
  /** What it has heard of once. */
  const warned = new Set<string>()
  /** The thoughts of calls that did not go through in this turn, by note. */
  const failed = new Map<string, Set<number>>()
  function went(raw: string, numbers: number[]) {
    const rest = [...(failed.get(raw) ?? [])].filter((n) => !numbers.includes(n))
    if (rest.length) failed.set(raw, new Set(rest))
    else failed.delete(raw)
  }
  /** Those that this round is about. */
  let asked: number[] = []
  /** The thoughts of which it has heard in this turn that something is missing. */
  const waiting = new Set<number>()
  let turns = 0

  /** How the archive shows this run now, and the thoughts that another session of it has already. */
  let mark: string | undefined
  let elsewhere = new Set<number>()

  function known(numbers: number[]) {
    const real = [...new Set(numbers)].filter((n) => asked.includes(n)).sort((a, b) => a - b)
    if (!real.length) throw new Error(`Give the numbers of the thoughts. These are ${ranges(asked)}.`)
    return real
  }
  /** Tell the agent something that it may know better. The same call works the next time. */
  function once(key: string, ...problems: (string | false | undefined)[]) {
    const real = problems.filter(Boolean)
    if (!real.length || warned.has(key)) return
    warned.add(key)
    throw new Error('Nothing is filed yet. ' + real.join('\n'))
  }
  /** Compare thoughts with what the notes say of them now, and with the name of the place. */
  function compare(numbers: number[], own: string, around: string, place = '') {
    const there = stems(place)
    const terms = stems([around, own].join('\n'))
    for (const n of numbers) {
      const said = shown[n - 1]
      const all = [filed.get(n), own].join('\n')
      filed.set(n, all)
      const mine = stems(all)
      const formulas = /[$\\]/.test(all)
      const words = [...stems(said)]
      /** Whether the note says it in one line, or at all if this only says who someone means. */
      const isThere = () =>
        (/\bi mean\b|\bich mein/i.test(said) ? [around] : around.split('\n')).some((text) => {
          const own = stems(text)
          return words.every((word) => own.has(word))
        })
      // Among many thoughts, it is easy to forget a short one.
      const forgotten =
        // “Has to go in the protocol” is done once it stands there.
        words.filter((word) => !there.has(word)).length > 1 &&
        !formulas &&
        !words.some((word) => mine.has(word)) &&
        !(/\d\d/.test(said) && !numbersLeftOut(said, all).length)
      gaps.set(
        n,
        forgotten
          ? // The agent hears of it, but people can find these words in the note.
            [{ text: said, score: isThere() ? 0 : words.length }]
          : [
              ...leftOut(said, new Set([...terms, ...mine]), formulas),
              ...numbersLeftOut(said, around + '\n' + all),
            ],
      )
    }
  }
  /** Whether a part of a thought is in no note, so that people should know. */
  const lacks = (n: number) => !!gaps.get(n)?.some(({ score }) => score > 0)
  /** What is left to do after a call. */
  function left() {
    const rest = asked.filter((n) => !fates.has(n))
    // Another call may well file the rest of a thought, so ask once each has a place.
    const parts = (rest.length ? [] : asked)
      .flatMap((n) => (gaps.get(n) ?? []).map(({ text }) => ({ n, text, key: `gap ${n} ${text}` })))
      .filter(({ key }) => !warned.has(key))
      .slice(0, 12)
    for (const { n, key } of parts) {
      warned.add(key)
      waiting.add(n)
    }
    const quotes = parts.map(({ text }) => `“${text.length > 300 ? text.slice(0, 300) + ' …' : text}”`)
    const calls = [...failed].map(([path, numbers]) => `${ranges([...numbers])} in ${path}`)
    const todo = [
      parts.length > 0 &&
        `Every thought is filed. Only these words are in no note: ${quotes.join(', ')}. If something in them matters, file that part with the same number. If not, you are done.`,
      calls.length > 0 && `Not filed yet, since the call failed: ${calls.join(', ')}.`,
      rest.length > 0 && `Still open: ${ranges(rest)}.`,
    ].filter(Boolean)
    return todo.join('\n') || 'All thoughts are sorted. You are done.'
  }

  /** What a note is called now. Someone may rename it in the middle of a sort. */
  const nameNow = (path: string) => (visible(notes.get(path)) ? path : (book.nameOf?.(path) ?? path))
  /** The notes that the agent can put something into. */
  const others = () => visibleNotes(notes).filter(({ path }) => !isApart(path))
  /** The note that the agent means, by a name that may be a bit off. */
  function find(raw: string) {
    let path = cleanPath(raw.trim()).replace(/^\/+/, '')
    if (!/\.md$/i.test(path)) path += '.md'
    const old = path
    path = book.nameOf?.(old) ?? old
    // The agent knows it by the name that it had before.
    if (path !== old && seen.has(old)) seen.add(path)
    if (!visible(notes.get(path)) && path !== fallback.path) {
      const same = others().filter((note) => fold(note.path) === fold(path))
      const close =
        same.length || path.includes('/')
          ? same
          : others().filter((note) => sameName(noteTitle(note.path), noteTitle(path)))
      if (close.length > 1)
        throw new Error(
          'Several notes have this name: ' +
            close.map(({ path }) => path).join(', ') +
            '. Give the whole path.',
        )
      if (close.length) path = close[0].path
      else if (!isFree(path)) throw new Error('Use a path like Garden.md or Recipes/Bread.md.')
      else {
        const folder = folderOf(path)
        const other = others().find((note) => folder && fold(note.path).startsWith(fold(folder)))
        if (other) path = other.path.slice(0, folder.length) + path.slice(folder.length)
      }
    }
    if (isApart(path)) throw new Error(`Nothing can go into ${path}. Choose another note.`)
    return path
  }
  /** Someone who looks for a thought should not find two notes for it. */
  function checkNew(path: string) {
    if (seen.has(path)) throw new Error(`${path} is not there any more. Choose another note.`)
    const folder = folderOf(path)
    const title = noteTitle(path)
    if (isDay(title) && isDay(noteTitle(fallback.path)) && folder === folderOf(fallback.path))
      throw new Error(
        `A daily note starts on its day. Put this into ${fallback.path}, and say which day it is about.`,
      )
    const notes = others()
    const strange = !notes.some((note) => note.path.startsWith(folder))
    const close = notes.filter(
      (note) =>
        sameName(noteTitle(note.path), title) ||
        ((!folder || strange || folderOf(note.path) === folder) && akin(noteTitle(note.path), title)),
    )
    const inside = notes.filter((note) => note.path.startsWith(path.replace(/\.md$/i, '/')))
    const names = [...new Set([...close, ...inside])].slice(0, 5).map(({ path }) => path)
    const folders = [...new Set(notes.map(({ path }) => folderOf(path)))].filter(
      (other) => other && other !== folderOf(fallback.path),
    )
    once(
      'new ' + path,
      names.length > 0 &&
        `There is no ${path}. Do you mean ${names.join(' or ')}? File it there, or give the same path again to start a new note.`,
      !names.length &&
        strange &&
        folders.length > 0 &&
        `There is no folder ${folder} yet, only ${folders.slice(0, 12).join(', ')}. Use one of these if it is about the same, or give the same path again to start a new folder.`,
    )
  }

  /** What a note says, for an agent that wants to add to it without having read it. */
  function look(path: string, section?: string) {
    const text = withoutImages(textOf(path)).trim()
    if (text.length <= 8000) return text
    let own = ''
    try {
      own = section ? sectionText(text, section) : ''
    } catch {
      // Several sections have this name. Their list is below.
    }
    return [
      text.slice(0, 1500) + '\n[…]',
      own.slice(-4000),
      'Its headings: ' + sectionsOf(text).join(' | '),
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  /** Bring what the agent wrote into the form that the note needs. */
  function written(text: string, path: string, numbers: number[]) {
    let own = lineFeeds(text)
      .replace(/^(?:[ \t]*\n)+/, '')
      .trimEnd()
    const words = wordsOf(numbers)
    // Some models copy the numbers along.
    for (const n of numbers)
      if (!words.includes(`[${n}]`))
        own = own.replace(new RegExp(`(^|\\s)\\[${n}\\][ \\t]*(?!\\()`, 'g'), '$1')
    if (!own.trim()) throw new Error('Give the text that the note should get.')
    if (own.includes('[image data omitted]'))
      throw new Error('Leave out pictures that the note has already.')
    if (own.length > 4 * words.length + 400)
      throw new Error(
        'This is much longer than the thoughts. Give only the new text, without what the note says already, and add nothing to what the user said.',
      )
    // The agent writes addresses as it sees them in the stream, which is at the top.
    for (const { href, target } of findLinks({ path, text: own }, true).reverse()) {
      if ('url' in target || visible(notes.get(target.path))) continue
      const [address, hash] = own.slice(href.from, href.to).split('#')
      const there = resolveLink(streamPath, address)
      if (!address || !there || 'url' in there || !visible(notes.get(there.path))) continue
      own =
        own.slice(0, href.from) +
        relativePath(path, there.path) +
        (hash ? '#' + hash : '') +
        own.slice(href.to)
    }
    // A label can only be in one note.
    for (const label of own.includes('\\label{') ? namesIn(own).labels.keys() : [])
      if (others().some((note) => note.path !== path && namesIn(note.text).labels.has(label)))
        own = own.replaceAll(`\\label{${label}}`, '')
    // Nobody wants to lose a picture because the agent forgot it.
    const mine = [...words.matchAll(/!\[[^\]\n]*\]\((picture-\d+)[^)\n]*\)/g)]
    const missing = mine
      .filter(([, name]) => !new RegExp(name + '\\b').test(own))
      .map(([whole]) => whole)
    return [own, ...missing.filter(() => numbers.every((n) => !fates.has(n)))].join('\n\n')
  }
  const withPictures = (text: string) =>
    text.replace(/picture-(\d+)\b/g, (name, n) => pictures[Number(n) - 1] ?? name)

  /** A note with another text. */
  function changed(path: string, text: string): Note {
    const current = visible(notes.get(path))
    // GitHub may still have an older note with this name, so build on that one.
    const { base, sent, since, replaces, conflict } = notes.get(path) ?? {}
    return {
      cursor: 0,
      ...(current ?? { base, sent, since, replaces, conflict }),
      path,
      text,
      dirty: true,
      example: false,
    }
  }
  /** Move thoughts out of the stream and into the archive, together with what else changes. */
  async function settle(numbers: number[], news: Fate, target?: Note, start?: string) {
    const before = new Map(fates)
    const first = !fates.size
    for (const n of numbers) {
      const { places = [], reason } = fates.get(n) ?? {}
      fates.set(n, { ...news, places: [...places, ...news.places], reason: news.reason ?? reason })
    }
    const path = archivePath(now)
    const day = textOf(path)
    // Someone may have changed what this run has written there. Leave that alone.
    if (mark && day && !hasSession(day, mark)) {
      elsewhere = new Set(before.keys())
      mark = undefined
    } else if (!day) elsewhere = new Set()
    const own = new Map<number, Fate>(
      [...fates].flatMap(([n, fate]) => {
        if (elsewhere.has(n)) return []
        const places = fate.places.map((place) => ({ ...place, path: nameNow(place.path) }))
        const leftOut = !places.length || lacks(n)
        const from = voiceOf(n)?.path
        return [[n, { ...fate, places, filler: isFiller(shown[n - 1]), leftOut, from }]]
      }),
    )
    const heard = [...voices].filter(([, { words }]) =>
      words.length ? words.some((n) => own.has(n)) : !elsewhere.size,
    )
    for (const [n, { path, seconds }] of heard) own.set(n, { places: [], voice: { path, seconds } })
    const session = writeSession(now, passagesOf(said, thoughts, own), path)
    const archive = own.size ? changed(path, putSession(day, now, session, mark)) : undefined
    // A recording stays in the stream as long as some of its words do.
    const played = heard
      .filter(([n, { words }]) => !gone.has(n) && words.every((n) => fates.has(n)))
      .map(([n]) => n)
    const taken = [...numbers.filter((n) => !before.has(n)), ...played]
    const words = (list: number[]) => list.map((n) => thoughts[n - 1].text)
    const stream = textOf(streamPath)
    const rest = takeOut(stream, words(taken), words(open()))
    const note = target && visible(notes.get(target.path))
    const change: Change | undefined = target && {
      kind: 'change',
      run,
      path: target.path,
      before: note && { text: note.text, example: note.example, cursor: note.cursor },
      after: target.text,
      added: true,
      ...(!note && { start }),
    }
    const entry: Filed = {
      kind: 'filed',
      run,
      ...(first && { stream: said }),
      thoughts: taken,
      archive: path,
      mark: archive ? sessionMark(session) : '',
    }
    try {
      await book.commit(
        change ? [change, entry] : [entry],
        ...[target, archive, rest !== stream && changed(streamPath, rest)].filter((note) => !!note),
      )
      mark = entry.mark
      for (const n of played) gone.add(n)
    } catch (error) {
      // The notes may have changed already, and only saving them failed.
      if (archive && textOf(path) === archive.text) {
        mark = entry.mark
        for (const n of played) gone.add(n)
      } else {
        fates.clear()
        for (const [n, fate] of before) fates.set(n, fate)
      }
      throw error
    }
  }

  const numbers = arr(int(), { minItems: 1, description: 'The numbers of the thoughts, such as [1, 2]' })
  const file = tool(
    'file_thoughts',
    'Put one or more thoughts into a note. The text goes to the end of the section, above its first subheading, and nothing else changes. Items go on with the list that is there, and rows with the table. Entries that start with a date go where that date belongs. Creates the note if it does not exist.',
    obj({
      thoughts: numbers,
      path: str({ description: 'The whole path of the note, which ends with .md' }),
      section: opt(
        str({
          description:
            'The heading to put it under, without #. One that the note does not have yet is added at its end, and one such as “Meetings > 2026-12-24” below the others in “Meetings”. For what stands right under the title, give the title. Leave it out for a note without headings.',
        }),
      ),
      text: str({
        description:
          'The Markdown to add. Only the new text, without the heading. For a table that is there, only its new rows. A new note gets its title by itself. Give days with their date, such as “Friday, 23 October”.',
      }),
    }),
    async ({ thoughts: list, path: raw, section, text }) => {
      const numbers = known(list)
      failed.set(raw, new Set([...(failed.get(raw) ?? []), ...numbers]))
      const path = find(raw)
      const note = visible(notes.get(path))
      if (!note && path !== fallback.path) checkNew(path)
      const words = wordsOf(numbers)
      let own = written(text, path, numbers)
      const mine = plainLines(own)
      const same = added.get(path)
      /** The note says it, so what is left is to take the thoughts out of the stream. */
      async function nothingNew(place: Destination) {
        const rest = numbers.filter((n) => !fates.has(n))
        compare(rest, text, path)
        if (rest.length) await settle(rest, { places: [place] })
        went(raw, numbers)
        return `${path} has this already, so nothing has changed. ${left()}`
      }
      if (mine.length && mine.every((line) => same?.has(line))) return nothingNew(same!.get(mine[0])!)
      if (note && !seen.has(path)) {
        const about = fresh.has(path)
          ? 'See above what it says.'
          : `It says:\n\n${look(path, section)}\n\n[End of ${path}]`
        fresh.add(path)
        return `Nothing is filed yet, since you have not seen ${path}. ${about} If your text fits in there and says nothing twice, make the same call again. If not, change it or choose another note.`
      }
      let before = note ? lineFeeds(note.text) : `# ${noteTitle(path)}\n`
      if (!note && path === fallback.path) before = fallback.text.trimEnd() + '\n'
      // The text can come with its heading, although that is there already.
      const [, marks, title] = /^(#{1,6})\s+(.*?)\s*#*(?:\n|$)/.exec(own) ?? []
      const under = own.replace(/^.*\n\s*?(?=\S| )/, '')
      if (title && under.trim() && under !== own) {
        const isTitle = sameName(title, noteTitle(path))
        if (!note && marks === '#' && !section && path !== fallback.path) before = ''
        else if (!section || isTitle || isHeading(title, section)) {
          own = under
          if (!section && !isTitle) section = title
        }
      }
      // The name of a note is no new heading in it.
      if (note && section && sameName(section, noteTitle(path)) && !sectionText(before, section))
        section = undefined
      // Someone can do the same on another day.
      const day = section && dateOf(section.split(' > ').at(-1)!) !== undefined
      const twice = note ? repeated(day ? sectionText(before, section!) : before, own) : []
      const copied = twice.filter((line) => !words.includes(line))
      const says = (lines: string[]) =>
        `${path} says this already: ${lines.map((line) => `“${line.slice(0, 200)}”`).join(', ')}. Give only what is new, or skip a thought that says nothing new.`
      const names = section ? closeSections(before, section) : []
      let result = addTo(before, section, withPictures(own), now)
      const formulas = formulaReport(before, result.text)
      const today =
        (path === fallback.path && isDay(noteTitle(path))) ||
        (day && dateOf(section!.split(' > ').at(-1)!, dayNumber(now)) === dayNumber(now))
      const vague = today ? [] : [...new Set(vagueDays(own))]
      const dated = undated(section ? sectionText(before, section) : before, own)
      const stray = strayTex(own)
      // What came before this can be in the same place.
      const goesOn = fates.get(numbers[0] - 1)?.places.some((place) => place.path === path)
      const [, start] = (!goesOn && dangling.exec(own)) || []
      once(
        path + numbers.join(),
        names.length > 0 &&
          `${path} has no heading “${section}”. Do you mean ${names.map((name) => `“${name}”`).join(' or ')}? Give the same one again to add it.`,
        twice.length > 0 && says(twice),
        !copied.length &&
          numbers.length > 3 &&
          covered(words, stems(own + before)) < 1 / 3 &&
          `This says only a small part of ${ranges(numbers)}. File them in smaller groups, each in its own words.`,
        formulas && formulas.trim() + '\nCorrect this and file it again.',
        stray &&
          `This stands outside of a formula: “${stray}”. Put it between $ and $, or into backticks if you mean the command itself.`,
        vague.length > 0 &&
          `This says ${vague.map((day) => `“${day}”`).join(' and ')}, and nobody knows later which day that was. Write the date, or file the same text again if it is a quote or no real day. This is from ${fullDay(dayOf(numbers[0]))}.`,
        start &&
          `This starts with “${start}”, and nobody sees there what came before. Say what it goes back to, or file the same text again.`,
        dated &&
          `The entries here start with a date, such as “${dated}”. Start with the day that this is about, if the thought tells it. What belongs to the same day is one entry. If it does not, or if this is no such entry, file the same text again or choose another place.`,
      )
      if (copied.length) {
        // An agent that does not listen should not double an item of the same list.
        const list = repeated(section ? sectionText(before, section) : before, own)
        const isCopy = (line: string) => item.test(line) && list.includes(plainLines(line)[0])
        own = own
          .split('\n')
          .filter((line) => !isCopy(line))
          .join('\n')
        if (!own.trim()) return nothingNew({ path })
        result = addTo(before, section, withPictures(own), now)
      }
      const { heading, newHeading, line } = result
      const place = { path, ...(heading && { heading: { title: heading.title, name: heading.name } }) }
      compare(numbers, own, path + '\n' + before, path + '\n' + (section ?? ''))
      await settle(numbers, { places: [place] }, changed(path, result.text), before)
      went(raw, numbers)
      seen.add(path)
      added.set(path, new Map([...(same ?? []), ...mine.map((line) => [line, place] as const)]))
      const where = heading ? ` under ${newHeading ? 'the new heading ' : ''}“${heading.title}”` : ''
      return `Filed ${ranges(numbers)} in ${note ? '' : 'the new note '}${path}${where}, line ${line}. ${left()}`
    },
  )
  const skip = tool(
    'skip_thoughts',
    'Leave out thoughts that say nothing, or nothing that the notes do not say already. The user finds them in the archive.',
    obj({ thoughts: numbers, reason: opt(str({ description: 'Why, in a few words' })) }),
    async ({ thoughts: list, reason }) => {
      const numbers = known(list).filter((n) => !fates.has(n) || gaps.get(n)?.length)
      const read = [...seen].map((path) => path + '\n' + textOf(path)).join('\n')
      const terms = stems(read)
      const formulas = /[$\\]/.test(read)
      const unsaid = (text: string) =>
        [...stems(text, formulas)].filter((word) => !terms.has(word)).length +
        numbersLeftOut(text, read).length
      /** Whether no note says any of it, which is easy to tell for a short thought such as “call Ana”. */
      const isNew = (text: string) =>
        !isFiller(text) && ![...stems(text)].some((word) => terms.has(word)) && unsaid(text) > 0
      const lost = (n: number) =>
        isNew(shown[n - 1]) ||
        leftOut(shown[n - 1], terms, true).some(({ score }) => score > 5) ||
        numbersLeftOut(shown[n - 1], read).length > 0
      const real = numbers.filter((n) => !fates.has(n) && !warned.has('skip ' + n) && lost(n))
      for (const n of real) warned.add('skip ' + n)
      if (real.length)
        throw new Error(
          `Nothing is skipped yet. No note says what ${ranges(real)} ${real.length > 1 ? 'say' : 'says'}. File that, or skip it again if you are sure.`,
        )
      const why = reason?.replace(/\s+/g, ' ').trim().slice(0, 200) || undefined
      // The user hears of what is in no note, also if another part of that thought is in one.
      for (const n of numbers) {
        const said = shown[n - 1]
        if (fates.has(n))
          gaps.set(
            n,
            gaps.get(n)!.filter(({ text }) => unsaid(text)),
          )
        else if (!isFiller(said) && (unsaid(said) || !stems(said).size)) dropped.add(n)
      }
      if (numbers.length) await settle(numbers, { places: [], reason: why })
      return left()
    },
  )
  file.prepareArguments = skip.prepareArguments = prepared as never
  const tools = [file, skip].map((one): AgentTool<any> => ({
    ...one,
    prepareArguments: prepared as never,
    async execute(id, args, signal, update) {
      // Someone may be typing in the stream, where a word can still change as a whole.
      await calm?.()
      return one.execute(id, args as never, signal, update)
    },
  }))

  // Those that only look. A sort never changes what a note says.
  const looking = notebookTools(
    { notes, commit: book.commit, nameOf: book.nameOf },
    run,
    async () => false,
    isApart,
  )
    .filter(({ name }) => ['read', 'grep', 'find'].includes(name))
    .map((one): AgentTool<any> => {
      if (one.name !== 'read') return one
      const { execute } = one
      return {
        ...one,
        async execute(id, args, signal, update) {
          const result = await execute(id, args as never, signal, update)
          const path = cleanPath((args as { path: string }).path)
          fresh.add(book.nameOf?.(path) ?? path)
          return result
        },
      }
    })

  /** Words such as “tomorrow” count from the day on which someone said them. */
  function earlier(numbers: number[]) {
    const days = new Map<string, { date: Date; numbers: number[] }>()
    for (const n of numbers) {
      const date = dayOf(n)
      const day = days.get(isoDay(date)) ?? { date, numbers: [] }
      day.numbers.push(n)
      days.set(isoDay(date), day)
    }
    days.delete(isoDay(now))
    return [...days.values()].map(({ date, numbers: some }) => {
      const what = some.length < numbers.length ? ranges(some) : 'this'
      return `I wrote ${what} on ${fullDay(date)}, so count “tomorrow” from there.`
    })
  }

  return {
    thoughts: all.length,
    /** Put recordings into the archive of which the stream has no words. */
    async keepVoices() {
      if (!all.length && voices.size) await settle([], { places: [] })
      return gone.size
    },
    tools: [...looking, ...tools],
    /** The numbers of those that are still in the stream. */
    open,
    /** Whether nothing is left to do in this round, at the end of a turn. */
    done() {
      const more = failed.size > 0 || [...waiting].some((n) => gaps.get(n)?.length)
      // It has read these by the next turn.
      for (const path of fresh) seen.add(path)
      fresh.clear()
      failed.clear()
      waiting.clear()
      return asked.every((n) => fates.has(n)) && (!more || ++turns > patience)
    },
    /** Where the thoughts went, in the order in which people had them. */
    places: () => [
      ...new Set(all.flatMap((n) => fates.get(n)?.places.map(({ path }) => nameNow(path)) ?? [])),
    ],
    /** The lines that each note got, without the signs in front of them. */
    lines: () => new Map([...added].map(([path, lines]) => [nameNow(path), new Set(lines.keys())])),
    /** What is only in the archive, without thoughts that hardly say a word. */
    missing: () =>
      all.flatMap((n) => {
        if (!fates.get(n)?.places.length) return dropped.has(n) ? shown[n - 1] : []
        return (gaps.get(n) ?? []).flatMap(({ text, score }) => (score > 0 ? text : []))
      }),
    archive: archivePath(now),
    /** Ask the agent for the thoughts that are open, or for as many as it can take at once. */
    input(): UserMessage {
      const again = fates.size > 0 || asked.length > 0
      turns = 0
      let size = 0
      asked = open().filter(
        (n) => (size += shown[n - 1].length) <= longest || size === shown[n - 1].length,
      )
      const stream = asked
        .map((n, i) => {
          const { block, from } = thoughts[n - 1]
          const above = asked[i - 1]
          const gap = !above
            ? ''
            : block !== thoughts[above - 1].block
              ? '\n\n'
              : said.slice(thoughts[above - 1].to, from).includes('\n') || above !== n - 1
                ? '\n'
                : ' '
          return `${gap}[${n}] ${shown[n - 1]}`
        })
        .join('')
      const spoken = asked.filter(voiceOf)
      const map = mapNotes(notes, stream, recent, fallback.path)
      for (const path of [...map.shown, fallback.path]) seen.add(path)
      const own = visible(notes.get(fallback.path))
      const rest = [
        `<stream>\n${stream}\n</stream>`,
        again && 'You have sorted the thoughts before these already.',
        ...earlier(asked),
        spoken.length > 0 &&
          `I said ${spoken.length < asked.length ? ranges(spoken) : 'this'} aloud, and a machine wrote it down. It can have misheard a name or a term. Spell those the way my notes do, and leave out words that I repeated or took back.`,
        `Today is ${fullDay(now)}. Errands that no note has a list for, and whatever belongs nowhere else, go into ${fallback.path}, which ${own ? 'says' : 'does not exist yet and will start with'}:\n<note path="${fallback.path}">\n${withoutImages(
          lineFeeds(own?.text ?? fallback.text),
        )
          .trim()
          .slice(-6000)}\n</note>`,
        map.text,
      ]
      const { text } = sortingNote(visibleNotes(notes))
      const slot = /\{\{\s*selection\s*\}\}/i.test(text) ? '' : '\n\n{{selection}}'
      return {
        role: 'user',
        timestamp: Date.now(),
        content: [
          { type: 'text', text: fillPrompt(text + slot, rest.filter(Boolean).join('\n\n')).text },
          {
            type: 'text',
            text: again ? 'Sort the rest of my stream of thought' : 'Sort my stream of thought',
          },
        ],
      }
    },
  }
}
export type Sorting = ReturnType<typeof sorting>

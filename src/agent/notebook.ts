import type { RequestEntry } from './requests'
import type { Message, Usage } from '@earendil-works/pi-ai'
import { place, type Comment } from '../notebook/comments.ts'
import { merge } from '../notebook/merge.ts'
import { hasSession, withoutSession } from '../notebook/archive.ts'
import { lineFeeds, noteTitle, retired, visible, type Note } from '../notebook/notebook.ts'
import { isArchive, streamPath } from '../notebook/stream.ts'
import type { AgentComments } from './comments.ts'
import { takeOut, thoughtsIn } from './thoughts.ts'

export type Change = {
  kind: 'change'
  run: string
  path: string
  before?: Pick<Note, 'text' | 'example' | 'cursor'>
  after: string
  /** How a new note was before the text went in. */
  start?: string
  /** The rest of the note is as it was. So an undo works, too, after someone has written elsewhere in it. */
  added?: true
}
/** Thoughts that left the stream together, and went into the archive. */
export type Filed = {
  kind: 'filed'
  run: string
  /** What the stream said when the run started. Only its first entry has this. */
  stream?: string
  /** Their numbers in there, counted from 1. */
  thoughts: number[]
  archive: string
  /** What tells this run from others in the archive. A later entry counts instead. */
  mark: string
}
/** A comment that the agent left next to a note. `before` is what it said until then. */
export type Remark = {
  kind: 'comment'
  run: string
  path: string
  comment: Comment
  before?: Comment
  /** The agent took this comment away. */
  gone?: true
}
/** What came of an undo, in a few words. */
export function undoTitle({ paths, comments, restored, kept = [], more }: Undo) {
  const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`
  const notes = (list: string[]) => list.filter((path) => path !== streamPath && !isArchive(path))
  const others = notes(paths)
  const still = notes(kept)
  const parts = [
    others.length && 'Undid changes to ' + others.join(', '),
    paths.includes(streamPath) && 'Your thoughts are back in the stream',
    comments && 'Removed ' + count(comments, 'comment'),
    restored && 'Restored ' + count(restored, 'comment'),
  ].filter(Boolean)
  if (parts.length && still.length) parts.push(`Not undone in ${still.join(', ')}, which changed since`)
  if (parts.length) return parts.join(' · ')
  // Someone has accepted or dismissed all comments, or their note is gone.
  if (kept.length) return 'Nothing was undone'
  return (
    'Nothing is left to undo from the last round.' +
    (more ? ' Another undo takes back the one before.' : '')
  )
}
/** What the agent did with a comment, in front of the name of the note. */
export const remarkTitle = ({ before, gone }: Remark) =>
  gone ? 'Removed a comment on' : before ? 'Changed a comment on' : 'Commented on'

/**
 * `kept` names the notes of the run that changed since and stayed as they were.
 * `comments` counts the comments that went away, and `restored` those that are
 * again as they were before the run. If nothing was left to undo, `more` tells that an earlier run has something.
 */
export type Undo = {
  kind: 'undo'
  run: string
  paths: string[]
  kept?: string[]
  comments?: number
  restored?: number
  more?: true
}
/** What goes into the log together with the notes that it is about. */
export type Edit = Change | Undo | (Change | Filed)[]
export type Summary = {
  kind: 'summary'
  count: number
  text: string
  usage?: Usage
  thinking?: string
  aside?: true
}
/** Thoughts went from the stream into these notes. */
export type Sorted = { kind: 'sorted'; run: string; paths: string[]; archive: string }
/** Photos that became the text of a note. This is no part of the conversation. */
export type PhotoText = {
  kind: 'photo'
  path: string
  /** Small copies of the photos. */
  images: string[]
  text: string
  error?: string
  usage: Usage[]
}
/** A model has written down a voice message. This is no part of the conversation either. */
export type VoiceText = { kind: 'voice'; path: string; model: string; text: string; usage: Usage[] }
export type Entry =
  /** One that is `aside` is no part of the conversation. */
  | { kind: 'message'; message: Message; aside?: true }
  | Change
  | Filed
  | Remark
  | Undo
  | Summary
  | PhotoText
  | VoiceText
  | Sorted
  | RequestEntry
  | { kind: 'failedSummary'; usage: Usage }

export const cleanPath = (path: string) => path.replace(/^(?:\.\/)+/, '')

export interface Notebook {
  notes: Map<string, Note>
  commit: (entry: Edit, ...notes: Note[]) => Promise<void>
  /** What a note is called now that had this name when the agent saw it. */
  nameOf?: (path: string) => string
  comments?: AgentComments
  /** The run is a check. It tells what is wrong and changes nothing. */
  checking?: boolean
}

// What a run did to each note. Text that did not come from the run, before or
// between its edits, means that the note can no longer simply be put back.
function runChanges(log: Entry[], run: string, nameOf: (path: string) => string) {
  const changes = new Map<string, { first: Change; after: string; mixed: boolean; steps: Change[] }>()
  for (const entry of log) {
    if (entry.kind !== 'change' || entry.run !== run) continue
    const { before, after } = entry
    const path = nameOf(entry.path)
    const earlier = changes.get(path)
    changes.set(path, {
      first: earlier?.first ?? entry,
      after,
      steps: [...(earlier?.steps ?? []), entry],
      mixed: !!earlier && (earlier.mixed || earlier.after !== before?.text),
    })
  }
  return changes
}

/** Put lines back as they were, if what replaced them is still there word for word, and just once. */
function swapBack(old: string, after: string, now: string) {
  const [was, own, lines] = [old, after, now].map((text) => text.split('\n'))
  const most = Math.min(was.length, own.length)
  let from = 0
  while (from < most && was[from] === own[from]) from++
  let below = 0
  while (below < most - from && was.at(-1 - below) === own.at(-1 - below)) below++
  const left = was.slice(from, was.length - below)
  let added = own.slice(from, own.length - below)
  // A blank line next to them may be part of what someone wrote.
  if (!left.length) {
    while (added.length && !added[0].trim()) added = added.slice(1)
    while (added.length && !added.at(-1)!.trim()) added.pop()
  }
  if (!added.length) return undefined
  const places = lines.flatMap((_, i) => (added.every((line, n) => lines[i + n] === line) ? i : []))
  if (places.length !== 1) return undefined
  const [at] = places
  const end = at + added.length
  const twice = !left.length && !lines[at - 1]?.trim() && !lines[end]?.trim()
  return [...lines.slice(0, at), ...left, ...lines.slice(twice ? end + 1 : end)].join('\n')
}
/** Whether a text still has a line that one version has more often than the one before it. */
function hasNews(text: string, before: string, after: string) {
  const [now, old, own] = [text, before, after].map((version) => version.split('\n'))
  const count = (lines: string[], line: string) => lines.filter((other) => other === line).length
  return own.some(
    (line) => line.trim() && count(own, line) > count(old, line) && count(now, line) > count(old, line),
  )
}
/** Take text back that a run has added, and leave alone what people wrote since. */
function takeBack(steps: Change[], now: string) {
  let text: string | undefined = now
  for (const { path, before, after, added, start } of steps.toReversed()) {
    if (!added || text === undefined) return undefined
    // Someone goes on with a note that the run has started.
    const old = before ? lineFeeds(before.text) : (start ?? `# ${noteTitle(path)}\n`)
    if (text === after) text = old
    else {
      const merged = merge(after, text, old)
      // Someone may have moved the lines to another place.
      const clean: boolean = merged !== undefined && !hasNews(merged, old, after)
      text = clean ? merged : swapBack(old, after, text)
    }
  }
  return text
}

/** Bring thoughts back into the stream that a run took out of it, above what is there now. */
function streamBefore(steps: Filed[], now: string) {
  const said = steps.find(({ stream }) => stream !== undefined)?.stream ?? ''
  const thoughts = thoughtsIn(said)
  const words = (n: number) => thoughts[n - 1]?.text ?? ''
  const taken = new Set<number>()
  let left = said
  for (const { thoughts: numbers } of steps) {
    for (const n of numbers) taken.add(n)
    const open = thoughts.flatMap(({ text }, i) => (taken.has(i + 1) ? [] : text))
    left = takeOut(left, numbers.map(words), open)
  }
  // Nobody has written anything in the meantime.
  if (left === now) return said
  const back = [...taken]
    .sort((a, b) => a - b)
    .map((n) => said.slice(thoughts[n - 2]?.to ?? 0, thoughts[n - 1]?.to))
    .join('')
  return [back.trim(), now.trim() && now.trimStart()].filter(Boolean).join('\n\n')
}

type Places = {
  /** A comment as it is now, also if its passage is gone, and its note. */
  find(id: string): { path: string; comment: Comment } | undefined
  /** What a note is called now. */
  nameOf(path: string): string
}
/** What it takes to have the comments as they were before a run. */
function runComments(
  log: Entry[],
  run: string,
  notes: ReadonlyMap<string, Note>,
  { find, nameOf }: Places,
) {
  const remove: string[] = []
  /** How many of those people see. */
  let shown = 0
  const restore: { path: string; comment: Comment }[] = []
  /** Notes that are gone, together with their comments. */
  const missing = new Set<string>()
  const seen = new Set<string>()
  for (const entry of log) {
    if (entry.kind !== 'comment' || entry.run !== run || seen.has(entry.comment.id)) continue
    const { id } = entry.comment
    seen.add(id)
    const before = entry.gone ? entry.comment : entry.before
    const { gone } = log.findLast(
      (e): e is Remark => e.kind === 'comment' && e.run === run && e.comment.id === id,
    )!
    const now = find(id)
    // Someone has accepted or dismissed it since.
    if (now ? now.comment.dismissed && !gone : !gone) continue
    const path = now?.path ?? nameOf(entry.path)
    if (!before) {
      // Its passage may be gone, but an undo in the note could bring both back.
      if (now) remove.push(id)
      if (now && !now.comment.lost && !now.comment.dismissed) shown++
    } else if (visible(notes.get(path))) restore.push({ path, comment: before })
    else missing.add(path)
  }
  return { remove, shown, restore, missing: [...missing] }
}

// Undo the latest run, even after a reload, or one that people ask for. Restore
// each note that still reads as the agent left it, and keep the others with
// their manual or remote edits.
export function undoRun(
  log: Entry[],
  notes: Map<string, Note>,
  places: Places = { find: () => undefined, nameOf: (path) => path },
  only?: string,
) {
  const undone = new Map<string, Set<string>>()
  for (const e of log)
    if (e.kind === 'undo') undone.set(e.run, new Set([...(undone.get(e.run) ?? []), ...e.paths]))
  const runs = new Set(
    log.flatMap((e) => (e.kind === 'change' || e.kind === 'comment' || e.kind === 'filed' ? e.run : [])),
  )
  if (only && undone.has(only)) throw new Error('This is undone already.')
  for (const run of only ? [only] : [...runs].reverse()) {
    const paths: string[] = []
    const kept: string[] = []
    const changes: Note[] = []
    const filed = log.filter((e): e is Filed => e.kind === 'filed' && e.run === run)
    if (filed.length && !undone.get(run)?.has(streamPath)) {
      const { archive, mark } = filed.at(-1)!
      const now = visible(notes.get(streamPath))
      const text = streamBefore(filed, lineFeeds(now?.text ?? ''))
      changes.push({
        cursor: 0,
        ...(now ?? notes.get(streamPath)),
        path: streamPath,
        text,
        dirty: true,
        deleted: false,
        example: false,
      })
      paths.push(streamPath)
      const day = visible(notes.get(archive))
      if (day && hasSession(day.text, mark)) {
        const rest = withoutSession(day.text, mark)
        changes.push(rest === undefined ? retired(day) : { ...day, text: rest, dirty: true })
        paths.push(archive)
      }
    }
    // Someone may have given a note another name since, also in the middle of the run.
    const nameNow = (path: string) => (visible(notes.get(path)) ? path : places.nameOf(path))
    for (const [path, { first, after, mixed, steps }] of runChanges(log, run, nameNow)) {
      if ([path, ...steps.map(({ path }) => path)].some((path) => undone.get(run)?.has(path))) continue
      const { before } = first
      const current = visible(notes.get(path))
      if (current?.text !== before?.text) {
        if (!current || current.text !== after || current.conflict || mixed) {
          const text = current && !current.conflict && takeBack(steps, lineFeeds(current.text))
          if (typeof text === 'string') {
            changes.push({ ...current!, text, dirty: true })
            paths.push(path)
          } else kept.push(path)
          continue
        }
        changes.push(
          before
            ? { ...current, ...before, dirty: !!current.base || !before.example }
            : retired(current),
        )
      }
      // Someone may have taken the change back by hand already. That counts too.
      paths.push(path)
    }
    const { remove, shown, restore, missing } = runComments(log, run, notes, places)
    const latest = !undone.has(run)
    // Those are as they were already.
    if (!latest) restore.length = 0
    // Never reach past the latest run by surprise. Move on to an earlier one
    // only after this one was undone as far as possible.
    if (latest && kept.length && !paths.length && !shown && !restore.length)
      throw new Error(
        'Nothing was undone. ' +
          kept.join(', ') +
          ' changed since. Undo your own edits first, or use :recover for an earlier text.',
      )
    if (latest || paths.length || shown) {
      const entry: Undo = { kind: 'undo', run, paths }
      if (kept.length || missing.length) entry.kept = [...new Set([...kept, ...missing])]
      if (shown) entry.comments = shown
      const restored = restore.filter(({ path, comment }) => {
        const { text } = changes.find((note) => note.path === path) ?? notes.get(path)!
        return !place(comment, lineFeeds(text)).lost
      }).length
      if (restored) entry.restored = restored
      const nothing = !paths.length && !shown && !restored
      const earlier = [...runs].slice(0, [...runs].indexOf(run))
      if (nothing && earlier.some((run) => !undone.has(run))) entry.more = true
      return { entry, changes, remove, restore }
    }
  }
  throw new Error('No agent edits to undo.')
}

import type { RequestEntry } from './requests'
import type { Message, Usage } from '@earendil-works/pi-ai'
import { place, type Comment } from '../notebook/comments.ts'
import { lineFeeds, retired, visible, type Note } from '../notebook/notebook.ts'
import type { AgentComments } from './comments.ts'

export type Change = {
  kind: 'change'
  run: string
  path: string
  before?: Pick<Note, 'text' | 'example' | 'cursor'>
  after: string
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
export function undoTitle({ paths, comments, restored, kept, more }: Undo) {
  const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`
  const parts = [
    paths.length && 'Undid changes to ' + paths.join(', '),
    comments && 'Removed ' + count(comments, 'comment'),
    restored && 'Restored ' + count(restored, 'comment'),
  ].filter(Boolean)
  if (parts.length) return parts.join(' · ')
  // Someone has accepted or dismissed all comments, or their note is gone.
  if (kept) return 'Nothing was undone'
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
export type Summary = { kind: 'summary'; count: number; text: string; usage?: Usage; thinking?: string }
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
export type Entry =
  | { kind: 'message'; message: Message }
  | Change
  | Remark
  | Undo
  | Summary
  | PhotoText
  | RequestEntry
  | { kind: 'failedSummary'; usage: Usage }

export const cleanPath = (path: string) => path.replace(/^(?:\.\/)+/, '')

export interface Notebook {
  notes: Map<string, Note>
  commit: (entry: Change | Undo, ...notes: Note[]) => Promise<void>
  /** What a note is called now that had this name when the agent saw it. */
  nameOf?: (path: string) => string
  comments?: AgentComments
  /** The run is a check. It tells what is wrong and changes nothing. */
  checking?: boolean
}

// What a run did to each note. Text that did not come from the run, before or
// between its edits, means that the note can no longer simply be put back.
function runChanges(log: Entry[], run: string) {
  const changes = new Map<string, { first: Change; after: string; mixed: boolean }>()
  for (const entry of log) {
    if (entry.kind !== 'change' || entry.run !== run) continue
    const { path, before, after } = entry
    const earlier = changes.get(path)
    changes.set(path, {
      first: earlier?.first ?? entry,
      after,
      mixed: !!earlier && (earlier.mixed || earlier.after !== before?.text),
    })
  }
  return changes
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

// Undo the latest run, even after a reload. Restore each note that still reads
// as the agent left it, and keep the others with their manual or remote edits.
export function undoRun(
  log: Entry[],
  notes: Map<string, Note>,
  places: Places = { find: () => undefined, nameOf: (path) => path },
) {
  const undone = new Map<string, Set<string>>()
  for (const e of log)
    if (e.kind === 'undo') undone.set(e.run, new Set([...(undone.get(e.run) ?? []), ...e.paths]))
  const runs = new Set(log.flatMap((e) => (e.kind === 'change' || e.kind === 'comment' ? e.run : [])))
  for (const run of [...runs].reverse()) {
    const paths: string[] = []
    const kept: string[] = []
    const changes: Note[] = []
    for (const [path, { first, after, mixed }] of runChanges(log, run)) {
      if (undone.get(run)?.has(path)) continue
      const { before } = first
      const current = visible(notes.get(path))
      if (current?.text !== before?.text) {
        if (!current || current.text !== after || current.conflict || mixed) {
          kept.push(path)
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

import type { RequestEntry } from './requests'
import type { Message, Usage } from '@earendil-works/pi-ai'
import { retired, visible, type Note } from '../notebook/notebook.ts'

export type Change = {
  kind: 'change'
  run: string
  path: string
  before?: Pick<Note, 'text' | 'example' | 'cursor'>
  after: string
}
/** `kept` names the notes of the run that changed since and stayed as they were. */
export type Undo = { kind: 'undo'; run: string; paths: string[]; kept?: string[] }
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
  | Undo
  | Summary
  | PhotoText
  | RequestEntry
  | { kind: 'failedSummary'; usage: Usage }

export const cleanPath = (path: string) => path.replace(/^(?:\.\/)+/, '')

export interface Notebook {
  notes: Map<string, Note>
  commit: (entry: Change | Undo, ...notes: Note[]) => Promise<void>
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

// Undo the latest run, even after a reload. Restore each note that still reads
// as the agent left it, and keep the others with their manual or remote edits.
export function undoRun(log: Entry[], notes: Map<string, Note>) {
  const undone = new Map<string, Set<string>>()
  for (const e of log)
    if (e.kind === 'undo') undone.set(e.run, new Set([...(undone.get(e.run) ?? []), ...e.paths]))
  const runs = new Set(log.flatMap((e) => (e.kind === 'change' ? e.run : [])))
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
    if (paths.length) {
      const entry: Undo = { kind: 'undo', run, paths }
      if (kept.length) entry.kept = kept
      return { entry, changes }
    }
    // Never reach past the latest run by surprise. Move on to an earlier one
    // only after this one was undone as far as possible.
    if (!undone.has(run))
      throw new Error(
        'Nothing was undone. ' +
          kept.join(', ') +
          ' changed since. Undo your own edits first, or use :recover for an earlier text.',
      )
  }
  throw new Error('No agent edits to undo.')
}

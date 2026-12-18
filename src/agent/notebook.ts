import type { RequestEntry } from './requests'
import type { Message, Usage } from '@earendil-works/pi-ai'
import type { Note } from '../notebook'

export type Change = {
  kind: 'change'
  run: string
  path: string
  before?: Pick<Note, 'text' | 'example' | 'cursor'>
  after: string
}
export type Undo = { kind: 'undo'; run: string; paths: string[] }
export type Summary = { kind: 'summary'; count: number; text: string; usage?: Usage; thinking?: string }
export type Entry =
  | { kind: 'message'; message: Message }
  | Change
  | Undo
  | Summary
  | RequestEntry
  | { kind: 'failedSummary'; usage: Usage }

export interface Notebook {
  notes: Map<string, Note>
  commit: (entry: Change | Undo, ...notes: Note[]) => Promise<void>
}

export function visible(note?: Note) {
  return note && !note.deleted ? note : undefined
}

// Undo the whole run, even after a reload. Never roll back intervening manual
// edits, a remote change or the repository's latest GitHub blob SHA.
export function undoRun(log: Entry[], notes: Map<string, Note>) {
  const undone = new Set(log.filter((e) => e.kind === 'undo').map((e) => e.run))
  const last = log.findLast((e) => e.kind === 'change' && !undone.has(e.run))
  if (!last || last.kind !== 'change') throw new Error('No agent edits to undo.')
  const originals = new Map<string, Change>()
  const latest = new Map<string, string>()
  const conflict = (path: string) => {
    throw new Error(path + ' changed outside this run. Undo stopped to keep those edits.')
  }
  for (const entry of log) {
    if (entry.kind !== 'change' || entry.run !== last.run) continue
    if (!originals.has(entry.path)) originals.set(entry.path, entry)
    else if (latest.get(entry.path) !== entry.before?.text) conflict(entry.path)
    latest.set(entry.path, entry.after)
  }
  const changes: Note[] = []
  for (const [path, first] of originals) {
    const current = visible(notes.get(path))
    if (!current || current.text !== latest.get(path) || current.conflict) return conflict(path)
    changes.push(
      first.before
        ? { ...current, ...first.before, dirty: !!current.base || !first.before.example }
        : { ...current, dirty: !!current.base, deleted: true },
    )
  }
  const entry: Undo = { kind: 'undo', run: last.run, paths: [...originals.keys()] }
  return { entry, changes }
}

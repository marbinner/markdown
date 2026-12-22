import type { Note } from '../notebook/notebook'
import { findFiles, grep, noteIndex } from './search'

export type Request = {
  paths: string[]
  changes: Note[]
  query: string
  content: boolean
  limit: number
}

const read = noteIndex()
let notes = new Map<string, Note>()
self.onmessage = ({ data }: MessageEvent<Request>) => {
  for (const note of data.changes) notes.set(note.path, note)
  const ordered = data.paths.map((path) => notes.get(path)!)
  notes = new Map(ordered.map((n) => [n.path, n]))
  const hits = data.content
    ? grep(ordered, data.query, data.limit, read)
    : findFiles(ordered, data.query, true, read)
  self.postMessage(hits.slice(0, data.limit))
}

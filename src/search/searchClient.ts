import { logProblem } from '../core/problems'
import type { Note } from '../notebook/notebook'
import type { Hit } from './search'
import type { Request } from './search.worker'

// At most one search is running and one is queued. Intermediate queries
// disappear as the user types. Replace only changed documents in the worker.
type Job = {
  notes: Note[]
  query: string
  content: boolean
  limit: number
  finish: (hits?: Hit[]) => void
}
let worker: Worker | undefined
let active: Job | undefined
let queued: Job | undefined
let sent = new Map<string, string>()
function next() {
  if (active || !queued) return
  active = queued
  queued = undefined
  const { notes, query, content, limit } = active
  try {
    if (!worker) {
      worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => complete(data)
      worker.onerror = (e) => {
        e.preventDefault()
        logProblem('The search worker failed', e)
        failed()
      }
      worker.onmessageerror = failed
    }
    const changes = notes.filter((n) => sent.get(n.path) !== n.text)
    sent = new Map(notes.map((n) => [n.path, n.text]))
    worker.postMessage({ paths: [...sent.keys()], changes, query, content, limit } satisfies Request)
  } catch {
    failed()
  }
}
function complete(hits?: Hit[]) {
  const job = active
  active = undefined
  job?.finish(hits)
  next()
}
function failed() {
  worker?.terminate()
  worker = undefined
  sent.clear()
  complete()
}
export function searchInBackground(job: Job) {
  queued = job
  next()
}

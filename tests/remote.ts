import { reconcile, upload, uploads } from '../src/sync/reconcile.ts'
import { GitHub } from '../src/sync/github.ts'
import type { Note } from '../src/notebook/notebook.ts'
import type { Answer, FakeGitHub } from './fakeGitHub.ts'

/** Let `fetch` reach the simulated GitHub until the returned function is called. */
export function connectTo(repo: FakeGitHub, meanwhile?: (answer: Answer) => unknown) {
  const real = globalThis.fetch
  globalThis.fetch = async (url, { method = 'GET', body, headers } = {}) => {
    const answer = repo.answer({
      method,
      url: String(url),
      body: body ? JSON.parse(String(body)) : undefined,
      headers: headers as Record<string, string>,
    })
    await meanwhile?.(answer)
    const { status, json, drop, headers: more } = answer
    if (drop) throw new TypeError('Failed to fetch')
    return new Response(status === 304 ? null : JSON.stringify(json ?? {}), { status, headers: more })
  }
  return () => {
    globalThis.fetch = real
  }
}

/** One device with its notes, which syncs without a browser. */
export function device(repo: FakeGitHub, texts: Record<string, string> = {}) {
  const notes = new Map<string, Note>()
  let memory = {}
  let api = new GitHub({ repo: repo.name, token: 'test', id: repo.id }, memory)
  const apply = async (...changes: Note[]) => {
    for (const note of changes) {
      if (note.deleted && !note.dirty) notes.delete(note.path)
      else notes.set(note.path, note)
    }
  }
  const self = {
    notes,
    get api() {
      return api
    },
    apply,
    /** What windows of one browser share. */
    get memory() {
      return memory
    },
    set memory(shared) {
      memory = shared
      self.reload()
    },
    /** The page starts again, and only what a browser stores is left. */
    reload() {
      api = new GitHub(api.session, memory)
    },
    text: (path: string) => notes.get(path)?.text,
    write(path: string, text: string) {
      notes.set(path, { cursor: 0, ...notes.get(path), path, text, dirty: true, deleted: false })
    },
    remove(path: string) {
      const note = notes.get(path)
      if (!note) return
      if (note.base || note.sent) notes.set(path, { ...note, deleted: true, dirty: true })
      else notes.delete(path)
    },
    rename(path: string, to: string) {
      const note = notes.get(path)!
      notes.set(to, {
        ...notes.get(to),
        path: to,
        text: note.text,
        cursor: 0,
        dirty: true,
        deleted: false,
        replaces: path,
      })
      self.remove(path)
    },
    reconcile: (copies = false) => reconcile(notes, api, apply, { copies }),
    /** Bring in what is new and send one step. */
    async round(skip?: Set<string>) {
      await self.reconcile()
      await upload(notes, api, apply, { skip })
    },
    /** Go on until nothing is left to send. Tells how many steps it took. */
    async sync(skip?: Set<string>) {
      let steps = 0
      do {
        await self.round(skip)
        steps++
      } while (uploads(notes, skip).length && steps < 50)
      return steps
    },
  }
  for (const [path, text] of Object.entries(texts)) self.write(path, text)
  return self
}

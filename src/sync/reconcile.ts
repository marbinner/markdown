import { merge } from '../notebook/merge.ts'
import { availableName, type Note } from '../notebook/notebook.ts'

// Bring the notebook and the repository together. Timing, retries and sign-in
// live in sync.ts, and requests in github.ts.

export function pending(notes: Map<string, Note>) {
  // Save destinations before processing the source deletion of a rename.
  return Array.from(notes.values())
    .filter((n) => n.dirty)
    .sort((a, b) => Number(!!a.deleted) - Number(!!b.deleted))
}

// What can go to GitHub now. After a rename, the old file stays there until the
// new one has arrived, even if GitHub refuses it.
export function uploads(notes: Map<string, Note>, skip: Pick<Set<string>, 'has'> = new Set()) {
  const queue = pending(notes)
  const needed = new Set(queue.map((n) => !n.deleted && n.replaces))
  return queue.filter((n) => !skip.has(n.path) && !(n.deleted && needed.has(n.path)))
}

// A problem with a single note. The rest of the notebook can still sync.
export class NoteError extends Error {}
export type Issues = Map<string, string>

export interface Remote {
  tree(): Promise<Map<string, string>>
  read(sha: string): Promise<string>
  write(note: Note): Promise<string | undefined>
}

// Git names each version after its content, so the editor can tell the name of
// an upload before sending it.
export async function blobId(text: string) {
  if (!crypto.subtle) return undefined
  const content = new TextEncoder().encode(text)
  const header = new TextEncoder().encode('blob ' + content.length + '\0')
  const blob = new Uint8Array(header.length + content.length)
  blob.set(header)
  blob.set(content, header.length)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', blob))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

type Apply = (...changes: Note[]) => Promise<void>
const arrived = { sent: undefined, replaces: undefined }
// A deleted note with no base and no dirty flag can be forgotten.
function removed(path: string): Note {
  return { path, text: '', cursor: 0, deleted: true }
}

// The text that both versions started from, if GitHub still has it.
async function ancestor(api: Remote, { base }: Note) {
  try {
    return base && (await api.read(base))
  } catch (error) {
    if (!(error instanceof NoteError)) throw error
    return undefined
  }
}

const edited = (note: Note) => note.dirty && !note.deleted

// Return the notes that could not be read, whose local versions stay untouched,
// and the notes that now hold the edits of two devices.
export async function reconcile(notes: Map<string, Note>, api: Remote, apply: Apply) {
  const issues: Issues = new Map()
  const merged: string[] = []
  const tree = await api.tree()
  const used = new Set([...notes.keys(), ...tree.keys()])
  for (const path of used) {
    const sha = tree.get(path)
    const before = notes.get(path)
    if (before?.base === sha) continue
    let text = ''
    try {
      if (sha) text = await api.read(sha)
    } catch (error) {
      if (!(error instanceof NoteError)) throw error
      issues.set(path, error.message)
      continue
    }
    let local = notes.get(path)
    const ours = !!sha && !!local?.sent?.includes(sha)
    const original = local && sha && !ours && edited(local) ? await ancestor(api, local) : undefined
    // Inspect the live entry again after every wait, since the user may be
    // typing. From here on, nothing may wait before it calls apply.
    local = notes.get(path)
    const remote: Note = sha ? { path, text, cursor: local?.cursor ?? 0, base: sha } : removed(path)
    if (local && ours) {
      // Our own upload arrived, but its reply did not. Later edits build on it.
      const dirty = !!local.deleted || local.text !== text
      await apply({ ...local, ...arrived, base: sha, dirty })
    } else if (local && edited(local) && (!sha || local.text !== text)) {
      const combined = original === undefined ? undefined : merge(original, local.text, text)
      if (combined !== undefined) {
        merged.push(path)
        const dirty = combined !== text
        await apply({ ...local, text: combined, base: sha, sent: undefined, dirty })
        continue
      }
      const copy = availableName(path, new Set([...used, ...notes.keys()]), 'local conflict')
      // Keep both versions even when the other device deleted the original.
      await apply({ ...local, path: copy, base: undefined, sent: undefined, conflict: true }, remote)
    } else if (local?.deleted && sha) {
      await apply({ ...remote, conflict: true })
    } else {
      await apply(remote)
    }
  }
  return { issues, merged }
}

// Write down which version is on its way. If the reply gets lost, the next sync
// recognizes it as ours. Keep a few, since a slow upload can arrive late.
async function remember(note: Note, notes: Map<string, Note>, apply: Apply) {
  const id = await blobId(note.text)
  const current = notes.get(note.path)
  if (!id || !current || current.sent?.includes(id)) return
  current.sent = [...(current.sent ?? []), id].slice(-5)
  // Full storage must not stop the upload that keeps the text safe.
  await apply(current).catch(() => {})
}

export async function uploadOne(
  notes: Map<string, Note>,
  api: Remote,
  apply: Apply,
  preferred?: string,
  skip?: Pick<Set<string>, 'has'>,
) {
  const queue = uploads(notes, skip)
  const next = queue.find((n) => n.path === preferred && !n.deleted) ?? queue[0]
  if (!next) return
  const sent = { ...next }
  if (sent.deleted && !sent.base) return apply(removed(sent.path))
  if (!sent.deleted) await remember(sent, notes, apply)
  if (!notes.has(sent.path)) return
  const sha = await api.write(sent)
  const current = notes.get(sent.path)
  if (!current || (current.deleted && sent.deleted)) return apply(removed(sent.path))
  const changed = sent.text !== current.text || !!sent.deleted !== !!current.deleted
  await apply({ ...current, ...arrived, base: sha, dirty: changed })
}

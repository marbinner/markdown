import { logProblem } from '../core/problems.ts'
import type { Recording } from '../notebook/recordings.ts'
import { NoteError } from './reconcile.ts'

// Voice messages go to GitHub one by one, after the notes. Such a file never
// changes, so there is nothing to combine: it is there, or somebody deleted it.

export interface Remote {
  /** What the last list of files had. */
  recordings: ReadonlyMap<string, string>
  putSound(path: string, sound: Uint8Array | undefined, base?: string): Promise<string | undefined>
}
export interface Local {
  ready(): Promise<void>
  list(): Recording[]
  get(path: string): Recording | undefined
  pending(): Recording[]
  update(path: string, news: Partial<Recording>): Promise<void>
  remove(path: string): Promise<void>
  sound(path: string): Promise<ArrayBuffer | undefined>
  meet(others: ReadonlyMap<string, string>): Promise<void>
  bury(path: string, sha?: string): Promise<void>
  tidy(): Promise<void>
  forget(): Promise<void>
}
/** How many go in one step, so that notes don't have to wait for all of them. */
const step = 5
const pause = 600000

export class Voices {
  private here: Local
  /** Those that GitHub refused, and until when to leave them alone. */
  private held = new Map<string, { reason: string; until: number }>()
  constructor(here: Local) {
    this.here = here
  }
  /** Those that GitHub does not know of yet. */
  get pending() {
    return this.here.pending()
  }
  /** Those of them that can go now. */
  get waiting() {
    return this.pending.filter(({ path }) => (this.held.get(path)?.until ?? 0) < Date.now())
  }
  /** Why some of them do not go. */
  get issues() {
    return new Map(
      this.pending.flatMap(({ path }): [string, string][] => {
        const reason = this.held.get(path)?.reason
        return reason ? [[path, reason]] : []
      }),
    )
  }
  /** Take over what other devices have saved or deleted. */
  async reconcile(api: Remote) {
    await this.here.ready()
    for (const { path, sha, listed, state } of this.here.list()) {
      const there = api.recordings.get(path)
      // An upload without an answer may have arrived.
      if (there && (there !== sha || !listed)) await this.here.update(path, { sha: there, listed: true })
      else if (there || !listed) continue
      // Nobody has written down its words yet, so this device keeps it.
      else if (state === 'waiting') await this.here.update(path, { sha: undefined, listed: undefined })
      else await this.here.remove(path)
    }
    await this.here.meet(api.recordings)
  }
  async send(api: Remote) {
    for (const { path } of this.waiting.slice(0, step)) {
      // All of this takes a while, and someone can delete one or take that back.
      const now = () => this.here.get(path)?.state
      const there = api.recordings.get(path)
      try {
        if (!now()) continue
        if (now() === 'deleted') {
          if (there) await api.putSound(path, undefined, there)
          if (now() === 'deleted') await this.here.remove(path)
          continue
        }
        const sound = await this.here.sound(path)
        if (!sound) {
          if (now() !== 'deleted') await this.here.remove(path)
          continue
        }
        // Its name is its own, so what is there is the same.
        const sha = there ?? (await api.putSound(path, new Uint8Array(sound)))
        if (now()) await this.here.update(path, { sha })
        else await this.here.bury(path, sha)
        this.held.delete(path)
      } catch (error) {
        // GitHub does not want this one. The others can still go.
        if (!(error instanceof NoteError)) throw error
        logProblem('A voice message could not be backed up', error)
        this.held.set(path, { reason: error.message, until: Date.now() + pause })
      }
    }
    await this.here.tidy()
  }
  release() {
    this.held.clear()
  }
  /** Another repository has none of them. */
  async forget() {
    this.held.clear()
    await this.here.forget()
  }
}

import { logProblem } from '../core/problems.ts'
import type { Note } from '../notebook/notebook.ts'
import { NoteError } from './reconcile.ts'

// Settings and comments go to GitHub as files of the editor itself, next to the
// notes. Each is a list of values with names, so that two devices can change
// different ones.

export type Values = Record<string, unknown>
export type Extra = {
  /** The file in the repository. */
  path: string
  /** What this device has now. */
  read(): Values
  /** What a device has before anyone changes something. */
  initial: Values
  /** A change that is worth sending only together with notes. */
  minor?(before: unknown, now: unknown): boolean
  /** Take over what is on GitHub. `first` is true on a device that is new to it. */
  use(values: Values, first: boolean): unknown
}
/** What GitHub has, and what this device had at the time. */
export type Known = {
  sha?: string
  file: Values
  here: Values
  /** This device has never had anything from there. */
  fresh?: boolean
}
export type Memory = {
  get(path: string): Promise<Known | undefined>
  set(path: string, known: Known): Promise<unknown>
}
interface Remote {
  own: ReadonlyMap<string, string>
  read(sha: string): Promise<string>
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const names = (a: Values, b: Values) => new Set([...Object.keys(a), ...Object.keys(b)])
/** Put what has changed here on top of the file. Names it does not know stay. */
export function combine(file: Values, before: Values, now: Values) {
  const result = { ...file }
  for (const name of names(before, now)) {
    if (same(before[name], now[name])) continue
    if (name in now) result[name] = now[name]
    else delete result[name]
  }
  return result
}
/** One line for each value, so that the history on GitHub shows what changed. */
export function write(values: Values) {
  const lines = Object.keys(values)
    .sort()
    .map((name) => '  ' + JSON.stringify(name) + ': ' + JSON.stringify(values[name]))
  return lines.length ? '{\n' + lines.join(',\n') + '\n}\n' : '{}\n'
}
function parse(text: string): Values {
  const values = JSON.parse(text)
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Not a list')
  return values
}

const pause = 600000

export class Extras {
  private known = new Map<string, Known>()
  // Files that somebody has broken, or that GitHub refused.
  private held = new Map<string, number>()
  /** What this device had when the version on its way was made. */
  private sending = new Map<string, Values>()
  /** Files that this visit has read. */
  private read = new Set<string>()
  private list: Extra[]
  private memory: Memory
  constructor(list: Extra[], memory: Memory) {
    this.list = list
    this.memory = memory
  }
  async load() {
    for (const { path } of this.list) {
      const known = await this.memory.get(path)
      if (known) this.known.set(path, known)
    }
  }
  /** Start over with another repository. */
  async forget(fresh: boolean) {
    for (const { path, initial } of this.list) await this.keep(path, { file: {}, here: initial, fresh })
    this.held.clear()
  }
  private async keep(path: string, known: Known) {
    this.known.set(path, known)
    // A full device must not keep notes from GitHub.
    await this.memory.set(path, known).catch((error) => logProblem('Saving failed', error))
  }
  private hold(path: string, error: unknown) {
    logProblem('Settings or comments could not sync', error)
    this.held.set(path, Date.now() + pause)
  }
  private waits = ({ path }: Extra) => (this.held.get(path) ?? 0) > Date.now()

  /** Take over what other devices have saved. */
  async reconcile(api: Remote) {
    // Another window may have been here in the meantime.
    await this.load()
    for (const extra of this.list) {
      const { path, initial } = extra
      const sha = api.own.get(path)
      const known = this.known.get(path)
      // After an update, the file can have something that the last version did not know.
      const complete =
        !!known &&
        Object.keys(initial).every((name) => name in known.here) &&
        (this.read.has(path) || Object.keys(known.file).every((name) => name in known.here))
      if (known && known.sha === sha && (complete || !sha)) continue
      if (!sha) {
        // Someone deleted the file. This device saves it again.
        await this.keep(path, { file: {}, here: initial })
        continue
      }
      if (this.waits(extra)) continue
      try {
        const file = parse(await api.read(sha))
        this.read.add(path)
        const before = { ...initial, ...known?.here }
        const mine = { ...extra.read() }
        // What another device has removed is gone here, too.
        for (const name of Object.keys(known?.file ?? {})) if (!(name in file)) delete mine[name]
        // What has changed there counts more than a small change here.
        for (const [name, value] of Object.entries(file)) {
          if (!(name in mine) || !(name in before) || same(value, known?.file[name])) continue
          if (extra.minor?.(before[name], mine[name])) mine[name] = before[name]
        }
        await extra.use(combine(file, before, mine), !!known?.fresh)
        const here = { ...extra.read() }
        // What changed on this device is not on GitHub yet, so it still counts as a change.
        for (const name of names(before, mine)) {
          if (same(before[name], mine[name]) || same(file[name], mine[name])) continue
          if (name in before) here[name] = before[name]
          else delete here[name]
        }
        await this.keep(path, { sha, file, here })
      } catch (error) {
        // Leave a file alone that a person or a newer version has written.
        if (!(error instanceof SyntaxError) && !(error instanceof NoteError)) throw error
        this.hold(path, error)
      }
    }
  }
  /** Try refused files again. */
  release() {
    this.held.clear()
  }
  /** Files that GitHub does not have like this yet. Small changes wait for notes. */
  pending(withNotes = false): Note[] {
    return this.list.flatMap((extra) => {
      const { path, initial } = extra
      if (this.waits(extra)) return []
      const known = this.known.get(path) ?? { file: {}, here: initial }
      const { sha, file } = known
      const before = { ...initial, ...known.here }
      const now = { ...extra.read() }
      if (!withNotes)
        for (const [name, value] of Object.entries(now))
          if (name in before && extra.minor?.(before[name], value)) now[name] = before[name]
      const text = write(combine(file, before, now))
      if (text === write(file)) {
        // Something that GitHub has already got here in another way, so removing it is a change.
        if (!same(before, now)) void this.keep(path, { ...known, here: now })
        return []
      }
      this.sending.set(path, now)
      return { path, text, base: sha, cursor: 0, dirty: true }
    })
  }
  /** GitHub has this version now. What someone has changed since then goes next. */
  async landed({ path, text }: Note, sha?: string) {
    await this.keep(path, { sha, file: parse(text), here: this.sending.get(path)! })
  }
  refused(path: string, error: unknown) {
    this.hold(path, error)
  }
}

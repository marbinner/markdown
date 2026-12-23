import { movedTo, type GitHub, type Version } from './github.ts'

/** Under which name a version is in the repository. */
export type Entry = Version & { path: string }
type Source = { use<T>(ask: (api: GitHub) => Promise<T>): Promise<T> }

const perPage = 50
const removal = /^(Delete|Remove) /
/**
 * Versions of a note on GitHub, also from before it got its present name. Each
 * call returns the next ones. After an error, the next call tries the same again.
 */
export function pagesOf(sync: Source, path: string) {
  const seen = new Set<string>()
  const names = new Map<string, string | undefined>()
  const followed = new Set<string>()
  let from: string | undefined
  let oldest: string | undefined
  let page = 1
  async function formerName(sha: string) {
    // Two notes can swap their names in one step, so follow each step once.
    if (followed.has(sha)) return undefined
    const [name, key] = [path, sha + path]
    if (!names.has(key)) names.set(key, await sync.use((api) => api.formerPath(name, sha)))
    return names.get(key)
  }
  /** The entry with which the note got its name, and the name before. */
  async function renamed(entries: Version[], isLast: boolean) {
    for (const [i, { sha, message }] of entries.entries()) {
      // The name can have belonged to another note before.
      if (!movedTo(path, message) && !removal.test(entries[i + 1]?.message ?? '')) continue
      const former = await formerName(sha)
      if (former) return { former, sha, end: i + 1 }
    }
    const last = entries.at(-1)?.sha ?? oldest
    const former = isLast && last && (await formerName(last))
    return former ? { former, sha: last, end: entries.length } : undefined
  }
  return async (): Promise<{ entries: Entry[]; more: boolean }> => {
    for (;;) {
      const request = { path, from, page, count: perPage }
      const entries = await sync.use((api) => api.history(request))
      const isLast = entries.length < perPage
      let failed = false
      const move = await renamed(entries, isLast).catch((error) => {
        // The versions so far are worth more than the ones under an earlier name.
        if (!entries.length) throw error
        failed = true
        return undefined
      })
      const found = entries
        .slice(0, move?.end)
        .filter(({ sha }) => !seen.has(sha))
        .map((entry) => ({ ...entry, path }))
      for (const { sha } of found) seen.add(sha)
      if (move) {
        path = move.former
        from = move.sha
        followed.add(from)
        oldest = undefined
        page = 1
      } else {
        // New versions must not move the pages.
        from ??= entries[0]?.sha
        oldest = entries.at(-1)?.sha ?? oldest
        page++
      }
      const more = !!move || !isLast || failed
      if (found.length || !more) return { entries: found, more }
    }
  }
}

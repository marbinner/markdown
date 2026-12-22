import type { Store } from '../notebook/store'
import { encrypt, decrypt } from '../sync/session'

const context = 'openrouter:' + import.meta.env.BASE_URL
export type RepoKey = () => Promise<string | undefined>

// A local override wins. The repository fallback is tied to one checked blob,
// and is never copied into persistent browser storage.
export async function credentials(store: Store, repo: () => RepoKey | undefined) {
  const db = store.db
  const saved = await db.get('meta', 'openrouter')
  let local = ''
  let error = ''
  if (saved && 'ciphertext' in saved) {
    try {
      local = await decrypt(context, saved)
    } catch {
      error = 'Could not unlock the saved key. Use /key to replace it.'
    }
  }
  let source: RepoKey | undefined,
    fromRepo = ''
  let version = 0
  function current() {
    return local || (source === repo() ? fromRepo : '')
  }
  async function refresh(changed: () => void) {
    const next = repo()
    if (local || source === next) return
    const attempt = ++version
    source = next
    fromRepo = ''
    if (next) {
      try {
        const value = await next()
        if (version !== attempt || repo() !== next) return
        fromRepo = value ?? ''
        error = ''
      } catch {
        if (version !== attempt) return
        error = 'Could not read the repository key. Retry with /key.'
        source = undefined
      }
    }
    if (version === attempt) changed()
  }
  async function set(value: string, remember: boolean) {
    if (remember) await db.put('meta', await encrypt(context, value), 'openrouter')
    else await db.delete('meta', 'openrouter')
    version++
    local = value
    error = ''
    source = undefined
    fromRepo = ''
  }
  return {
    current,
    refresh,
    set,
    get error() {
      return error
    },
  }
}

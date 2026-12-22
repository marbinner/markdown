/**
 * Remembers results from one render to the next. A long note can use more
 * entries than `limit`, so `settle` only forgets what the latest render left
 * out. Call it after each render.
 */
export function renderCache<T>(limit: number) {
  let recent = new Map<string, T>()
  let older = new Map<string, T>()
  return {
    get(key: string, create: () => T) {
      const value = recent.get(key) ?? older.get(key) ?? create()
      recent.set(key, value)
      return value
    },
    delete(key: string) {
      recent.delete(key)
      older.delete(key)
    },
    settle() {
      if (recent.size <= limit) return
      older = recent
      recent = new Map()
    },
  }
}

import type { DBSchema, IDBPDatabase } from 'idb'
import { isCutOff } from '../core/problems.ts'

const single = new Set<PropertyKey>(['add', 'get', 'getAll', 'getAllKeys', 'put', 'delete', 'clear'])

/**
 * A database of this page. A phone can cut a page in the background off from
 * it. A new connection works at once, so nobody has to reload.
 */
export async function steady<Schema extends DBSchema>(connect: () => Promise<IDBPDatabase<Schema>>) {
  type Connection = IDBPDatabase<Schema>
  let now = await connect()
  let opening: Promise<boolean> | undefined
  async function replace() {
    try {
      const next = await connect()
      now.close()
      now = next
      return true
    } catch {
      return false
    }
  }
  /** Run a transaction, and once more with a new connection if the page was cut off. */
  async function sure<T>(run: () => Promise<T>) {
    try {
      return await run()
    } catch (error) {
      if (!isCutOff(error)) throw error
      opening ??= replace().finally(() => (opening = undefined))
      if (!(await opening)) throw error
      return run()
    }
  }
  return new Proxy({ sure } as unknown as Connection & { sure: typeof sure }, {
    get(own, key) {
      if (key in own) return Reflect.get(own, key)
      const value = Reflect.get(now, key)
      if (typeof value !== 'function') return value
      const call = (...args: unknown[]) => Reflect.get(now, key).apply(now, args)
      if (!single.has(key)) return call
      return (...args: unknown[]) => sure(async () => call(...args))
    },
  })
}

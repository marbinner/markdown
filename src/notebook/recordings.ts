import { openDB, type DBSchema } from 'idb'
import { steady } from './connection'
import { protectStorage } from './unload'
import { recordingNames, recordingPath, saidAt, type Voice } from './voice'

// Recordings have a database of their own. They are large, nobody needs them to
// open the notebook, and an older version of the editor still opens its notes.

export type Recording = Voice & {
  /** When someone said it. */
  time: number
  size: number
  /**
   * `running`: someone is talking. `waiting`: nobody has written it down yet.
   * `done`: its words are in the notes. `deleted`: GitHub should delete it, too.
   * `elsewhere`: it came to GitHub from another device, which may be at work on it.
   */
  state: 'running' | 'waiting' | 'done' | 'deleted' | 'elsewhere'
  /** How loud it is over time, from 0 to 1, to draw it. */
  levels?: number[]
  /** Why nobody could write it down. */
  problem?: string
  /** Another try would end the same way, so nobody makes one by itself. */
  final?: boolean
  /** The words, until they are in the stream of thought. */
  text?: string
  /** Its version on GitHub. */
  sha?: string
  /** A list of files from GitHub has had it, so if it is gone there, somebody deleted it. */
  listed?: boolean
}

interface Schema extends DBSchema {
  /** What is known about each of them, by path. */
  list: { key: string; value: Recording }
  sounds: { key: string; value: ArrayBuffer }
  /** What a running one has so far, one piece after the other. */
  pieces: { key: [path: string, n: number]; value: ArrayBuffer }
}
const stores = ['list', 'sounds', 'pieces'] as const
/** Sounds that GitHub has can go from this device when there are more than this. */
const room = 80e6

const all = (path: string) => IDBKeyRange.bound([path, 0], [path, Infinity])

export function recordings(name: string) {
  const lock = (path: string) => `${name}:${path}`
  const connect = () =>
    openDB<Schema>(name, 1, {
      upgrade(db) {
        for (const store of stores) db.createObjectStore(store)
      },
    })
  let opening: ReturnType<typeof steady<Schema>> | undefined
  function open() {
    opening ??= steady(connect)
    // The next one can try again.
    opening.catch(() => (opening = undefined))
    return opening
  }
  /** What is here, so that everyone can ask at any time. */
  const known = new Map<string, Recording>()
  const listeners = new Set<() => void>()
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : undefined
  const tell = () => listeners.forEach((listener) => listener())
  function changed() {
    channel?.postMessage('')
    tell()
  }
  async function load() {
    const db = await open()
    let list: Recording[]
    let before: number
    // What this window writes at the same moment must not be forgotten.
    do {
      before = writes
      list = await db.getAll('list')
    } while (writing || writes !== before)
    known.clear()
    for (const one of list) known.set(one.path, one)
  }
  let [writing, writes] = [0, 0]
  async function write(work: (db: Awaited<ReturnType<typeof open>>) => Promise<unknown>) {
    writing++
    try {
      await work(await open())
    } finally {
      writing--
      writes++
    }
    changed()
  }
  if (channel) channel.onmessage = () => void load().then(tell, () => {})
  let loading: Promise<void> | undefined
  /** Know what is here. */
  const ready = () =>
    (loading ??= load().catch((error) => {
      loading = undefined
      throw error
    }))

  async function put(one: Recording) {
    known.set(one.path, one)
    await write((db) => db.put('list', one, one.path))
  }
  /** Change what is known about one, unless it is gone. */
  async function update(path: string, news: Partial<Recording>) {
    const one = known.get(path)
    if (one) await put({ ...one, ...news })
  }
  async function save(one: Recording, sound: ArrayBuffer) {
    protectStorage()
    await write(async (db) => {
      await db.sure(async () => {
        const tx = db.transaction(stores, 'readwrite')
        await Promise.all([
          tx.objectStore('list').put(one, one.path),
          tx.objectStore('sounds').put(sound, one.path),
          tx.objectStore('pieces').delete(all(one.path)),
          tx.done,
        ])
      })
      known.set(one.path, one)
    })
  }
  async function remove(path: string) {
    known.delete(path)
    await write((db) =>
      db.sure(async () => {
        const tx = db.transaction(stores, 'readwrite')
        await Promise.all([
          tx.objectStore('list').delete(path),
          tx.objectStore('sounds').delete(path),
          tx.objectStore('pieces').delete(all(path)),
          tx.done,
        ])
      }),
    )
  }
  /** Put the pieces of one together that nobody could finish. */
  async function finish(path: string, news: Partial<Recording>) {
    const db = await open()
    const pieces = await db.getAll('pieces', all(path))
    if (!pieces.length) return remove(path)
    const time = saidAt(path)?.getTime() ?? Date.now()
    const one = known.get(path) ?? { path, time, seconds: 0 }
    const sound = await new Blob(pieces).arrayBuffer()
    await save({ ...one, state: 'waiting', size: sound.byteLength, ...news }, sound)
  }

  return {
    ready,
    /** Look again, since another window may have changed something a moment ago. */
    refresh: load,
    /** All that people can hear, the latest first. */
    list: () =>
      [...known.values()]
        .filter(({ state }) => state !== 'running' && state !== 'deleted')
        .sort((a, b) => b.time - a.time),
    get: (path: string) => known.get(path),
    /** Those that GitHub has to hear of. */
    pending: () =>
      [...known.values()].filter(({ state, sha }) =>
        state === 'deleted' ? true : state !== 'running' && !sha,
      ),
    watch(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    update,
    save,
    async sound(path: string) {
      return (await open()).get('sounds', path)
    },
    /** All that are on this device, by path. */
    async sounds() {
      await ready()
      const found = new Map<string, ArrayBuffer>()
      const db = await open()
      for (const { path, state } of known.values()) {
        const sound = state === 'running' ? undefined : await db.get('sounds', path)
        if (sound) found.set(path, sound)
      }
      return found
    },
    /** Keep one that came from GitHub, so that people can hear it again without a connection. */
    async keep(path: string, sound: ArrayBuffer, sha: string) {
      await ready()
      const time = saidAt(path)?.getTime() ?? Date.now()
      const one = known.get(path) ?? { path, time, seconds: 0, state: 'done' as const }
      if (one.state === 'running' || one.state === 'deleted') return
      await save({ ...one, size: sound.byteLength, sha, listed: true }, sound)
    },
    /** Save those from an archive that are not here yet. Those that no note mentions wait for their words. */
    async take(sounds: ReadonlyMap<string, ArrayBuffer>, notes: Iterable<{ text: string }>) {
      if (!sounds.size) return
      await ready()
      const names = recordingNames(notes)
      for (const [path, sound] of sounds) {
        if (known.has(path)) continue
        const time = saidAt(path)?.getTime() ?? Date.now()
        const state = names.has(path.split('/').at(-1)!) ? 'done' : 'waiting'
        await save({ path, time, seconds: 0, size: sound.byteLength, state }, sound)
      }
    },
    /** Know of those that GitHub has from other devices, by path and version. */
    async meet(others: ReadonlyMap<string, string>) {
      const news = [...others].filter(([path]) => !known.has(path))
      if (!news.length) return
      await write(async (db) => {
        const tx = db.transaction('list', 'readwrite')
        for (const [path, sha] of news) {
          const time = saidAt(path)?.getTime() ?? Date.now()
          const one: Recording = {
            path,
            time,
            seconds: 0,
            size: 0,
            state: 'elsewhere',
            sha,
            listed: true,
          }
          known.set(path, one)
          void tx.store.put(one, path)
        }
        await tx.done
      })
    },
    /**
     * Begin with one. Its pieces are safe as soon as they arrive, so nothing
     * is lost if the page goes away. `end` lets other windows take care of it.
     */
    async begin(time: Date, type: string) {
      await ready().catch(() => {})
      const path = recordingPath(time, type, known)
      const one: Recording = { path, time: time.getTime(), seconds: 0, size: 0, state: 'running' }
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      await new Promise<void>((resolve) => {
        if (!navigator.locks) return resolve()
        void navigator.locks.request(lock(path), () => {
          resolve()
          return held
        })
      })
      let n = 0
      const left: { key: [string, number]; piece: Blob; news: Partial<Recording> }[] = []
      let last: Promise<unknown> = put(one)
      last.catch(() => {})
      return {
        path,
        /** Keep the next piece, and those before it that could not be saved. */
        add(piece: Blob, news: Partial<Recording>) {
          left.push({ key: [path, n++], piece, news })
          const next = last
            .catch(() => {})
            .then(async () => {
              while (left.length) {
                const [{ key, piece, news }] = left
                const [db, data] = [await open(), await piece.arrayBuffer()]
                await db.put('pieces', data, key)
                Object.assign(known.get(path) ?? {}, news)
                await db.put('list', { ...one, ...news }, path)
                left.shift()
              }
            })
          last = next
          return next
        },
        end: () => release(),
      }
    },
    finish,
    /** Those from a page that went away in the middle. */
    async rescue() {
      await ready()
      const running = [...known.values()].filter(({ state }) => state === 'running')
      if (!running.length) return []
      const held = new Set((await navigator.locks?.query())?.held?.map(({ name }) => name))
      const left = running.filter(({ path }) => !held.has(lock(path)))
      for (const { path } of left) await finish(path, {})
      return left.flatMap(({ path }) => known.get(path) ?? [])
    },
    /** Delete one here, and on GitHub with the next backup. */
    async drop(path: string) {
      const one = known.get(path)
      if (!one?.sha) return remove(path)
      await put({ ...one, state: 'deleted' })
      await (await open()).delete('sounds', path)
    },
    remove,
    /** GitHub has got one that someone has deleted here in the meantime. */
    bury: (path: string, sha?: string) =>
      put({ path, time: Date.now(), seconds: 0, size: 0, state: 'deleted', sha }),
    /** Make some room. GitHub has the oldest ones and gives them back when someone wants to hear them. */
    async tidy() {
      let size = 0
      const db = await open()
      const here = new Set(await db.getAllKeys('sounds'))
      for (const { path, state, sha, listed, size: own } of [...known.values()].sort(
        (a, b) => b.time - a.time,
      )) {
        if (!here.has(path)) continue
        size += own
        if (size > room && state !== 'waiting' && sha && listed) await db.delete('sounds', path)
      }
    },
    /** Another repository has none of them. */
    async forget() {
      for (const { path, state } of [...known.values()])
        if (state === 'deleted') await remove(path)
        else await update(path, { sha: undefined, listed: undefined })
    },
    async clear() {
      known.clear()
      const db = await open()
      await Promise.all(stores.map((store) => db.clear(store)))
      changed()
    },
  }
}
export type Recordings = ReturnType<typeof recordings>

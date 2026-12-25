import { openDB, type DBSchema } from 'idb'
import { logProblem } from '../core/problems.ts'
import { typeOf } from '../notebook/voice.ts'

// Other apps on a phone share text, links and sounds with the editor. The
// service worker keeps them in this database until the page takes them. An older
// worker may still be the one that does, so its name and form have to stay. See
// scripts/sw.js.

type Share = { id: string; title: string; text: string; url: string; files: File[] }
interface Schema extends DBSchema {
  shares: { key: number; value: Share }
}
const connect = () =>
  openDB<Schema>('folio-shared:' + import.meta.env.BASE_URL, 1, {
    upgrade: (db) => void db.createObjectStore('shares', { autoIncrement: true }),
  })

/** Apps repeat themselves. Many also put the address into the text. */
export function sharedText({ title, text, url }: Omit<Share, 'id' | 'files'>) {
  const parts = [title, text, url].map((part) => part.replace(/\r\n?/g, '\n').trim())
  const bare = (part: string) => part.replace(/\/$/, '')
  return parts
    .filter(
      (part, i) =>
        part &&
        !parts.some(
          (other, j) => i !== j && other.includes(bare(part)) && (bare(other) !== bare(part) || j < i),
        ),
    )
    .join('\n')
}
/** Some apps do not say that a file is a sound, but its name does. */
export const soundType = ({ type, name }: Pick<File, 'type' | 'name'>) =>
  /^(audio|video)\//i.test(type) ? type : typeOf(name)

export type Shared = {
  /** The page opens with this in its address. */
  id: string
  text: string
  sounds: { type: string; sound: ArrayBuffer }[]
}

async function read({ id, files, ...words }: Share): Promise<Shared> {
  const sounds: Shared['sounds'] = []
  for (const file of files) {
    try {
      sounds.push({ type: soundType(file), sound: await file.arrayBuffer() })
    } catch (error) {
      logProblem('A shared sound could not be read', error)
    }
  }
  return { id, text: sharedText(words), sounds }
}

/** What other apps have shared since the last time. Gives each of them once. */
export async function takeShared(): Promise<Shared[]> {
  const db = await connect()
  try {
    const found: Shared[] = []
    for (const key of await db.getAllKeys('shares')) {
      const share = await db.get('shares', key)
      if (!share) continue
      // Read it before it goes away, in case the page does, too.
      const shared = await read(share)
      const tx = db.transaction('shares', 'readwrite')
      // Another window may have been faster.
      const ours = await tx.store.count(key)
      await tx.store.delete(key)
      await tx.done
      if (ours && (shared.text || shared.sounds.length)) found.push(shared)
    }
    return found
  } finally {
    db.close()
  }
}

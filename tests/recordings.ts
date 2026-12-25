import type { Page } from '@playwright/test'
import type { Recording } from '../src/notebook/recordings'

// Short sounds for the browser tests of voice messages.

export const folder = 'Stream of thought/Recordings/'

/** A quiet tone as a WAV file, which every browser can play. */
export function tone(seconds: number, rate = 8000) {
  const samples = Math.round(seconds * rate)
  const file = Buffer.alloc(44 + 2 * samples)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + 2 * samples, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20) // Plain numbers
  file.writeUInt16LE(1, 22) // One channel
  file.writeUInt32LE(rate, 24)
  file.writeUInt32LE(2 * rate, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(2 * samples, 40)
  for (let i = 0; i < samples; i++)
    file.writeInt16LE(Math.round(900 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + 2 * i)
  return file
}

/** Something like a person who talks, with a pause now and then. */
export const speech = (length: number) =>
  Array.from({ length }, (_, i) => {
    const word = Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.37))
    return Math.sin(i / 9) < -0.85 ? 0.02 : 0.08 + 0.3 * word
  })

type Kept = Pick<Recording, 'path'> & Partial<Recording> & { sound?: Buffer }
/** Save recordings on this device, as the recorder of another window would. */
export async function keep(page: Page, ...list: Kept[]) {
  await page.evaluate(
    async (list) => {
      const name = `folio:${location.pathname}:recordings`
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name, 1)
        request.onupgradeneeded = () => {
          for (const store of ['list', 'sounds', 'pieces']) request.result.createObjectStore(store)
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const tx = db.transaction(['list', 'sounds'], 'readwrite')
      for (const { data, ...one } of list) {
        tx.objectStore('list').put(one, one.path)
        const sound =
          data === undefined ? undefined : Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        if (sound) tx.objectStore('sounds').put(sound.buffer, one.path)
      }
      await new Promise((resolve) => (tx.oncomplete = resolve))
      db.close()
      const channel = new BroadcastChannel(name)
      channel.postMessage('')
      channel.close()
    },
    list.map(({ sound, ...one }) => ({
      seconds: 0,
      state: 'done',
      time: Date.parse('2026-12-23T09:05:07'),
      size: sound?.length ?? 0,
      ...one,
      data: sound?.toString('base64'),
    })),
  )
}

/** Put notes into the notebook and open the page anew. */
export async function withNotes(page: Page, notes: Record<string, string>) {
  await page.evaluate(async (notes) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:' + location.pathname)
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction('notes', 'readwrite')
    for (const [path, text] of Object.entries(notes))
      tx.objectStore('notes').put({ path, text, cursor: 0, dirty: false })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  }, notes)
  await page.reload()
}

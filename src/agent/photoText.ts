import type { Message } from '@earendil-works/pi-ai'
import { lineFeeds, visible } from '../notebook/notebook'
import { find, insertAt, type Place } from '../notebook/places'
import type { Store } from '../notebook/store'
import { message } from '../ui/ui'
import { plain } from './context'
import { explain } from './errors'
import type { Limits } from './models'
import type { Change, Entry, Notebook, PhotoText } from './notebook'
import { picture } from './pictures'
import type { RequestEntry } from './requests'
import type { Transcription } from './transcribe'

/** Photos that should become the text of a note. */
export type PhotoJob = {
  photos: File[]
  place: Place
  /** Markdown to add below the text. */
  below: string
  stop: AbortController
  /** The text so far. */
  progress: (text: string) => void
  /** What the photos say. Another try only has to put it into the note. */
  result?: Transcription
}

type Chat = {
  capture: (payload: unknown, purpose: RequestEntry['purpose'], key: string) => Promise<void>
  record: (entry: Entry) => Promise<void>
  thinking: (text: string) => void
  update: (message: Message) => void
}

async function prepare(photos: File[]) {
  try {
    return await Promise.all(photos.map(picture))
  } catch {
    throw new Error('This browser cannot read the file. Try a JPEG or PNG.')
  }
}

/** Ask the model what the photos say. The chat keeps the answer and what it cost. */
export async function readPhotos(
  { photos, place, stop: { signal }, progress }: PhotoJob,
  limits: Limits,
  apiKey: string,
  { capture, record, thinking, update }: Chat,
) {
  const [{ transcribe }, pictures] = await Promise.all([import('./transcribe'), prepare(photos)])
  signal.throwIfAborted()
  const images = pictures.map(({ thumb }) => thumb)
  const entry: PhotoText = { kind: 'photo', path: place.path, images, text: '', usage: [] }
  try {
    const result = await transcribe({
      pictures,
      limits,
      apiKey,
      signal,
      capture,
      spent: (usage) => entry.usage.push(usage),
      thinking,
      progress(answer) {
        update(answer)
        progress(plain(answer))
      },
    })
    entry.text = result.text
    return result
  } catch (error) {
    entry.error = signal.aborted
      ? 'Stopped.'
      : message(error).replaceAll(apiKey, '[redacted]').slice(0, 1200)
    throw new Error(explain(entry.error))
  } finally {
    if (entry.usage.length) await record(entry)
  }
}

/** One edit that /undo takes back, like those of the agent. Tells where to find it. */
export async function writeText(
  { text, broken, cut }: Transcription,
  { place, below }: PhotoJob,
  { notes, commit }: Notebook,
  store: Store,
) {
  const note = visible(notes.get(place.path))
  if (!note) throw new Error(place.path + ' is gone. The text is in chat.')
  const { path, example, cursor } = note
  const now = lineFeeds(note.text)
  const markdown = [text, below].filter(Boolean).join('\n\n')
  const { text: after, from } = insertAt(now, find(place, now), markdown)
  const change: Change = {
    kind: 'change',
    run: crypto.randomUUID(),
    path,
    before: { text: note.text, example, cursor },
    after,
  }
  try {
    await commit(change, { ...note, text: after, dirty: true, example: false })
  } catch (error) {
    // The note has the text by now. The editor itself says that saving failed.
    if (store.failedEdit !== change) throw error
  }
  const line = after.slice(0, from).split('\n').length
  return { path, line, broken, cut, unread: text.split('[?]').length - 1 }
}

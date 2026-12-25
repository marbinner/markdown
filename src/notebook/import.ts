import { availableName, isFree, lineFeeds, visible, type Note } from './notebook.ts'
import { isRecording } from './voice.ts'

// Turn files, folders and ZIP archives into notes, and compare them with the
// notes that are here. Nothing is saved yet. See ui/importNotes.ts for that.

export type NoteText = Pick<Note, 'path' | 'text'>
/** A file that was picked or dropped. The path starts with its folder, if it came in one. */
export type Chosen = { path: string; file: File }
export type Found = {
  notes: NoteText[]
  /** Voice messages from an archive that the editor has made. */
  sounds: Map<string, ArrayBuffer>
  /** What was left out, by reason. Each one fits after "this file is". */
  left: Map<string, string[]>
  /** Folders that were imported as a whole, which may just be wrapping. */
  packed: Set<string>
}

// Enough for notes with embedded images. A ZIP can claim to hold far more.
const maxNote = 20e6
const maxTotal = 200e6
// Sounds have a room of their own, so that they never leave a note without one.
const maxSound = 200e6
const maxSounds = 1e9

const system = /(?:^|\/)(?:\.|__MACOSX\/|(?:Thumbs\.db|desktop\.ini)$)/i
const isZip = (path: string) => /^[^/]+\.zip$/i.test(path)
/** Files picked one by one, rather than a folder or an archive. */
export const isLoose = ({ path }: Chosen) => !path.includes('/') && !isZip(path)

// Macs may split an accented letter in two, unlike links typed on a keyboard.
const clean = (path: string) =>
  path
    .normalize('NFC')
    .replaceAll('\\', '/')
    .replace(/^(?:\.?\/)+/, '')
/** The place of a voice message, which can be in a folder around the whole notebook. */
const soundPath = (path: string) => [path, path.replace(/^[^/]+\//, '')].find(isRecording)
const asNote = (path: string) => path.replace(/\.(?:markdown|txt)$/i, '.md')

// Macs write names in UTF-8 without saying so. Windows still uses the letters of DOS.
const dos = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑ'
export function archiveName(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return Array.from(bytes, (byte) => dos[byte - 128] ?? String.fromCharCode(byte)).join('')
  }
}

function decode(data: Uint8Array) {
  const [a, b] = data
  // Older Windows editors save UTF-16 and mark it with these two bytes.
  const encoding =
    a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8'
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(data)
    return text.includes('\0') ? undefined : text
  } catch {
    return undefined
  }
}

export async function readNotes(chosen: Chosen[]): Promise<Found> {
  const notes: NoteText[] = []
  const sounds: Found['sounds'] = new Map()
  const left: Found['left'] = new Map()
  const packed = new Set<string>()
  let room = maxTotal
  let soundRoom = maxSounds
  function leave(path: string, reason: string) {
    const paths = left.get(reason)
    if (paths) paths.push(path)
    else left.set(reason, [path])
  }
  // Decide by name and size, before anything is unpacked or read.
  function problem(path: string, size: number) {
    if (system.test(path)) return 'hidden'
    if (soundPath(path)) return size > maxSound || size > soundRoom ? 'too large' : undefined
    if (!/\.(?:md|markdown|txt)$/i.test(path)) return 'not Markdown or text'
    if (!isFree(asNote(path))) return 'named in a way the editor cannot use'
    if (size > maxNote || size > room) return 'too large'
    return undefined
  }
  function wanted(path: string, size: number) {
    const reason = problem(path, size)
    if (reason) leave(path, reason)
    else if (soundPath(path)) soundRoom -= size
    else room -= size
    return !reason
  }
  function add(path: string, data: Uint8Array) {
    const sound = soundPath(path)
    if (sound) return void sounds.set(sound, new Uint8Array(data).buffer)
    const text = decode(data)
    if (text === undefined) leave(path, 'not readable as UTF-8 text')
    else notes.push({ path: asNote(path), text })
  }
  const reading: { name: string; data: Promise<ArrayBuffer | undefined> }[] = []
  for (const { path, file } of chosen) {
    if (isZip(path)) {
      const { entries, folders, damaged } = await unpack(file, wanted)
      for (const [name, data] of entries) add(name, data)
      for (const name of damaged) leave(name, 'damaged or locked with a password')
      const name = clean(path).slice(0, -'.zip'.length)
      if (folders.has(name + '/')) packed.add(name)
      continue
    }
    const name = clean(path)
    if (name.includes('/')) packed.add(name.split('/')[0])
    if (wanted(name, file.size)) reading.push({ name, data: file.arrayBuffer().catch(() => undefined) })
  }
  for (const { name, data } of reading) {
    const bytes = await data
    if (bytes) add(name, new Uint8Array(bytes))
    else leave(name, 'not readable on this device')
  }
  return { notes, sounds, left, packed }
}

async function unpack(file: File, wanted: (path: string, size: number) => boolean) {
  const { unzipSync } = await import('fflate')
  const folders = new Set<string>()
  const names = new Map<string, string>()
  let entries: [string, Uint8Array][] = []
  let damaged: string[] = []
  // One damaged file stops everything, so try again without it. Give up after
  // a while, since a password locks all of them.
  try {
    const data = new Uint8Array(await file.arrayBuffer())
    unzipSync(data, {
      filenameDecoder: archiveName,
      filter({ name, size, originalSize }) {
        const path = clean(name)
        if (path.endsWith('/')) folders.add(path)
        // The editor adds this picture to its own archives and always has it.
        else if (!/(?:^|\/)gaussian\.svg$/.test(path) && wanted(path, Math.max(size, originalSize)))
          names.set(name, path)
        return false
      },
    })
    for (let last = ''; names.size && damaged.length < 20;) {
      try {
        const files = unzipSync(data, {
          filenameDecoder: archiveName,
          filter: ({ name }) => names.has(name) && !!(last = name),
        })
        entries = Object.entries(files).map(([name, data]) => [names.get(name)!, data])
        names.clear()
      } catch {
        damaged.push(names.get(last)!)
        names.delete(last)
      }
    }
    damaged = [...damaged, ...names.values()]
  } catch {
    damaged = [file.name]
  }
  return { entries, folders, damaged }
}

// An untouched starter note or an empty one holds nothing to protect.
const own = (note?: Note) => (visible(note) && !note!.example && note!.text ? note : undefined)

/** Find the folder that holds all the notes, and decide whether to keep it. */
export function topFolder({ notes, packed }: Found, here: ReadonlyMap<string, Note>) {
  const top = notes[0]?.path.match(/^[^/]+\//)?.[0]
  if (!top || !notes.every(({ path }) => path.startsWith(top))) return
  const known = (skip: number) => notes.filter(({ path }) => own(here.get(path.slice(skip)))).length
  const name = top.slice(0, -1)
  const isWrapping = packed.has(name) && ![...here.values()].some(own)
  return { name, keep: !isWrapping && known(0) >= known(top.length) }
}

const sameText = (a: string, b: string) => plain(a) === plain(b)
const plain = (text: string) => lineFeeds(text).replace(/^\ufeff/, '')

export type Plan = {
  added: NoteText[]
  /** How many are here already, with the same text. */
  same: number
  /** Notes with another text here, and the name that an extra copy would get. */
  differing: (NoteText & { copy: string })[]
}

export function planImport(found: NoteText[], here: ReadonlyMap<string, Note>): Plan {
  const plan: Plan = { added: [], same: 0, differing: [] }
  const used = new Set([...here.keys(), ...found.map(({ path }) => path)])
  const seen = new Map<string, string>()
  // Importing the same backup twice must not add a second copy.
  const copies = new Map<string, string[]>()
  for (const { path, text } of here.values()) {
    const original = path.replace(/ \(imported\)(?: \d+)?(?=\.md$)/i, '')
    if (original !== path) copies.set(original, [...(copies.get(original) ?? []), text])
  }
  for (const { path, text } of found) {
    const twin = seen.get(path)
    if (twin !== undefined) {
      // Such as Limits.md and Limits.txt in the same folder.
      if (sameText(twin, text)) plan.same++
      else {
        const name = availableName(path, used)
        used.add(name)
        plan.added.push({ path: name, text })
      }
      continue
    }
    seen.set(path, text)
    const mine = own(here.get(path))
    if (!mine) plan.added.push({ path, text })
    else if ([mine.text, ...(copies.get(path) ?? [])].some((other) => sameText(other, text))) plan.same++
    else {
      const copy = availableName(path, used, 'imported')
      used.add(copy)
      plan.differing.push({ path, text, copy })
    }
  }
  return plan
}

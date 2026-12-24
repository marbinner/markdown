import type { Pending } from './persistence'

// A page can close before IndexedDB has committed, and some browsers run every
// write one at a time. Hand the last unconfirmed changes to the next page in
// localStorage, which is written before the page is gone.
export type Handoff = {
  intents: [key: string, intent: Pending | Short][]
  /** Journal entries of failed saves, which must not run again. */
  discarded?: string[]
  recent?: string[]
}

// A note with images can be too long for localStorage. Then only what changed is
// kept, and the next page finds the rest on the disk.
type Change = { from: number; end: number; length: number; sum: number }
export type Short = Pending & { changes: (Change | undefined)[] }

/** Tells two texts apart well enough. The usual hashes cannot finish before the page is gone. */
function checksum(text: string) {
  let sum = 0x811c9dc5
  for (let i = 0; i < text.length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 0x01000193)
  return sum >>> 0
}
export function shorten(intent: Pending): Short {
  const changes: Short['changes'] = []
  const notes = intent.notes.map((note, i) => {
    const old = intent.before[i]?.text
    if (!old) return note
    const { text } = note
    const most = Math.min(old.length, text.length)
    let from = 0
    while (from < most && old[from] === text[from]) from++
    let end = 0
    while (end < most - from && old.at(-1 - end) === text.at(-1 - end)) end++
    changes[i] = { from, end, length: old.length, sum: checksum(old) }
    return { ...note, text: text.slice(from, text.length - end) }
  })
  const before = intent.before.map((note, i) => (note && changes[i] ? { ...note, text: '' } : note))
  return { ...intent, notes, before, changes }
}
/** Put a short intent together again. `texts` has what the text may have been before. */
export function lengthen(
  intent: Pending | Short,
  texts: (path: string) => string[],
): Pending | undefined {
  if (!('changes' in intent)) return intent
  const { changes, ...rest } = intent
  const before = [...rest.before]
  const notes = [...rest.notes]
  for (const [i, change] of changes.entries()) {
    if (!change) continue
    const { from, end, length, sum } = change
    const old = texts(notes[i].path).find((text) => text.length === length && checksum(text) === sum)
    if (old === undefined) return undefined
    before[i] = { ...before[i]!, text: old }
    notes[i] = { ...notes[i], text: old.slice(0, from) + notes[i].text + old.slice(length - end) }
  }
  return { ...rest, before, notes }
}

const prefix = (name: string) => name + ':unsaved:'

export function handOff(name: string, id: string, handoff: Handoff) {
  try {
    if (handoff.intents.length || handoff.discarded?.length || handoff.recent)
      localStorage.setItem(prefix(name) + id, JSON.stringify(handoff))
  } catch {
    // Full or blocked storage. IndexedDB usually still finishes on its own.
    handOffChanges(name, id, handoff)
  }
}
function handOffChanges(name: string, id: string, { intents, discarded, recent }: Handoff) {
  const parts: Handoff[] = [{ intents: [], discarded, recent }]
  for (const [key, intent] of intents) parts.push({ intents: [[key, shorten(intent)]] })
  // A long one must not take the others with it.
  const texts = parts.map((part) => JSON.stringify(part)).sort((a, b) => a.length - b.length)
  for (const [i, text] of texts.entries()) {
    try {
      localStorage.setItem(`${prefix(name)}${id}-${i}`, text)
    } catch {
      return
    }
  }
}

export function handedOff(name: string) {
  const found: { handoff: Handoff; done: () => void }[] = []
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix(name))) continue
      const done = () => localStorage.removeItem(key)
      try {
        const handoff = JSON.parse(localStorage.getItem(key)!) as Handoff
        // JSON stores a missing previous version as null.
        for (const [, intent] of handoff.intents)
          intent.before = intent.before.map((note) => note ?? undefined)
        found.push({ handoff, done })
      } catch {
        done()
      }
    }
  } catch {
    // Storage is blocked, so an earlier page could not leave anything here.
  }
  return found
}

const small = (name: string) => name + ':small:'
let count = 0
/** Leave a small change to the next page, too, until the database has it. Returns what to call then. */
export function keep(name: string, value: unknown) {
  // The order counts if there are several.
  const key = `${small(name)}${Date.now()}-${String(count++).padStart(6, '0')}`
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // IndexedDB usually still finishes on its own.
  }
  return () => {
    try {
      localStorage.removeItem(key)
    } catch {
      // Storage is blocked, so nothing is there.
    }
  }
}
/** The small changes that an earlier page could not save. */
export function kept(name: string) {
  const found: { value: unknown; done: () => void }[] = []
  try {
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(small(name)))
    for (const key of keys.sort()) {
      const text = localStorage.getItem(key)
      if (text) found.push({ value: JSON.parse(text), done: () => localStorage.removeItem(key) })
    }
  } catch {
    // Storage is blocked, so an earlier page could not leave anything here.
  }
  return found
}

// Ask once per page, after the first edit. Browsers may otherwise clear local
// notes when disk space runs low. Firefox asks the user, others decide quietly.
let asked = false
export function protectStorage() {
  if (asked) return
  asked = true
  void navigator.storage?.persist?.().catch(() => {})
}

export function discardHandoffs(name: string) {
  for (const { done } of [...handedOff(name), ...kept(name)]) done()
}

import type { Pending } from './persistence'

// A page can close before IndexedDB has committed, and some browsers run every
// write one at a time. Hand the last unconfirmed changes to the next page in
// localStorage, which is written before the page is gone.
export type Handoff = {
  intents: [key: string, intent: Pending][]
  /** Journal entries of failed saves, which must not run again. */
  discarded?: string[]
  recent?: string[]
}

const prefix = (name: string) => name + ':unsaved:'

export function handOff(name: string, id: string, handoff: Handoff) {
  try {
    if (handoff.intents.length || handoff.discarded?.length || handoff.recent)
      localStorage.setItem(prefix(name) + id, JSON.stringify(handoff))
  } catch {
    // Full or blocked storage. IndexedDB usually still finishes on its own.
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

// Ask once per page, after the first edit. Browsers may otherwise clear local
// notes when disk space runs low. Firefox asks the user, others decide quietly.
let asked = false
export function protectStorage() {
  if (asked) return
  asked = true
  void navigator.storage?.persist?.().catch(() => {})
}

export function discardHandoffs(name: string) {
  for (const { done } of handedOff(name)) done()
}

import { logProblem } from './problems.ts'
import type { documentChange } from './changes.ts'
import type { EditorPosition } from './editorContext.ts'
import type { Settings } from './settings.ts'

export const editorSchemaVersion = 1

type Payload =
  | ReturnType<typeof documentChange>
  | ({ type: 'selection.changed' | 'note.opened' } & EditorPosition)
  | { type: 'mode.changed'; path: string; mode: string }
  | { type: 'note.persisted'; path: string; deleted: boolean; dirty: boolean }
  | { type: 'notes.moved'; moves: readonly (readonly [from: string, to: string])[] }
  | { type: 'macros.changed' }
  /** The agent has a key now. */
  | { type: 'key.added' }
  /** Without an id, the card of the last one has closed. */
  | { type: 'comment.opened'; id?: string }
  | {
      type: 'settings.changed'
      fields: readonly (keyof Settings)[]
      origin: 'user' | 'agent'
      saved: boolean
    }

export type EditorEvent = Readonly<
  Payload & {
    version: typeof editorSchemaVersion
    sequence: number
    time: number
  }
>
type Listener = (event: EditorEvent) => void

// One stream per editor window. No event log, text, setting values or network
// transport. A faulty observer must never interrupt typing or autosave.
export function createEventStream() {
  let sequence = 0
  const listeners = new Set<Listener>()
  function subscribe(listener: Listener) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  function on<T extends EditorEvent['type']>(
    type: T,
    listener: (event: EditorEvent & { type: T }) => void,
  ) {
    return subscribe((event) => {
      if (event.type === type) listener(event as EditorEvent & { type: T })
    })
  }
  function publish(payload: Payload) {
    if (payload.type === 'settings.changed') Object.freeze(payload.fields)
    const event: EditorEvent = Object.freeze({
      ...payload,
      version: editorSchemaVersion,
      sequence: ++sequence,
      time: Date.now(),
    })
    for (const listener of [...listeners]) {
      try {
        listener(event)
      } catch (error) {
        logProblem('Editor event listener failed', error)
      }
    }
  }
  return { subscribe, on, publish }
}

export const editorEvents = createEventStream()

declare global {
  interface Window {
    markdownEditor: {
      readonly version: typeof editorSchemaVersion
      readonly subscribe: typeof editorEvents.subscribe
      readonly position: () => EditorPosition
    }
  }
}

export function exposeEditor(position: () => EditorPosition) {
  window.markdownEditor = Object.freeze({
    version: editorSchemaVersion,
    subscribe: editorEvents.subscribe,
    position,
  })
}

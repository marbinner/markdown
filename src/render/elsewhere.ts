import { notesWithLabels } from '../notebook/labels'
import { noteTitle, type Note } from '../notebook/notebook'
import type { backgroundRenderer } from './background'
import type { Elsewhere } from './equations'
import type { Block, RenderInput } from './render'

/** What besides the text decides how notes look. */
export type Rules = Pick<RenderInput, 'macros' | 'plugins' | 'numbered'>
type Known = {
  text: string
  rules: string
  labels: ReadonlyMap<string, string | undefined>
  /** Settles once `labels` belong to the text. */
  reading?: Promise<void>
}

/** The labels of other notes that some blocks refer to. */
export const outsideLabels = (blocks: readonly Block[]) => [
  ...new Set(blocks.flatMap(({ outside = [] }) => outside)),
]

/**
 * Finds what references to other notes show. Only rendering those notes tells
 * their numbers, so keep them until a text or the rules change.
 */
export function elsewhere(
  notes: () => readonly Note[],
  rules: () => Rules,
  look: ReturnType<typeof backgroundRenderer>['look'],
) {
  const known = new Map<string, Known>()
  function read({ path, text }: Note, input: Rules, rules: string) {
    const before = known.get(path)
    if (before?.text === text && before.rules === rules) return before.reading
    // Show the numbers from before in the meantime.
    const next: Known = { text, rules, labels: before?.labels ?? new Map() }
    known.set(path, next)
    next.reading = look({ ...input, text, only: { line: 0, endLine: 0 } })
      .then(({ labels }) => void (next.labels = labels))
      .catch(console.error)
      .finally(() => (next.reading = undefined))
    return next.reading
  }
  return {
    /** What is known by now. Without a number, a reference shows the name of the label. */
    answers(names: readonly string[], path: string): Elsewhere {
      const found = notesWithLabels(names, path, notes())
      return new Map(
        Array.from(found, ([name, [note, ...others]]) => [
          name,
          others.length
            ? {}
            : { note: noteTitle(note.path), number: known.get(note.path)?.labels.get(name) },
        ]),
      )
    },
    /** Read the notes whose numbers are missing or old, unless there are none. */
    update(names: readonly string[], path: string) {
      const input = rules()
      const key = JSON.stringify(input)
      const targets = [...notesWithLabels(names, path, notes()).values()]
        .filter(({ length }) => length === 1)
        .map(([note]) => note)
      const reading = [...new Set(targets)].flatMap((note) => read(note, input, key) ?? [])
      return reading.length ? Promise.all(reading) : undefined
    },
  }
}

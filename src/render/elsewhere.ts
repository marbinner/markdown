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
  /**
   * The note that each label belongs to, or nothing if several have it. A text
   * that stands `beside` a note means the label there.
   */
  function targets(names: readonly string[], path: string, beside?: string) {
    return Array.from(notesWithLabels(names, path, notes()), ([name, found]) => {
      const near = found.find((note) => note.path === beside)
      return [name, near ?? (found.length === 1 ? found[0] : undefined)] as const
    })
  }
  return {
    /** What is known by now. Without a number, a reference shows the name of the label. */
    answers(names: readonly string[], path: string, beside?: string): Elsewhere {
      return new Map(
        targets(names, path, beside).map(([name, note]) => [
          name,
          note
            ? {
                note: note.path === beside ? '' : noteTitle(note.path),
                number: known.get(note.path)?.labels.get(name),
              }
            : {},
        ]),
      )
    },
    /** Read the notes whose numbers are missing or old, unless there are none. */
    update(names: readonly string[], path: string, beside?: string) {
      const input = rules()
      const key = JSON.stringify(input)
      const found = new Set(targets(names, path, beside).flatMap(([, note]) => note ?? []))
      const reading = [...found].flatMap((note) => read(note, input, key) ?? [])
      return reading.length ? Promise.all(reading) : undefined
    },
  }
}

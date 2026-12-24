import { noteTitle } from '../notebook/notebook.ts'

type Outcome = {
  /** The notes that got something. */
  paths: string[]
  /** The daily note, or another one where things go that belong nowhere else. */
  daily?: string
  /** How many thoughts are still in the stream. */
  open: number
  /** How many are only in the archive. */
  skipped: number
  /** Of how many a part is only in the archive. */
  partly?: number
  stopped?: boolean
  error?: string
}
const thoughts = (n: number) => (n === 1 ? '1 thought is' : n + ' thoughts are')

/** Such as “Talk, Shopping and today’s note”. */
function names(paths: string[], daily?: string) {
  const all = paths.map((path) => (path === daily ? 'today’s note' : noteTitle(path)))
  if (all.length < 2) return all.join('')
  const last = all.length > 3 ? `${all.length - 2} more notes` : all.at(-1)
  return all.slice(0, all.length > 3 ? 2 : -1).join(', ') + ' and ' + last
}

/** What has come of the thoughts in the stream, and whether anything moved at all. */
export function sortedText(outcome: Outcome) {
  const { paths, daily, open, skipped, partly = 0, stopped, error } = outcome
  const some = paths.length > 0 || skipped > 0
  const parts = [
    stopped && 'The agent stopped.',
    error,
    !some && open > 0 && !stopped && !error && 'The agent did not file anything.',
    paths.length > 0 && `Sorted into ${names(paths, daily)}.`,
    skipped > 0 && `${thoughts(skipped)} only in the archive.`,
    partly > 0 && `A part of ${partly} ${partly === 1 ? 'thought' : 'thoughts'} is only in the archive.`,
    open > 0 &&
      (some ? `${thoughts(open)} still in the stream.` : 'Your thoughts are still in the stream.'),
    !some && !open && 'There was nothing to file. The archive has what you wrote.',
  ]
  return { text: parts.filter(Boolean).join(' '), some: some || !open }
}

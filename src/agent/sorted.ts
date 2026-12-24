import { noteTitle } from '../notebook/notebook.ts'
import { isArchive, streamPath } from '../notebook/stream.ts'
import { plainLines } from './filedText.ts'

type Outcome = {
  /** The notes that got something. */
  paths: string[]
  /** The daily note, or another one where things go that belong nowhere else. */
  daily?: string
  /** How many thoughts are still in the stream. */
  open: number
  /** What is only in the archive. */
  missing?: string[]
  stopped?: boolean
  error?: string
}
const thoughts = (n: number) => (n === 1 ? '1 thought is' : n + ' thoughts are')

/** The first words of a thought, so that people know which one it is. */
function quote(text: string) {
  const words = (plainLines(text)[0] ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, 'a picture')
    .replace(/[\s.,;:]+$/, '')
  if (words.length <= 40) return `“${words}”`
  return `“${words.slice(0, 40).replace(/\s+\S*$/, '')} …”`
}
/** Such as “ugh long day”, “keep it” and 3 more. */
function quotes(missing: string[]) {
  const [first, second, ...more] = missing.map(quote)
  if (!second) return first
  return more.length ? `${first}, ${second} and ${more.length} more` : `${first} and ${second}`
}

/** Such as “Talk, Shopping and today’s note”. */
function names(paths: string[], daily?: string) {
  const all = paths.map((path) => (path === daily ? 'today’s note' : noteTitle(path)))
  if (all.length < 2) return all.join('')
  const last = all.length > 3 ? `${all.length - 2} more notes` : all.at(-1)
  return all.slice(0, all.length > 3 ? 2 : -1).join(', ') + ' and ' + last
}

/** What has come of the thoughts in the stream, and whether anything moved at all. */
export function sortedText(outcome: Outcome) {
  const { paths, daily, open, missing = [], stopped, error } = outcome
  const some = paths.length > 0 || missing.length > 0
  const parts = [
    stopped && 'The agent stopped.',
    error,
    !some && open > 0 && !stopped && !error && 'The agent did not sort anything.',
    paths.length > 0 && `Sorted into ${names(paths, daily)}.`,
    missing.length > 0 && `Only in the archive: ${quotes(missing)}.`,
    open > 0 &&
      (some ? `${thoughts(open)} still in the stream.` : 'Your thoughts are still in the stream.'),
    !some && !open && 'Nothing in there was for a note. The archive has what you wrote.',
  ]
  return { text: parts.filter(Boolean).join(' '), some: some || !open }
}

/** What has come of taking a sort back. `kept` names notes that someone has changed since. */
export function undoneText({ paths, kept = [] }: { paths: string[]; kept?: string[] }, daily?: string) {
  const notes = (list: string[]) => list.filter((path) => path !== streamPath && !isArchive(path))
  const [undone, still] = [notes(paths), notes(kept)]
  const [has, stays] = still.length === 1 ? ['has', 'stays as it is'] : ['have', 'stay as they are']
  return [
    'Your thoughts are back in the stream.',
    undone.length > 0 && `Undone in ${names(undone, daily)}.`,
    still.length > 0 && `${names(still, daily)} ${has} changed since and ${stays}.`,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/(?<=\. )today/, 'Today')
}

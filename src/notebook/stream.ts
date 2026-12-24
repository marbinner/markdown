// The stream of thought is an ordinary note. The agent sorts what it says into
// the other notes. The original words then move into the archive, which is a
// folder with one note for each day.

/** Where people write whatever comes to mind. It only holds what is not sorted yet. */
export const streamPath = 'Stream of thought.md'
const folder = 'Stream of thought/'

const two = (n: number) => String(n).padStart(2, '0')
export const clock = (date: Date) => two(date.getHours()) + ':' + two(date.getMinutes())
export const isoDay = (date: Date) =>
  [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')

/** The note that keeps the words of a day. */
export const archivePath = (date: Date) => folder + isoDay(date) + '.md'
export const isArchive = (path: string) => path.startsWith(folder)
/** The day that a note in the archive is about. A copy can have more behind the date. */
export function dayOf(path: string) {
  const [, year, month, date] =
    /^(\d{4})-(\d\d)-(\d\d)(?!\d)/.exec(path.slice(folder.length))?.map(Number) ?? []
  return isArchive(path) && year ? new Date(year, month - 1, date) : undefined
}

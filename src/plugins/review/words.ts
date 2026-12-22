import { addDays, daysBetween, today } from './schedule'

export const capital = (word: string) => word[0].toUpperCase() + word.slice(1)
export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** How long it takes until a card comes back. */
export function span(days: number) {
  if (days < 1) return 'soon'
  if (days < 30) return count(days, 'day')
  if (days < 350) return count(Math.round(days / 30.4), 'month')
  return count(Number((days / 365).toFixed(days < 3650 ? 1 : 0)), 'year')
}

/** Say when there is something to review again. */
export function comeBack(day: string | undefined, now = today()) {
  if (!day) return ''
  if (day <= addDays(now, 1)) return 'The next cards come tomorrow.'
  const days = daysBetween(now, day)
  const date = new Date(day + 'T12:00').toLocaleDateString(undefined, {
    ...(days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }),
    ...(days > 300 && { year: 'numeric' }),
  })
  return `The next cards come on ${date}.`
}

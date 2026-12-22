import { lineFeeds } from '../../notebook/notebook.ts'

const named = (options: Intl.DateTimeFormatOptions) => (date: Date) =>
  date.toLocaleDateString(undefined, options)
const two = (n: number) => String(n).padStart(2, '0')
const dateParts: Record<string, (date: Date) => string | number> = {
  YYYY: (date) => date.getFullYear(),
  MMMM: named({ month: 'long' }),
  MMM: named({ month: 'short' }),
  MM: (date) => two(date.getMonth() + 1),
  M: (date) => date.getMonth() + 1,
  DD: (date) => two(date.getDate()),
  D: (date) => date.getDate(),
  dddd: named({ weekday: 'long' }),
  ddd: named({ weekday: 'short' }),
  HH: (date) => two(date.getHours()),
  mm: (date) => two(date.getMinutes()),
}
const datePart = new RegExp(Object.keys(dateParts).join('|'), 'g')

/** Write a local date as in `D MMMM YYYY`. */
export const formatDate = (date: Date, format = 'YYYY-MM-DD') =>
  format.replace(datePart, (part) => String(dateParts[part](date)))

type Values = { path: string; selection?: string; now?: Date }
const placeholder = /\{\{\s*(?:(title|selection|cursor)|(date|time)(?:\s*:([^{}\n]+))?)\s*\}\}/gi

/** Fill in the placeholders of a template, and find the place for the cursor. */
export function fillTemplate(template: string, { path, selection = '', now = new Date() }: Values) {
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
  const source = lineFeeds(template)
  let text = ''
  let end = 0
  let cursor: number | undefined
  for (const { 0: whole, 1: name, 2: moment, 3: format, index } of source.matchAll(placeholder)) {
    text += source.slice(end, index)
    end = index + whole.length
    if (moment) text += formatDate(now, format?.trim() || (/date/i.test(moment) ? undefined : 'HH:mm'))
    else if (/title/i.test(name)) text += title
    else if (/selection/i.test(name)) text += selection
    else cursor ??= text.length
  }
  text += source.slice(end)
  return { text, cursor: cursor ?? text.length }
}

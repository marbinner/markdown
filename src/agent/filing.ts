import { headingName, headings } from '../notebook/links.ts'
import { fold } from '../search/words.ts'
import { isCommon } from './commonWords.ts'
import { dateOf, dayNumber } from './dates.ts'

type Heading = ReturnType<typeof headings>[number]
/** A text with something added, the line where that starts, counted from 1, and the heading above it. */
type Added = { text: string; line: number; heading?: Heading; newHeading?: boolean }

const list = /^(\s*)([-*+]|(\d+)([.)]))(\s+)/
const emptyItem = /^\s*(?:[-*+]|\d+[.)])\s*(?:\[ \]\s*)?$/
const rule = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/

const bare = (title: string) => title.replace(/^\s*#+\s*|\s+#+\s*$/g, '').trim()
const unnumbered = (title: string) => bare(title).replace(/^(?:§\s*)?\d+(?:\.\d+)*[.):]?\s+(?=\S)/, '')
/** Headings are the same for a reader without their case, signs and spaces. */
const key = (title: string) =>
  // Without its signs, C++ and C# would be the same as C.
  headingName(
    bare(title).replace(/(?<=\p{L})[+#]+/gu, (signs) => (signs[0] === '+' ? 'plus' : 'sharp')),
  ).replace(/[-_]/g, '')
/** Someone may leave out the number of a heading, or a half of “Week 4: Compact operators”. */
const shortKeys = (title: string) =>
  [unnumbered(title), ...unnumbered(title).split(/\s*[:(–—]\s*|\s+-\s+/)].map(key).filter(Boolean)
/** Such as “Talk > Ideas”, where the last one is the heading itself. */
const steps = (section: string) => section.split(/\s+[>›»]\s+/)
const numberOf = (title: string) => /^(?:§\s*)?(\d+(?:\.\d+)*)/.exec(bare(title))?.[1]
/** Whether a heading is the one that some words name. */
export function isHeading(title: string, section: string) {
  if (key(title) === key(section)) return true
  const last = steps(section).at(-1)!
  // “17. Dezember” is another day than “16. Dezember”.
  const [own, other] = [numberOf(title), numberOf(last)]
  return (!own || !other || own === other) && shortKeys(title).includes(key(unnumbered(last)))
}

/** German has two ways to write some letters. */
const sameLetters = (word: string) => word.replaceAll('ß', 'ss').replace(/([aou])e/g, '$1')
/** Whether two names differ only in their case, signs and accents. */
export const sameName = (one: string, other: string) =>
  sameLetters(key(fold(one))) === sameLetters(key(fold(other)))

/** Whether two names may well mean the same, such as “Sheet 9” and “Prob sheet 09”. */
export function akin(one: string, other: string) {
  const words = (name: string) =>
    (fold(name).match(/[\p{L}\d]+/gu) ?? []).filter((word) => !isCommon(word)).map(sameLetters)
  const [some, more] = [words(one), words(other)].sort((a, b) => a.length - b.length)
  const alike = (a: string, b: string) =>
    /^\d+$/.test(a + b)
      ? Number(a) === Number(b)
      : a === b || (a.length > 2 && b.startsWith(a)) || (b.length > 2 && a.startsWith(b))
  return (
    some.some((word) => /\p{L}{3}/u.test(word)) &&
    some.every((word) => more.some((other) => alike(word, other)))
  )
}

/** The title of a note, if it has just one. */
const titleOf = (all: Heading[]) =>
  all[0]?.level === 1 && all.filter(({ level }) => level === 1).length === 1 ? all[0] : undefined

/** The headings above one, and itself. */
function trail(all: Heading[], heading: Heading) {
  const path = [heading]
  for (const other of all.slice(0, all.indexOf(heading)).reverse())
    if (other.level < path[0].level) path.unshift(other)
  const title = titleOf(all)
  return path.filter((other) => other === heading || other !== title)
}
export const trailText = (all: Heading[], heading: Heading) =>
  trail(all, heading)
    .map(({ title }) => title)
    .join(' > ')

type Section = {
  /** The heading, if the note has it. */
  match?: Heading
  name: string
  /** The heading below which someone wants a new one. */
  parent?: Heading
}
/** The section that some words mean, such as “Ideas” or “Talk > Ideas”. */
function findSection(all: Heading[], section: string): Section {
  const title = titleOf(all)
  const whole = all.some(({ title }) => key(title) === key(section))
  // Someone can have a heading with this sign in it.
  const names = whole ? [section] : steps(section)
  const last = names.at(-1)!
  const above = names.slice(0, -1).map(key)
  const below = all.filter((heading) => {
    const titles = trail(all, heading)
      .slice(0, -1)
      .flatMap(({ title }) => [key(title), ...shortKeys(title)])
    return above.every((name) => titles.includes(name) || (title && key(title.title) === name))
  })
  const exact = below.filter((heading) => key(heading.title) === key(last))
  const matches = exact.length
    ? exact
    : below.filter((heading) => heading !== title && isHeading(heading.title, last))
  const trails = new Set(matches.map((heading) => trailText(all, heading)))
  if (trails.size > 1)
    throw new Error(
      `There are ${matches.length} headings called “${matches[0].title}”: ` +
        [...trails].map((text) => `“${text}”`).join(', ') +
        '. Give one of them as the section, with the headings above it.',
    )
  // “3.4 Chain rule” belongs below “3 Differentiation”.
  const [, upper] = /^\s*(\d+(?:\.\d+)*)\.\d+[.)]?\s/.exec(last) ?? []
  return {
    // Nobody can tell two apart that have the same headings above them.
    match: matches.at(-1),
    name: bare(last),
    parent: above.length
      ? findSection(all, names.slice(0, -1).join(' > ')).match
      : upper
        ? all.findLast(({ title }) => numberOf(title) === upper)
        : undefined,
  }
}

/** Write a list so that it goes on with the one above it. */
function continued(above: string, own: string[]) {
  const [, , sign, number, end] = list.exec(above) ?? []
  const [, indent, first, count] = list.exec(own[0]) ?? []
  if (!sign || indent === undefined || !!number !== !!count) return undefined
  let next = Number(number)
  return own.map((line) => {
    const [whole, space, mark, , , gap] = list.exec(line) ?? []
    if (!whole || space.length > indent.length || !!Number.isInteger(Number(mark[0])) !== !!number)
      return line
    if (!number) return mark === first ? space + sign + gap + line.slice(whole.length) : line
    return space + ++next + end + gap + line.slice(whole.length)
  })
}

/** The last item at the same level of the list that a text ends with, if it does. */
function lastItem(lines: string[]) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const [, indent] = list.exec(lines[i]) ?? []
    if (indent !== undefined && indent.length < 2) return i
    // Anything that is not a part of an item ends the list.
    if (lines[i].trim() && !/^\s/.test(lines[i]) && !lines[i - 1]?.trim()) return -1
  }
  return -1
}

const isRow = (line = '') => line.trimStart().startsWith('|')
const between = /^[\s|:-]*-[\s|:-]*$/
/** Rows without the first two lines that a table has already. */
const body = (rows: string[]) => (between.test(rows[1] ?? '') ? rows.slice(2) : rows)

/** Put some Markdown below other lines. Lists and tables go on, and anything else gets a blank line. */
function below(above: string[], own: string[]) {
  const last = above.at(-1) ?? ''
  // The empty item of a template waits for this.
  if (emptyItem.test(last) && list.test(own[0]))
    return { above: above.slice(0, -1), own: continued(last.trimEnd() + ' ', own) ?? own }
  const at = lastItem(above)
  const more = at >= 0 ? continued(above[at], own) : undefined
  return {
    above: !last.trim() || (more && !isLoose(above, at)) ? above : [...above, ''],
    own: more ?? own,
  }
}
/** Whether a list has a blank line between its items, as seen from one of them. */
function isLoose(lines: string[], at: number) {
  const before = lines.slice(0, Math.max(0, at - 1)).findLast((line) => line.trim())
  const [, , , number] = list.exec(lines[at]) ?? []
  const [item, , , other] = list.exec(before ?? '') ?? []
  return at > 1 && !lines[at - 1].trim() && (item ? !number === !other : /^\s/.test(before ?? ''))
}

/**
 * Some notes have the latest at the top. Then this is the first of these lines
 * that something new belongs above.
 */
function olderLine(lines: { text: string; line: number }[], own: string, now: Date) {
  // Without a year, it can also be a day in the next few months.
  const soon = new Date(now.getFullYear(), now.getMonth() + 6, now.getDate())
  const date = dateOf(own, dayNumber(soon))
  if (!date) return undefined
  const dated = lines.flatMap(({ text, line }) => {
    const date = dateOf(text, dayNumber(now))
    return date ? { line, date } : []
  })
  const steps = dated.slice(1).map((row, i) => Math.sign(row.date - dated[i].date))
  const falls = steps.filter((step) => step < 0).length
  if (falls <= steps.filter((step) => step > 0).length) return undefined
  return dated.find((row) => row.date <= date)?.line
}

/** The lines of formulas, where a lone = or - would make a heading of the line above. */
function formulaLines(lines: string[]) {
  const found = new Set<number>()
  for (let i = 0; i < lines.length; i++) {
    const [, open] = /^\s*(\$\$|\\\[)/.exec(lines[i]) ?? []
    const close = open === '$$' ? '$$' : '\\]'
    if (!open || lines[i].trim().slice(2).includes(close)) continue
    const end = lines.findIndex((line, n) => n > i && line.includes(close))
    if (end < 0) continue
    for (; i <= end; i++) found.add(i)
    i--
  }
  return found
}

/** A note with its headings. What stands between dashes at the top is no part of its text. */
function parts(text: string) {
  const [matter = ''] = /^---\n(?:.*\n)*?---[ \t]*(?:\n|$)/.exec(text) ?? []
  const start = matter ? matter.trimEnd().split('\n').length : 0
  const lines = text.split('\n')
  // One in a quote or in a list is no section of the note.
  const formulas = formulaLines(lines)
  const own = ({ line }: Heading) =>
    line > start && !formulas.has(line - 1) && !/^\s*(?:>|[-*+]\s|\d+[.)]\s)/.test(lines[line - 1])
  return { lines, start, all: headings(text).filter(own) }
}

/** The headings under which something can go, for an agent that has to choose. */
export function sectionsOf(text: string) {
  const { all } = parts(text)
  return all.map((heading) => trailText(all, heading))
}

/** What stands right under a heading, or nothing if there is no such section. */
export function sectionText(text: string, section: string) {
  const { lines, all } = parts(text)
  const { match } = findSection(all, section)
  if (!match) return ''
  const next = all[all.indexOf(match) + 1]
  return lines
    .slice(match.line - 1, next && next.line - 1)
    .join('\n')
    .trim()
}

/** Headings of a note that may be the one that someone means, if it has none with this name. */
export function closeSections(text: string, section: string) {
  const { all } = parts(text)
  const { match, name } = findSection(all, section)
  if (match) return []
  return all
    .filter((heading) => heading !== titleOf(all) && akin(heading.title, name))
    .map((heading) => trailText(all, heading))
}

/** A line of plain text, and no list, table, quote, formula or picture. */
const prose = /^(?![-*+]\s|\d+[.)]\s|[|>#$`!\\]|\*\*)\S/
const isTopItem = (line: string) => list.exec(line)?.[1] === ''
/** The paragraphs, lists and so on of some lines, with where they start and end. */
function blocksOf(lines: string[]) {
  const found: { from: number; to: number }[] = []
  lines.forEach((line, i) => {
    if (!line.trim()) return
    const last = found.at(-1)
    // A list goes on after a blank line.
    const goesOn =
      last && (last.to === i || (isTopItem(lines[last.from]) && /^\s|^(?:[-*+]|\d+[.)])\s/.test(line)))
    if (goesOn) last.to = i + 1
    else found.push({ from: i, to: i + 1 })
  })
  return found
}
/**
 * Fit a text into the list that a section has: new items go to its end even if
 * one last remark stands below it, and a short line becomes an item.
 */
function intoList(lines: string[], own: string[]) {
  const blocks = blocksOf(lines)
  const isList = ({ from, to }: { from: number; to: number }) =>
    isTopItem(lines[from]) && lines.slice(from, to).filter(isTopItem).length > 1
  const at = blocks.findLastIndex(isList)
  const block = blocks[at]
  if (!block) return { end: lines.length, own }
  const [first, below] = [lines[block.from], blocks.slice(at + 1)]
  const [, , mark, number] = list.exec(first)!
  const remark = below[0] && lines.slice(below[0].from, below[0].to)
  const items =
    isTopItem(own[0]) && own.every((line) => !line.trim() || isTopItem(line) || /^\s/.test(line))
  // “Christmas programme:” has a list of its own.
  const named = lines[blocks[at - 1]?.to - 1]?.trim().endsWith(':')
  if (
    items &&
    below.length === 1 &&
    !named &&
    !number === !list.exec(own[0])![3] &&
    remark!.every((line) => prose.test(line)) &&
    remark!.join(' ').length < 300
  )
    return { end: block.to, own }
  if (
    blocks.length < 3 &&
    !below.length &&
    !number &&
    own.length === 1 &&
    prose.test(own[0]) &&
    own[0].length <= 200
  )
    return { end: lines.length, own: [mark + ' ' + own[0]] }
  return { end: lines.length, own }
}

/**
 * Add Markdown to a note without changing what is there: at the end of what
 * stands right under a heading, or under a new heading.
 */
export function addTo(
  text: string,
  section: string | undefined,
  markdown: string,
  now = new Date(),
): Added {
  const { lines, start: top, all } = parts(text)
  const title = titleOf(all)
  const others = all.filter((heading) => heading !== title)
  const { match, name, parent } = section?.trim() ? findSection(all, section) : ({} as Partial<Section>)
  let own = markdown.split('\n')
  if (!name && others.length && !/^#{1,6}\s/.test(own[0]))
    throw new Error(
      'This note has sections. Give the one that this belongs to, or a new heading: ' +
        all.map((heading) => `“${trailText(all, heading)}”`).join(', ') +
        '.',
    )
  const isNew = !!name && !match
  if (isNew) {
    const level = parent
      ? Math.min(6, parent.level + 1)
      : others.length
        ? Math.min(...others.map(({ level }) => level))
        : 2
    own = ['#'.repeat(level) + ' ' + name, '', ...own]
  }
  const upper = match ?? parent
  /** The level of the heading that the text starts with. */
  const level = /^(#{1,6})\s/.exec(own[0])?.[1].length ?? 0
  const inside = upper ? all.slice(all.indexOf(upper) + 1) : all
  // A subheading goes below the others of its section, and anything else above them.
  const next =
    upper && inside.find((heading) => !level || level <= upper.level || heading.level <= upper.level)
  let start = top
  let end = next ? next.line - 1 : lines.length
  if (upper) {
    // The line below a title can be what makes it one.
    const underlined =
      !/^ {0,3}#/.test(lines[upper.line - 1]) && /^ {0,3}[-=]+\s*$/.test(lines[upper.line])
    start = upper.line + Number(underlined)
  }
  const rows = lines.flatMap((text, i) =>
    i >= start && i < end && isRow(text) ? { text, line: i + 1 } : [],
  )
  if (!isNew && rows.length && isRow(own[0])) {
    // They go on with the table, and what else there is comes at the end.
    const other = own.findIndex((line) => !isRow(line))
    const more = body(other < 0 ? own : own.slice(0, other))
    const at = (olderLine(rows, more[0] ?? '', now) ?? rows.at(-1)!.line + 1) - 1
    const text = [...lines.slice(0, at), ...more, ...lines.slice(at)].join('\n')
    const rest = other < 0 ? '' : own.slice(other).join('\n').trim()
    return { ...(rest ? addTo(text, section, rest, now) : { text, heading: match }), line: at + 1 }
  }
  const siblings = inside.filter((heading) => heading.level === level && heading.line <= end)
  const older = olderLine(
    level
      ? siblings.map(({ title, line }) => ({ text: title, line }))
      : lines
          .slice(start, end)
          .flatMap((text, i) =>
            /^(?:[-*+]|\d+[.)])\s/.test(text) ? { text, line: start + i + 1 } : [],
          ),
    own[0],
    now,
  )
  if (older) end = older - 1
  const items = lines.flatMap((line, i) => (i >= start && list.exec(line)?.[1] === '' ? i : []))
  /** The first of the older items, if there are no blank lines between them. */
  const tight = older && !level && lines[items[1] - 1]?.trim() ? older - 1 : undefined
  // A rule above the next heading keeps the two apart.
  const divides = (i: number) => next && !older && rule.test(lines[i]) && !lines[i - 1]?.trim()
  while (end > start && (!lines[end - 1].trim() || divides(end - 1))) end--
  if (!level && !older) {
    const fit = intoList(lines.slice(start, end), own)
    end = start + fit.end
    own = fit.own
  }
  const added = below(lines.slice(start, end), own)
  const before = [...lines.slice(0, start), ...(end === start && start ? [''] : []), ...added.above]
  const rest = lines.slice(tight ?? end)
  if (rest[0]?.trim() && tight === undefined) rest.unshift('')
  if (!rest.length) rest.push('')
  const result = [...before, ...added.own, ...rest].join('\n')
  const line = before.length + 1
  const heading =
    match ?? (name ? parts(result).all.findLast((heading) => heading.line <= line) : undefined)
  return { text: result, line: isNew ? line + 2 : line, heading, newHeading: isNew }
}

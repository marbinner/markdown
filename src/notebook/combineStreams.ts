import { editsOf, type Edit } from './merge.ts'
import { lineFeeds } from './notebook.ts'

const partsOf = (text = '') =>
  lineFeeds(text).match(/\n|[^\S\n]+|[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]/gu) ?? []
const isSpace = (part = '') => !part.trim()
const textOf = ({ parts }: Edit) => parts.join('')

/** How well a text comes apart before one of its parts: best between lines, or else between sentences. */
function fit(old: string[], at: number) {
  if (!at || old[at - 1] === '\n') return 3
  if (at === old.length || old[at] === '\n') return 2
  const above = isSpace(old[at - 1]) ? old[at - 2] : isSpace(old[at]) ? old[at - 1] : ''
  return /[.!?…。！？]/.test(above ?? '') ? 1 : 0
}

/** Two texts have a space in common almost everywhere. That does not make one of what stands around it. */
function joined(old: string[], edits: Edit[]) {
  const all: Edit[] = []
  for (const edit of edits) {
    const last = all.at(-1)
    const between = last && old.slice(last.to, edit.from)
    const removes = (one: Edit) => one.from < one.to
    if (
      last &&
      between!.every((part) => part !== '\n' && isSpace(part)) &&
      removes(last) &&
      removes(edit)
    )
      all[all.length - 1] = { ...last, to: edit.to, parts: [...last.parts, ...between!, ...edit.parts] }
    else all.push(edit)
  }
  return all
}

/**
 * In “call Ana, call Ben”, the first or the last two words can be the new ones,
 * or those that have gone. Take the ones that fit best.
 */
function settled(old: string[], edits: Edit[]) {
  return edits.map((edit, i) => {
    // This one replaces something, so it has just one place.
    if (edit.from < edit.to && edit.parts.length) return edit
    const [least, most] = [edits[i - 1]?.to ?? 0, edits[i + 1]?.from ?? old.length]
    const worth = ({ from, to }: Edit) => fit(old, from) + fit(old, to)
    let best = edit
    for (const step of [-1, 1])
      for (let { from, to, parts } = edit; ;) {
        const moving = parts.length ? parts : old.slice(from, to)
        const next = step < 0 ? from - 1 : to
        if (next < least || next >= most || old[next] !== moving.at(step < 0 ? -1 : 0)) break
        if (parts.length)
          parts = step < 0 ? [old[next], ...parts.slice(0, -1)] : [...parts.slice(1), old[next]]
        ;[from, to] = [from + step, to + step]
        if (worth({ from, to, parts }) > worth(best)) best = { from, to, parts }
      }
    return best
  })
}

/**
 * Whoever changes the middle of a sentence that the other one has `removed`
 * gets it back as a whole, and so does someone who writes in front of it, as
 * in “don’t call the bank”.
 */
function restore(old: string[], edit: Edit, removed: Set<number>) {
  let { from, to } = edit
  const isInFront = removed.has(to) && old[to] !== '\n' && /[^\s.!?…。！？][^\S\n]*$/.test(textOf(edit))
  const isInside =
    from < to
      ? old.some((_, i) => i >= from && i < to && removed.has(i))
      : removed.has(from - 1) && removed.has(from) && !fit(old, from)
  if (!isInside && !isInFront) return []
  const all: number[] = []
  if (isInFront) all.push(to++)
  while (removed.has(from - 1) && !fit(old, from)) all.push(--from)
  while (removed.has(to) && !fit(old, to)) all.push(to++)
  for (const i of all) removed.delete(i)
  return all
}

/** One device may know the start of a line that someone has written on since. Leave out the shorter one. */
function withoutStarts(old: string[], mine: Edit[], theirs: Edit[]) {
  type Line = { text: string; edit: Edit }
  const linesIn = (edits: Edit[]): Line[] =>
    edits.flatMap((edit) => {
      const all = textOf(edit).split('\n')
      const isWhole = (i: number) =>
        (i > 0 || !edit.from || old[edit.from - 1] === '\n') &&
        (i < all.length - 1 || edit.to === old.length || old[edit.to] === '\n')
      return all.flatMap((text, i) => (text.trim() && isWhole(i) ? { text, edit } : []))
    })
  const change = (edit: Edit, line: string, text?: string) => {
    const before = textOf(edit)
    const lines = before.split('\n')
    lines.splice(lines.indexOf(line), 1, ...(text ? [text] : []))
    let after = lines.join('\n')
    if (!text) {
      after = after.replace(/\n{3,}/g, '\n\n')
      if (!before.startsWith('\n')) after = after.replace(/^\n+/, '')
      if (!before.endsWith('\n')) after = after.replace(/\n+$/, '')
    }
    edit.parts = after.trim() ? [after] : []
  }
  const others = linesIn(theirs)
  for (const { text, edit } of linesIn(mine)) {
    const at = others.findIndex((other) => other.text.startsWith(text) || text.startsWith(other.text))
    if (at < 0) continue
    const [other] = others.splice(at, 1)
    if (text.length > other.text.length) change(other.edit, other.text, text)
    change(edit, text)
  }
}

/** Two texts for one place, where one can be the start of the other. */
function both(one: string, other: string) {
  if (one.startsWith(other)) return one
  if (other.startsWith(one)) return other
  const apart = /\s$/.test(one) || /^\s/.test(other) ? '' : (one + other).includes('\n') ? '\n\n' : ' '
  return one + apart + other
}

/** What has to stand between two texts if these parts between them are gone. */
function gap(above: string, below: string, gone: string[]) {
  const runs = gone.join('').match(/\n+/g) ?? []
  const lines = Math.max(0, ...runs.map((run) => run.length))
  const has = /\n*$/.exec(above)![0].length + /^\n*/.exec(below)![0].length
  if (lines) return '\n'.repeat(Math.max(0, lines - has))
  return gone.some(isSpace) && !/\s$/.test(above) && !/^\s/.test(below) ? ' ' : ''
}

/**
 * Combine two versions of the stream. What one device has sorted is gone, and
 * what either one has added stays, also right behind or in front of that.
 */
export function combineStreams(original: string | undefined, mine: string, theirs: string) {
  const old = partsOf(original)
  const found = editsOf(old, partsOf(mine), partsOf(theirs))
  if (!found) return undefined
  const versions = found.map((edits) => {
    const all = settled(old, joined(old, edits))
    const gone = all.flatMap(({ from, to }) => old.slice(from, to).map((_, i) => from + i))
    return { edits: all, gone: new Set(gone), back: new Set<number>() }
  })
  const [own, other] = versions
  withoutStarts(old, own.edits, other.edits)
  for (const [one, { gone }] of [
    [own, other],
    [other, own],
  ] as const)
    for (const edit of one.edits)
      if (edit.parts.length) for (const i of restore(old, edit, gone)) one.back.add(i)

  let text = ''
  /** What has gone since the last words that are left, and whose words these are. */
  let since: number[] = []
  let last: typeof versions = []
  /** Where something has gone from between two texts. */
  let seam = -1
  function add(words: string, by: typeof versions) {
    if (!words) return
    // Someone who has written in front of a sentence, or behind it, knows how far it is from the next one.
    const near = new Set([...last, ...by])
    const lost = since.filter((i) => versions.some((one) => near.has(one) && !one.gone.has(i)))
    const parts = lost.map((i) => old[i])
    if (lost.length) {
      if (text) text += gap(text, words, parts)
      seam = text.length
      // The end of the sentence in front of these words has gone as well.
      if (by.length && /(?:^|\n)$/.test(text)) words = words.replace(/^[\s.,;:!?…)]+/, '')
      else if (by.length && /\s$/.test(text)) words = words.replace(/^[^\S\n]*[.,;:!?…)]*[^\S\n]*/, '')
    }
    // One blank line is enough there.
    if (seam >= 0 && !text.slice(seam).trim())
      while (/(?:^|\n\n)$/.test(text) && words.startsWith('\n')) words = words.slice(1)
    // Two words from different versions never make one.
    if (/[\p{L}\p{M}\p{N}]$/u.test(text) && /^[\p{L}\p{M}\p{N}]/u.test(words)) text += ' '
    text += words
    since = []
    last = by
  }
  for (let i = 0; i <= old.length; i++) {
    const at = (edits: Edit[]) =>
      edits
        .filter(({ to }) => to === i)
        .map(textOf)
        .join('')
    const by = versions.filter(({ edits }) => at(edits))
    add(both(at(other.edits), at(own.edits)), by)
    if (i === old.length) break
    if (versions.some(({ gone }) => gone.has(i))) since.push(i)
    else
      add(
        old[i],
        versions.filter(({ back }) => back.has(i)),
      )
  }
  text = text.replace(/^(?:[ \t]*\n)+/, '')
  if (!text.trim()) return ''
  // Someone may be about to write on, also on a line of its own.
  return since.length ? text.replace(/\n\s*$/, '') : text
}

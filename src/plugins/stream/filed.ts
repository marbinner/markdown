import { plainLines, stems } from '../../agent/filedText.ts'
import { lineFeeds } from '../../notebook/notebook.ts'
import { targetLine } from '../../notebook/links.ts'

/** Where the section under a heading starts and ends, or the whole note. Lines count from 0. */
function sectionAt(lines: string[], text: string, heading?: string) {
  const line = heading ? targetLine(text, heading) : undefined
  const level = line && /^ {0,3}(#+)\s/.exec(lines[line - 1])?.[1].length
  if (!level) return { from: 0, to: lines.length }
  const next = lines.findIndex(
    (text, i) => i >= line && (/^ {0,3}(#+)\s/.exec(text)?.[1].length ?? 9) <= level,
  )
  return { from: line, to: next < 0 ? lines.length : next }
}

/**
 * The lines of a note that say what someone thought, counted from 0. The agent
 * keeps the words of a thought, so they have most of theirs from it. Where it is
 * known which lines it `added`, without their signs, only these count.
 */
export function linesAbout(
  thought: string,
  note: string,
  heading?: string,
  added?: ReadonlySet<string>,
): number[] {
  const text = lineFeeds(note)
  const lines = text.split('\n')
  const known = stems(thought)
  const { from, to } = sectionAt(lines, text, heading)
  const own = lines.flatMap((line, i) => {
    if (i < from || i >= to || !line.trim()) return []
    const isNew = !!added?.has(plainLines(line)[0])
    const words = [...stems(line)]
    const common = words.filter((word) => known.has(word)).length
    return { i, isNew, common, share: words.length ? common / words.length : 0 }
  })
  const fresh = own.filter(({ isNew }) => isNew)
  const all = fresh.length ? fresh : own
  const sure = all.filter(({ common, share }) => common && share >= 0.75)
  if (sure.length) return sure.map(({ i }) => i)
  const [best] = all.toSorted((a, b) => b.common * b.share - a.common * a.share)
  if (best?.common > 1 && best.share >= 0.5) return [best.i]
  return fresh.map(({ i }) => i)
}
/** Where these lines are now, without the signs in front of them. */
export const placesOf = (lines: ReadonlySet<string>, note: string) =>
  lineFeeds(note)
    .split('\n')
    .flatMap((line, i) => (lines.has(plainLines(line)[0]) ? i : []))

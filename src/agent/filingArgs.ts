// Models send the numbers of thoughts, and the names of arguments, in many ways.

/** Such as “1–3, 7”. */
export function ranges(numbers: readonly number[]) {
  const rows: [number, number][] = []
  for (const n of numbers) {
    const last = rows.at(-1)
    if (last?.[1] === n - 1) last[1] = n
    else rows.push([n, n])
  }
  return rows.map(([from, to]) => (from === to ? from : from + '–' + to)).join(', ')
}

/** Read numbers such as `[1, 2]` or `"1-3, 5"`. */
function numbersIn(value: unknown): number[] {
  if (Array.isArray(value)) return value.flatMap(numbersIn)
  if (typeof value === 'number') return [value]
  if (typeof value !== 'string') return []
  return [...value.matchAll(/(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/g)].flatMap(([, from, to = from]) =>
    Array.from(
      { length: Math.min(500, Math.max(0, Number(to) - Number(from) + 1)) },
      (_, i) => Number(from) + i,
    ),
  )
}
const synonyms: Record<string, string[]> = {
  thoughts: ['thought', 'numbers', 'ids', 'thought_ids'],
  path: ['note', 'file'],
  section: ['heading', 'under'],
  text: ['content', 'markdown'],
  reason: ['why'],
}
/** Bring the arguments of a call into the form that the tools ask for. */
export function prepared(raw: unknown) {
  if (!raw || typeof raw !== 'object') return raw
  const args: Record<string, unknown> = { ...raw }
  for (const [name, others] of Object.entries(synonyms))
    for (const other of others) if (!(name in args) && other in args) args[name] = args[other]
  args.thoughts = numbersIn(args.thoughts)
  // An empty section means none.
  if (typeof args.section !== 'string' || !args.section.trim()) delete args.section
  return args
}

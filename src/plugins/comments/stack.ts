export type Row = { top: number; height: number }

/**
 * Place cards one below the other, each as close as it gets to where it belongs.
 * The one at `active` is right there, and the others make room for it.
 */
export function stack(rows: readonly Row[], active = -1, gap = 8) {
  const tops: number[] = []
  const below = (i: number) => (i ? tops[i - 1] + rows[i - 1].height + gap : 0)
  const settle = (from: number) => {
    for (let i = from; i < rows.length; i++) tops[i] = Math.max(rows[i].top, below(i))
  }
  settle(0)
  if (!rows[active]) return tops
  tops[active] = rows[active].top
  for (let i = active - 1; i >= 0; i--) tops[i] = Math.min(tops[i], tops[i + 1] - gap - rows[i].height)
  // There is no room above the note.
  if (tops[0] < 0) {
    tops[0] = 0
    for (let i = 1; i <= active; i++) tops[i] = Math.max(tops[i], below(i))
  }
  settle(active + 1)
  return tops
}

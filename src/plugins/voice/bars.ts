// The line of a player is made of small bars that show how loud a recording is.

/** The room from one bar to the next, and how thick each of them is. */
const step = 4
const thick = 2

/** Bring levels to as many as there is room for. The loudest one is 1. */
export function resample(levels: readonly number[], count: number) {
  const bars = Array.from({ length: levels.length && count }, (_, i) => {
    const from = Math.floor((i * levels.length) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / count))
    return levels.slice(from, to).reduce((sum, level) => sum + level, 0) / (to - from)
  })
  // Without this limit, the noise of an empty room would look like a speech.
  const top = bars.reduce((a, b) => Math.max(a, b), 0.05)
  return bars.map((level) => level / top)
}

/** Draw them as the path of an SVG. Without any levels, it is a plain line. */
export function barsPath(levels: readonly number[], width: number, height: number) {
  const count = Math.max(1, Math.floor(width / step))
  const middle = height / 2
  const bars = resample(levels, count)
  if (!bars.length) return `M${thick / 2} ${middle}H${Math.max(thick, width - thick / 2)}`
  // The last bar ends where the line does.
  const gap = (width - thick) / Math.max(1, count - 1)
  return bars
    .map((level, i) => {
      // The ends are round and stand out by half of the thickness.
      const half = Math.max(0.01, (level * (height - thick)) / 2)
      const x = thick / 2 + i * gap
      return `M${x.toFixed(1)} ${(middle - half).toFixed(2)}V${(middle + half).toFixed(2)}`
    })
    .join('')
}

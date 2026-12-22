import { allMacros } from '../../core/macros'
import type { mathRenderer } from '../../render/math'

let current: { macros: string; math: Promise<ReturnType<typeof mathRenderer>> } | undefined

// Load KaTeX with the first list, not with the editor.
function renderer() {
  const macros = allMacros()
  if (current?.macros !== macros)
    current = { macros, math: import('../../render/math').then((math) => math.mathRenderer(macros)) }
  return current.math
}

/** Draws some TeX in front of its name in the list. */
export const picture = (sample: string) => () => {
  const cell = document.createElement('span')
  cell.className = 'suggestion-picture'
  cell.setAttribute('aria-hidden', 'true')
  renderer().then(
    ({ formula }) => (cell.innerHTML = formula(sample, false).html),
    // Without it the list still works. Try again next time.
    () => (current = undefined),
  )
  return cell
}

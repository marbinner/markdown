import type { EditorView } from '@codemirror/view'
import { touch } from '../core/config'

// Address bars come and go, too, but they are not as tall as a keyboard.
const keyboard = 120
let width = 0
let tallest = 0
// A tablet can have a real keyboard, so look at what was used last.
let tapped = true

// An on-screen keyboard covers the page instead of making it smaller, and
// Safari then moves the page up behind it. Tell the styles where the part is
// that people see, so that everything fits in there. See touch.css.
function measure({ height, offsetTop, scale }: VisualViewport) {
  const root = document.documentElement
  // Zooming in shows less of the page, but the room on it stays the same.
  const visible = Math.floor(height * scale)
  if (root.clientWidth !== width) {
    width = root.clientWidth
    tallest = 0
  }
  tallest = Math.max(tallest, visible, root.clientHeight)
  root.style.setProperty('--visible-height', visible + 'px')
  root.style.setProperty('--visible-top', (scale > 1 ? 0 : Math.round(offsetTop)) + 'px')
  root.toggleAttribute('data-keyboard', tallest - visible > keyboard)
  root.toggleAttribute('data-low', visible < 300)
}

export function followKeyboard() {
  window.addEventListener('pointerdown', () => (tapped = true), true)
  window.addEventListener('keydown', () => (tapped = false), true)
  const { visualViewport: viewport } = window
  if (!viewport) return
  const update = () => measure(viewport)
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  update()
}

/** Someone uses a finger, so that a focused note opens the on-screen keyboard. */
export const fingers = () =>
  touch() && (tapped || document.documentElement.hasAttribute('data-keyboard'))

/** Go on in the note, unless that opens a keyboard that nobody asked for. */
export function focusNote(view: EditorView) {
  if (!fingers() || view.hasFocus || !view.state.doc.length) view.focus()
}

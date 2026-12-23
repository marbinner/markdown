import { EditorView, tooltips, ViewPlugin } from '@codemirror/view'
import { touch } from '../core/config'

const gap = 8

/**
 * Suggestions and previews end where the note does, above the bars and the
 * keyboard. A gap keeps them off the edges of a phone.
 */
function tooltipSpace({ scrollDOM }: EditorView) {
  const { top, bottom } = scrollDOM.getBoundingClientRect()
  return { top, bottom, left: gap, right: document.documentElement.clientWidth - gap }
}

// The on-screen keyboard takes half of the room, and a turned phone breaks the
// lines elsewhere. Keep the line that is being written in view.
const writingInView = ViewPlugin.define((view) => {
  const { scrollDOM, contentDOM } = view
  let { clientWidth: width, clientHeight: height } = scrollDOM
  function resized() {
    const turned = touch() && width !== scrollDOM.clientWidth
    const before = height
    ;({ clientWidth: width, clientHeight: height } = scrollDOM)
    if (!view.hasFocus || (!turned && height >= before)) return
    const { head } = view.state.selection.main
    const caret = view.coordsAtPos(head)
    const { top } = scrollDOM.getBoundingClientRect()
    // Someone may be looking at another part of the note.
    if (!turned && (!caret || caret.bottom < top || caret.top > top + before)) return
    // The formula being edited shows below its source.
    const preview = contentDOM.querySelector('.math-preview')?.getBoundingClientRect()
    const below = caret && preview ? preview.bottom - caret.bottom : 0
    const yMargin = Math.max(8, Math.min(below + 8, height / 2 - view.defaultLineHeight))
    view.dispatch({ effects: EditorView.scrollIntoView(head, { yMargin }) })
  }
  const observer = new ResizeObserver(resized)
  observer.observe(scrollDOM)
  return { destroy: () => observer.disconnect() }
})

export const room = [tooltips({ tooltipSpace }), writingInView]

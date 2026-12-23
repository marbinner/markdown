import { ViewPlugin, type ViewUpdate } from '@codemirror/view'

const address = 'a[data-href]'

// Nobody edits a note that is read-only. A click or a tap on a link is enough
// there, and Tab goes from link to link.
export const readingLinks = (open: (href: string) => void) =>
  ViewPlugin.define((view) => {
    function linkOf({ target }: Event) {
      if (!view.state.readOnly || !(target instanceof Element)) return null
      const link = target.closest<HTMLElement>(address)
      return view.contentDOM.contains(link) ? link : null
    }
    function follow(event: Event, link: HTMLElement) {
      event.preventDefault()
      event.stopPropagation()
      // Going back leads to the link.
      const { left, top, bottom } = link.getClientRects()[0]
      const anchor = view.posAtCoords({ x: left + 1, y: (top + bottom) / 2 })
      if (anchor !== null) view.dispatch({ selection: { anchor } })
      open(link.dataset.href!)
    }
    function press(event: MouseEvent) {
      if (event.button || !linkOf(event)) return
      event.preventDefault()
      event.stopPropagation()
    }
    function click(event: MouseEvent) {
      const link = linkOf(event)
      if (link && !event.ctrlKey && !event.metaKey) follow(event, link)
    }
    function enter(event: KeyboardEvent) {
      const link = linkOf(event)
      if (link && event.key === 'Enter') follow(event, link)
    }
    // A link in the text that someone edits is no stop for the Tab key.
    function mark() {
      const { readOnly } = view.state
      for (const link of view.contentDOM.querySelectorAll<HTMLElement>(address)) {
        link.role = readOnly ? 'link' : null
        if (readOnly) link.tabIndex = 0
        else link.removeAttribute('tabindex')
      }
    }
    // Before the editor gets them.
    const listening = new AbortController()
    const options = { capture: true, signal: listening.signal }
    view.dom.addEventListener('mousedown', press, options)
    view.dom.addEventListener('click', click, options)
    view.dom.addEventListener('keydown', enter, options)
    return {
      update({ state, startState }: ViewUpdate) {
        if (state.readOnly || startState.readOnly)
          view.requestMeasure({ key: mark, read() {}, write: mark })
      },
      destroy: () => listening.abort(),
    }
  })

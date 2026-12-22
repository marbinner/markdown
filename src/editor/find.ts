import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  selectMatches,
  setSearchQuery,
} from '@codemirror/search'
import { EditorState } from '@codemirror/state'
import { runScopeHandlers, type EditorView, type Panel } from '@codemirror/view'
import { icon } from '../ui/icons'

// Counting takes about a tenth of a second for a megabyte. Leave it out of very
// long notes, and stop at a number that nobody goes through one by one.
const longNote = 500000
const manyMatches = 1000

const text = 'autocomplete="off" autocapitalize="off" spellcheck="false"'
const html = `
  <div class="find-field">
    <input name="search" main-field="true" aria-label="Find" placeholder="Find" ${text}>
    <output></output>
  </div>
  <div class="find-buttons">
    <button type="button" name="previous" aria-label="Previous" title="Previous match · Shift Enter"></button>
    <button type="button" name="next" aria-label="Next" title="Next match · Enter"></button>
    <button type="button" name="close" aria-label="Close" title="Close · Esc"></button>
  </div>
  <input name="replace" aria-label="Replace with" placeholder="Replace with" data-edits ${text}>
  <div class="find-buttons" data-edits>
    <button type="button" name="replaceNext" class="outline">Replace</button>
    <button type="button" name="replaceAll" class="outline">Replace all</button>
  </div>
  <div class="find-options">
    <label><input type="checkbox" name="caseSensitive">Match case</label>
    <label><input type="checkbox" name="wholeWord">Whole word</label>
    <label><input type="checkbox" name="regexp">Regular expression</label>
    <button type="button" name="select" data-edits>Select all</button>
  </div>`
const options = ['caseSensitive', 'wholeWord', 'regexp'] as const
const buttons = {
  previous: findPrevious,
  next: findNext,
  close: closeSearchPanel,
  replaceNext,
  replaceAll,
  // They are there to type over.
  select: (view: EditorView) => selectMatches(view) && view.focus(),
}

function panel(view: EditorView): Panel {
  const dom = document.createElement('form')
  dom.className = 'cm-search'
  dom.setAttribute('aria-label', 'Find and replace')
  dom.innerHTML = html
  const input = (name: string) => dom.querySelector<HTMLInputElement>(`input[name=${name}]`)!
  const button = (name: string) => dom.querySelector<HTMLButtonElement>(`button[name=${name}]`)!
  for (const [name, run] of Object.entries(buttons)) button(name).onclick = () => run(view)
  button('previous').append(icon('ChevronUp'))
  button('next').append(icon('ChevronDown'))
  button('close').append(icon('X'))

  // The reading view can only find.
  function allow({ readOnly }: EditorState) {
    for (const el of dom.querySelectorAll<HTMLElement>('[data-edits]')) el.hidden = readOnly
    dom.setAttribute('aria-label', readOnly ? 'Find' : 'Find and replace')
  }

  let query = getSearchQuery(view.state)
  let counted = query
  function show() {
    input('search').value = query.search
    input('replace').value = query.replace
    for (const name of options) input(name).checked = query[name]
  }
  dom.oninput = () => {
    query = new SearchQuery({
      search: input('search').value,
      replace: input('replace').value,
      caseSensitive: input('caseSensitive').checked,
      wholeWord: input('wholeWord').checked,
      regexp: input('regexp').checked,
    })
    view.dispatch({ effects: setSearchQuery.of(query) })
  }
  dom.onsubmit = (event) => event.preventDefault()
  dom.onkeydown = (event) => {
    if (event.isComposing) return
    if (!runScopeHandlers(view, event, 'search-panel')) {
      if (event.key !== 'Enter') return
      if (event.target === input('replace')) replaceNext(view)
      else if (event.target !== input('search')) return
      else if (event.shiftKey) findPrevious(view)
      else findNext(view)
    }
    event.preventDefault()
  }

  // Where each match starts, or nothing in a long note.
  let matches: number[] | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function result() {
    if (!query.search) return ''
    if (!query.valid) return 'Not valid'
    if (!matches) return ''
    if (!matches.length) return 'No matches'
    const total = matches.length + (matches.length === manyMatches ? '+' : '')
    const { from, empty } = view.state.selection.main
    const current = empty ? 0 : matches.indexOf(from) + 1
    if (current) return current + ' of ' + total
    return total + (matches.length === 1 ? ' match' : ' matches')
  }
  function report() {
    dom.querySelector('output')!.textContent = result()
    dom.classList.toggle('no-match', !!query.search && (!query.valid || matches?.length === 0))
  }
  function count() {
    matches = undefined
    if (query.valid && view.state.doc.length <= longNote) {
      matches = []
      const cursor = query.getCursor(view.state)
      for (let next = cursor.next(); !next.done && matches.length < manyMatches; next = cursor.next())
        matches.push(next.value.from)
    }
    report()
  }
  show()
  count()
  allow(view.state)

  return {
    dom,
    mount: () => input('search').select(),
    destroy: () => clearTimeout(timer),
    update({ state, startState, docChanged, selectionSet }) {
      if (state.readOnly !== startState.readOnly) allow(state)
      // Another command can change the query, such as Ctrl F with a selection.
      const next = getSearchQuery(state)
      if (!next.eq(query)) {
        query = next
        show()
      }
      if (next !== counted || docChanged) {
        counted = next
        clearTimeout(timer)
        timer = setTimeout(count, 120)
      } else if (selectionSet) report()
    },
  }
}

/** Find and replace, instead of the plain panel that CodeMirror has. */
export const find = [
  search({ createPanel: panel }),
  // The line to go to has a panel, too. See find.css.
  EditorState.phrases.of({ go: 'Go', close: 'Close' }),
]

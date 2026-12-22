import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { allMacros } from '../../core/macros'
import type { PluginEditor } from '../../core/pluginEditor'
import type { Definition, readDefinitions } from '../../render/definitions'
import type { mathRenderer } from '../../render/math'
import './style.css'

type Found = ReturnType<typeof readDefinitions>

const letters = 'xyzuvwrst'
const example = ({ name, args }: Definition) => name + letters.slice(0, args).replace(/./g, '{$&}')

// Half of an environment is fine, as in \be = \begin{align} and \ee = \end{align}.
// An example can be at fault itself, if the macro expects a color or a name.
function mistakeIn({ body, args }: Definition, draft: ReturnType<typeof mathRenderer>['draft']) {
  const drawing = draft(
    body.replace(/#(\d)/g, (_, n) => `{${letters[n - 1]}}`),
    true,
    false,
  )
  const { error = '', unfinished } = drawing
  if (unfinished || body.startsWith('\\end')) return undefined
  return !args || error.startsWith('Unknown command') ? error : undefined
}

/** Shows every macro with an example below the note, and says what is wrong. */
export function macroList(editor: PluginEditor, file: string) {
  let found: Found = { definitions: [], mistakes: [] }
  let shown: { list: HTMLElement; view: EditorView } | undefined
  let timer = 0

  function row(line: number, className: string) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.title = 'Go to line ' + line
    button.onclick = () => editor.open(file, line)
    return button
  }
  async function draw() {
    // Leave KaTeX off the editor's startup path.
    const { mathRenderer } = await import('../../render/math')
    if (!shown) return
    const { list, view } = shown
    const { formula, draft } = mathRenderer(allMacros())
    const mistakes = [...found.mistakes]
    const rows = found.definitions.map((definition) => {
      const { html } = formula(example(definition), false)
      const reason = html ? undefined : mistakeIn(definition, draft)
      if (reason) mistakes.push({ line: definition.line, reason })
      const button = row(definition.line, 'macro')
      const code = document.createElement('code')
      code.textContent = definition.name
      const drawing = document.createElement('span')
      drawing.innerHTML = html
      button.append(code, drawing)
      return button
    })
    const problems = mistakes
      .sort((a, b) => a.line - b.line)
      .map(({ line, reason }) => {
        const button = row(line, 'macro-mistake')
        button.textContent = `Line ${line}: ${reason}`
        return button
      })
    list.replaceChildren(...problems, ...rows)
    view.requestMeasure()
  }

  const widget = new (class extends WidgetType {
    toDOM(view: EditorView) {
      const list = document.createElement('div')
      list.className = 'macro-list'
      list.role = 'group'
      list.setAttribute('aria-label', 'Macros in this note')
      shown = { list, view }
      void draw()
      return list
    }
    override destroy(list: HTMLElement) {
      if (shown?.list === list) shown = undefined
    }
  })()
  return {
    show(next: Found) {
      const changed = JSON.stringify(next) !== JSON.stringify(found)
      found = next
      if (!changed || !shown) return
      // Wait for a pause. A definition is always broken while it is typed.
      clearTimeout(timer)
      timer = window.setTimeout(draw, 500)
    },
    extension: EditorView.decorations.compute(['doc'], (state) =>
      editor.position().path === file
        ? Decoration.set(Decoration.widget({ block: true, side: 1, widget }).range(state.doc.length))
        : Decoration.none,
    ),
  }
}

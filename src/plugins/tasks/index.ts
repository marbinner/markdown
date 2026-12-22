import { isolateHistory } from '@codemirror/commands'
import { ViewPlugin, type EditorView } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { liveBlocks, rendered } from '../../editor/live'
import { lineFeeds } from '../../notebook/notebook'
import type { Block } from '../../render/render'
import style from './style.css?inline'
import { taskBox } from './syntax'
import { toggleBox, toggleTask } from './toggle'

// Tick a box in the rendered text. Take the click before the block does, which
// would open its source.
function clicks(editor: PluginEditor) {
  let blocks: readonly Block[] = []
  editor.onRender((next) => (blocks = next))
  editor.on('note.opened', () => (blocks = []))

  function tick(view: EditorView, box: HTMLElement) {
    const { doc } = view.state
    const first = doc.lineAt(view.posAtDOM(box.closest('.live-block')!)).number
    const offset = Number(box.dataset.line)
    if (first + offset > doc.lines) return
    const { text, from } = doc.line(first + offset)
    const change = toggleBox(text, from)
    if (!change) return
    // An edited block shows its source until it is rendered again. Draw the
    // new box right away, unless other edits are still being rendered.
    const { pending } = view.state.field(liveBlocks)
    if (!pending) {
      const done = change.insert === 'x'
      const swap = (html: string) => html.replace(taskBox(!done, offset), taskBox(done, offset))
      blocks = blocks.map((block) =>
        block.line === first - 1 ? { ...block, html: swap(block.html) } : block,
      )
    }
    view.dispatch({
      changes: change,
      effects: pending ? [] : rendered.of([...blocks]),
      annotations: isolateHistory.of('full'),
    })
  }
  return ViewPlugin.define((view) => {
    let pressed: Element | undefined
    function boxOf(event: MouseEvent) {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      return (event.target as Element).closest<HTMLElement>('.live-block .task-box') ?? undefined
    }
    function press(event: MouseEvent) {
      pressed = boxOf(event)
      if (!pressed) return
      event.preventDefault()
      event.stopPropagation()
    }
    function click(event: MouseEvent) {
      if (!pressed) return
      event.preventDefault()
      event.stopPropagation()
      const box = boxOf(event)
      if (box && box === pressed) tick(view, box)
      pressed = undefined
    }
    view.dom.addEventListener('mousedown', press, true)
    view.dom.addEventListener('click', click, true)
    return {
      destroy() {
        view.dom.removeEventListener('mousedown', press, true)
        view.dom.removeEventListener('click', click, true)
      },
    }
  })
}

export const tasks: Plugin = {
  id: 'tasks',
  label: 'Task lists',
  description: 'Shows [ ] and [x] at the start of a list item as a box that you can tick.',
  style,
  commands: {
    check: {
      label: 'Tick or clear a task',
      leader: 'k',
      phrases:
        'check box, checkbox, toggle task, mark as done, complete task, todo list, to do item, turn list item into task',
      run(editor) {
        const change = toggleTask(lineFeeds(editor.text()), editor.position().offset)
        if (change) editor.replace(change)
        else editor.notify('Place the cursor on a list item')
      },
    },
  },
  extensions: clicks,
}

import { isolateHistory } from '@codemirror/commands'
import { ViewPlugin, type EditorView } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { rendered } from '../../editor/live'
import { longPress } from '../../editor/pointer'
import { lineFeeds } from '../../notebook/notebook'
import type { Block } from '../../render/render'
import style from './style.css?inline'
import { taskState } from './syntax'
import { toggleBox, toggleTask } from './toggle'

// Tick a box in the rendered text. Take the click before the block does, which
// would open its source.
function clicks(editor: PluginEditor) {
  // The blocks on the screen, or none while newer ones are on their way.
  let blocks: Block[] = []
  editor.onRender((next) => (blocks = [...next]))
  editor.on('note.opened', () => (blocks = []))
  editor.on('document.changed', () => (blocks = []))

  function tick(view: EditorView, box: HTMLElement) {
    const { doc } = view.state
    const first = doc.lineAt(view.posAtDOM(box.closest('.live-block')!)).number
    const offset = Number(box.dataset.line)
    if (first + offset > doc.lines) return
    const { text, from } = doc.line(first + offset)
    const change = toggleBox(text, from)
    if (!change) return
    // An edited block shows its source until it is rendered again. Draw the
    // new box right away instead.
    const done = change.insert === 'x'
    const next = blocks.map((block) => {
      if (block.line !== first - 1) return block
      return { ...block, html: block.html.replace(taskState(!done, offset), taskState(done, offset)) }
    })
    view.dispatch({
      changes: change,
      effects: next.length ? rendered.of(next) : [],
      annotations: isolateHistory.of('full'),
    })
    blocks = next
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
      // As after a tap elsewhere.
      longPress(view.state)?.removeAllRanges()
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

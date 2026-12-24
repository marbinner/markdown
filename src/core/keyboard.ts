import { currentCompletions } from '@codemirror/autocomplete'
import { shortcutKeys } from './commands'
import type { editor } from '../editor/editor'
import { $, dialog } from '../ui/ui'
import type { files } from '../ui/files'

export function bindKeyboard(
  { view, position }: Pick<ReturnType<typeof editor>, 'view' | 'position'>,
  command: (id: string) => void,
  tree: ReturnType<typeof files>,
  closePlugin: () => boolean,
  closeChat: () => void,
) {
  /** Close a panel that covers the text. */
  function uncover() {
    if (!tree.overlaysEditor()) return closePlugin()
    tree.show(false, false)
    return true
  }
  /** Tab indents while someone writes. In normal mode, it goes to the list of files. */
  function toFiles({ shiftKey, ctrlKey, altKey, metaKey }: KeyboardEvent) {
    if (shiftKey || ctrlKey || altKey || metaKey || view.state.readOnly) return false
    return position().mode === 'normal' && tree.enter()
  }
  view.dom.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing || !view.hasFocus) return
      const done = event.key === 'Escape' ? uncover() : event.key === 'Tab' && toFiles(event)
      if (!done) return // Let Vim handle its own modes, prefixes and selections.
      event.preventDefault()
      event.stopPropagation()
    },
    true,
  )
  // A tap on the text does the same as Escape, and nothing else. A plugin can
  // show something over the text that people tap on, such as a card.
  let uncovered = false
  const tap = (event: Event) => {
    const above = event.target instanceof Element && event.target.closest('.over-text')
    if (event instanceof PointerEvent && event.type === 'pointerdown')
      uncovered = event.pointerType === 'touch' && !above && uncover()
    else if (uncovered) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  for (const type of ['pointerdown', 'mousedown', 'click'])
    $('#editor').addEventListener(type, tap, true)
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.isComposing ||
        !(e.ctrlKey || e.metaKey || e.altKey) ||
        (e.altKey && (e.ctrlKey || e.metaKey))
      )
        return
      const key = e.key.toLowerCase()
      // Ctrl P moves up in an open list of suggestions.
      if (e.ctrlKey && key === 'p' && view.hasFocus && currentCompletions(view.state).length) return
      const action = shortcutKeys.get((e.altKey ? 'alt ' : 'ctrl ') + (e.shiftKey ? 'shift ' : '') + key)
      if (
        !action ||
        (action === 'write' && e.target instanceof Element && e.target.closest('#chat-panel'))
      )
        return
      if (action === 'findtext' && !view.hasFocus) return
      // Switch between pickers without taking shortcuts from forms or the picker navigation keys.
      const switchPicker = action === 'commands' || action === 'open'
      // In Chrome, this key would open the list of downloads.
      if (action === 'stream') e.preventDefault()
      if (dialog.open && (!switchPicker || !dialog.querySelector('#picker'))) return
      const menu = $('#menu')
      if (menu.matches(':popover-open')) {
        if (!switchPicker && action !== 'stream') return
        menu.hidePopover()
      }
      e.preventDefault()
      e.stopPropagation()
      // Someone who holds one of these keys would go back and forth.
      if (e.repeat && (action === 'agent' || action === 'stream')) return
      if (action === 'agent' && e.target instanceof Element && e.target.closest('#chat'))
        return closeChat()
      command(action)
    },
    true,
  )
  // Let chat, pickers, menus and Vim handle Escape first. A control with
  // no Escape behavior (or the page body) must never strand keyboard focus.
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
    if (dialog.open || $('#menu').matches(':popover-open') || view.hasFocus) return
    event.preventDefault()
    view.focus()
  })
}

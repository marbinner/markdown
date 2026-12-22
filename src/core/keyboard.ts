import type { EditorView } from '@codemirror/view'
import { shortcutKeys } from './commands'
import { $, dialog } from '../ui/ui'
import type { documentOutline } from '../plugins/outline'
import type { files } from '../ui/files'

export function bindKeyboard(
  view: EditorView,
  command: (id: string) => void,
  tree: ReturnType<typeof files>,
  outline: ReturnType<typeof documentOutline>,
  closeChat: () => void,
) {
  view.dom.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !event.isComposing && view.hasFocus) {
        if (tree.overlaysEditor()) tree.show(false)
        else if (outline.floats()) command('outline')
        else return // Let Vim handle its own modes, prefixes and selections.
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (
        $('#outline').hidden ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing
      )
        return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      event.stopPropagation()
      outline.move(event.key === 'ArrowUp' ? -1 : 1)
    },
    true,
  )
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
      const action = shortcutKeys.get((e.altKey ? 'alt ' : 'ctrl ') + (e.shiftKey ? 'shift ' : '') + key)
      if (
        !action ||
        (action === 'write' && e.target instanceof Element && e.target.closest('#chat-panel'))
      )
        return
      if (action === 'findtext' && !view.hasFocus) return
      // Switch between pickers without taking shortcuts from forms or the picker navigation keys.
      const switchPicker = action === 'commands' || action === 'open'
      if (dialog.open && (!switchPicker || !dialog.querySelector('#picker'))) return
      const menu = $('#menu')
      if (menu.matches(':popover-open')) {
        if (!switchPicker) return
        menu.hidePopover()
      }
      e.preventDefault()
      e.stopPropagation()
      if (action === 'agent') {
        if (e.repeat) return
        if (e.target instanceof Element && e.target.closest('#chat')) return closeChat()
      }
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

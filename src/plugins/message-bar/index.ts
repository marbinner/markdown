import { ViewPlugin, type EditorView } from '@codemirror/view'
import { touch } from '../../core/config'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { icon } from '../../ui/icons'
import { addMessage, busy, sortMessages, watch } from '../stream/sort'
import { isWriting, watchQueue } from '../voice/queue'
import { canRecord } from '../voice/recorder'
import { recording, talk, watchRecording } from '../voice/session'
import './style.css'

// A thought should be out of the head in a second. Whatever note is open, one
// tap starts a recording and another one a message, and the agent does the rest.

const draftKey = () => 'folio:' + import.meta.env.BASE_URL + 'message'
/** A phone can close the app at any time. */
const draft = {
  read() {
    try {
      return localStorage.getItem(draftKey()) ?? ''
    } catch {
      return ''
    }
  },
  write(text: string) {
    try {
      if (text) localStorage.setItem(draftKey(), text)
      else localStorage.removeItem(draftKey())
    } catch {
      // It is only in the field then.
    }
  },
}

function messages(editor: PluginEditor) {
  const bar = editor.bar('message-bar', 'New message')
  const field = document.createElement('textarea')
  field.rows = 1
  field.autocapitalize = 'sentences'
  field.setAttribute('aria-label', 'Message for your notes')
  field.value = draft.read()
  const go = document.createElement('button')
  go.type = 'button'
  // The keyboard stays open for the next message.
  go.onmousedown = (event) => event.preventDefault()
  bar.append(field, go)

  let view: EditorView | undefined
  let label = ''
  function draw() {
    bar.hidden = recording() || !!view?.hasFocus
    const next = isWriting() ? 'Writing down your words…' : busy() ? 'Sorting…' : 'What’s on your mind?'
    if (field.placeholder !== next) field.placeholder = next
    const speak = !field.value.trim() && editor.settings.plugins.voice && canRecord()
    const now = speak ? 'Record a voice message' : 'Send'
    if (now !== label) {
      go.setAttribute('aria-label', (label = now))
      go.replaceChildren(icon(speak ? 'Mic' : 'ArrowUp'))
    }
  }
  function grow() {
    field.style.height = ''
    if (field.value) field.style.height = field.scrollHeight + 'px'
  }
  function set(text: string) {
    field.value = text
    changed()
  }
  function changed() {
    draft.write(field.value)
    grow()
    draw()
  }
  async function send() {
    const text = field.value.trim()
    if (!text) return
    set('')
    if (await addMessage(editor, text)) await sortMessages(editor, true)
  }
  go.onclick = () => void (label === 'Send' ? send() : talk(editor))
  field.oninput = changed
  field.onkeydown = (event) => {
    if (event.isComposing) return
    const { key, shiftKey, ctrlKey, metaKey } = event
    if (key === 'Escape') editor.focus()
    else if (key === 'Enter' && (ctrlKey || metaKey || (!shiftKey && !touch()))) void send()
    else return
    event.preventDefault()
  }
  const off = [watch(draw), watchQueue(draw), watchRecording(draw)]
  return {
    draw,
    grow,
    attach: (next: EditorView) => void (view = next),
    stop: () => off.forEach((stop) => stop()),
  }
}

let row: ReturnType<typeof messages> | undefined
export const messageBar: Plugin = {
  id: 'message-bar',
  label: 'Message bar',
  description:
    'A field below your notes for whatever comes to mind, with a microphone. The agent sorts what you send into your notes. On from the start on phones and tablets.',
  enabled: 'touch',
  extensions: () =>
    ViewPlugin.define((view) => {
      row?.attach(view)
      // The page is not ready for the first look yet.
      queueMicrotask(() => row?.draw())
      return { update: ({ focusChanged }) => void (focusChanged && row?.draw()) }
    }),
  start(editor) {
    row = messages(editor)
    row.draw()
    requestAnimationFrame(() => row?.grow())
    return () => {
      row?.stop()
      row = undefined
    }
  },
}

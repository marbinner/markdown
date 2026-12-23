import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { MergeView, unifiedMergeView } from '@codemirror/merge'
import { EditorState, type Extension, type Text } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { imageLabels } from '../editor/images'
import { conflicts, originalPath, otherVersion, settle } from '../notebook/conflicts'
import { retired, visible, type Note } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import type { Sync } from './sync'
import { $, body, dialog, modal, notify } from '../ui/ui'
import './review.css'

// The first name belongs to the text under the original name, the second to the
// copy. Between two windows, the copy is what the other one had saved before.
const names = {
  device: ['Other device’s version', 'This device’s version'],
  window: ['Later version', 'Earlier version'],
}

// Edits made here, and the version they started from. They are still there when
// the dialog closes by accident or the other version changes.
let draft: { from: string; doc: Text } | undefined

// Go through the conflicts one at a time. Closing the dialog leaves the rest
// for later, and only a choice clears a conflict. `news` tells what just happened.
export function review(sync: Sync, store: Store, news = '') {
  const { notes } = store
  const [copy, ...more] = conflicts(notes)
  if (!copy) {
    dialog.close()
    return notify(news || 'No conflicts to review')
  }
  const { path, text } = copy
  const other = otherVersion(notes, copy)?.text
  modal(
    'Review conflicting notes',
    `<p id="conflict"></p>
     <div id="versions"></div>
     <p>The recovery list keeps what you leave out.<span id="more"></span></p>
     <div class="actions"></div>`,
  )
  if (more.length) $('#more').textContent = ` ${more.length} more to review after this one.`

  // Sync may have sent the copy meanwhile, so a choice needs the latest entry.
  // It counts only for the two texts that were shown.
  function latest() {
    const note = visible(notes.get(path))
    const same = note?.text === text && note.conflict && otherVersion(notes, note)?.text === other
    return same ? note : undefined
  }
  function choice(label: string, style: string, changes: (copy: Note) => Note[]) {
    const button = document.createElement('button')
    button.className = style
    button.textContent = label
    button.onclick = () => {
      const note = latest()
      if (!note) return review(sync, store, 'A version just changed, so nothing was saved yet.')
      void sync.settle(...changes(note))
      draft = undefined
      review(sync, store, 'Conflict settled.')
    }
    $('.actions').append(button)
    return button
  }

  const explain = (problem: string) =>
    ($('#conflict').textContent = `${news} ${originalPath(copy)} was edited in ${problem}`.trim())

  if (other === undefined) {
    explain('one place and deleted or renamed in another.')
    const preview = document.createElement('pre')
    preview.className = 'draft-preview'
    preview.textContent = text
    $('#versions').append(preview)
    choice('Delete this note', 'danger', (copy) => [retired(copy)])
    choice('Keep this note', 'accent', (copy) => settle(notes, copy, text)).focus()
    return
  }
  explain('two places. Choose a version, or edit the text to combine them.')
  const [theirs, mine] = names[copy.conflict === 'window' ? 'window' : 'device']
  const use = (name: string) => 'Use ' + name[0].toLowerCase() + name.slice(1)
  const saveEdited = 'Save edited version'
  const edited = () => (draft?.from === text ? draft.doc : undefined)
  const result = () => edited()?.toString() ?? text
  compare($('#versions'), [theirs, other], [mine, edited() ?? text], (doc) => {
    draft = { from: text, doc }
    save.textContent = saveEdited
  })
  const both = choice('Keep both notes', 'outline', (copy) => [
    { ...copy, text: result(), dirty: copy.dirty || result() !== text, conflict: false },
  ])
  choice(use(theirs), 'outline', (copy) => settle(notes, copy, other))
  const save = choice(edited() ? saveEdited : use(mine), 'accent', (copy) =>
    settle(notes, copy, result()),
  )
  // The harmless choice. On a phone, start reading at the top.
  both.focus({ preventScroll: true })
}

// Show the other version on the left and this one on the right, where `edited`
// hears of changes to it. A narrow
// screen shows one editor instead, with the other version above each change.
type Version = [name: string, text: string | Text]
export function compare(
  container: HTMLElement,
  [theirName, theirs]: Version,
  [myName, mine]: Version,
  edited?: (doc: Text) => void,
) {
  container.innerHTML = '<div id="sides"><span></span><span></span></div><div id="diff"></div>'
  const [first, second] = container.querySelectorAll('#sides span')
  first.textContent = theirName
  second.textContent = myName
  const parent = $('#diff')
  const shared: Extension = [
    EditorView.lineWrapping,
    EditorView.darkTheme.of(document.documentElement.dataset.theme === 'dark'),
    imageLabels,
  ]
  const fixed = (name: string): Extension => [
    shared,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.contentAttributes.of({ 'aria-label': name }),
  ]
  const own: Extension = !edited
    ? fixed(myName)
    : [
        shared,
        history(),
        EditorView.contentAttributes.of({ 'aria-label': myName + ', editable' }),
        EditorView.updateListener.of((update) => update.docChanged && edited(update.state.doc)),
        keymap.of([
          // Leave the text first, so that a habitual Escape does not throw it away.
          {
            key: 'Escape',
            run: () => {
              body.querySelector<HTMLElement>('.actions .accent')!.focus()
              return true
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
      ]
  const options = { collapseUnchanged: { margin: 2, minSize: 4 }, gutter: false }
  const button = (label: string) => {
    const el = document.createElement('button')
    el.textContent = label
    return el
  }
  const use = 'Copy this part to the right'
  let view: EditorView | MergeView
  if (matchMedia('(max-width: 740px)').matches) {
    view = new EditorView({
      doc: mine,
      parent,
      extensions: [
        own,
        unifiedMergeView({
          ...options,
          original: theirs,
          mergeControls:
            !!edited &&
            ((type, act) => {
              const el = button(type === 'accept' ? 'Keep this' : 'Use other')
              el.onclick = act
              return el
            }),
        }),
      ],
    })
  } else {
    view = new MergeView({
      ...options,
      parent,
      a: {
        doc: theirs,
        extensions: fixed(theirName),
      },
      b: { doc: mine, extensions: own },
      revertControls: edited && 'a-to-b',
      renderRevertControl() {
        const el = button('→')
        el.title = use
        el.setAttribute('aria-label', use)
        // The view listens for the mouse only. Pass on a key press.
        el.onclick = (event) => {
          if (!event.detail) el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        }
        return el
      },
    })
  }
  dialog.addEventListener('close', function close() {
    if (parent.isConnected) return // An earlier dialog closed.
    view.destroy()
    dialog.removeEventListener('close', close)
  })
}

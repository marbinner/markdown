import type { EditorView } from '@codemirror/view'
import type { ActionId } from '../core/commands'
import { noteName, type Note } from '../notebook/notebook'
import { exportNote } from '../render/export'
import { clipboard } from '../editor/clipboard'
import { $, dialog, dropdown, message, modal, notify, submit, type Item } from './ui'
import { hint } from './workspace'

let install: (Event & { prompt: () => Promise<void> }) | undefined
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install = e as typeof install
})
window.addEventListener('appinstalled', () => (install = undefined))

type Options = {
  current: () => Note
  list: () => Note[]
  command: (name: ActionId) => void
  html: () => Promise<string>
  add: (path: string, text: string) => void
  moveOrDelete: (note: Note, destination?: string) => Promise<void>
  linked: () => boolean
}

export function fileActions(view: EditorView, options: Options) {
  const { current, list, command, html, add, moveOrDelete, linked } = options
  function rename() {
    const note = current()
    modal(
      'Rename note',
      '<form><label>File name<input name="name" required autocomplete="off"></label><p>Use a slash to move a note into a folder.</p><button type="submit" class="accent">Rename</button></form>',
    )
    const field = $<HTMLInputElement>('[name=name]')
    field.value = note.path
    field.setSelectionRange(0, note.path.length - 3)
    submit((data) => moveOrDelete(note, noteName(String(data.get('name')))))
  }
  function remove(note = current(), resume?: () => void) {
    modal(
      'Delete note?',
      '<form><p></p><div class="actions"><button type="button" id="cancel-delete" class="outline">Cancel</button><button type="submit" id="delete" class="danger">Delete note</button></div></form>',
    )
    $('#cancel-delete').onclick = () => dialog.close()
    if (resume)
      dialog.addEventListener(
        'close',
        () => {
          if (!dialog.open) resume()
        },
        { once: true },
      )
    $('#cancel-delete').focus()
    $('dialog p').textContent =
      'Remove ' +
      note.path +
      ' from this device' +
      (linked() ? ' and the private repository on the next sync' : '') +
      '?'
    submit(() => moveOrDelete(note))
  }
  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(current().text)
      notify('Markdown copied')
    } catch {
      notify('Clipboard unavailable. Use the Markdown export instead.')
    }
  }
  const upload = $<HTMLInputElement>('#upload')
  upload.onchange = async () => {
    for (const file of upload.files ?? []) {
      try {
        const path = noteName(file.name.replace(/\.(txt|markdown)$/i, ''))
        add(path, await file.text())
      } catch (e) {
        notify(message(e))
      }
    }
    upload.value = ''
  }
  clipboard(view, () => current().path)
  function diagram(kind = 'flow') {
    const examples = {
      flow: 'flowchart LR\n  A[Idea] --> B[Draft] --> C[Publish]',
      sequence: 'sequenceDiagram\n  Alice->>Bob: Question\n  Bob-->>Alice: Answer',
      state: 'stateDiagram-v2\n  [*] --> Draft\n  Draft --> Published\n  Published --> [*]',
      class: 'classDiagram\n  Document <|-- Note\n  Note : +String title',
      er: 'erDiagram\n  NOTEBOOK ||--o{ NOTE : contains',
      xy: 'xychart-beta\n  x-axis [Mon, Tue, Wed]\n  y-axis "Pages" 0 --> 10\n  bar [3, 8, 5]',
    }
    if (!Object.hasOwn(examples, kind)) return notify('Choose flow, sequence, state, class, er or xy.')
    const example = examples[kind as keyof typeof examples]
    const { from, to } = view.state.selection.main
    const prefix = view.state.doc.lineAt(from).from === from ? '' : '\n\n'
    const code = prefix + '```mermaid\n' + example + '\n```\n'
    view.dispatch({
      changes: { from, to, insert: code },
      selection: { anchor: from + code.length },
      scrollIntoView: true,
      userEvent: 'input',
    })
    view.focus()
  }
  async function output(format: string) {
    try {
      await exportNote(format, current(), list(), html)
    } catch (e) {
      notify(message(e))
    }
  }
  function exportsMenu() {
    dropdown($('#file'), [
      ['Copy', 'Copy Markdown', copyMarkdown],
      null,
      ['FileCode2', 'Standalone HTML', () => output('html'), '.html'],
      ['FileDown', 'Print / Save as PDF', () => output('pdf'), '.pdf'],
      ['FileText', 'Markdown', () => output('md'), '.md'],
      null,
      ['Archive', 'All notes', () => output('zip'), '.zip'],
    ])
  }
  $('#file').onclick = () => {
    const menu: Item[] = [
      ['FilePlus2', 'New note', () => command('new'), hint('new')],
      ['FolderOpen', 'Find or create a note', () => command('open'), hint('open')],
      ['Search', 'Search note contents', () => command('grepnotes'), hint('grepnotes')],
      ['Upload', 'Import Markdown', () => upload.click(), hint('import')],
      ['Download', 'Export', exportsMenu, hint('export')],
      null,
      ['FilePenLine', 'Rename or move', () => command('rename'), hint('rename')],
      ['History', 'Version history', () => command('versions'), hint('versions')],
      ['History', 'Recover local drafts', () => command('recover')],
      null,
      ['Trash2', 'Delete note', () => command('remove'), hint('remove')],
    ]
    if (install) menu.push(null, ['ArrowDownToLine', 'Install editor', () => install?.prompt()])
    dropdown($('#file'), menu)
  }
  return {
    rename,
    diagram,
    remove,
    copyMarkdown,
    upload: () => upload.click(),
    export(format?: string) {
      if (format) void output(format)
      else exportsMenu()
    },
  }
}

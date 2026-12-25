import type { CoreCommand } from '../core/coreCommands'
import { settings, touch } from '../core/config'
import { prepareLinks } from '../notebook/links'
import type { NoteText } from '../notebook/import'
import { folderName, folderOf, isFolder, notesAt, planMove, type Moves } from '../notebook/moves'
import { noteName, type Note } from '../notebook/notebook'
import type { MoveOptions } from '../notebook/notebookSession'
import { maxLatestSize } from '../notebook/retention'
import { exportNote } from '../render/export'
import { count, noteImport, some } from './importNotes'
import {
  $,
  actions,
  dialog,
  dropdown,
  message,
  modal,
  notify,
  submit,
  type Anchor,
  type Item,
} from './ui'
import { hint } from './workspace'

type Options = {
  current: () => Note
  list: () => Note[]
  notes: ReadonlyMap<string, Note>
  command: (name: CoreCommand) => void
  html: () => Promise<string>
  open: (path: string) => void
  addAll: (notes: NoteText[], open: string, restoring: boolean) => Promise<boolean>
  move: (moves: Moves, options: MoveOptions) => Promise<boolean>
  remove: (notes: Note[]) => Promise<boolean>
  undo: () => void
  /** Ask for the name of a new note, starting with this folder. */
  newNote: (folder: string) => void
  linked: () => boolean
  /** Voice messages, by path. They go into an archive, too. */
  sounds: () => Promise<ReadonlyMap<string, ArrayBuffer>>
  keepSounds: (sounds: ReadonlyMap<string, ArrayBuffer>) => Promise<void>
}

// People see folders without the slash at the end.
const shown = (path: string) => path.replace(/\/$/, '')
// The same keys as in the sidebar.
function key(vim: string, plain?: string) {
  if (settings.vim) return vim
  return touch() ? undefined : plain
}

export function fileActions(options: Options) {
  const { current, list, notes, command, html, open, addAll, move, linked, sounds } = options
  const undo = () => ({ label: 'Undo', hint: hint('undomove'), run: options.undo })
  // The event can come late, when the next dialog is open already.
  let whenClosed: (() => void) | undefined
  dialog.addEventListener('close', () => {
    if (dialog.open) return
    const resume = whenClosed
    whenClosed = undefined
    resume?.()
  })

  /** What stands in the way of a move, or nothing. */
  function problem(to: string, taken: string[]) {
    if (!taken.length) return ''
    if (!isFolder(to)) return shown(to) + ' already exists.'
    const names = some(taken.map((path) => path.slice(to.length)))
    return `“${shown(to)}” already has ${names}. Rename ${taken.length === 1 ? 'it' : 'them'} first.`
  }
  async function moveTo(from: string, to: string, relink: boolean) {
    const { moves, taken } = planMove(notes, from, to)
    if (taken.length) throw new Error(problem(to, taken))
    if (!moves.size) return
    // A note with a name of its own settles its conflict.
    const saved = await move(moves, isFolder(from) ? { relink } : { relink, conflict: undefined })
    if (saved)
      notify(
        (isFolder(from) ? count(moves.size, 'note') + ' now in ' : 'Now called ') + shown(to),
        undo(),
      )
  }

  /** `name` is a new path to suggest, for example after a drop. */
  function rename(path = current().path, resume?: () => void, name = path) {
    const folder = isFolder(path)
    modal(
      folder ? 'Rename or move folder' : 'Rename or move',
      `<form><label>${folder ? 'Folder' : 'File name'}<input name="name" required autocomplete="off"></label><p id="about-name"></p><label class="row" id="relink" hidden><span></span><input type="checkbox" name="links" checked></label>${actions('Rename')}</form>`,
    )
    whenClosed = resume
    const field = $<HTMLInputElement>('[name=name]')
    field.value = shown(name)
    // Typing replaces only the name. It stays in its folder, and a note keeps its .md.
    field.setSelectionRange(folderOf(name).length, field.value.length - (folder ? 0 : 3))

    const target = (value: string) => (folder ? folderName(value) : noteName(value))
    function check() {
      let fault = ''
      let others = 0
      try {
        const to = target(field.value)
        const plan = planMove(notes, path, to)
        fault = problem(to, plan.taken)
        others = fault ? 0 : plan.others
      } catch {
        // An unfinished name. Say so only when it is sent.
      }
      const size = notesAt(notes, path).length
      $('#about-name').textContent = others
        ? `This folder already has ${count(others, 'note')}. The two folders become one.`
        : folder
          ? `Change the path to move the folder into another one. Its ${count(size, 'note')} ${size === 1 ? 'moves' : 'move'} along.`
          : 'Change the path to move the note to another folder.'
      $('dialog .accent').textContent = others ? 'Merge folders' : 'Rename'
      $('dialog .error').textContent = fault
    }
    submit((data) => moveTo(path, target(String(data.get('name'))), data.has('links')))
    field.oninput = check
    check()
    void offerLinks(path)
  }
  async function offerLinks(path: string) {
    const row = $('#relink')
    // Any new path will do here, to count the notes that link to the old one.
    const moves = new Map(notesAt(notes, path).map(({ path }) => [path, path + '.moved']))
    const others = (await prepareLinks(list, moves))()
    for (const path of moves.keys()) others.delete(path)
    row.hidden = !others.size
    row.querySelector('span')!.textContent = 'Update links in ' + count(others.size, 'other note')
  }
  /** Drag and drop needs no question, unless folders would merge or names clash. */
  function drop(path: string, folder: string) {
    const to = folder + path.slice(folderOf(path).length)
    const { taken, others } = planMove(notes, path, to)
    if (taken.length || others) return rename(path, undefined, to)
    moveTo(path, to, true).catch((e) => notify(message(e)))
  }

  function remove(path = current().path, resume?: () => void) {
    const folder = isFolder(path)
    const gone = notesAt(notes, path).sort((a, b) => a.path.localeCompare(b.path))
    modal(
      folder ? 'Delete folder?' : 'Delete note?',
      `<form><p></p><p></p>${actions(folder ? 'Delete ' + count(gone.length, 'note') : 'Delete note', 'danger')}</form>`,
    )
    whenClosed = resume
    const [question, more] = dialog.querySelectorAll('p')
    question.textContent =
      'Remove ' +
      (folder ? `“${shown(path)}” with ${count(gone.length, 'note')}` : path) +
      ' from this device' +
      (linked() ? ' and the private repository on the next sync' : '') +
      '?'
    const size = gone.reduce((sum, { text }) => sum + text.length, 0)
    more.textContent = folder ? some(gone.map((note) => note.path.slice(path.length))) + '. ' : ''
    more.append(
      size > maxLatestSize / 2
        ? 'This is more text than the recovery list can keep. Export it first.'
        : 'You can still get the text back with Recover notes and drafts.',
    )
    submit(async () => {
      if (await options.remove(gone))
        notify('Deleted ' + (folder ? count(gone.length, 'note') : path), undo())
    })
  }
  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(current().text)
      notify('Markdown copied')
    } catch {
      notify('The browser did not allow copying. Export the note as Markdown instead.')
    }
  }
  const imports = noteImport({ notes, open, save: addAll, keepSounds: options.keepSounds })
  async function output(format: string, path = current().path) {
    try {
      const all = format === 'zip' ? await sounds().catch(() => undefined) : undefined
      if (!isFolder(path))
        return await exportNote(format, notes.get(path)!, list(), html, { files: all })
      const files = new Map([...(all ?? [])].filter(([file]) => file.startsWith(path)))
      await exportNote('zip', current(), notesAt(notes, path), html, { name: shown(path), files })
    } catch (e) {
      notify(message(e))
    }
  }
  /** What the sidebar offers for a note or a folder. */
  function rowMenu(path: string, anchor: Anchor, resume?: () => void) {
    const folder = isFolder(path)
    dropdown(anchor, [
      ['FilePlus2', 'New note here', () => newNote(path), key('n')],
      ['FilePenLine', 'Rename or move', () => rename(path, resume), key('r', 'F2')],
      folder
        ? ['Archive', 'Export folder', () => output('zip', path), '.zip']
        : ['FileText', 'Export Markdown', () => output('md', path), '.md'],
      null,
      ['Trash2', folder ? 'Delete folder' : 'Delete note', () => remove(path, resume), key('d', 'Del')],
    ])
  }
  const newNote = (path: string) => options.newNote(isFolder(path) ? path : folderOf(path))
  // Commands such as “rename folder” are about the folder of the open note.
  function here(run: (path: string) => void) {
    return (what?: string) => {
      const { path } = current()
      const subject = what === 'folder' ? folderOf(path) : path
      if (subject) run(subject)
      else notify('This note is not in a folder')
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
    const menu: (Item | false)[] = [
      ['FilePlus2', 'New note', () => command('new'), hint('new')],
      ['Search', 'Find or create a note', () => command('open'), hint('open')],
      ['TextSearch', 'Search in all notes', () => command('grepnotes'), hint('grepnotes')],
      ['Upload', 'Import notes or a ZIP', () => command('import'), hint('import')],
      imports.folders && ['FolderUp', 'Import a folder', () => command('import folder')],
      ['Download', 'Export', exportsMenu, hint('export')],
      null,
      ['MessageSquareText', 'Get feedback', () => command('feedback'), hint('feedback')],
      ['FilePenLine', 'Rename or move', () => command('rename'), hint('rename')],
      ['History', 'Version history', () => command('versions'), hint('versions')],
      ['ArchiveRestore', 'Recover notes and drafts', () => command('recover')],
      null,
      ['Trash2', 'Delete note', () => command('remove'), hint('remove')],
    ]
    dropdown($('#file'), menu)
  }
  return {
    rename: here(rename),
    remove: here(remove),
    copyMarkdown,
    import: imports.pick,
    export(format?: string) {
      if (format === 'folder') here((folder) => output('zip', folder))(format)
      else if (format) void output(format)
      else exportsMenu()
    },
    row: { menu: rowMenu, rename, remove, newNote, drop },
  }
}

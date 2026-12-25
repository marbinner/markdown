import {
  isLoose,
  planImport,
  readNotes,
  topFolder,
  type Chosen,
  type Found,
  type NoteText,
  type Plan,
} from '../notebook/import'
import type { Note } from '../notebook/notebook'
import { maxLatestSize } from '../notebook/retention'
import { $, actions, body, dialog, message, modal, notify, submit } from './ui'

type Options = {
  notes: ReadonlyMap<string, Note>
  open: (path: string) => void
  /** Save everything in one step and open one of the notes. Tells whether that worked. */
  save: (notes: NoteText[], open: string, restoring: boolean) => Promise<boolean>
  /** Save voice messages that are not here yet. */
  keepSounds: (sounds: Found['sounds']) => Promise<void>
}

export const count = (n: number, thing: string) =>
  n.toLocaleString() + ' ' + thing + (n === 1 ? '' : 's')
const saves = ({ added, differing }: Plan) => added.length + differing.length

/** Name the first few of a list, such as “A.md, B.md, C.md and 9 more”. */
export function some(paths: string[]) {
  const shown = paths.slice(0, 3).join(', ')
  return paths.length > 3 ? shown + ' and ' + (paths.length - 3).toLocaleString() + ' more' : shown
}
const leftOut = ({ left }: Found) =>
  [...left].map(
    ([reason, paths]) => some(paths) + (paths.length === 1 ? ' is ' : ' are ') + reason + '.',
  )

export function noteImport({ notes, open, save, keepSounds }: Options) {
  async function start(chosen: Chosen[]) {
    if (!chosen.length) return
    try {
      const loose = chosen.every(isLoose)
      if (!loose) notify('Reading files…')
      const found = await readNotes(chosen)
      if (!loose) notify('')
      const top = topFolder(found, notes)
      const plan = (keep: boolean) =>
        planImport(
          top && !keep
            ? found.notes.map(({ path, text }) => ({ path: path.slice(top.name.length + 1), text }))
            : found.notes,
          notes,
        )
      const first = plan(top?.keep ?? true)
      if (!saves(first)) {
        await keepSounds(found.sounds)
        if (found.notes.length === 1) open(found.notes[0].path)
        const result = !first.same
          ? 'No notes to import.'
          : first.same === 1
            ? 'You already have this note.'
            : `All ${count(first.same, 'note')} are already here.`
        notify([result, ...leftOut(found)].join(' '))
      } else if (chosen.length === 1 && loose) {
        const [copy] = first.differing
        if ((await finish(first, false, false)) && copy)
          notify(`Saved as ${copy.copy}, since your ${copy.path} is different.`)
      } else if (loose && !first.differing.length && !found.left.size) {
        if (await finish(first, false, false)) notify('Imported ' + count(saves(first), 'note'))
      } else ask(found, top, plan, !loose)
    } catch (e) {
      notify(message(e))
    }
  }
  function finish({ added, differing }: Plan, replace: boolean, restoring: boolean) {
    const all = [
      ...added,
      ...differing.map(({ path, copy, text }) => ({ path: replace ? path : copy, text })),
    ]
    // Open a note that is not in a folder, if there is one.
    const depth = ({ path }: NoteText) => path.split('/').length
    const { path } = all.reduce((a, b) => (depth(b) <= depth(a) ? b : a))
    return save(all, path, restoring)
  }

  // Say what will happen before anything is saved.
  function ask(
    found: Found,
    top: ReturnType<typeof topFolder>,
    plan: (keep: boolean) => Plan,
    restoring: boolean,
  ) {
    modal(
      'Import notes',
      `<form id="import">
        <table><tbody></tbody></table>
        <fieldset hidden>
          <label><input type="radio" name="differing" value="keep" checked><span>Keep both. The imported ones get “(imported)” in their name.</span></label>
          <label><input type="radio" name="differing" value="replace"><span></span></label>
        </fieldset>
        <label class="row" hidden><span></span><input type="checkbox" name="folder"></label>
        ${actions('Import')}
      </form>`,
    )
    const folder = $<HTMLInputElement>('#import [name=folder]')
    const [keep, replace] = body.querySelectorAll<HTMLInputElement>('#import [name=differing]')
    const button = $<HTMLButtonElement>('#import [type=submit]')
    if (top) {
      folder.checked = top.keep
      folder.parentElement!.hidden = false
      folder.previousElementSibling!.textContent = 'Put them in the folder “' + top.name + '”'
    }
    function row(n: number, text: string, details: string[] = []) {
      if (!n) return []
      const row = document.createElement('tr')
      const about = document.createElement('td')
      about.textContent = text
      for (const detail of details) {
        const small = document.createElement('small')
        small.textContent = detail
        about.append(small)
      }
      row.insertCell().textContent = n.toLocaleString()
      row.append(about)
      return [row]
    }
    function show() {
      const { added, same, differing } = plan(!top || folder.checked)
      const left = [...found.left.values()].flat().length
      body
        .querySelector('tbody')!
        .replaceChildren(
          ...row(added.length, added.length === 1 ? 'new note' : 'new notes'),
          ...row(same, 'already here with the same text'),
          ...row(differing.length, 'different from yours', [some(differing.map(({ path }) => path))]),
          ...row(left, 'left out', leftOut(found)),
        )
      body.querySelector('fieldset')!.hidden = !differing.length
      const size = differing.reduce((sum, { path }) => sum + notes.get(path)!.text.length, 0)
      const fits = size < maxLatestSize / 2
      replace.disabled = !fits
      if (!fits) keep.checked = true
      replace.nextElementSibling!.textContent = fits
        ? 'Replace mine. The recovery list keeps my text.'
        : 'Replace mine. Not possible here, since the recovery list cannot keep this much text.'
      const total = added.length + differing.length
      button.textContent = 'Import ' + count(total, 'note')
      button.disabled = !total
    }
    show()
    folder.onchange = show
    submit(async (form) => {
      // The notes may have changed while the question was open.
      const latest = plan(!top || folder.checked)
      dialog.close()
      if (!saves(latest)) return
      if (!(await finish(latest, form.get('differing') === 'replace', restoring))) return
      await keepSounds(found.sounds)
      notify('Imported ' + count(saves(latest), 'note'))
    })
    button.focus()
  }

  const chosen = (input: HTMLInputElement) => {
    input.onchange = () => {
      const files = [...(input.files ?? [])]
      void start(files.map((file) => ({ path: file.webkitRelativePath || file.name, file })))
      input.value = ''
    }
    return input
  }
  const upload = chosen($<HTMLInputElement>('#upload'))
  const folder = chosen($<HTMLInputElement>('#upload-folder'))
  acceptDrops((files) => void start(files))
  // Some phones cannot pick a folder.
  const folders = 'webkitdirectory' in folder
  return {
    folders,
    pick(kind?: string) {
      if (kind !== 'folder') upload.click()
      else if (folders) folder.click()
      else notify('This browser cannot open a folder. Import a ZIP of it instead.')
    },
  }
}

// Notes can be dropped anywhere. Pictures belong to the text they land on.
function acceptDrops(start: (files: Chosen[]) => void) {
  const target = document.createElement('div')
  target.id = 'drop'
  target.textContent = 'Drop to import'
  target.hidden = true
  document.body.append(target)
  let timer = 0

  // Safari keeps the types to itself until the drop.
  function ours({ items }: DataTransfer) {
    const files = [...items].filter((item) => item.kind === 'file')
    return !files.length || files.some((item) => !item.type.startsWith('image/'))
  }
  function over(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return
    const accept = ours(event.dataTransfer) && !dialog.open
    target.hidden = !accept
    // Browsers repeat this event while files are over the page. Not all of them
    // tell when the files leave again.
    clearTimeout(timer)
    timer = window.setTimeout(() => (target.hidden = true), 600)
    if (!accept && $('#editor').contains(event.target as Node)) return
    // Without this the browser would leave the editor to show the file.
    event.preventDefault()
    event.dataTransfer.dropEffect = accept ? 'copy' : 'none'
  }
  function drop(event: DragEvent) {
    target.hidden = true
    if (!event.dataTransfer?.types.includes('Files') || !ours(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    if (!dialog.open) unfold([...event.dataTransfer.items]).then(start, (e) => notify(message(e)))
  }
  window.addEventListener('dragover', over, true)
  window.addEventListener('drop', drop, true)
}

// Take everything out before the first wait. The browser forgets it after that.
async function unfold(items: DataTransferItem[]) {
  const all = items.map((item) => ({ entry: item.webkitGetAsEntry(), file: item.getAsFile() }))
  const files = all.map(({ entry, file }) =>
    entry?.isDirectory ? readEntry(entry) : file ? [{ path: file.name, file }] : [],
  )
  return (await Promise.all(files)).flat()
}

async function readEntry(entry: FileSystemEntry): Promise<Chosen[]> {
  const path = entry.fullPath.slice(1)
  if (entry.isFile) {
    const file = await new Promise<File>((...done) => (entry as FileSystemFileEntry).file(...done))
    return [{ path, file }]
  }
  // A hidden folder such as .git can hold thousands of files. Count it once.
  if (entry.name.startsWith('.')) return [{ path: path + '/', file: new File([], entry.name) }]
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const files: Promise<Chosen[]>[] = []
  while (true) {
    // Long folders come in parts.
    const part = await new Promise<FileSystemEntry[]>((...done) => reader.readEntries(...done))
    if (!part.length) return (await Promise.all(files)).flat()
    files.push(...part.map(readEntry))
  }
}

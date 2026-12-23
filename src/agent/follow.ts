import { notesWithLabels } from '../notebook/labels'
import { labelLine, resolveLink, targetLine } from '../notebook/links'
import { visible, visibleNotes } from '../notebook/notebook'
import { labelOf } from '../render/equations'
import { picker } from '../search/picker'
import { notify } from '../ui/ui'
import type { Host } from './chat'

type Notes = Pick<Host, 'store' | 'position' | 'openNote'>

/** Open the note that a link in chat leads to. */
export function follow(host: Notes, href: string) {
  const { store, position, openNote } = host
  const target = resolveLink('', href)
  if (!target || 'url' in target) return
  const { path, heading } = target
  const label = labelOf(heading)
  if (label && !path) return followLabel(host, label)
  // The agent knows notes by their whole path, but also repeats links of the
  // open note. A link without a path is about that note, like most questions.
  const nearby = resolveLink(position().path, href)
  const note =
    visible(store.notes.get(path)) ??
    (nearby && 'path' in nearby ? visible(store.notes.get(nearby.path)) : undefined)
  if (!note) return notify('There is no note called ' + path)
  const line = heading ? targetLine(note.text, heading) : undefined
  openNote(note.path, line)
  if (heading && !line) notify(`There is no “${label ?? heading}” in ${note.path}`)
}

/** A reference only names a label, which can be in any note. */
function followLabel({ store, position, openNote }: Notes, label: string) {
  const found = notesWithLabels([label], '', visibleNotes(store.notes)).get(label) ?? []
  const open = (path: string) => {
    const note = visible(store.notes.get(path))
    if (note) openNote(path, labelLine(note.text, label))
  }
  if (!found.length) notify(`No note has the label “${label}”`)
  else if (found.length === 1) open(found[0].path)
  else
    picker(
      { title: `Notes with the label “${label}”` },
      {
        notes: new Map(found.map((note) => [note.path, note])),
        selected: position().path,
        recent: store.recent,
        run() {},
        open,
      },
    )
}

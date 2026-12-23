import { notesWithLabels } from '../notebook/labels'
import { labelLine, resolveLink, targetLine } from '../notebook/links'
import { visible, visibleNotes } from '../notebook/notebook'
import { labelOf } from '../render/equations'
import { picker } from '../search/picker'
import { notify } from '../ui/ui'
import type { Host } from './chat'

type Notes = Pick<Host, 'store' | 'position' | 'openNote'>

/** Open the note that a link in chat leads to. The agent knows notes by their whole path. */
export function follow(host: Notes, href: string) {
  const target = resolveLink('', href)
  if (!target || 'url' in target) return
  const { heading } = target
  const label = labelOf(heading)
  if (label && !target.path) return followLabel(host, label)
  // Without a path it is about the open note, like most questions.
  const path = target.path || host.position().path
  const note = visible(host.store.notes.get(path))
  if (!note) return notify('There is no note called ' + path)
  const line = heading ? targetLine(note.text, heading) : undefined
  host.openNote(path, line)
  if (heading && !line) notify(`There is no “${label ?? heading}” in ${path}`)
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

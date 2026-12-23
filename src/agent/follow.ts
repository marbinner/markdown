import { notesWithLabels } from '../notebook/labels'
import { labelLine, resolveLink, targetLine } from '../notebook/links'
import { visible, visibleNotes } from '../notebook/notebook'
import { labelOf } from '../render/equations'
import { picker } from '../search/picker'
import { notify } from '../ui/ui'
import type { Host } from './chat'

type Notes = Pick<Host, 'store' | 'position' | 'openNote'>

/** Open the note that a link in chat leads to. The text with the link is `about` a note. */
export function follow(host: Notes, href: string, about = host.position().path) {
  const { store, position, openNote } = host
  const target = resolveLink('', href)
  if (!target || 'url' in target) return
  const { path, heading } = target
  const label = labelOf(heading)
  if (label && !path) return followLabel(host, label, about)
  // The agent knows notes by their whole path, but also repeats links of the
  // note that it was asked about, and of the open one. A link without a path is
  // about the first of them.
  const beside = (from: string) => {
    const nearby = resolveLink(from, href)
    return nearby && 'path' in nearby ? visible(store.notes.get(nearby.path)) : undefined
  }
  const note = visible(store.notes.get(path)) ?? beside(about) ?? beside(position().path)
  if (!note) return notify('There is no note called ' + path)
  const line = heading ? targetLine(note.text, heading) : undefined
  openNote(note.path, line)
  if (heading && !line) notify(`There is no “${label ?? heading}” in ${note.path}`)
}

/** A reference only names a label, which can be in any note. */
function followLabel({ store, position, openNote }: Notes, label: string, about: string) {
  const found = notesWithLabels([label], '', visibleNotes(store.notes)).get(label) ?? []
  const places = new Map(
    found.map(({ path, text }) => [path, { line: labelLine(text, label) ?? 1, column: 0 }]),
  )
  const open = (path: string) => openNote(path, places.get(path)!.line)
  if (!found.length) notify(`No note has the label “${label}”`)
  else if (places.has(about)) open(about)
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
        places,
      },
    )
}

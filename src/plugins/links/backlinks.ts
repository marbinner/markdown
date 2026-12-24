import type { PluginEditor } from '../../core/pluginEditor'
import { namesIn, unhurried } from '../../notebook/labels'
import { findLinks } from '../../notebook/links'
import { combiners } from '../../notebook/merge'
import { lineFeeds } from '../../notebook/notebook'
import { isArchive } from '../../notebook/stream'

/** Find the notes that link to one or refer to its labels, with the place where they do. */
export async function incoming(editor: PluginEditor, path: string) {
  const matches = new Map<string, { line: number; column: number }>()
  const notes = editor.notes()
  const { labels } = namesIn(notes.find((note) => note.path === path)?.text ?? '')
  for await (const note of unhurried(notes)) {
    // What a plugin keeps, such as when to review each card, is no text about the
    // note. The archive has a link for each day on which a thought went there.
    if (note.path === path || combiners.has(note.path) || isArchive(note.path)) continue
    const text = lineFeeds(note.text)
    const own = namesIn(text)
    const places = Array.from(own.references).flatMap(([name, at]) =>
      labels.has(name) && !own.labels.has(name) ? at : [],
    )
    const link = findLinks({ ...note, text }).find(
      ({ target }) => 'path' in target && target.path === path,
    )
    if (link) places.push(link.from)
    if (places.length) {
      const lines = text.slice(0, Math.min(...places)).split('\n')
      matches.set(note.path, { line: lines.length, column: lines.at(-1)!.length })
    }
  }
  return matches
}

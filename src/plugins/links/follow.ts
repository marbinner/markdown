import type { PluginEditor } from '../../core/pluginEditor'
import { lineAt, targetLine, type Target } from '../../notebook/links'
import { isRecording } from '../../notebook/voice'
import { labelOf } from '../../render/equations'
import { openVoice } from '../voice/open'

/** Open what a link leads to. */
export function follow(editor: PluginEditor, target: Target) {
  if ('url' in target) {
    window.open(target.url, '_blank', 'noopener,noreferrer')
    return
  }
  const { path, heading } = target
  if (isRecording(path)) return openVoice(editor, path)
  const note = editor.notes().find((note) => note.path === path)
  if (!note) return editor.notify('There is no note called ' + path)
  const label = labelOf(heading)
  const line = heading ? targetLine(note.text, heading) : undefined
  if (label && !line && path === editor.position().path) return followOutside(editor, label)
  editor.open(path, line)
  if (!heading || line) return
  editor.notify(`There is no “${label ?? heading}” in ${path}`)
}

/** Go to a label that the open note does not have. */
function followOutside(editor: PluginEditor, label: string) {
  const labels = editor.otherLabels().filter(({ name }) => name === label)
  const places = new Map(
    labels.map(({ at, note }) => [note.path, { line: lineAt(note.text, at), column: 0 }]),
  )
  const paths = [...places.keys()]
  const open = (path: string) => editor.open(path, places.get(path)!.line)
  if (!paths.length) editor.notify(`No note has the label “${label}”`)
  else if (paths.length === 1) open(paths[0])
  else editor.chooseNote(`Notes with the label “${label}”`, paths, ({ path }) => open(path), places)
}

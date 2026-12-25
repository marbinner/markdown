import type { PluginEditor } from '../../core/pluginEditor'
import { headings, labelLine, type Target } from '../../notebook/links'
import { isRecording } from '../../notebook/voice'
import { labelOf } from '../../render/equations'
import type { Lines } from '../../render/render'

/** A part of a note. Its lines count from 0. */
export type Part = { path: string; text: string; lines: Lines }

// The start of a long section or note is enough.
const most = 60

/** The note, section or block that an address with this part after `#` leads to. */
export function linesAt(text: string, heading: string): Lines | undefined {
  if (!heading) return { line: 0, endLine: most }
  const label = labelOf(heading)
  const sections = label ? [] : headings(text)
  const at = sections.findIndex(({ name }) => name === heading.toLowerCase())
  if (at >= 0) {
    const line = sections[at].line - 1
    const next = sections.slice(at + 1).find(({ level }) => level <= sections[at].level)
    return { line, endLine: Math.min(next ? next.line - 1 : Infinity, line + most) }
  }
  const line = labelLine(text, label ?? heading)
  return line ? { line: line - 1, endLine: line } : undefined
}

/** Find what a link leads to, or say why there is nothing to show. */
export function partOf(editor: PluginEditor, target: Target): Part | string {
  if ('url' in target) return 'Only links to notes have a preview'
  const { path, heading } = target
  if (isRecording(path)) return 'This link leads to a voice message. Open it to hear it.'
  const note = editor.notes().find((note) => note.path === path)
  if (!note) return 'There is no note called ' + path
  const lines = linesAt(note.text, heading)
  if (lines) return { ...note, lines }
  const label = labelOf(heading)
  if (!label || path !== editor.position().path) return `There is no “${label ?? heading}” in ${path}`
  const others = editor.otherLabels().filter(({ name }) => name === label)
  if (!others.length) return `No note has the label “${label}”`
  if (others.length > 1) return `${others.length} notes have the label “${label}”`
  const [{ note: other }] = others
  return { path: other.path, text: other.text, lines: linesAt(other.text, heading)! }
}

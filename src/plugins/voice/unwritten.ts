import type { PluginEditor } from '../../core/pluginEditor'
import { explain } from '../../core/problems'
import type { Recording } from '../../notebook/recordings'
import { saidAt } from '../../notebook/voice'
import { player } from './player'
import { progressOf, withoutNote } from './queue'
import { removeVoice, type Removed } from './remove'
import { rowButton, says, showRemoved } from './row'

const title = 'Not written down yet'

/** The recordings whose words no note has, for the top of the archive. */
export function unwritten(
  editor: PluginEditor,
  /** The day and the time, as the archive writes them. */
  written: (date: Date) => string,
  /** Hears after someone has deleted one, and once more if they take that back. */
  changed: (removed?: Removed) => void,
) {
  const el = document.createElement('div')
  el.className = 'voice-unwritten'
  const heading = document.createElement('h3')
  heading.append(title)

  function entry(first: Recording) {
    const { path } = first
    const el = document.createElement('div')
    el.className = 'archive-entry'
    const time = document.createElement('div')
    time.className = 'voice-when'
    time.textContent = written(saidAt(path) ?? new Date(first.time))
    const text = says('voice-progress')
    let run: (() => void) | undefined
    const again = rowButton('', () => run?.())
    const remove = rowButton('Delete', async () => {
      try {
        const removed = await removeVoice(editor, path)
        one.removed = true
        showRemoved(row, removed, () => {
          one.removed = false
          show()
          changed()
        })
        changed(removed)
      } catch (error) {
        text.textContent = explain(error)
      }
    })
    const row = document.createElement('div')
    const actions = document.createElement('div')
    actions.className = 'voice-actions'
    actions.append(text, again, remove)
    function show() {
      row.className = 'voice-row'
      row.replaceChildren(player(editor, first))
      el.replaceChildren(time, row, actions)
    }
    show()
    const one = {
      el,
      time: first.time,
      removed: false,
      update(recording: Recording) {
        const progress = progressOf(editor, recording)
        // The heading says that already.
        const words = progress.text === title ? '' : progress.text
        // Screen readers say it again each time that someone sets it.
        if (text.textContent !== words) text.textContent = words
        const { label = '' } = progress.again ?? {}
        if (again.textContent !== label) again.textContent = label
        run = progress.again?.run
        again.hidden = !run
      },
    }
    return one
  }

  const entries = new Map<string, ReturnType<typeof entry>>()
  /**
   * Show what is there now, and leave alone what is still the same, so that
   * nobody is disturbed who listens to one. Tells whether one has gone.
   */
  function update() {
    const waiting = withoutNote(editor)
    const paths = new Set(waiting.map(({ path }) => path))
    let gone = false
    for (const [path, { removed }] of entries)
      if (!removed && !paths.has(path)) gone = entries.delete(path)
    for (const recording of waiting) {
      const { path } = recording
      const one = entries.get(path) ?? entry(recording)
      entries.set(path, one)
      one.update(recording)
    }
    const all = [...entries.values()].sort((a, b) => b.time - a.time).map(({ el }) => el)
    if (all.some((one, i) => one !== el.children[i + 1]) || el.children.length !== all.length + 1)
      el.replaceChildren(heading, ...all)
    return gone
  }
  return {
    el,
    update,
    get size() {
      return entries.size
    },
  }
}

import type { PluginEditor } from '../../core/pluginEditor'
import { explain } from '../../core/problems'
import type { Voice } from '../../notebook/voice'
import { download } from '../../render/export'
import { icon } from '../../ui/icons'
import { dropdown } from '../../ui/ui'
import { player } from './player'
import './row.css'
import { removeVoice, type Removed } from './remove'

/** Something in a row of the archive that people can press. */
export function rowButton(label: string, run: () => unknown) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'voice-action'
  el.append(label)
  el.onclick = run
  return el
}

/** What a recording says of itself in the place of its player, or below it. */
export function says(className = '') {
  const el = document.createElement('span')
  el.className = className
  el.role = 'status'
  return el
}

/**
 * A player with a menu, for a recording whose link is in a note. `changed`
 * hears after someone has deleted it, and once more if they take that back.
 */
export function voiceRow(
  editor: PluginEditor,
  voice: Voice,
  note: string,
  changed: (removed?: Removed) => void,
) {
  const { path } = voice
  const row = document.createElement('div')
  row.className = 'voice-row'
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'voice-more'
  more.title = 'More'
  more.ariaLabel = 'More about this recording'
  more.append(icon('Ellipsis'))
  const problem = says('voice-says')
  more.onclick = () => {
    problem.textContent = ''
    dropdown(more, [
      ['Download', 'Download', () => attempt(save)],
      ['Trash2', 'Delete the recording', () => attempt(remove)],
    ])
  }
  const show = () => row.replaceChildren(player(editor, voice), more, problem)
  show()

  async function attempt(work: () => Promise<void>) {
    try {
      await work()
    } catch (error) {
      problem.textContent = explain(error)
    }
  }
  async function save() {
    const sound = await editor.recordings.sound(path)
    if (!sound) throw new Error('The sound is not there any more.')
    download(sound, path.split('/').at(-1)!)
  }
  async function remove() {
    const removed = await removeVoice(editor, path, note)
    showRemoved(row, removed, () => {
      show()
      changed()
    })
    changed(removed)
  }
  return row
}

/** Say that a recording is gone, with a way to get it back. */
export function showRemoved(row: HTMLElement, { message, undo }: Removed, undone: () => void) {
  const text = says('voice-gone')
  const back = rowButton('Undo', async () => {
    await undo()
    undone()
  })
  row.replaceChildren(text, back)
  text.textContent = message
  back.focus()
}

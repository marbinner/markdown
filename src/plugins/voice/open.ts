import type { PluginEditor } from '../../core/pluginEditor'
import { player, whenSaid } from './player'

/** Let people hear a recording that a link in a sentence leads to. */
export function openVoice(editor: PluginEditor, path: string) {
  const el = document.createElement('div')
  const time = document.createElement('p')
  time.textContent = whenSaid(path) ?? ''
  el.append(time, player(editor, { path, seconds: 0 }))
  editor.dialog('Voice message', el)
}

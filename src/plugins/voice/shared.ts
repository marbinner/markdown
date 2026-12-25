import { hasOwnWindow, openedWith } from '../../core/address'
import type { PluginEditor } from '../../core/pluginEditor'
import { logProblem } from '../../core/problems'
import { endFor, recordingPath } from '../../notebook/voice'
import { takeShared, type Shared } from '../../ui/shared'
import { addMessage, sortMessages } from '../stream/sort'
import { lengthOf } from './length'
import { writeDown } from './queue'

// What people share from another app on their phone. Text is a message like any
// other, and a sound waits for its words like a recording.

async function keepSound(editor: PluginEditor, { type, sound }: Shared['sounds'][number]) {
  const { list, save } = editor.recordings
  const time = new Date()
  const used = new Set(list().map(({ path }) => path))
  const path = recordingPath(time, type, used)
  const seconds = await lengthOf(new Blob([sound], { type }))
  await save({ path, time: time.getTime(), seconds, size: sound.byteLength, state: 'waiting' }, sound)
  return path
}

async function add(editor: PluginEditor, shared: Shared[]) {
  await editor.recordings.ready()
  const paths: string[] = []
  let [texts, strange] = [0, 0]
  for (const { text, sounds } of shared) {
    if (text && (await addMessage(editor, text))) texts++
    for (const sound of sounds) {
      if (!endFor(sound.type)) strange++
      else paths.push(await keepSound(editor, sound))
    }
  }
  if (strange) editor.notify('The editor cannot read this kind of sound.')
  if (paths.length) await writeDown(editor, ...paths)
  // One message is enough.
  if (texts) await sortMessages(editor, !paths.length)
}
/** Any website can send something here, so someone has to want it. */
function ask(editor: PluginEditor, [shared, ...more]: Shared[]) {
  if (!shared) return
  const { text } = shared
  editor.notify(
    text
      ? `Add this to your notes? “${text.slice(0, 120)}${text.length > 120 ? '…' : ''}”`
      : 'Add this sound to your notes?',
    {
      label: 'Add',
      async run() {
        await add(editor, [shared])
        ask(editor, more)
      },
    },
    { label: 'No', run: () => ask(editor, more) },
  )
}
/** Take what other apps have shared with this one. */
async function receiveShared(editor: PluginEditor) {
  const id = new URL(location.href).searchParams.get('shared')
  const now = openedWith('shared')
  if (id === 'failed')
    return editor.notify('This could not be saved. Is there room left on this device?')
  if (!now && !hasOwnWindow()) return
  const all = await takeShared()
  // The phone opens the installed app with what someone has just shared.
  const mine = (shared: Shared) => hasOwnWindow() && !!id && shared.id === id
  await add(editor, all.filter(mine))
  ask(
    editor,
    all.filter((shared) => !mine(shared)),
  )
}
export const receive = (editor: PluginEditor) =>
  void receiveShared(editor).catch((error) => {
    logProblem('What another app shared could not be read', error)
    editor.notify('What you shared could not be read. Please try again.')
  })

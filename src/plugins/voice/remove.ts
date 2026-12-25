import type { PluginEditor } from '../../core/pluginEditor'
import { withoutVoice } from '../../notebook/archive'
import { lineFeeds } from '../../notebook/notebook'
import { voiceLink } from '../../notebook/voice'
import { merge } from '../../notebook/merge'
import { stopPlaying } from './player'

/** Tells what has happened, and takes it back. */
export type Removed = { message: string; undo: () => Promise<void> }

/**
 * Delete the sound of a recording, and its link in a note if it has one. The
 * words stay. Rejects if GitHub has the sound and cannot be reached.
 */
export async function removeVoice(editor: PluginEditor, path: string, note?: string): Promise<Removed> {
  // Undo needs it, and GitHub only deletes what this device knows of.
  const blob = await editor.recordings.sound(path)
  const sound = await blob?.arrayBuffer()
  const recording = editor.recordings.get(path)
  const text = () => lineFeeds(editor.notes().find((one) => one.path === note)?.text ?? '')
  const before = text()
  const after = note ? withoutVoice({ path: note, text: before }, path) : before
  stopPlaying(path)
  if (note && after !== before) editor.save(note, after)
  await editor.recordings.remove(path)
  return {
    message:
      'The recording is deleted.' + (recording?.sha ? ' Older versions on GitHub still have it.' : ''),
    async undo() {
      // GitHub may have deleted it by now, and then gets it again.
      const back = recording && { ...recording, sha: undefined, listed: undefined }
      if (sound && back) await editor.recordings.save(back, sound)
      if (!note || after === before) return
      const link = voiceLink({ path, seconds: recording?.seconds ?? 0 }, note)
      // Someone may have changed the note in the meantime.
      editor.save(note, merge(after, before, text()) ?? text().trimEnd() + '\n\n' + link + '\n')
    },
  }
}

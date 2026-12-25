import { hasOwnWindow, openedWith } from '../../core/address'
import type { Plugin } from '../../core/plugin'
import { recorderBar } from './bar'
import { notePlayers } from './notes'
import { addKey, goOn, waitForKey, writeDown } from './queue'
import { discard, done, pause, recording, showIn, talk } from './session'
import { receive } from './shared'
import './style.css'

export const voice: Plugin = {
  id: 'voice',
  label: 'Voice messages',
  description:
    'Record what you want to say. A speech model writes it down, and the agent sorts it into your notes. The archive keeps the sound.',
  commands: {
    voice: {
      get label() {
        return recording() ? 'Finish the voice message' : 'Record a voice message'
      },
      leader: 'vm',
      phrases:
        'voice message, voice memo, voice note, audio, record, recording, microphone, dictate, dictation, speak, say something, talk, speech to text, transcribe a recording',
      menu: { label: 'Voice message', icon: 'Mic', pressed: recording },
      run: (editor) => (recording() ? done(editor) : talk(editor)),
    },
  },
  extensions: notePlayers,
  start(editor) {
    showIn(
      recorderBar(editor, {
        discard: () => void discard(editor),
        pause: () => void pause(editor),
        done: () => void done(editor),
      }),
    )
    const wake = () => void writeDown(editor)
    window.addEventListener('online', wake)
    editor.on('key.added', () => goOn(editor))
    receive(editor)
    void begin()
    async function begin() {
      // The app on a phone may have gone away in the middle of the last one.
      const left = await editor.recordings.rescue().catch(() => [])
      if (left.length) editor.notify('The recording that was cut off is saved.')
      const start = openedWith('voice')
      // The app has a menu for this. Any website can open a tab with the same address.
      if (start && hasOwnWindow()) void talk(editor)
      else if (start) editor.notify('What’s on your mind?', { label: 'Record', run: () => talk(editor) })
      await writeDown(editor)
      const waiting = waitForKey(editor)
      if (start || left.length || recording() || !waiting) return
      const what = waiting > 1 ? `${waiting} voice messages wait` : 'A voice message waits'
      editor.notify(what + ' for an OpenRouter key to be written down.', addKey(editor))
    }
    return () => {
      void done(editor)
      showIn(undefined)
      window.removeEventListener('online', wake)
    }
  },
}

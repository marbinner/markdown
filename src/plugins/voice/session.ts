import { hasOwnWindow } from '../../core/address'
import type { PluginEditor } from '../../core/pluginEditor'
import { explain } from '../../core/problems'
import type { Voice } from '../../notebook/voice'
import { isAppleTouch } from '../../ui/homeScreen'
import type { recorderBar } from './bar'
import { keepQuiet } from './player'
import { hold, writeDown } from './queue'
import { canRecord, record, whyNot, type Lost, type Recorder, type State } from './recorder'

// From the tap on the microphone to the message that waits for its words.

type Session = {
  /** It is there as soon as the browser gives the microphone. */
  recorder?: Recorder
  clock?: ReturnType<typeof setInterval>
  /** Lets its parts be written down. */
  goOn: () => void
}
let session: Session | undefined
let bar: ReturnType<typeof recorderBar> | undefined
const listeners = new Set<() => void>()

/** Where a recording shows. */
export const showIn = (next: typeof bar) => void (bar = next)
/** Whether someone is recording. */
export const recording = () => !!session
/** Hear when that changes. */
export function watchRecording(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function turn(next: Session | undefined) {
  clearInterval(session?.clock)
  session = next
  keepQuiet(!!next)
  for (const listener of listeners) listener()
}

/** What everyone should know, one thing for each of the first recordings. */
function hint() {
  const known = 'folio:' + import.meta.env.BASE_URL + 'recorded'
  const hints = ['To be written down, your recording goes to OpenRouter. You keep the sound, too.']
  if (hasOwnWindow() && 'standalone' in navigator) hints.push('Keep this app open while you talk.')
  try {
    const n = Number(localStorage.getItem(known) ?? 0)
    if (n < hints.length) localStorage.setItem(known, String(n + 1))
    return hints[n] ?? ''
  } catch {
    return hints[0]
  }
}
const says: Partial<Record<State, string>> = {
  paused: 'Paused.',
  interrupted: 'Something else is using the microphone.',
  cut: 'The recording was cut off.',
}

function show({ recorder }: Session, tip: string) {
  const { state = 'starting', seconds = 0, silent = false, unsaved = false } = recorder ?? {}
  const running = state === 'recording'
  const saved = unsaved
    ? 'It is not saved yet. Is there room left on this device?'
    : 'Everything so far is saved.'
  const text =
    state === 'starting'
      ? 'Waiting for the microphone…'
      : silent
        ? 'No sound is coming in. Is the microphone turned off?'
        : says[state]
          ? `${says[state]} ${saved}`
          : unsaved
            ? saved
            : tip
  bar?.show({ seconds, running, ready: !!recorder, says: text })
}

/** Start with a voice message. Nothing may come before the question for the microphone. */
export async function talk(editor: PluginEditor) {
  if (session) return
  if (!canRecord()) return editor.notify('This browser cannot record.')
  const mine: Session = { goOn: hold() }
  const here = () => session === mine
  const draw = () => void (here() && show(mine, tip))
  keepQuiet(true)
  const start = performance.now()
  const starting = record(editor, { state: draw, level: (level) => bar?.level(level) })
  const tip = hint()
  const from = document.activeElement
  mine.clock = setInterval(draw, 250)
  turn(mine)
  draw()
  // The button that began it may be gone.
  if (from instanceof HTMLElement && from !== document.body && !from.offsetParent) bar?.focus()
  try {
    const recorder = await starting
    // Someone may not have waited for the microphone.
    if (!here()) return void forget(editor, mine, await recorder.end())
    mine.recorder = recorder
    draw()
  } catch (error) {
    mine.goOn()
    if (!here()) return
    leave(editor)
    editor.notify(whyNot(error, performance.now() - start < 300, app()))
  }
}
const app = () => (hasOwnWindow() ? (isAppleTouch(navigator) ? 'apple' : 'other') : undefined)
/** Put the bar away and return what it was about. */
function leave(editor: PluginEditor) {
  const old = session
  const focused = bar?.hide()
  turn(undefined)
  // Without its button, the focus would be nowhere.
  if (focused && document.activeElement === document.body) editor.focus()
  return old
}

/** Pause, or go on. */
export async function pause(editor: PluginEditor) {
  const { recorder } = session ?? {}
  if (!recorder) return
  if (recorder.state === 'recording') return recorder.pause()
  try {
    await recorder.resume()
  } catch (error) {
    editor.notify(whyNot(error, false, app()))
  }
}
export async function done(editor: PluginEditor) {
  const old = leave(editor)
  if (!old?.recorder) return
  const { recorder, goOn } = old
  const voices = await recorder.end()
  goOn()
  const paths = voices.map(({ path }) => path)
  if (recorder.lost.length) offer(editor, recorder.lost)
  else if (!paths.length) editor.notify('Nothing recorded. Tap the microphone, speak, then tap Done.')
  await writeDown(editor, ...paths)
}
/** The only copy of a recording is in this page, so this stays until someone has read it. */
function offer(editor: PluginEditor, lost: Lost[]) {
  const root = document.createElement('div')
  const why = document.createElement('p')
  why.role = 'status'
  why.append(`${explain(lost[0].error)} If you close this window, the recording is gone.`)
  function button(label: string, className: string, run: () => void) {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = className + ' wide'
    el.append(label)
    el.onclick = run
    return el
  }
  const again = button('Try again', 'accent', async () => {
    again.disabled = true
    try {
      for (const { save } of lost) await save()
      close()
      await writeDown(editor, ...lost.map(({ path }) => path))
    } catch (error) {
      why.textContent = `It still does not work. ${explain(error)} Save it as a file to keep it.`
      again.disabled = false
    }
  })
  const file = button('Save it as a file', 'outline', () => {
    for (const { path, pieces } of lost) {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob(pieces, { type: pieces[0]?.type }))
      link.download = path.split('/').at(-1)!
      link.click()
    }
  })
  root.append(why, again, file)
  const close = editor.dialog('Your recording is not saved', root)
}
export async function discard(editor: PluginEditor) {
  const old = leave(editor)
  if (old?.recorder) await forget(editor, old, await old.recorder.end())
}
/** Delete recordings, and keep them at hand for whoever wants them back. */
async function forget(editor: PluginEditor, { goOn }: Session, voices: Voice[]) {
  try {
    await remove(editor, voices)
  } finally {
    goOn()
    // Others may have come in the meantime.
    void writeDown(editor)
  }
}
async function remove(editor: PluginEditor, voices: Voice[]) {
  if (!voices.length) return
  const { get, sound, remove, save } = editor.recordings
  const old = await Promise.all(
    voices.map(async ({ path }) => ({
      one: get(path)!,
      sound: await (await sound(path))!.arrayBuffer(),
    })),
  )
  for (const { path } of voices) await remove(path)
  editor.notify('Recording discarded.', {
    label: 'Undo',
    async run() {
      for (const { one, sound } of old) await save(one, sound)
      await writeDown(editor, ...voices.map(({ path }) => path))
    },
  })
}

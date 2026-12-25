import type { PluginEditor } from '../../core/pluginEditor'
import { duration } from '../../notebook/voice'
import { icon, type Icon } from '../../ui/icons'

/** What the bar says about a recording. */
export type Look = {
  seconds: number
  /** Sound comes in right now. */
  running: boolean
  /** What someone should know, or an empty text. */
  says: string
  /** There is something to pause or to go on with. */
  ready: boolean
}
type Actions = { discard: () => void; pause: () => void; done: () => void }

const gap = 4
/** A line that moves with the voice, the latest at the right. */
function wave() {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  const levels: number[] = []
  let [peak, count] = [0, 0]
  function draw() {
    const { clientWidth: width, clientHeight: height } = canvas
    const scale = devicePixelRatio
    if (canvas.width !== width * scale) canvas.width = width * scale
    if (canvas.height !== height * scale) canvas.height = height * scale
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.clearRect(0, 0, width, height)
    context.fillStyle = getComputedStyle(canvas).color
    const room = Math.floor(width / gap)
    for (let i = 0; i < room; i++) {
      const tall = Math.max(2, (levels.at(i - room) ?? 0) * height)
      context.fillRect(i * gap, (height - tall) / 2, 2, tall)
    }
  }
  return {
    canvas,
    draw,
    /** This comes twenty times in a second, and every other time is enough. */
    add(level: number) {
      // Speech is in the upper half, and quiet rooms should look quiet.
      peak = Math.max(peak, Math.max(0, level - 0.25) / 0.75)
      if (++count % 2) return
      levels.push(peak)
      peak = 0
      if (levels.length > 1000) levels.splice(0, 500)
      draw()
    },
    clear() {
      levels.length = 0
      draw()
    },
  }
}

/** What someone sees while they talk. The note stays in view, and they can go on writing in it. */
export function recorderBar(editor: PluginEditor, { discard, pause, done }: Actions) {
  const bar = editor.bar('recorder', 'Voice message')
  function button(label: string, name: Icon, run: () => void) {
    const el = document.createElement('button')
    el.type = 'button'
    el.append(icon(name), label)
    // The keyboard stays in the note.
    el.onmousedown = (event) => event.preventDefault()
    el.onclick = run
    return el
  }
  const says = document.createElement('p')
  says.role = 'status'
  const time = document.createElement('time')
  // A screen reader would talk into the recording.
  time.setAttribute('aria-hidden', 'true')
  const line = wave()
  const live = document.createElement('div')
  live.className = 'recorder-live'
  live.append(document.createElement('i'), time, line.canvas)
  const hold = button('Pause', 'Pause', pause)
  const end = button('Done', 'Check', done)
  end.className = 'accent'
  const buttons = document.createElement('div')
  buttons.className = 'recorder-buttons'
  buttons.append(button('Discard', 'Trash2', discard), hold, end)
  bar.append(says, live, buttons)
  return {
    level: line.add,
    show({ seconds, running, says: text, ready }: Look) {
      if (bar.hidden) {
        bar.hidden = false
        line.clear()
      }
      bar.toggleAttribute('data-running', running)
      time.textContent = duration(Math.floor(seconds))
      if (says.textContent !== text) says.textContent = text
      const label = running || !ready ? 'Pause' : 'Continue'
      if (hold.lastChild!.textContent !== label)
        hold.replaceChildren(icon(running || !ready ? 'Pause' : 'Mic'), label)
      hold.disabled = end.disabled = !ready
    },
    /** Whoever began with a button that is gone now can go on with this one. */
    focus: () => end.focus({ preventScroll: true }),
    hide() {
      const { activeElement } = document
      bar.hidden = true
      return bar.contains(activeElement)
    },
  }
}

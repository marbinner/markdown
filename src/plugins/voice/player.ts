import { editorEvents } from '../../core/events'
import type { PluginEditor } from '../../core/pluginEditor'
import { explain, isBug, isOffline, logProblem } from '../../core/problems'
import { duration, saidAt, type Voice } from '../../notebook/voice'
import { setIcon } from '../../ui/icons'
import { barsPath } from './bars'
import './player.css'

// Only one voice message plays at a time. Its sound belongs to the page and not
// to a player, since a note or a list can draw its parts anew while someone
// listens. Every player of the same recording shows what goes on with it.

type Sound = {
  path: string
  audio: HTMLAudioElement
  /** The address of the sound in the memory of the page. */
  url?: string
  /** Whether to play it as soon as it is ready, and from where, in seconds. */
  play: boolean
  at: number
  /** Where to go once the browser has arrived where it is going now. */
  next?: number
  /** The browser has it and can play it. */
  ready: boolean
  /** Getting it takes so long that people should know. */
  slow: boolean
  /** Its real length, once the browser knows. */
  seconds: number
  /** Why nobody can hear it. */
  problem?: string
  end: AbortController
}
let sound: Sound | undefined

const missing = 'The sound is not here. It was deleted, or is still on its way.'
const strange = 'This browser cannot play this recording. Try another device.'
const offline = 'No internet connection. Try again later.'

/** How each player on the page draws itself. */
const drawings = new WeakMap<Element, () => void>()
const players = () => [...document.querySelectorAll<HTMLElement>('.voice-player')]
const tell = () => players().forEach((el) => drawings.get(el)?.())

function release({ audio, url, end }: Sound) {
  end.abort()
  audio.pause()
  audio.removeAttribute('src')
  // Without this, the browser keeps what it has of the sound.
  audio.load()
  if (url) URL.revokeObjectURL(url)
}
/** Stop what plays. With a path, only that recording. */
export function stopPlaying(path = sound?.path) {
  if (!sound || sound.path !== path) return
  release(sound)
  sound = undefined
  tell()
}

/** Someone records. */
let quiet = false
/** Play nothing, since it would be in the recording. On iPhones, only one of the two works. */
export function keepQuiet(on: boolean) {
  quiet = on
  if (on) stopPlaying()
}

const speeds = [1, 1.5, 2]
const speedKey = () => 'folio:' + import.meta.env.BASE_URL + 'voice-speed'
let speed = 0
function currentSpeed() {
  try {
    speed ||= Number(localStorage.getItem(speedKey()))
  } catch {
    // Without storage, it only lasts as long as the page.
  }
  if (!speeds.includes(speed)) speed = 1
  return speed
}
function nextSpeed() {
  speed = speeds[(speeds.indexOf(currentSpeed()) + 1) % speeds.length]
  try {
    localStorage.setItem(speedKey(), String(speed))
  } catch {
    // The same here.
  }
  if (sound) setSpeed(sound.audio)
  tell()
}
function setSpeed(audio: HTMLAudioElement) {
  audio.defaultPlaybackRate = audio.playbackRate = currentSpeed()
}

/** Resolves when the browser knows this sound, and rejects if it cannot play it. */
function open(audio: HTMLAudioElement, url: string) {
  return new Promise<void>((resolve, reject) => {
    audio.addEventListener('loadedmetadata', () => resolve(), { once: true })
    audio.addEventListener('error', () => reject(new Error(strange)), { once: true })
    audio.src = url
    audio.load()
  })
}
/**
 * Chrome and Safari only know how long what they have recorded is once they have
 * seen its end. The sound may stay there.
 */
async function lengthOf(audio: HTMLAudioElement) {
  if (!Number.isFinite(audio.duration)) {
    await new Promise<void>((resolve) => {
      const check = () => !audio.seeking && Number.isFinite(audio.duration) && resolve()
      for (const type of ['durationchange', 'seeked']) audio.addEventListener(type, check)
      setTimeout(resolve, 3000)
      audio.currentTime = 1e7
    })
  }
  return Number.isFinite(audio.duration) ? audio.duration : 0
}

/** Stop when the window or the note with this player goes away, but not when it is only drawn anew. */
function untilGone(el: HTMLElement, path: string, signal: AbortSignal) {
  const dialog = !!el.closest('dialog')
  const isThere = () =>
    players().some((one) => one.dataset.path === path && (!dialog || one.closest('dialog[open]')))
  // Whatever else happens at that moment comes first.
  const check = () =>
    setTimeout(() => {
      if (!signal.aborted && !isThere()) stopPlaying()
    })
  if (dialog) document.addEventListener('close', check, { capture: true, signal })
  else signal.addEventListener('abort', editorEvents.on('note.opened', check))
}

async function load(editor: PluginEditor, path: string, el: HTMLElement, play: boolean, at: number) {
  stopPlaying()
  const audio = new Audio()
  // Safari only plays what someone has just asked for. It remembers this for the sound to come.
  audio.load()
  const end = new AbortController()
  const { signal } = end
  const mine: Sound = { path, audio, play, at, ready: false, slow: false, seconds: 0, end }
  sound = mine
  untilGone(el, path, signal)
  const slow = setTimeout(() => {
    mine.slow = true
    tell()
  }, 300)
  tell()
  try {
    const gone = editor.recordings.get(path)?.state === 'deleted'
    const blob = gone ? undefined : await editor.recordings.sound(path)
    if (signal.aborted) return
    if (!blob) throw new Error(missing)
    mine.url = URL.createObjectURL(blob)
    await open(audio, mine.url)
    const known = editor.recordings.get(path)?.seconds
    if (!known || Number.isFinite(audio.duration)) mine.seconds = await lengthOf(audio)
    if (signal.aborted) return
    if (!known && mine.seconds) void editor.recordings.update(path, { seconds: mine.seconds })
    setSpeed(audio)
    audio.addEventListener('seeked', () => arrived(mine), { signal })
    if (audio.currentTime !== mine.at) go(mine, mine.at)
    mine.ready = true
    for (const type of ['play', 'pause', 'timeupdate', 'seeked'])
      audio.addEventListener(type, tell, { signal })
    audio.addEventListener('error', () => fail(mine, new Error(strange)), { signal })
    audio.addEventListener(
      'ended',
      () => {
        // On iPhones, the next recording is silent if a sound has ended by itself.
        audio.pause()
        go(mine, 0)
      },
      { signal },
    )
    if (mine.play) begin(mine)
  } catch (error) {
    fail(mine, error)
  } finally {
    clearTimeout(slow)
    mine.slow = false
    tell()
  }
}
/** Two moves at once can leave Chrome silent for good, so the next one waits. */
function go(mine: Sound, seconds: number) {
  const { audio } = mine
  // Firefox gives up on some sounds at their very end.
  const last = Number.isFinite(audio.duration) ? audio.duration - 0.05 : Infinity
  const to = Math.max(0, Math.min(seconds, last))
  if (audio.seeking) mine.next = to
  else audio.currentTime = to
}
function arrived(mine: Sound) {
  // The browser can tell of the move before this one a little late.
  if (mine.next === undefined || mine.audio.seeking) return
  mine.audio.currentTime = mine.next
  mine.next = undefined
  if (mine.play) begin(mine)
}
function begin(mine: Sound) {
  mine.play = false
  mine.audio.play().catch((error) => {
    // Someone stopped it at the same moment, or Safari wants another press.
    if (!['AbortError', 'NotAllowedError'].includes(error?.name)) fail(mine, new Error(strange))
  })
}
function fail(mine: Sound, error: unknown) {
  if (mine.end.signal.aborted) return
  if (isBug(error)) logProblem('A voice message could not play', error)
  release(mine)
  mine.problem = isOffline(error) ? offline : explain(error)
  mine.ready = false
  tell()
}

/** Lengths and levels can come later, such as from another window. Each plugin has an editor of its own. */
const followed = new WeakSet<PluginEditor>()
function follow(editor: PluginEditor) {
  if (followed.has(editor)) return
  followed.add(editor)
  editor.recordings.watch(tell)
  editor.recordings.ready().then(tell, (error) => logProblem('Recordings could not be read', error))
}

function button(className: string, run: () => void) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = className
  el.onclick = run
  return el
}
function drawing(className: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', className)
  svg.setAttribute('aria-hidden', 'true')
  // The bars come closer to each other when the speed appears beside them.
  svg.setAttribute('preserveAspectRatio', 'none')
  svg.append(document.createElementNS(svg.namespaceURI, 'path'))
  return svg
}
// Making one of these takes far longer than using it.
let written: Intl.DateTimeFormat | undefined
/** When someone said it, in words. */
export function whenSaid(path: string) {
  const time = saidAt(path)
  written ??= new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' })
  return time && written.format(time)
}

/**
 * A row in which people can hear a voice message. It can stand in a note or in
 * a dialog, and the sound ends together with them. Whoever shows it elsewhere
 * calls `stopPlaying` in the end.
 */
export function player(editor: PluginEditor, { path, seconds }: Voice): HTMLElement {
  const own = () => (sound?.path === path ? sound : undefined)
  const length = () => editor.recordings.get(path)?.seconds || own()?.seconds || seconds
  /** Where someone who moves the sound is right now. */
  let drag: number | undefined
  function position() {
    const mine = own()
    return drag ?? (mine?.ready ? (mine.next ?? mine.audio.currentTime) : (mine?.at ?? 0))
  }

  const el = document.createElement('div')
  el.className = 'voice-player'
  el.dataset.path = path
  el.role = 'group'
  el.ariaLabel = ['Voice message', whenSaid(path)].filter(Boolean).join(', ')
  const main = button('voice-play', toggle)
  const line = document.createElement('div')
  line.className = 'voice-line'
  line.role = 'slider'
  line.tabIndex = 0
  line.ariaLabel = 'Position'
  line.ariaValueMin = '0'
  const [rest, done] = [drawing('voice-rest'), drawing('voice-done')]
  line.append(rest, done)
  const time = document.createElement('span')
  time.className = 'voice-time'
  const fast = button('voice-speed', nextSpeed)
  // It is there all the time, so that screen readers say what it says.
  const problem = document.createElement('span')
  problem.className = 'voice-problem'
  problem.role = 'status'
  el.append(main, line, time, fast, problem)

  function toggle() {
    if (quiet) return editor.notify('Finish your recording first. Then you can listen.')
    const mine = own()
    if (!mine || mine.problem) return void load(editor, path, el, true, mine?.at ?? 0)
    if (mine.ready) {
      const { audio } = mine
      if (!audio.paused) audio.pause()
      else {
        // At its end, it starts again.
        if (length() && position() > length() - 0.2) go(mine, 0)
        // On its way to the end, it would stop there right away.
        if (mine.next === undefined) begin(mine)
        else mine.play = true
      }
    } else if (mine.play) stopPlaying()
    else mine.play = true
    tell()
  }
  /** Moving neither starts nor stops it. */
  function moveTo(seconds: number) {
    const to = Math.max(0, Math.min(seconds, length()))
    const mine = own()
    if (!mine || mine.problem) return void load(editor, path, el, false, to)
    mine.at = to
    if (mine.ready) go(mine, to)
    tell()
  }

  const placeOf = ({ clientX }: PointerEvent) => {
    const { left, width } = line.getBoundingClientRect()
    return Math.max(0, Math.min((clientX - left) / width, 1)) * length()
  }
  line.onpointerdown = (event) => {
    if (event.button || !length()) return
    line.setPointerCapture(event.pointerId)
    drag = placeOf(event)
    draw()
  }
  line.onpointermove = (event) => {
    if (drag === undefined) return
    drag = placeOf(event)
    draw()
  }
  line.onpointerup = () => {
    const to = drag
    drag = undefined
    if (to !== undefined) moveTo(to)
  }
  // The finger scrolls the page instead.
  line.onpointercancel = () => {
    drag = undefined
    draw()
  }
  line.onkeydown = (event) => {
    const { key, ctrlKey, altKey, metaKey } = event
    if (ctrlKey || altKey || metaKey) return
    const step = length() < 20 ? 1 : 5
    const by = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[key]
    if (by) moveTo(position() + by)
    else if (key === 'Home') moveTo(0)
    else if (key === 'End') moveTo(length())
    else if (key === ' ') toggle()
    else return
    event.preventDefault()
  }

  let width = 0
  let bars: { levels?: readonly number[]; width: number } | undefined
  function drawBars() {
    const { levels } = editor.recordings.get(path) ?? {}
    if (!width || (bars && bars.levels === levels && bars.width === width)) return
    bars = { levels, width }
    const d = barsPath(levels ?? [], width, 24)
    for (const svg of [rest, done]) {
      svg.setAttribute('viewBox', `0 0 ${width} 24`)
      svg.firstElementChild!.setAttribute('d', d)
    }
    line.classList.toggle('plain', !levels?.length)
  }
  new ResizeObserver(() => {
    width = line.clientWidth + fast.offsetWidth
    drawBars()
  }).observe(el)

  function draw() {
    const mine = own()
    const all = length()
    const now = Math.min(position(), all || Infinity)
    // The end is a moment before the last one, see above.
    const second = Math.floor(all && all - now < 0.1 ? all : now)
    const on = !!mine && !mine.problem && (mine.ready ? !mine.audio.paused : mine.play)
    el.classList.toggle('loading', !!mine?.slow)
    el.classList.toggle('playing', on && mine.ready && drag === undefined)
    el.classList.toggle('started', !!mine?.ready)
    el.classList.toggle('failed', !!mine?.problem)
    const does = mine?.slow ? 'Stop loading' : on ? 'Pause' : 'Play'
    if (main.ariaLabel !== does) {
      main.ariaLabel = does
      setIcon(main, on ? 'Pause' : 'Play')
    }
    // Screen readers say it again each time that someone sets it.
    if (problem.textContent !== (mine?.problem ?? '')) problem.textContent = mine?.problem ?? ''
    time.textContent = mine?.slow ? '…' : on || now ? duration(second) : all ? duration(all) : ''
    time.style.minWidth = duration(all).length + 'ch'
    fast.textContent = currentSpeed() + '×'
    fast.ariaLabel = `Speed ${currentSpeed()}×`
    fast.disabled = !mine?.ready
    done.style.clipPath = `inset(0 ${100 - (all ? (100 * now) / all : 0)}% 0 0)`
    line.ariaValueMax = String(Math.round(all))
    line.ariaValueNow = String(second)
    line.ariaValueText = duration(second) + (all ? ' of ' + duration(all) : '')
    drawBars()
  }
  drawings.set(el, draw)
  follow(editor)
  draw()
  return el
}

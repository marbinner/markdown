import type { PluginEditor } from '../../core/pluginEditor'
import { explain, logProblem } from '../../core/problems'
import { saidAt, type Voice } from '../../notebook/voice'

// Nobody wants to say something twice. What someone says is saved every second,
// and a phone that takes the microphone away only ends this part of it.

/** The first one that a browser knows. Opus is smaller, and older iPhones only have AAC. */
const types = [
  'audio/webm;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
]
const constraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
}
/** A longer one goes on in the next recording, since models only take so much at once. */
const longest = 40 * 60
/** An accidental tap is shorter than any word. */
export const shortest = 0.7
/** How many seconds without any sound mean that something is wrong. */
const patience = 4

export type State =
  | 'starting'
  | 'recording'
  | 'paused'
  /** A call or another app has the microphone. It may come back by itself. */
  | 'interrupted'
  /** The phone has ended it. Whoever goes on begins with another part. */
  | 'cut'
  | 'ended'

type Hears = {
  state: (state: State) => void
  /** Hears how loud it is from 0 to 1, many times in a second. */
  level: (level: number) => void
}
export type Recorder = {
  readonly state: State
  /** How long someone has been talking so far, in seconds. */
  readonly seconds: number
  /** Whether the microphone gives nothing at all, as if it were turned off. */
  readonly silent: boolean
  /** Whether this device has not saved all of it, such as for lack of room. */
  readonly unsaved: boolean
  /** The parts that are only in this page. */
  readonly lost: Lost[]
  pause: () => void
  /** Go on after a pause, or after the phone has ended the last part. */
  resume: () => Promise<void>
  /** Save everything. Returns the parts in their order. */
  end: () => Promise<Voice[]>
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const canRecord = () =>
  !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder === 'function'

const powerOf = (samples: Float32Array) =>
  samples.reduce((sum, value) => sum + value * value, 0) / samples.length
/** Loudness from 0 to 1, where 0 is as quiet as a room at night. */
export const loudness = (power: number) =>
  Math.min(1, Math.max(0, 1 + (10 * Math.log10(power || 1e-9)) / 60))
/** Make a list shorter, and keep the loudest of what falls together. */
export function shorten(levels: readonly number[], length: number) {
  if (levels.length <= length) return levels.map((level) => Math.round(level * 100) / 100)
  return Array.from({ length }, (_, i) => {
    const from = Math.floor((i * levels.length) / length)
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / length))
    return Math.round(Math.max(...levels.slice(from, to)) * 100) / 100
  })
}

/** Know how loud it is. A recording goes on without it. */
function meter(hear: (power: number) => void) {
  let context: AudioContext | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  try {
    // An iPhone only allows this right after a tap, before the question for the microphone.
    context = new AudioContext()
    void context.resume().catch(() => {})
  } catch {
    // There is no line that moves then.
  }
  return {
    listen(stream: MediaStream) {
      clearInterval(timer)
      try {
        const analyser = new AnalyserNode(context!, { fftSize: 1024 })
        context!.createMediaStreamSource(stream).connect(analyser)
        const samples = new Float32Array(analyser.fftSize)
        let ticks = 0
        timer = setInterval(() => {
          if (context!.state !== 'running') {
            if (ticks++ % 20 === 0) void context!.resume().catch(() => {})
            return
          }
          analyser.getFloatTimeDomainData(samples)
          hear(powerOf(samples))
        }, 50)
      } catch {
        // The same as above.
      }
    },
    close() {
      clearInterval(timer)
      void context?.close().catch(() => {})
    },
  }
}

/** One recording, from the first sound to the file. */
function begin(editor: PluginEditor, stream: MediaStream, stopped: () => void) {
  const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type))
  const audioBitsPerSecond = mimeType?.includes('opus') ? 32000 : 64000
  const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond })
  // Nothing may come between the microphone and this, or an iPhone can stay silent.
  recorder.start(1000)
  let since: number | undefined = performance.now()
  let [before, size] = [0, 0]
  const levels: number[] = []
  const pieces: Blob[] = []
  const seconds = () => (before + (since === undefined ? 0 : performance.now() - since)) / 1000
  const news = () => ({ seconds: seconds(), size, levels: shorten(levels, 120) })
  /** When the last sound came, on the clock that stands still during a pause. */
  let last = 0
  const kept = editor.recordings.begin(new Date(), recorder.mimeType || mimeType || '')
  let saving: Promise<unknown> = Promise.resolve()
  let unsaved: unknown
  recorder.ondataavailable = ({ data }) => {
    if (!data.size) return
    last = seconds()
    size += data.size
    pieces.push(data)
    const now = news()
    saving = saving
      .then(async () => (await kept).add(data, now))
      .then(
        () => (unsaved = undefined),
        // It is here all the same. The next one takes it along, or the end does.
        (error) => (unsaved = error),
      )
  }
  recorder.onerror = (event) => logProblem('The recorder failed', (event as ErrorEvent).error ?? event)
  let ending = false
  recorder.onstop = () => ending || stopped()
  function hold() {
    if (since === undefined) return
    before += performance.now() - since
    since = undefined
  }
  return {
    recorder,
    seconds,
    unsaved: () => !!unsaved,
    /** For how long no sound has come. */
    waiting: () => (since === undefined ? 0 : seconds() - last),
    level: (level: number) => void (since !== undefined && levels.push(level)),
    /** Have everything so far saved right away. */
    flush() {
      if (recorder.state !== 'inactive') recorder.requestData()
    },
    /** The clock stands still while nothing is recorded. */
    hold,
    go() {
      since ??= performance.now()
      last = seconds()
    },
    async end(): Promise<Voice | Lost | undefined> {
      hold()
      if (recorder.state !== 'inactive') {
        ending = true
        const done = new Promise((resolve) => (recorder.onstop = resolve))
        recorder.stop()
        // An iPhone can forget to say so. All but the last second is here then.
        await Promise.race([done, wait(3000)])
      }
      const { path, end } = await kept
      async function save() {
        const sound = await new Blob(pieces).arrayBuffer()
        const time = saidAt(path)?.getTime() ?? Date.now()
        await editor.recordings.save({ path, time, ...news(), state: 'waiting' }, sound)
      }
      try {
        await saving
        if (!size || seconds() < shortest) {
          // There is nothing to lose, not even on a device without room.
          await editor.recordings.remove(path).catch(() => {})
          return undefined
        }
        if (unsaved) await save()
        else await editor.recordings.finish(path, news())
        return { path, seconds: seconds() }
      } catch (error) {
        logProblem('A recording could not be saved', error)
        return { path, pieces, error: unsaved ?? error, save }
      } finally {
        end()
      }
    },
  }
}

/** This device has no room for it, but as long as the page is open, it is not gone. */
export type Lost = { path: string; pieces: Blob[]; error: unknown; save: () => Promise<void> }

/** Start right away. Call it from a tap, and ask for nothing else before. */
export async function record(editor: PluginEditor, hears: Hears): Promise<Recorder> {
  let state: State = 'starting'
  let stream: MediaStream | undefined
  let part: ReturnType<typeof begin> | undefined
  const parts: Promise<Voice | Lost | undefined>[] = []
  const lost: Lost[] = []
  /** The seconds of the parts that are over. */
  let before = 0
  /** How long there has been no sound at all. */
  let quiet = 0
  const turn = (next: State) => {
    if (state === next || state === 'ended') return
    state = next
    hears.state(next)
  }
  const levels = meter((power) => {
    // Even the quietest room is louder than a microphone that is turned off.
    quiet = power > 1e-9 ? 0 : quiet + 0.05
    const level = loudness(power)
    part?.level(level)
    hears.level(state === 'recording' ? level : 0)
  })
  /** End this part, whoever goes on begins another one. */
  function finish() {
    if (!part) return
    before += part.seconds()
    keep(part.end())
    part = undefined
  }
  function keep(ending: Promise<Voice | Lost | undefined>) {
    parts.push(ending)
    void ending.then((one) => one && 'pieces' in one && lost.push(one))
  }
  function release() {
    stream?.getTracks().forEach((track) => track.stop())
    stream = undefined
  }
  async function cut() {
    if (!part || state === 'ended') return
    finish()
    turn('cut')
    // Whoever stops the microphone first can lose the last words in Safari.
    await parts.at(-1)
    if (state === 'cut') release()
  }
  async function open() {
    const next = await navigator.mediaDevices.getUserMedia({ audio: constraints })
    if (state === 'ended') return next.getTracks().forEach((track) => track.stop())
    stream = next
    part = begin(editor, next, cut)
    quiet = 0
    turn('recording')
    levels.listen(next)
    const [track] = next.getAudioTracks()
    track.onended = cut
    track.onmute = () => {
      if (state !== 'recording' || stream !== next) return
      part?.flush()
      part?.hold()
      turn('interrupted')
    }
    track.onunmute = () => {
      if (state !== 'interrupted' || stream !== next) return
      part?.go()
      turn('recording')
    }
  }
  // Without a word from the phone, the sound can still have ended.
  const watch = setInterval(() => {
    if (state !== 'recording' || !part || document.hidden) return
    if (part.waiting() > patience) return void cut()
    if (part.seconds() < longest || !stream) return
    const old = part
    before += old.seconds()
    part = begin(editor, stream, cut)
    keep(old.end())
  }, 500)
  let light: WakeLockSentinel | undefined
  /** The screen stays on, since a phone that locks itself can end the recording. */
  async function stayOn() {
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (state === 'ended') return void lock.release()
      light = lock
    } catch {
      // Some phones don’t do that to save power.
    }
  }
  const stop = new AbortController()
  const { signal } = stop
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) part?.flush()
      else void stayOn()
    },
    { signal },
  )
  window.addEventListener('pagehide', () => part?.flush(), { signal })
  async function close() {
    state = 'ended'
    stop.abort()
    clearInterval(watch)
    const all = await Promise.all(parts)
    release()
    levels.close()
    void light?.release().catch(() => {})
    return all.flatMap((one) => (one && !('pieces' in one) ? one : []))
  }

  try {
    await open()
  } catch (error) {
    await close()
    throw error
  }
  void stayOn()
  return {
    get state() {
      return state
    },
    get seconds() {
      return before + (part?.seconds() ?? 0)
    },
    get silent() {
      return state === 'recording' && quiet > patience
    },
    lost,
    get unsaved() {
      return lost.length > 0 || !!part?.unsaved()
    },
    pause() {
      if (state !== 'recording' && state !== 'interrupted') return
      part?.flush()
      part?.recorder.pause()
      part?.hold()
      turn('paused')
    },
    async resume() {
      if (state === 'paused' && part?.recorder.state === 'paused') {
        part.recorder.resume()
        part.go()
        turn('recording')
        return
      }
      // The phone can take a moment to give the microphone, and a second tap would ask for another one.
      if (state === 'starting' || state === 'recording' || state === 'ended') return
      finish()
      release()
      turn('starting')
      try {
        await open()
      } catch (error) {
        turn('cut')
        throw error
      }
    },
    end() {
      finish()
      turn('ended')
      return close()
    },
  }
}

/** Why there is no sound, and what helps. */
export function whyNot(
  error: unknown,
  /** Whether the answer came faster than anybody could give one. */
  quick: boolean,
  /** Whether this is an installed app, and on whose phone. */
  app?: 'apple' | 'other',
) {
  const { name = '' } = error instanceof Error ? error : {}
  if (name === 'NotFoundError') return 'This device has no microphone.'
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'Another app or a call is using the microphone. Try again when it is free.'
  if (name !== 'NotAllowedError' && name !== 'SecurityError')
    return 'The microphone does not work. ' + explain(error)
  // An installed app on an iPhone can lose the right to ask until it starts again.
  if (quick && app === 'apple')
    return 'The phone blocks the microphone. Close this app, open it again and try once more.'
  if (app)
    return 'The editor may not use the microphone. Allow it for this app in the settings of your device, then try again.'
  return 'The editor may not use the microphone. Allow it in the settings of your browser for this page, then try again.'
}

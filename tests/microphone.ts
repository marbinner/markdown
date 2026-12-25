import type { Page } from '@playwright/test'

// Not every browser has a microphone in tests. This one says a word every tenth
// of a second, and does what phones do to a recording.

declare global {
  interface Window {
    microphone: {
      /** How many people listen to it right now. */
      open: number
      asked: number
      /** Someone calls, or the call is over. */
      call: (on: boolean) => void
      /** The phone takes it away for good. */
      cut: () => void
      /** From now on, no sound comes in, and nobody says so. */
      fail: () => void
    }
  }
}

type Options = {
  /** The name of the error when the editor asks for the microphone. */
  refuse?: string
  /** It takes someone this long to allow it. */
  slow?: number
}
export async function fakeMicrophone(page: Page, options: Options = {}) {
  await page.addInitScript(({ refuse, slow = 0 }) => {
    let track: MediaStreamTrack | undefined
    let dead = false
    class Track extends EventTarget {
      onmute?: () => void
      onunmute?: () => void
      onended?: () => void
      live = true
      stop() {
        if (this.live) window.microphone.open--
        this.live = false
      }
    }
    class FakeRecorder {
      state = 'inactive'
      mimeType: string
      timer: number | undefined
      ondataavailable?: (event: { data: Blob }) => void
      onstop?: () => void
      constructor(_stream: MediaStream, { mimeType }: { mimeType: string }) {
        this.mimeType = mimeType
        window.addEventListener('microphone-cut', () => this.stop())
      }
      static isTypeSupported = (type: string) => type.includes('mp4')
      say(word = 'la ') {
        if (this.state !== 'inactive') this.ondataavailable?.({ data: new Blob([word]) })
      }
      start() {
        this.state = 'recording'
        this.timer = window.setInterval(() => this.state === 'recording' && !dead && this.say(), 100)
      }
      requestData() {
        this.say('')
      }
      pause() {
        this.state = 'paused'
      }
      resume() {
        this.state = 'recording'
      }
      stop() {
        if (this.state === 'inactive') return
        clearInterval(this.timer)
        setTimeout(() => {
          this.say('end')
          this.state = 'inactive'
          this.onstop?.()
        })
      }
    }
    window.microphone = {
      open: 0,
      asked: 0,
      call: (on) => (on ? track?.onmute : track?.onunmute)?.call(track!, new Event('mute')),
      cut() {
        window.dispatchEvent(new Event('microphone-cut'))
        track?.onended?.(new Event('ended'))
      },
      fail: () => (dead = true),
    }
    const getUserMedia = async () => {
      window.microphone.asked++
      await new Promise((resolve) => setTimeout(resolve, slow))
      if (refuse) throw new DOMException('No', refuse)
      window.microphone.open++
      dead = false
      const next = new Track() as unknown as MediaStreamTrack
      track = next
      return { getTracks: () => [next], getAudioTracks: () => [next] }
    }
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
    Object.assign(window, { MediaRecorder: FakeRecorder })
  }, options)
}

export const speechUrl = 'https://openrouter.ai/api/v1/audio/transcriptions'
/** What a speech model answers, one after the other. A number is the status of an error. */
export async function speechModel(page: Page, answers: (string | number | Promise<string>)[]) {
  const heard: { model: string; format: string; sound: string }[] = []
  await page.route(speechUrl, async (route) => {
    const { model, input_audio } = route.request().postDataJSON()
    const sound = Buffer.from(input_audio.data, 'base64').toString()
    heard.push({ model, format: input_audio.format, sound })
    const answer = await (answers.shift() ?? 400)
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (typeof answer === 'string')
      return route.fulfill({ headers, json: { text: answer, usage: { cost: 0.0001 } } })
    if (!answer) return route.abort()
    await route.fulfill({ headers, status: answer, json: { error: { code: answer, message: 'No' } } })
  })
  return heard
}
/** Every recording that is saved, with its sound. */
export const recordings = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:' + location.pathname + ':recordings')
      request.onsuccess = () => resolve(request.result)
    })
    const all = <T>(name: string) =>
      new Promise<T[]>((resolve) => {
        const request = db.transaction(name).objectStore(name).getAll()
        request.onsuccess = () => resolve(request.result)
      })
    const [list, sounds] = [
      await all<{ path: string; state: string; seconds: number; problem?: string }>('list'),
      await all<ArrayBuffer>('sounds'),
    ]
    db.close()
    return { list, sounds: sounds.map((sound) => new TextDecoder().decode(sound)) }
  })

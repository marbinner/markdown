import type { Usage } from '@earendil-works/pi-ai'
import { endFor, typeOf } from '../notebook/voice.ts'

// OpenRouter hands a recording to a model that writes down what someone says.

const address = 'https://openrouter.ai/api/v1/audio/transcriptions'
/** The second one belongs to another company, and steps in when the first one has a problem. */
export const speechModels = ['elevenlabs/scribe-v3', 'openai/gpt-transcribe'] as const

const reasons: Record<number, string> = {
  401: 'OpenRouter does not accept your key.',
  402: 'Your credit at OpenRouter is used up.',
  403: 'OpenRouter refused. Your key may have reached its limit.',
  408: 'OpenRouter took too long to answer.',
  413: 'It is too long.',
  429: 'OpenRouter is busy.',
}
/** OpenRouter or a model could not do it. The message is for people. */
export class SpeechError extends Error {
  /** What OpenRouter answered, or 0 without an answer. */
  readonly status: number
  /** How many seconds OpenRouter wants to have a rest. */
  readonly rest: number
  constructor(status: number, detail = '', rest = 0) {
    super(
      reasons[status] ??
        (status
          ? `OpenRouter: ${detail.slice(0, 300).replace(/\.$/, '') || 'error ' + status}.`
          : 'OpenRouter did not answer.'),
    )
    this.status = status
    this.rest = rest
  }
  /** Whether the same recording can go through later, without anyone doing something. */
  get passes() {
    return !this.status || this.status === 408 || this.status === 429 || this.status >= 500
  }
}

type Job = {
  /** Its name tells the type. */
  path: string
  sound: ArrayBuffer
  apiKey: string
  /** One that someone has chosen, which goes first. */
  model?: string
  signal?: AbortSignal
}
export type Spoken = { text: string; model: string; usage?: Usage }

function base64(data: Uint8Array) {
  let text = ''
  for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(text)
}

const sounds =
  'applause|background noise|blank_audio|breathing|clears throat|coughs?|coughing|inaudible|laughs|laughter|laughing|music|no speech|noise|pause|sighs?|silence|sneezes|speaking [a-z ]+|static|wind'
/** What Whisper says when nobody does. */
const invented =
  /^(?:thank you|thanks for watching|thank you for watching|you|bye|subtitles by .*|untertitel (?:von|der|im auftrag) .*|vielen dank)[.!]*$/i
/** Models put sounds into brackets, and some make up words where there are none. */
export function spokenText(raw: string, model = '') {
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(new RegExp(`[[(]\\s*(?:${sounds})\\s*[\\])]`, 'gi'), ' ')
    .replace(/[ \t]+/g, ' ')
    // What it says is one paragraph, so that it ends where something else begins.
    .replace(/\s*\n\s*/g, '\n')
    .trim()
  return !/[\p{L}\d]/u.test(text) || (/whisper/.test(model) && invented.test(text)) ? '' : text
}

function spent(answer: { cost?: unknown; input_tokens?: unknown; output_tokens?: unknown } = {}) {
  const number = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0)
  const [cost, input, output] = [answer.cost, answer.input_tokens, answer.output_tokens].map(number)
  if (!cost && !input) return undefined
  return {
    input,
    output,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: input + output,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost, totalFromProvider: true },
  } as unknown as Usage
}

async function ask(body: string, apiKey: string, signal?: AbortSignal) {
  // The model has a minute, and a slow connection needs time for the way there.
  const patience = AbortSignal.timeout(90000 + Math.ceil(body.length / 20))
  let response: Response
  try {
    response = await fetch(address, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      credentials: 'omit',
      body,
      signal: signal && AbortSignal.any ? AbortSignal.any([signal, patience]) : (signal ?? patience),
    })
  } catch (error) {
    signal?.throwIfAborted()
    throw new SpeechError(patience.aborted ? 408 : 0)
  }
  const text = await response.text().catch(() => '')
  let answer
  try {
    answer = JSON.parse(text)
  } catch {
    answer = undefined
  }
  if (response.ok && answer && typeof answer.text === 'string') return answer
  // Some problems come with a status that says that all is well.
  const { message, code } = answer?.error ?? {}
  const status = response.ok ? Number(code) || 502 : response.status
  const detail = typeof message === 'string' ? message : ''
  throw new SpeechError(status, detail, Number(response.headers.get('Retry-After')) || 0)
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    })
  })

/** Write down what a recording says. The text is empty if nobody says anything. */
export async function writeDown({ path, sound, apiKey, model, signal }: Job): Promise<Spoken> {
  const models = [...new Set([model || speechModels[0], ...speechModels])]
  const input_audio = { data: base64(new Uint8Array(sound)), format: endFor(typeOf(path)) }
  let problem: unknown
  for (const model of models) {
    const body = JSON.stringify({ model, input_audio })
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const answer = await ask(body, apiKey, signal)
        return { text: spokenText(answer.text, model), model, usage: spent(answer.usage) }
      } catch (error) {
        if (!(error instanceof SpeechError)) throw error
        // The first model is the one that people want to hear of.
        problem ??= error
        // Without a connection, no other model helps. Nor does it without a key or money.
        if (!error.status || [401, 402, 403, 413].includes(error.status)) throw error
        if (!error.passes || attempt || error.rest > 20) break
        await wait(Math.max(1, error.rest) * 1000, signal)
      }
    }
  }
  throw problem
}

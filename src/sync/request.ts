import { NoteError } from './reconcile.ts'

export class SignInRequired extends Error {
  constructor() {
    super('GitHub rejected the credentials. Sign in again to resume sync.')
  }
}
/** Somebody else saved at the same moment. Look again and repeat. */
export class RemoteChanged extends Error {
  constructor() {
    super('The repository keeps changing. The next sync tries again.')
  }
}
export const clock = (time: number) =>
  new Date(time).toLocaleTimeString(undefined, { timeStyle: 'short' })
/** GitHub wants fewer requests for a while. */
export class Paused extends Error {
  until: number
  /** Whether GitHub said how long. */
  readonly known: boolean
  constructor(until: number, known: boolean) {
    super(`GitHub asked for a pause until ${clock(until)}. Try again then.`)
    this.until = until
    this.known = known
  }
}
export const statusOf = (error: unknown) => (error as { status?: number } | undefined)?.status

const refusals: Record<number, string> = {
  403: 'GitHub refused. Check that you may read and write the contents of this repository.',
  404: 'GitHub did not find it. Check the name of the repository and your access to it.',
  413: 'This note is too large for GitHub. Remove embedded images or split it.',
  422: 'GitHub rejected this note. Check its name, size and the repository rules.',
}
// Sending the same note again cannot fix these. Others may still go through.
const rejected = new Set([413, 422])

// GitHub answers 403 or 429 and says how long to wait, but browsers may hide one
// of the two places. Without a time, a minute is the least it asks for.
function pause({ status, headers }: Response, text: string) {
  if (status !== 403 && status !== 429 && status !== 503) return
  const seconds = Number(headers.get('Retry-After'))
  if (seconds > 0) return new Paused(Date.now() + seconds * 1000, true)
  const used = headers.get('X-RateLimit-Remaining') === '0'
  const reset = Number(headers.get('X-RateLimit-Reset')) * 1000
  // A wrong clock here must not stop the sync for longer than a limit can last.
  if (used && reset)
    return new Paused(Math.min(Math.max(reset, Date.now() + 60000), Date.now() + 3600000), true)
  if (status === 429 || /rate limit|abuse/i.test(text)) return new Paused(Date.now() + 60000, false)
  return undefined
}

export type Options = {
  method?: string
  body?: object
  /** How much will come back, in characters. */
  expected?: number
  /** Answers from before. GitHub says so if they still hold, which costs nothing. */
  known?: Map<string, { etag: string; json: unknown }>
  accept?: string
}
export async function request(
  token: string,
  path: string,
  { method = 'GET', body, expected = 0, known, accept = 'application/vnd.github+json' }: Options = {},
) {
  const payload = body && JSON.stringify(body)
  const before = known?.get(path)
  const headers: Record<string, string> = {
    Authorization: 'Bearer ' + token,
    Accept: accept,
  }
  if (before) headers['If-None-Match'] = before.etag
  const res = await fetch('https://api.github.com' + path, {
    method,
    cache: 'no-store',
    // GitHub moves the address of a renamed repository to its number. Only
    // reading follows, and never to another server.
    redirect: method === 'GET' ? 'follow' : 'error',
    credentials: 'omit',
    headers,
    body: payload,
    // Leave a note with embedded images enough time on a slow connection.
    signal: AbortSignal.timeout(20000 + Math.ceil((payload?.length ?? expected) / 50)),
  })
  if (res.status === 304 && before) return before.json
  if (!res.ok) {
    if (res.status === 401) throw new SignInRequired()
    const detail = await res.text().catch(() => '')
    const paused = pause(res, detail)
    if (paused) throw paused
    const text = refusals[res.status] || 'GitHub has a problem (' + res.status + '). Try again later.'
    const error = rejected.has(res.status) ? new NoteError(text) : new Error(text)
    throw Object.assign(error, { status: res.status, detail })
  }
  const json = await res.json()
  const etag = res.headers.get('ETag')
  if (known && etag) known.set(path, { etag, json })
  return json
}

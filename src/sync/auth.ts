import { base64url, credentials, type Access, type Session } from './github'
import { SignInRequired } from './request'
import { callbackUrl, clientId, signInService } from '../../worker/public'

const callback = location.origin + import.meta.env.BASE_URL
const gateway =
  import.meta.env.VITE_AUTH_URL?.replace(/\/$/, '') || (callback === callbackUrl ? signInService : '')
const client = import.meta.env.VITE_CLIENT_ID || clientId
export const configured = !!(gateway && client)

// GitHub can send people back into another tab, or into the installed app, so
// what they started with has to be there, too. Several sign-ins may be on their way.
const prefix = 'folio:' + import.meta.env.BASE_URL + 'sign-in:'
const patience = 3600000
type Started = {
  verifier: string
  time: number
  choose?: boolean
}
function started(state: string): Started | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(prefix + state) ?? 'null')
    if (Math.abs(Date.now() - saved?.time) < patience && typeof saved.verifier === 'string') return saved
  } catch {
    // Not one of ours.
  }
  return undefined
}
function tidy() {
  for (const key of Object.keys(localStorage))
    if (key.startsWith(prefix) && !started(key.slice(prefix.length))) localStorage.removeItem(key)
}

/** Go to GitHub. It sends the user back to this page. */
export async function login(choose = false) {
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  tidy()
  localStorage.setItem(prefix + state, JSON.stringify({ verifier, time: Date.now(), choose }))
  const query = new URLSearchParams({
    client_id: client,
    scope: 'offline_access',
    state,
    redirect_uri: callback,
    code_challenge: base64url(new Uint8Array(challenge)),
    code_challenge_method: 'S256',
  })
  location.assign('https://github.com/login/oauth/authorize?' + query)
}
class Unavailable extends Error {
  constructor() {
    super('GitHub sign-in does not work right now. Try again in a few minutes.')
  }
}
async function exchange(body: object) {
  const res = await fetch(gateway + '/token', {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    // GitHub takes each code and refresh token once. Do not give up on an answer early.
    signal: AbortSignal.timeout(60000),
  })
  if (res.status === 401) throw new SignInRequired()
  if (res.status >= 500) throw new Unavailable()
  if (!res.ok) throw new Error('GitHub did not accept this sign-in. Please sign in again.')
  const data = await res.json()
  if (!data.access_token) throw new Error('GitHub did not finish the sign-in. Sign in again.')
  return credentials(data)
}
type Return = {
  /** Whether the user wants to choose a repository again. */
  choose: boolean
  finish(): Promise<Access>
}
export class Cancelled extends Error {
  constructor() {
    super('You did not finish on GitHub. Nothing has changed.')
  }
}
/** What GitHub has just sent the user back with, taken out of the address. */
export function returned(): Return | undefined {
  const query = new URLSearchParams(location.search)
  const code = query.get('code')
  const error = query.get('error')
  // Someone comes from the page that installs the app. There is no sign-in to finish.
  const installed = query.has('setup_action') || query.has('installation_id')
  if (!code && !error && !installed) return
  history.replaceState(history.state, '', location.pathname + location.hash)
  const state = query.get('state') ?? ''
  const start = started(state)
  if (start) localStorage.removeItem(prefix + state)
  else if (installed) return
  const finish = async () => {
    if (error === 'access_denied') throw new Cancelled()
    if (!start || !code || !configured)
      throw new Error('This sign-in took too long or began in another browser. Please sign in again.')
    const body = { code, code_verifier: start.verifier }
    return exchange(body).catch(async (error) => {
      if (!(error instanceof Unavailable)) throw error
      await new Promise((done) => setTimeout(done, 1500))
      return exchange(body)
    })
  }
  return { choose: !!start?.choose, finish }
}
export async function renew(session: Session) {
  if (!session.refresh) throw new SignInRequired()
  if (!configured) throw new Error('GitHub sign-in is not configured on this site.')
  const access = await exchange({ refresh_token: session.refresh })
  return { ...access, repo: session.repo, id: session.id }
}

import { base64url, credentials, SignInRequired, type Session } from './github'
import { callbackUrl, clientId } from '../../worker/public'

const callback = location.origin + import.meta.env.BASE_URL
const gateway =
  import.meta.env.VITE_AUTH_URL?.replace(/\/$/, '') ||
  (callback === callbackUrl ? 'https://markdown-auth.marbinner.workers.dev' : '')
const client = import.meta.env.VITE_CLIENT_ID || clientId
export const configured = !!(gateway && client)

export async function login() {
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  sessionStorage.folioAuth = JSON.stringify({ state, verifier })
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
async function exchange(body: object) {
  const res = await fetch(gateway + '/token', {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  })
  if (res.status === 401) throw new SignInRequired()
  if (!res.ok) throw new Error('GitHub sign-in failed. Try again later or sign in again.')
  const data = await res.json()
  if (!data.access_token) throw new Error('GitHub did not finish the sign-in. Sign in again.')
  return credentials(data)
}
export async function returned() {
  const query = new URLSearchParams(location.search)
  if (!query.has('code') && !query.has('error')) return
  history.replaceState(null, '', location.pathname)
  const auth = JSON.parse(sessionStorage.folioAuth || '{}')
  sessionStorage.removeItem('folioAuth')
  if (!configured || !auth.state || auth.state !== query.get('state') || !query.get('code'))
    throw new Error('The sign-in was cancelled or took too long. Please try again.')
  return exchange({ code: query.get('code'), code_verifier: auth.verifier })
}
export async function renew(session: Session) {
  if (!session.refresh) throw new SignInRequired()
  if (!configured) throw new Error('GitHub sign-in is not configured on this site.')
  const access = await exchange({ refresh_token: session.refresh })
  return { ...access, repo: session.repo, id: session.id }
}

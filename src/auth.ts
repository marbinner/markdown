import { base64url, credentials, type Session } from './github'
const gateway = import.meta.env.VITE_AUTH_URL?.replace(/\/$/, '')
const client = import.meta.env.VITE_CLIENT_ID
const repo = import.meta.env.VITE_NOTES_REPO
export const configured = !!(gateway && client && repo)
const callback = location.origin + import.meta.env.BASE_URL

export async function login() {
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  sessionStorage.folioAuth = JSON.stringify({ state, verifier })
  const query = new URLSearchParams({
    client_id: client,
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
  if (!res.ok) throw new Error('GitHub authorization failed. Please sign in again.')
  const data = await res.json()
  if (!data.access_token) throw new Error('Missing GitHub credentials.')
  return credentials(repo, data)
}
export async function returned() {
  const query = new URLSearchParams(location.search)
  if (!query.has('code') && !query.has('error')) return
  history.replaceState(null, '', location.pathname)
  const auth = JSON.parse(sessionStorage.folioAuth || '{}')
  sessionStorage.removeItem('folioAuth')
  if (!configured || !auth.state || auth.state !== query.get('state') || !query.get('code'))
    throw new Error('Sign-in cancelled or state expired. Please try again.')
  return exchange({ code: query.get('code'), code_verifier: auth.verifier })
}
export async function renew(session: Session) {
  if (!configured || repo !== session.repo || !session.refresh)
    throw new Error('Sign in again to resume backup.')
  return { ...(await exchange({ refresh_token: session.refresh })), id: session.id }
}

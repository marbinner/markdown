import { callbackUrl, clientId } from './public.ts'

type Env = { APP_URL?: string; CLIENT_ID?: string; CLIENT_SECRET?: string }
export default {
  async fetch(request: Request, env: Env) {
    const callback = env.APP_URL || callbackUrl
    const origin = new URL(callback).origin
    if (request.headers.get('Origin') !== origin || new URL(request.url).pathname !== '/token')
      return new Response(null, { status: 403 })
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    }
    const invalid = () => new Response(null, { status: 400, headers })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST' || request.headers.get('Content-Type') !== 'application/json')
      return invalid()
    const data = (await request.json().catch(() => null)) as Record<string, string> | null
    if (!data) return invalid()
    if (!env.CLIENT_SECRET) return new Response(null, { status: 503, headers })
    const params = new URLSearchParams({
      client_id: env.CLIENT_ID || clientId,
      client_secret: env.CLIENT_SECRET,
    })
    if (data.refresh_token) {
      params.set('grant_type', 'refresh_token')
      params.set('refresh_token', data.refresh_token)
    } else if (data.code && /^[a-zA-Z0-9_-]{43}$/.test(data.code_verifier)) {
      params.set('code', data.code)
      params.set('code_verifier', data.code_verifier)
      params.set('redirect_uri', callback)
    } else return invalid()
    const unavailable = () => new Response(null, { status: 502, headers })
    try {
      const result = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'User-Agent': 'markdown-auth' },
        body: params,
        // Workers supports manual redirects at our compatibility date. Never forward secrets.
        redirect: 'manual',
      })
      if (result.status >= 500 || (result.status >= 300 && result.status < 400)) return unavailable()
      const token = (await result.json()) as { access_token?: string; error?: string }
      if (token.error === 'bad_refresh_token') return new Response(null, { status: 401, headers })
      if (!result.ok || !token.access_token) return invalid()
      return Response.json(token, { headers })
    } catch {
      return unavailable()
    }
  },
}

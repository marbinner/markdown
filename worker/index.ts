// The only secret lives in the Worker. Note data goes directly to GitHub.
type Env = { APP_URL: string; CLIENT_ID: string; CLIENT_SECRET: string }
export default {
  async fetch(request: Request, env: Env) {
    const origin = new URL(env.APP_URL).origin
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
    const params = new URLSearchParams({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET })
    if (data.refresh_token) {
      params.set('grant_type', 'refresh_token')
      params.set('refresh_token', data.refresh_token)
    } else if (data.code && /^[a-zA-Z0-9_-]{43}$/.test(data.code_verifier)) {
      params.set('code', data.code)
      params.set('code_verifier', data.code_verifier)
      params.set('redirect_uri', env.APP_URL)
    } else return invalid()
    const result = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: params,
      redirect: 'error',
    })
    const token = (await result.json()) as { access_token?: string }
    if (!result.ok || !token.access_token) return invalid()
    return Response.json(token, { headers })
  },
}

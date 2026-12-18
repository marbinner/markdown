import { isNote, type Note } from './notebook.ts'

export type Session = {
  repo: string
  id?: number
  token: string
  refresh?: string
  expires?: number
}
type Credentials = { access_token: string; refresh_token?: string; expires_in?: number }
export function credentials(repo: string, data: Credentials): Session {
  return {
    repo,
    token: data.access_token,
    refresh: data.refresh_token,
    expires: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
  }
}

function encode(data: Uint8Array) {
  let str = ''
  for (let i = 0; i < data.length; i += 8192) str += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(str)
}
export function base64url(data: Uint8Array) {
  return encode(data).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
function decode(content: string) {
  return new TextDecoder('utf-8', { fatal: true }).decode(
    Uint8Array.from(atob(content), (c) => c.charCodeAt(0)),
  )
}
function encoded(path: string) {
  return path.split('/').map(encodeURIComponent).join('/')
}

export class GitHub {
  session: Session
  private branch = ''
  constructor(session: Session) {
    if (!/^[\w-]+\/[\w.-]+$/.test(session.repo) || session.repo.split('/')[1].startsWith('.'))
      throw new Error('Enter the repository as owner/name.')
    this.session = session
  }
  private async request(path: string, method = 'GET', body?: object) {
    const res = await fetch('https://api.github.com/repos/' + this.session.repo + path, {
      method,
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: 'Bearer ' + this.session.token, Accept: 'application/vnd.github+json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) {
      const messages: Record<number, string> = {
        401: 'Sign in again to resume backup.',
        403: 'Check Contents permissions or wait for GitHub’s rate limit to reset.',
        404: 'Repository or note unavailable. Check the name and GitHub access.',
        422: 'GitHub rejected a change. Check the file size and repository permissions.',
        409: 'The repository changed. Refreshing on the next sync.',
      }
      throw new Error(messages[res.status] || 'GitHub returned ' + res.status + '. Try again later.')
    }
    return res.json()
  }
  async check() {
    const res = await this.request('')
    if (res.private !== true || res.visibility !== 'private' || res.fork || !res.permissions?.push)
      throw new Error('Use a private, writable notes repository that is not a fork.')
    if (this.session.id && this.session.id !== res.id)
      throw new Error('Repository identity changed. Backup paused.')
    this.session.id = res.id
    this.branch = res.default_branch
    return res
  }
  async tree() {
    await this.check()
    const result = await this.request('/git/trees/' + encodeURIComponent(this.branch) + '?recursive=1')
    if (result.truncated || !Array.isArray(result.tree))
      throw new Error('Incomplete file list. Backup paused to protect local files.')
    const files = new Map<string, string>()
    for (const item of result.tree) {
      if (item.type === 'blob' && /^100/.test(item.mode) && isNote(item.path))
        files.set(item.path, item.sha)
    }
    return files
  }
  async read(sha: string) {
    const result = await this.request('/git/blobs/' + encodeURIComponent(sha))
    if (result.encoding !== 'base64') throw new Error('Unsupported file encoding.')
    return decode(result.content)
  }
  async write(note: Note): Promise<string | undefined> {
    if (!isNote(note.path)) throw new Error('Invalid note path.')
    await this.check()
    const result = await this.request(
      '/contents/' + encoded(note.path),
      note.deleted ? 'DELETE' : 'PUT',
      {
        message: (note.deleted ? 'Remove ' : 'Save ') + note.path,
        sha: note.base,
        branch: this.branch,
        content: note.deleted ? undefined : encode(new TextEncoder().encode(note.text)),
      },
    )
    return note.deleted ? undefined : result.content.sha
  }
  async history(path: string) {
    await this.check()
    const entries = await this.request('/commits?per_page=30&path=' + encodeURIComponent(path))
    return entries.map((e: { sha: string; commit: { author: { date: string }; message: string } }) => ({
      sha: e.sha,
      date: e.commit.author.date,
      message: e.commit.message,
    })) as { sha: string; date: string; message: string }[]
  }
  async version(path: string, sha: string) {
    const result = await this.request('/contents/' + encoded(path) + '?ref=' + encodeURIComponent(sha))
    return this.read(result.sha)
  }
}

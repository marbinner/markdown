import { isNote, type Note } from '../notebook/notebook.ts'
import { NoteError } from './reconcile.ts'

export type Access = {
  token: string
  refresh?: string
  expires?: number
}
export type Repository = { repo: string; id: number }
export type Session = Access & { repo: string; id?: number }

export class SignInRequired extends Error {
  constructor() {
    super('GitHub rejected the credentials. Sign in again to resume sync.')
  }
}
type Credentials = { access_token: string; refresh_token?: string; expires_in?: number }
export function credentials(data: Credentials): Access {
  return {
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

// Sending the same note again cannot fix these. Others may still go through.
const rejected = new Set([413, 422])

async function request(token: string, path: string, method = 'GET', body?: object, expected = 0) {
  const payload = body && JSON.stringify(body)
  const res = await fetch('https://api.github.com' + path, {
    method,
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
    body: payload,
    // Leave a note with embedded images enough time on a slow connection.
    signal: AbortSignal.timeout(20000 + Math.ceil((payload?.length ?? expected) / 50)),
  })
  if (!res.ok) {
    if (res.status === 401) throw new SignInRequired()
    const messages: Record<number, string> = {
      403: 'GitHub refused. Check that you may read and write its contents, or try again in an hour.',
      404: 'GitHub did not find it. Check the name of the repository and your access to it.',
      413: 'This note is too large for GitHub. Remove embedded images or split it.',
      422: 'GitHub rejected this note. Check its name, size and the repository rules.',
      409: 'The repository changed at the same moment. The next sync tries again.',
    }
    const text = messages[res.status] || 'GitHub has a problem (' + res.status + '). Try again later.'
    const error = rejected.has(res.status) ? new NoteError(text) : new Error(text)
    throw Object.assign(error, { status: res.status })
  }
  return res.json()
}

type RepoInfo = {
  id: number
  full_name: string
  private: boolean
  visibility: string
  fork: boolean
  archived: boolean
  disabled: boolean
  permissions?: { push?: boolean }
}
type Installation = {
  id: number
  suspended_at: string | null
  permissions?: { contents?: string }
}

function eligible(repo: RepoInfo) {
  return (
    repo.private === true &&
    repo.visibility === 'private' &&
    !repo.fork &&
    !repo.archived &&
    !repo.disabled &&
    repo.permissions?.push === true
  )
}

// Follow page numbers on api.github.com only. Never forward a bearer token to a response URL.
async function* pages<T>(token: string, path: string, key: 'installations' | 'repositories') {
  let count = 0
  for (let page = 1; ; page++) {
    const data = await request(token, path + '?per_page=100&page=' + page)
    const entries: T[] = data[key]
    if (!Array.isArray(entries)) throw new Error('Could not load repositories from GitHub.')
    yield* entries
    count += entries.length
    if (!entries.length || count >= data.total_count || !Number.isSafeInteger(data.total_count)) return
  }
}

export async function repositories(token: string): Promise<Repository[]> {
  const choices = new Map<number, Repository>()
  for await (const app of pages<Installation>(token, '/user/installations', 'installations')) {
    if (app.suspended_at || app.permissions?.contents !== 'write') continue
    const path = '/user/installations/' + app.id + '/repositories'
    for await (const entry of pages<RepoInfo>(token, path, 'repositories')) {
      if (
        eligible(entry) &&
        Number.isSafeInteger(entry.id) &&
        entry.id > 0 &&
        validName(entry.full_name)
      )
        choices.set(entry.id, { repo: entry.full_name, id: entry.id })
    }
  }
  return [...choices.values()].sort((a, b) => a.repo.localeCompare(b.repo))
}

function validName(name: string) {
  return /^[\w-]+\/[\w-][\w.-]*$/.test(name)
}

export function repositoryUrl(repo?: string) {
  return repo && validName(repo) ? 'https://github.com/' + repo : undefined
}

// Parse just the requested variable. Never evaluate shell syntax or expand
// references to other secrets in the file.
export function openRouterKey(env: string) {
  for (const line of env.split(/\r?\n/)) {
    const match = line
      .trim()
      .match(/^(?:export\s+)?OPENROUTER_API_KEY\s*=\s*(["']?)(sk-or-[\w.-]+)\1\s*(?:#.*)?$/)
    if (match) return match[2]
  }
  return undefined
}

export class GitHub {
  session: Session
  private branch = ''
  private envSha?: string
  // Versions that our own latest writes replaced, by path.
  private writes = new Map<string, { old: (string | undefined)[]; now?: string; time: number }>()
  private sizes = new Map<string, number>()
  // Blobs are immutable. Don't download an unreadable one again on every check.
  private unreadable = new Set<string>()
  repositoryKey?: () => Promise<string | undefined>
  private environment(sha?: string) {
    if (sha === this.envSha) return
    this.envSha = sha
    this.repositoryKey = sha
      ? async () => {
          // Fetch only when the agent needs a key. Read by immutable blob ID,
          // never through a symlink, download URL or the Markdown sync queue.
          const value = openRouterKey(await this.read(sha))
          return sha === this.envSha ? value : undefined
        }
      : undefined
  }
  constructor(session: Session) {
    if (!validName(session.repo)) throw new Error('Enter the repository as owner/name.')
    this.session = session
  }
  private request(path: string, method = 'GET', body?: object, expected?: number) {
    return request(this.session.token, '/repos/' + this.session.repo + path, method, body, expected)
  }
  async check() {
    const res = await this.request('')
    if (!eligible(res)) throw new Error('Use a private, writable notes repository that is not a fork.')
    if (!Number.isSafeInteger(res.id) || res.id <= 0 || (this.session.id && this.session.id !== res.id))
      throw new Error('This is not the repository you connected before, so nothing was synced.')
    this.session.id = res.id
    this.branch = res.default_branch
    return res
  }
  async tree() {
    await this.check()
    const result = await this.request('/git/trees/' + encodeURIComponent(this.branch) + '?recursive=1')
    if (result.truncated || !Array.isArray(result.tree))
      throw new Error('GitHub could not list all files in this repository, so nothing was synced.')
    const files = new Map<string, string>()
    let envSha: string | undefined
    for (const item of result.tree) {
      if (
        item.path === '.env' &&
        item.type === 'blob' &&
        /^100(644|755)$/.test(item.mode) &&
        /^[a-z0-9_-]+$/i.test(item.sha) &&
        (item.size ?? 0) <= 65536
      )
        envSha = item.sha
      if (item.type === 'blob' && /^100/.test(item.mode) && isNote(item.path)) {
        files.set(item.path, item.sha)
        this.sizes.set(item.sha, item.size)
      }
    }
    this.environment(envSha)
    this.catchUp(files)
    return files
  }
  // A file list can lag behind for a moment. Don't mistake a version we just
  // replaced for somebody else's edit.
  private catchUp(files: Map<string, string>) {
    for (const [path, { old, now, time }] of this.writes) {
      if (Date.now() - time > 60000) this.writes.delete(path)
      else if (!old.includes(files.get(path))) continue
      else if (now) files.set(path, now)
      else files.delete(path)
    }
  }
  async read(sha: string) {
    if (!this.unreadable.has(sha)) {
      // Up to six downloads share the connection, and base64 adds a third. The
      // size of an older version is not known, so allow for some images.
      const expected = 8 * (this.sizes.get(sha) ?? 1e6)
      const blob = '/git/blobs/' + encodeURIComponent(sha)
      const result = await this.request(blob, 'GET', undefined, expected).catch((error) => {
        throw error.status === 404 ? new NoteError('GitHub no longer has this version.') : error
      })
      try {
        if (result.encoding === 'base64') return decode(result.content)
      } catch {
        // Not text. Leave the file on GitHub as it is.
      }
      this.unreadable.add(sha)
    }
    throw new NoteError('This file is not UTF-8 text. Convert it on GitHub to open it here.')
  }
  async write(note: Note): Promise<string | undefined> {
    if (!isNote(note.path)) throw new Error('This note has a name that cannot be synced. Rename it.')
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
    ).catch((error) => {
      // GitHub just answered the check, so a timeout here is about this note.
      if (error?.name !== 'TimeoutError') throw error
      throw new NoteError('The upload timed out. Remove large embedded images or try a faster network.')
    })
    const now: string | undefined = note.deleted ? undefined : result.content.sha
    const old = [...(this.writes.get(note.path)?.old ?? []), note.base]
    this.writes.set(note.path, { old, now, time: Date.now() })
    return now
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

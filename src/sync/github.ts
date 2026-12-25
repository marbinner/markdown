import { logProblem } from '../core/problems.ts'
import { isNote, type Note } from '../notebook/notebook.ts'
import { isRecording } from '../notebook/voice.ts'
import { blobId, deletion, NoteError, type Hash } from './reconcile.ts'
import { type Options, RemoteChanged, request, SignInRequired, statusOf } from './request.ts'

/** Where the editor keeps files of its own in the repository. */
const isOwn = (path: string) => /^\.markdown\/[\w-]+\.json$/.test(path)
/** Files that people also keep next to their notes. */
const isUsual = (path: string) =>
  /(^|\/)\.|(^|\/)(license|readme)[^/]*$|\.(md|txt|bib|tex|pdf|png|jpe?g|gif|webp|svg|webm|m4a|mp3|ogg|wav)$/i.test(
    path,
  )

export type Access = {
  token: string
  refresh?: string
  expires?: number
}
export type Session = Access & { repo: string; id?: number }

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
const bytesOf = (content: string) => Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
const decode = (content: string) => new TextDecoder('utf-8', { fatal: true }).decode(bytesOf(content))
function encoded(path: string) {
  return path.split('/').map(encodeURIComponent).join('/')
}

export type RepoInfo = {
  id: number
  full_name: string
  private: boolean
  visibility: string
  fork: boolean
  archived: boolean
  disabled: boolean
  permissions?: { push?: boolean }
}

/** Why notes cannot go to a repository. */
export function obstacle(repo: RepoInfo) {
  const name = repo.full_name || 'This repository'
  if (repo.private !== true || repo.visibility !== 'private')
    return `${name} is not private, so others could read your notes there. Change that in its settings on GitHub, or use another one.`
  if (repo.fork) return name + ' is a copy of another project. Create a new repository for your notes.'
  if (repo.archived || repo.disabled)
    return name + ' is archived. Unarchive it in its settings on GitHub, or use another one.'
  if (repo.permissions?.push !== true)
    return `You may only read ${name}. Ask its owner for write access, or use a repository of your own.`
  return undefined
}
const readOnly =
  'You may read this repository but not write to it. On GitHub, set the permission “Contents” to “Read and write”, then try again.'

export function validName(name: string) {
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

const arrow = ' → '
/** What a commit did, for people who look at the repository on GitHub. */
function describe(notes: Note[]) {
  const saved = notes.filter((note) => !note.deleted)
  const removed = notes.filter((note) => note.deleted)
  const [first] = saved
  if (saved.length === 1 && removed.length === 1 && first.replaces === removed[0].path)
    return `Rename ${removed[0].path} to ${first.path}`
  const count = (list: Note[]) => (list.length === 1 ? list[0].path : list.length + ' notes')
  const parts = [saved.length && 'Save ' + count(saved), removed.length && 'Remove ' + count(removed)]
  const title = parts.filter(Boolean).join(', ')
  if (notes.length === 1) return title
  const gone = new Set(removed.map(({ path }) => path))
  const moved = new Map(
    saved.flatMap(({ path, replaces }) => (gone.has(replaces!) ? [[replaces!, path]] : [])),
  )
  const came = new Set(moved.values())
  const lines = notes.flatMap(({ path, deleted }) => {
    if (deleted) return moved.has(path) ? path + arrow + moved.get(path) : path
    return came.has(path) ? [] : path
  })
  return title + '\n\n' + lines.join('\n')
}
/** The name before, if a commit of the editor says that it moved a note here. */
export function movedTo(path: string, message: string) {
  const [title, ...lines] = message.split('\n')
  for (const line of lines) if (line.endsWith(arrow + path)) return line.slice(0, -(arrow + path).length)
  const end = ' to ' + path
  return title.startsWith('Rename ') && title.endsWith(end) ? title.slice(7, -end.length) : undefined
}
// Half of a character pair is no valid text. The other way of saving replaces it, too.
const wellFormed = (text: string) => text.replace(/\p{Surrogate}/gu, '\ufffd')

export type Version = { sha: string; date: string; message: string }
type CommitInfo = { sha: string; commit: { author: { date: string }; message: string } }
const version = ({ sha, commit }: CommitInfo): Version => ({
  sha,
  date: commit.author.date,
  message: commit.message,
})

const foldersOf = (path: string) => [...path.matchAll(/\//g)].map(({ index }) => path.slice(0, index))

// How long GitHub may still answer with the state before our own write.
const lag = 60000
const most = 100
const large = 1000000
const single = 600000
const isEmptyRepository = (error: unknown) =>
  statusOf(error) === 409 && /empty/i.test((error as { detail?: string }).detail ?? '')

/** Where the last commit of this device is kept, also for its other windows. */
type Memory = { latest?: { commit: string; time: number } }

export class GitHub {
  session: Session
  private branch = ''
  private envSha?: string
  private known: Options['known'] = new Map()
  // Versions that our own latest writes replaced, by path.
  private writes = new Map<string, { old: (string | undefined)[]; now?: string; time: number }>()
  /** The latest commit, which the next one builds on. An empty repository has none. */
  private head?: { commit: string; tree?: string }
  // Commits that our own ones came after, and when.
  private passed = new Map<string, number>()
  // How many files to save at once, and until when to send them one by one
  // because even two did not work.
  private most = most
  private oneByOne = 0
  hash: Hash = 'SHA-1'
  private sizes = new Map<string, number>()
  // Blobs are immutable. Don't download an unreadable one again on every check.
  private unreadable = new Set<string>()
  /** Files of the editor itself, such as its settings, by path. */
  own = new Map<string, string>()
  /** Voice messages, by path. */
  recordings = new Map<string, string>()
  /** How many files look like those of a project and not of a notebook. */
  others = 0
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
  private memory: Memory
  constructor(session: Session, memory: Memory = {}) {
    if (!validName(session.repo)) throw new Error('Enter the repository as owner/name.')
    this.session = session
    this.memory = memory
  }
  private request(path: string, options?: Options) {
    return request(this.session.token, '/repos/' + this.session.repo + path, options)
  }
  async check() {
    const { id } = this.session
    const res = await this.request('', { known: this.known }).catch((error) => {
      // It may have another name by now, but its number stays.
      if (!id || statusOf(error) !== 404) throw error
      return request(this.session.token, '/repositories/' + id)
    })
    const problem = obstacle(res)
    if (problem) throw new Error(problem)
    if (!Number.isSafeInteger(res.id) || res.id <= 0 || (this.session.id && this.session.id !== res.id))
      throw new Error('This is not the repository you connected before, so nothing was synced.')
    this.session.id = res.id
    if (typeof res.full_name === 'string' && validName(res.full_name)) this.session.repo = res.full_name
    this.branch = res.default_branch
    return res
  }
  /**
   * Whether the sign-in allows to write. The description of a repository only
   * tells what the owner of a token may do. This leaves nothing behind.
   */
  async checkWriting() {
    const body = { content: '', encoding: 'utf-8' }
    await this.request('/git/blobs', { method: 'POST', body }).catch((error) => {
      if (error instanceof SignInRequired) throw error
      if (statusOf(error) === 403 || statusOf(error) === 404) throw new Error(readOnly)
    })
  }
  /** Whether an error only means that nobody has saved anything there yet. */
  private async isEmpty(error: unknown) {
    if (isEmptyRepository(error)) return true
    if (statusOf(error) !== 404) return false
    // Without this branch, there may still be others with notes.
    return this.request('/commits?per_page=1').then(() => false, isEmptyRepository)
  }
  private async list(ref: string, known?: Options['known']) {
    const result = await this.request('/git/trees/' + encodeURIComponent(ref) + '?recursive=1', {
      known,
    })
    if (result.truncated || !Array.isArray(result.tree))
      throw new Error('GitHub could not list all files in this repository, so nothing was synced.')
    return result as { sha?: string; tree: TreeItem[] }
  }
  async tree() {
    await this.check()
    const { sha, tree } = await this.list(this.branch, this.known).catch(async (error) => {
      if (await this.isEmpty(error)) return { sha: undefined, tree: [] }
      // GitHub is still busy creating the repository.
      throw statusOf(error) === 409 ? new RemoteChanged() : error
    })
    if (sha) this.hash = sha.length === 64 ? 'SHA-256' : 'SHA-1'
    const age = sha ? await this.age(sha) : 'unknown'
    if (age === 'behind') throw new RemoteChanged()
    const files = new Map<string, string>()
    const own = new Map<string, string>()
    const recordings = new Map<string, string>()
    let envSha: string | undefined
    this.others = 0
    for (const item of tree) {
      if (
        item.path === '.env' &&
        item.type === 'blob' &&
        /^100(644|755)$/.test(item.mode) &&
        /^[a-z0-9_-]+$/i.test(item.sha) &&
        (item.size ?? 0) <= 65536
      )
        envSha = item.sha
      if (item.type !== 'blob' || !/^100/.test(item.mode)) continue
      if (isNote(item.path)) files.set(item.path, item.sha)
      else if (isOwn(item.path)) own.set(item.path, item.sha)
      else if (isRecording(item.path)) recordings.set(item.path, item.sha)
      else {
        if (!isUsual(item.path)) this.others++
        continue
      }
      this.sizes.set(item.sha, item.size ?? 0)
    }
    this.environment(envSha)
    for (const [commit, time] of this.passed) if (Date.now() - time > lag) this.passed.delete(commit)
    if (!sha || !this.passed.has(sha)) this.head = sha ? { commit: sha } : undefined
    // A current list may have the old version again, because somebody put it back.
    if (age === 'unknown') {
      this.catchUp(files, isNote)
      this.catchUp(own, isOwn)
      this.catchUp(recordings, isRecording)
    }
    this.own = own
    this.recordings = recordings
    this.files = new Map([...files, ...own, ...recordings])
    this.folders = new Set([...this.files.keys()].flatMap(foldersOf))
    return files
  }
  private files = new Map<string, string>()
  private folders = new Set<string>()
  listed(path: string) {
    return this.files.get(path)
  }
  get latest() {
    return this.head?.commit
  }
  // A file list can lag behind for a moment. Our last commit tells whether this
  // one does, also after a reload or if another window made that commit.
  private confirmed?: { commit: string; latest: string }
  private async age(commit: string): Promise<'current' | 'behind' | 'unknown'> {
    const { latest } = this.memory
    if (!latest || Math.abs(Date.now() - latest.time) > lag) return 'unknown'
    // From before our own commit. Only GitHub knows what another window has saved since.
    if (this.passed.has(commit)) return latest.commit === this.head?.commit ? 'unknown' : 'behind'
    const { confirmed } = this
    if (latest.commit === commit) return 'current'
    if (confirmed?.commit === commit && confirmed.latest === latest.commit) return 'current'
    const status = await this.request(`/compare/${latest.commit}...${commit}`).then(
      (range) => range.status,
      // This part of GitHub has not heard of our commit yet.
      (error) => {
        if (statusOf(error) !== 404) throw error
        return 'behind'
      },
    )
    if (status === 'behind') return 'behind'
    this.confirmed = { commit, latest: latest.commit }
    return 'current'
  }
  async arrived(path: string, versions: string[], since: string) {
    if (!this.head || since === this.head.commit) return undefined
    const missing = (error: unknown) => {
      if (statusOf(error) !== 404) throw error
    }
    const range = await this.request(`/compare/${since}...${this.head.commit}`).catch(missing)
    const later = new Set(range?.commits?.map(({ sha }: CommitInfo) => sha))
    for (const { sha } of later.size ? await this.history({ path }) : []) {
      if (!later.has(sha)) continue
      const file = await this.request('/contents/' + encoded(path) + '?ref=' + sha, {
        accept: 'application/vnd.github.object+json',
      }).catch(missing)
      const version: string = file ? file.sha : deletion
      if (versions.includes(version)) return version
    }
    return undefined
  }
  // Don't mistake a version we just replaced for somebody else's edit.
  private catchUp(files: Map<string, string>, belongs: (path: string) => boolean) {
    for (const [path, { old, now, time }] of this.writes) {
      if (Date.now() - time > lag) this.writes.delete(path)
      else if (!belongs(path) || !old.includes(files.get(path))) continue
      else if (now) files.set(path, now)
      else files.delete(path)
    }
  }
  private wrote({ path, base }: Pick<Note, 'path' | 'base'>, now?: string) {
    const old = [...(this.writes.get(path)?.old ?? []), base]
    this.writes.set(path, { old, now, time: Date.now() })
    if (now) this.files.set(path, now)
    else this.files.delete(path)
    return now
  }
  /** Go on from our own commit. Without its address, the next list of files tells. */
  private advance(commit?: string, tree?: string) {
    if (this.head) this.passed.set(this.head.commit, Date.now())
    if (commit) this.memory.latest = { commit, time: Date.now() }
    this.head = commit ? { commit, tree } : undefined
  }
  async read(sha: string) {
    if (!this.unreadable.has(sha)) {
      // Up to six downloads share the connection, and base64 adds a third. The
      // size of an older version is not known, so allow for some images.
      const expected = 8 * (this.sizes.get(sha) ?? 1e6)
      const result = await this.request('/git/blobs/' + encodeURIComponent(sha), { expected }).catch(
        (error) => {
          throw statusOf(error) === 404 ? new NoteError('GitHub no longer has this version.') : error
        },
      )
      try {
        if (result.encoding === 'base64') return decode(result.content)
      } catch {
        // Not text. Leave the file on GitHub as it is.
      }
      this.unreadable.add(sha)
    }
    throw new NoteError('This file is not UTF-8 text. Convert it on GitHub to open it here.')
  }
  /** What a voice message sounds like. */
  async sound(sha: string) {
    const expected = 8 * (this.sizes.get(sha) ?? 1e6)
    const { content } = await this.request('/git/blobs/' + encodeURIComponent(sha), { expected })
    return bytesOf(content)
  }
  /** The version of a voice message, if it is there. */
  async findSound(path: string): Promise<string | undefined> {
    const known = this.recordings.get(path)
    if (known) return known
    return this.request('/contents/' + encoded(path), {
      accept: 'application/vnd.github.object+json',
    }).then(
      ({ sha }) => sha,
      (error) => {
        if (statusOf(error) !== 404) throw error
        return undefined
      },
    )
  }
  /** Save a voice message, or delete it. Its file never changes. */
  async putSound(path: string, sound: Uint8Array | undefined, base?: string) {
    await this.check()
    const [what] = path.split('/').slice(-1)
    const result = await this.request('/contents/' + encoded(path), {
      method: sound ? 'PUT' : 'DELETE',
      body: {
        message: sound ? 'Save voice message ' + what : 'Remove voice message ' + what,
        sha: base,
        branch: this.head && this.branch,
        content: sound && encode(sound),
      },
    }).catch((error) => {
      if (statusOf(error) === 409) throw new RemoteChanged()
      throw error
    })
    const sha = this.landed({ path, base }, result, sound && result.content.sha)
    if (sha) this.recordings.set(path, sha)
    else this.recordings.delete(path)
    return sha
  }
  // Git would replace a folder with a note of the same name, and everything in it.
  private checkName({ path, deleted }: Note) {
    if (deleted) return
    if (!isNote(path) && !isOwn(path))
      throw new NoteError('This note has a name that cannot be synced. Rename it.')
    if (this.folders.has(path) || foldersOf(path).some((folder) => this.files.has(folder)))
      throw new NoteError('GitHub has a folder with the name of a note here. Rename one of them.')
  }
  async write(note: Note): Promise<string | undefined> {
    this.checkName(note)
    await this.check()
    const result = await this.request('/contents/' + encoded(note.path), {
      method: note.deleted ? 'DELETE' : 'PUT',
      body: {
        message: describe([note]),
        sha: note.base,
        // The first commit creates the branch.
        branch: this.head && this.branch,
        content: note.deleted ? undefined : encode(new TextEncoder().encode(note.text)),
      },
    }).catch((error) => {
      const detail = (error as { detail?: string }).detail ?? ''
      if (statusOf(error) === 409 && /rule violation|pull request|protected|review/i.test(detail))
        throw new Error(
          'The rules of this repository do not let the editor save to its main branch. Change them on GitHub, or use another repository.',
        )
      if (statusOf(error) === 409) throw new RemoteChanged()
      // Another device has just created a note with this name.
      if (statusOf(error) === 422 && !note.base && /sha/.test(detail)) throw new RemoteChanged()
      // This one was in the way of the others.
      if (error instanceof NoteError) this.oneByOne = 0
      // GitHub just answered the check, so a timeout here is about this note.
      if (error?.name !== 'TimeoutError') throw error
      throw new NoteError('The upload timed out. Remove large embedded images or try a faster network.')
    })
    return this.landed(note, result, note.deleted ? undefined : result.content.sha)
  }
  /** GitHub has made a commit for a single file. */
  private landed(
    file: Pick<Note, 'path' | 'base'>,
    { commit }: { commit?: { sha: string; parents?: { sha: string }[]; tree?: { sha: string } } },
    sha?: string,
  ) {
    if (commit) this.memory.latest = { commit: commit.sha, time: Date.now() }
    const direct = commit?.parents?.[0]?.sha === this.head?.commit
    this.advance(direct ? commit?.sha : undefined, commit?.tree?.sha)
    return this.wrote(file, sha)
  }
  /** How many files one step may have now. */
  get room() {
    const together = this.head && globalThis.crypto?.subtle && this.oneByOne < Date.now()
    return together ? this.most : 1
  }
  /**
   * Save several notes in one commit, all or none of them. GitHub only takes it
   * if nothing has changed there since the last list of files.
   */
  async commit(notes: Note[]): Promise<(string | undefined)[]> {
    const { head } = this
    if (!head) throw new RemoteChanged()
    await this.check()
    try {
      notes.forEach((note) => this.checkName(note))
      const ids = await Promise.all(
        notes.map((note) => (note.deleted ? undefined : blobId(note.text, this.hash))),
      )
      const post = (path: string, body: object) => this.request(path, { method: 'POST', body })
      head.tree ??= (await this.request('/git/commits/' + head.commit)).tree.sha
      const file = { mode: '100644', type: 'blob' }
      // A renamed note is there already. A large one goes by itself, since a list of files has less room.
      const there = new Set(notes.map(({ base }) => base))
      const places = await Promise.all(
        notes.map(async ({ text, deleted }, i) => {
          if (deleted) return { sha: null }
          if (there.has(ids[i])) return { sha: ids[i] }
          if (text.length < large) return { content: wellFormed(text) }
          return {
            sha: (await post('/git/blobs', { content: wellFormed(text), encoding: 'utf-8' })).sha,
          }
        }),
      )
      // Without the tree to build on, all other files would be gone.
      const tree = await post('/git/trees', {
        base_tree: head.tree,
        tree: notes.map(({ path }, i) => ({ ...file, path, ...places[i] })),
      })
      const commit = await post('/git/commits', {
        message: describe(notes),
        tree: tree.sha,
        parents: [head.commit],
      })
      await this.move(head.commit, commit.sha)
      this.advance(commit.sha, tree.sha)
      this.most = Math.min(most, 2 * this.most)
      return notes.map((note, i) => this.wrote(note, ids[i]))
    } catch (error) {
      // GitHub may have something against one of them, or need too long. Fewer
      // at a time find out which one. A single note goes the simplest way.
      const refused = error instanceof NoteError || (error as Error)?.name === 'TimeoutError'
      if (refused || statusOf(error)) {
        if (this.most === most) logProblem('Notes could not be saved together', error)
        this.most = Math.floor(notes.length / 2)
        if (this.most < 2) {
          this.most = most
          this.oneByOne = Date.now() + single
        }
      }
      throw error
    }
  }
  /** Let the branch go on to a new commit, unless somebody else was faster. */
  private async move(from: string, to: string) {
    const branch = encoded(this.branch)
    const body = { sha: to, force: false }
    await this.request('/git/refs/heads/' + branch, { method: 'PATCH', body }).catch(async (error) => {
      if (statusOf(error) !== 409 && statusOf(error) !== 422) throw error
      const { object } = await this.request('/git/ref/heads/' + branch)
      if (object.sha === to) return
      if (object.sha !== from) throw new RemoteChanged()
      // The branch has rules that do not allow this. Maybe they allow the other way.
      this.oneByOne = Date.now() + single
      throw error
    })
  }
  /** Versions of a note, or of the whole notebook, latest first. */
  async history({ path, from, until, page = 1, count = 30 }: History = {}): Promise<Version[]> {
    await this.check()
    const query = new URLSearchParams({ per_page: String(count), page: String(page) })
    if (path) query.set('path', path)
    if (from) query.set('sha', from)
    if (until) query.set('until', until.toISOString().replace(/\.\d+/, ''))
    const entries: CommitInfo[] = await this.request('/commits?' + query).catch((error) => {
      if (isEmptyRepository(error)) return []
      throw error
    })
    return entries.map(version)
  }
  /** The earlier name of a note, if this commit renamed it. */
  async formerPath(path: string, sha: string): Promise<string | undefined> {
    const { files = [], commit } = await this.request('/commits/' + encodeURIComponent(sha))
    type File = { filename: string; status: string; previous_filename?: string }
    const find = (path?: string): File | undefined =>
      files.find(({ filename }: File) => filename === path)
    const file = find(path)
    if (file?.status === 'renamed') return file.previous_filename
    // GitHub does not recognize a note that changed a lot at the same time.
    const former = movedTo(path, commit.message)
    return file?.status === 'added' && find(former)?.status === 'removed' ? former : undefined
  }
  /** New names of files since a commit, also of those that have changed a little. */
  async renames(since: string): Promise<Map<string, string>> {
    const { files = [] } = await this.request(`/compare/${since}...${this.latest}?per_page=1`)
    type File = { filename: string; status: string; previous_filename?: string }
    return new Map(
      files.flatMap(({ filename, status, previous_filename: old }: File) =>
        status === 'renamed' && old ? [[old, filename]] : [],
      ),
    )
  }
  /** All notes as they were after a commit. */
  async notesAt(sha: string) {
    const { tree } = await this.list(sha)
    const notes = new Map<string, string>()
    for (const { path, sha, type, mode, size } of tree)
      if (type === 'blob' && /^100/.test(mode) && isNote(path)) {
        notes.set(path, sha)
        this.sizes.set(sha, size ?? 0)
      }
    return notes
  }
  async version(path: string, sha: string) {
    const result = await this.request('/contents/' + encoded(path) + '?ref=' + encodeURIComponent(sha), {
      // The usual answer has no place for more than 1 MB.
      accept: 'application/vnd.github.object+json',
    })
    return this.read(result.sha)
  }
}
type History = {
  path?: string
  /** Start at this commit. */ from?: string
  until?: Date
  page?: number
  count?: number
}
type TreeItem = { path: string; sha: string; mode: string; type: string; size?: number }

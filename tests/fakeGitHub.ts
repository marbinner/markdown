import { createHash } from 'node:crypto'

type Entry = { path: string; sha?: string | null; content?: string }
type Commit = {
  sha: string
  tree: Map<string, string>
  parents: string[]
  message: string
  date: string
}
export type Answer = { status: number; json?: unknown; headers?: Record<string, string>; drop?: boolean }
type Request = { method: string; url: string; body?: any; headers?: Record<string, string> }

const hash = (kind: string, content: string | Buffer) => {
  const bytes = Buffer.from(content)
  return createHash('sha1').update(`${kind} ${bytes.length}\0`).update(bytes).digest('hex')
}

/**
 * A private repository that behaves like the one on GitHub as far as the editor
 * uses it: versions are named after their content, a write must name the version
 * it replaces, a branch only goes forward, and an empty repository has none of this.
 */
export function fakeGitHub(files: Record<string, string> | null = {}, name = 'someone/notes') {
  const blobs = new Map<string, string>()
  /** Files that are no text, such as sounds. */
  const others = new Map<string, Buffer>()
  const trees = new Map<string, Map<string, string>>()
  const commits = new Map<string, Commit>()
  const writes: string[] = []
  const requests: string[] = []
  const tree = new Map<string, string>()
  let head: string | undefined
  let clock = Date.parse('2026-12-01T12:00:00Z')

  function blob(text: string) {
    const sha = hash('blob', text)
    blobs.set(sha, text)
    return sha
  }
  function file(data: Buffer) {
    const text = data.toString()
    if (Buffer.from(text).equals(data)) return blob(text)
    const sha = hash('blob', data.toString('latin1'))
    blobs.set(sha, text)
    others.set(sha, data)
    return sha
  }
  function saveTree(entries: Map<string, string>) {
    const sha = hash('tree', JSON.stringify([...entries].sort()))
    trees.set(sha, new Map(entries))
    return sha
  }
  function saveCommit(entries: Map<string, string>, message: string, parents: string[]) {
    clock = repo.now?.() ?? clock + 1000
    const date = new Date(clock).toISOString().replace(/\.\d+/, '')
    const sha = hash('commit', JSON.stringify([saveTree(entries), message, parents, date]))
    commits.set(sha, { sha, tree: new Map(entries), message, parents, date })
    return sha
  }
  function moveTo(sha: string) {
    head = sha
    tree.clear()
    for (const [path, id] of commits.get(sha)!.tree) tree.set(path, id)
  }
  function change(edit: (entries: Map<string, string>) => void, message = 'Change files') {
    const entries = new Map(tree)
    edit(entries)
    moveTo(saveCommit(entries, message, head ? [head] : []))
  }
  function log(from = head) {
    const found: Commit[] = []
    for (let next = from; next; next = commits.get(next)?.parents[0]) found.push(commits.get(next)!)
    return found
  }
  const before = (commit: Commit) => commits.get(commit.parents[0])?.tree ?? new Map<string, string>()

  /** Whether GitHub would take one file for the other under a new name. */
  function alike(a: string, b: string) {
    const [lines, others] = [a, b].map((sha) => blobs.get(sha)!.split('\n'))
    const same = lines.filter((line) => others.includes(line)).length
    return a === b || same > Math.max(lines.length, others.length) / 2
  }
  /** What GitHub says about the files between two commits. */
  function changes(old: Map<string, string>, now: Map<string, string>) {
    const gone = new Map([...old].filter(([path]) => !now.has(path)))
    const files = [...now].flatMap(([filename, sha]) => {
      if (old.get(filename) === sha) return []
      if (old.has(filename)) return { filename, status: 'modified' }
      const from = [...gone].find(([, id]) => alike(id, sha))?.[0]
      if (!from) return { filename, status: 'added' }
      gone.delete(from)
      return { filename, status: 'renamed', previous_filename: from }
    })
    return [...files, ...[...gone.keys()].map((filename) => ({ filename, status: 'removed' }))]
  }

  const repo = {
    name,
    id: 42,
    tree,
    blobs,
    /** Every accepted write, as "PUT Note.md" or "DELETE Note.md". */
    writes,
    /** Every request, as "GET /git/trees/main". */
    requests,
    get head() {
      return head
    },
    get commits() {
      return log()
    },
    metadata: {} as Record<string, unknown>,
    /** The time of the next commit. */
    now: undefined as (() => number) | undefined,
    /** Called after a write is stored. Return true to lose the reply. */
    drop: undefined as ((path: string) => boolean) | undefined,
    /** Answer a write with this status instead of storing it. */
    refuse: undefined as ((path: string) => number | undefined) | undefined,
    /** Answer any request differently. */
    intercept: undefined as ((request: Request & { path: string }) => Answer | undefined) | undefined,
    /** The commit that lists still show, while GitHub catches up with the latest one. */
    shown: undefined as string | undefined,
    /** Someone else changes several files at once. */
    change,
    set(path: string, text: string) {
      const sha = blob(text)
      change((entries) => entries.set(path, sha), 'Edit ' + path)
      return sha
    },
    remove(path: string) {
      change((entries) => entries.delete(path), 'Delete ' + path)
    },
    text: (path: string) => blobs.get(tree.get(path) ?? ''),
    /** The status and body that GitHub would send. */
    answer(request: Request): Answer {
      const { method, body = {}, headers = {} } = request
      const url = new URL(request.url)
      const full = decodeURIComponent(url.pathname)
      const path = full.replace('/repos/' + repo.name, '').replace('/repositories/' + repo.id, '')
      requests.push(method + ' ' + path)
      const special = repo.intercept?.({ ...request, path })
      if (special) return special
      if (path === full) return { status: 404, json: { message: 'Not Found' } }
      const answer = route(method, path, url.searchParams, body)
      if (method !== 'GET' || answer.status !== 200) return answer
      const etag = 'W/"' + hash('etag', JSON.stringify(answer.json)) + '"'
      const known = Object.entries(headers).find(([name]) => name.toLowerCase() === 'if-none-match')
      return known?.[1] === etag ? { status: 304 } : { ...answer, headers: { ETag: etag } }
    },
  }
  const ok = (json: unknown): Answer => ({ status: 200, json })
  const fail = (status: number, message: string): Answer => ({ status, json: { message } })

  function route(method: string, path: string, query: URLSearchParams, body: any): Answer {
    if (!path)
      return ok({
        id: repo.id,
        full_name: repo.name,
        private: true,
        visibility: 'private',
        fork: false,
        archived: false,
        disabled: false,
        permissions: { push: true },
        default_branch: 'main',
        ...repo.metadata,
      })
    if (path.startsWith('/contents/') && method !== 'GET') {
      const name = path.slice('/contents/'.length)
      const refused = repo.refuse?.(name)
      if (refused) return fail(refused, 'Refused')
      if (tree.has(name) && !body.sha) return fail(422, '"sha" wasn\'t supplied.')
      if ((head && tree.get(name)) !== (body.sha ?? undefined))
        return fail(409, name + ' does not match ' + body.sha)
      if (!head && body.branch) return fail(404, 'Branch main not found')
      const entries = new Map(tree)
      if (method === 'DELETE') entries.delete(name)
      else entries.set(name, file(Buffer.from(body.content, 'base64')))
      const parents = head ? [head] : []
      moveTo(saveCommit(entries, body.message, parents))
      writes.push(method + ' ' + name)
      const commit = {
        sha: head,
        tree: { sha: saveTree(tree) },
        parents: parents.map((sha) => ({ sha })),
      }
      const content = method === 'DELETE' ? null : { sha: tree.get(name) }
      return { ...ok({ content, commit }), drop: repo.drop?.(name) }
    }
    if (!head) return fail(409, 'Git Repository is empty.')
    if (method === 'GET') {
      const [, kind, ref] = path.match(/^\/(git\/trees|git\/blobs|git\/commits|commits)\/(.+)$/) ?? []
      if (kind === 'git/trees') {
        const commit = commits.get(ref === 'main' ? (repo.shown ?? head) : ref)
        const entries = commit?.tree ?? trees.get(ref)
        if (!entries) return fail(404, 'Not Found')
        const list = [...entries].map(([path, sha]) => ({
          path,
          sha,
          mode: '100644',
          type: 'blob',
          size: Buffer.byteLength(blobs.get(sha) ?? ''),
        }))
        return ok({ sha: commit?.sha ?? ref, truncated: false, tree: list })
      }
      if (kind === 'git/blobs') {
        const text = blobs.get(ref)
        if (text === undefined) return fail(404, 'Not Found')
        return ok({
          encoding: 'base64',
          content: (others.get(ref) ?? Buffer.from(text)).toString('base64'),
        })
      }
      if (kind === 'git/commits') {
        const commit = commits.get(ref)
        return commit ? ok({ sha: ref, tree: { sha: saveTree(commit.tree) } }) : fail(404, 'Not Found')
      }
      if (kind === 'commits') {
        const commit = commits.get(ref)
        if (!commit) return fail(404, 'Not Found')
        const files = changes(before(commit), commit.tree)
        return ok({ sha: ref, commit: { message: commit.message }, files })
      }
      if (path.startsWith('/compare/')) {
        const [old, now] = path.slice('/compare/'.length).split('...')
        if (!commits.has(old) || !commits.has(now)) return fail(404, 'Not Found')
        const past = new Set(log(old).map(({ sha }) => sha))
        const behind = log(old).some(({ sha }) => sha === now)
        const status = old === now ? 'identical' : behind ? 'behind' : 'ahead'
        const later = log(now).filter(({ sha }) => !past.has(sha))
        const files = changes(commits.get(old)!.tree, commits.get(now)!.tree)
        return ok({ status, commits: later.map(({ sha }) => ({ sha })).reverse(), files })
      }
      if (path === '/git/ref/heads/main') return ok({ ref: 'refs/heads/main', object: { sha: head } })
      if (path === '/commits') {
        const name = query.get('path')
        const until = query.get('until')
        const size = Number(query.get('per_page') ?? 30)
        const start = (Number(query.get('page') ?? 1) - 1) * size
        const found = log(query.get('sha') ?? head).filter(
          (commit) =>
            (!name || commit.tree.get(name) !== before(commit).get(name)) &&
            (!until || Date.parse(commit.date) <= Date.parse(until)),
        )
        return ok(
          found.slice(start, start + size).map(({ sha, message, date }) => ({
            sha,
            commit: { message, author: { date } },
          })),
        )
      }
      if (path.startsWith('/contents/')) {
        const entries = commits.get(query.get('ref') ?? head)?.tree
        const sha = entries?.get(path.slice('/contents/'.length))
        return sha ? ok({ sha }) : fail(404, 'Not Found')
      }
    }
    if (path === '/git/blobs') return ok({ sha: blob(body.content) })
    if (path === '/git/trees') {
      const entries = new Map(trees.get(body.base_tree))
      for (const { path, sha, content } of body.tree as Entry[]) {
        const refused = repo.refuse?.(path)
        if (refused) return fail(refused, 'Refused')
        if (sha === null) {
          if (!entries.delete(path)) return fail(422, 'GitRPC::BadObjectState')
        } else entries.set(path, sha ?? blob(content!))
      }
      return ok({ sha: saveTree(entries) })
    }
    if (path === '/git/commits')
      return ok({ sha: saveCommit(trees.get(body.tree)!, body.message, body.parents) })
    if (path === '/git/refs/heads/main') {
      if (!log(body.sha).some(({ sha }) => sha === head))
        return fail(422, 'Update is not a fast forward')
      const old = new Map(tree)
      moveTo(body.sha)
      const changed = [...new Set([...old.keys(), ...tree.keys()])].filter(
        (path) => old.get(path) !== tree.get(path),
      )
      for (const path of changed) writes.push((tree.has(path) ? 'PUT ' : 'DELETE ') + path)
      return { ...ok({ object: { sha: head } }), drop: changed.some((path) => repo.drop?.(path)) }
    }
    return fail(404, 'Not Found')
  }
  for (const [path, text] of Object.entries(files ?? {})) tree.set(path, blob(text))
  if (files) moveTo(saveCommit(tree, 'Start', []))
  return repo
}
export type FakeGitHub = ReturnType<typeof fakeGitHub>

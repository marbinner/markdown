import { test } from 'node:test'
import assert from 'node:assert/strict'
import { availableName, isNote, noteName, type Note } from '../src/notebook/notebook.ts'
import { reconcile, uploadOne, uploads, pending, NoteError, type Remote } from '../src/sync/reconcile.ts'
import { GitHub } from '../src/sync/github.ts'
import { repositories } from '../src/sync/repositories.ts'
import worker from '../worker/index.ts'
import { callbackUrl, clientId } from '../worker/public.ts'

function fixture() {
  const note: Note = { path: 'n.md', text: 'draft', dirty: true, base: 'old', cursor: 1 }
  const notes = new Map([[note.path, note]])
  const apply = async (...changes: Note[]) => {
    for (const n of changes)
      if (n.deleted && !n.dirty) notes.delete(n.path)
      else notes.set(n.path, n)
  }
  const api: Remote = {
    tree: async () => new Map([['n.md', 'new']]),
    read: async (sha) => (sha === 'old' ? 'original' : 'remote'),
    write: async () => 'saved',
  }
  return { notes, note, api, apply }
}
test('path validation and git metadata safety', () => {
  assert.equal(noteName(' Math/Proof '), 'Math/Proof.md')
  for (const bad of [
    'a//p.md',
    '.git/config.md',
    '../a.md',
    '/.md',
    'a/../b.md',
    'a\\x.md',
    'a\0b.md',
    'file.png',
  ])
    assert.equal(isNote(bad), false)
})
test('a conflicting edit keeps the server file and the unsynced draft', async () => {
  const { notes, api, apply } = fixture()
  await reconcile(notes, api, apply)
  assert.equal(notes.get('n.md')?.text, 'remote')
  const draft = notes.get('n (local conflict).md')!
  assert.equal(draft.text, 'draft')
  assert.equal(draft.base, undefined)
  assert.equal(draft.conflict, true)
  await uploadOne(notes, api, apply)
  assert.equal(pending(notes).length, 0)
})
test('generated paths remain valid for long names, repeated conflicts and deep folders', async () => {
  const longest = 'D/'.repeat(249) + 'l'.repeat(11) + '.md'
  const basename = '📄'.repeat(254) + 'q.md'
  for (const path of [longest, basename]) {
    assert.equal(path.length, 512)
    const used = new Set([path])
    for (let i = 2; i <= 12; i++) {
      const copy = availableName(path, used)
      assert.equal(isNote(copy), true)
      assert.ok(!used.has(copy))
      assert.doesNotThrow(() => encodeURIComponent(copy))
      used.add(copy)
    }
    const { notes, api, apply } = fixture()
    notes.clear()
    notes.set(path, { path, text: 'local', cursor: 0, dirty: true })
    api.tree = async () => new Map([[path, 'remote']])
    api.read = async (sha) => {
      if (sha !== 'remote') throw new NoteError('Not there')
      return 'remote'
    }
    await reconcile(notes, api, apply)
    const draft = pending(notes)[0]
    assert.ok(isNote(draft.path))
    assert.match(draft.path, /\(local conflict\)\.md$/)
    assert.equal(draft.text, 'local')
    assert.equal(notes.get(path)?.text, 'remote')
  }
})
test('editing while a PUT is running keeps new changes queued', async () => {
  const { notes, note, api, apply } = fixture()
  api.write = async (sent) => {
    note.text = 'further edits'
    assert.equal(sent.text, 'draft')
    return 'remote-revision'
  }
  await uploadOne(notes, api, apply)
  assert.equal(notes.get('n.md')?.text, 'further edits')
  assert.equal(pending(notes)[0].base, 'remote-revision')
})
test('a stale device cannot delete an updated server file', async () => {
  const { notes, note, api, apply } = fixture()
  note.deleted = true
  await reconcile(notes, api, apply)
  assert.equal(notes.get('n.md')?.text, 'remote')
  assert.equal(pending(notes).length, 0)
})
test('a remote delete preserves an edited draft and removes clean notes', async () => {
  const { notes, api, apply } = fixture()
  notes.set('clean.md', { path: 'clean.md', text: 'clean', base: 'old', cursor: 0 })
  notes.set('other.md', { path: 'other.md', text: 'other', base: 'other', cursor: 0 })
  api.tree = async () => new Map([['other.md', 'other']])
  await reconcile(notes, api, apply)
  assert.deepEqual([...notes.keys()], ['other.md', 'n (local conflict).md'])
})
test('retries after an ambiguous save do not create a duplicate', async () => {
  const { notes, api, apply } = fixture()
  api.read = async () => 'draft'
  await reconcile(notes, api, apply)
  assert.equal(notes.size, 1)
  assert.equal(pending(notes).length, 0)
})
test('rename uploads the target before deleting the source', async () => {
  const { notes, note, api, apply } = fixture()
  note.deleted = true
  notes.set('b.md', { path: 'b.md', text: 'draft', cursor: 0, dirty: true })
  await uploadOne(notes, api, apply)
  assert.equal(notes.get('b.md')?.base, 'saved')
  assert.equal(pending(notes)[0].path, 'n.md')
})
test('public repos, changed IDs and incomplete trees fail closed', async (t) => {
  let metadata = { private: false, visibility: 'public', id: 123, permissions: { push: true } }
  const methods: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    methods.push(init.method!)
    return Response.json(url.includes('/git/trees/') ? { truncated: true, tree: [] } : metadata)
  })
  const github = new GitHub({ repo: 'someone/notes', id: 456, token: 'test' })
  await assert.rejects(() => github.write(fixture().note), /private/)
  metadata = { ...metadata, private: true, visibility: 'private' }
  await assert.rejects(() => github.write(fixture().note), /not the repository you connected/)
  metadata.id = 456
  await assert.rejects(() => github.tree(), /could not list all files/)
  assert.ok(methods.every((method) => method === 'GET'))
})
test('Worker enforces origin, PKCE and fixed callback and exchanges refresh tokens', async (t) => {
  const env = {
    APP_URL: 'https://example.org/markdown/',
    CLIENT_ID: 'test-id',
    CLIENT_SECRET: 'test-secret',
  }
  const send = (body: object, origin = 'https://example.org') =>
    worker.fetch(
      new Request('https://auth.example.org/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify(body),
      }),
      env,
    )
  const calls: URLSearchParams[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://github.com/login/oauth/access_token')
    assert.equal(init.redirect, 'manual')
    calls.push(init.body as URLSearchParams)
    return Response.json({ access_token: 'ok' })
  })
  assert.equal((await send({ code: 'foo' }, 'https://bad.test')).status, 403)
  assert.equal((await send({ code: 'foo' })).status, 400)
  const result = await send({
    code: 'foo',
    code_verifier: 'x'.repeat(43),
    redirect_uri: 'https://bad.test',
  })
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('Cache-Control'), 'no-store')
  await send({ refresh_token: 'refresh' })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].get('redirect_uri'), env.APP_URL)
  assert.equal(calls[1].get('grant_type'), 'refresh_token')
})

test('Worker uses the shared registration and waits for its Cloudflare secret', async (t) => {
  const origin = new URL(callbackUrl).origin
  const exchange = (secret?: string) =>
    worker.fetch(
      new Request('https://auth.example.org/token', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'test-code', code_verifier: 'x'.repeat(43) }),
      }),
      { CLIENT_SECRET: secret },
    )
  const github = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const params = init.body as URLSearchParams
    assert.equal(params.get('redirect_uri'), callbackUrl)
    assert.equal(params.get('client_id'), clientId)
    assert.equal(params.get('client_secret'), 'worker-only')
    return Response.json({ access_token: 'test' })
  })
  assert.equal((await exchange()).status, 503)
  assert.equal(github.mock.callCount(), 0)
  const result = await exchange('worker-only')
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal(github.mock.callCount(), 1)
})

test('Worker distinguishes invalid refresh credentials from a transient GitHub failure', async (t) => {
  const env = { APP_URL: 'https://example.org/', CLIENT_ID: 'test-id', CLIENT_SECRET: 'test-secret' }
  const refresh = () =>
    worker.fetch(
      new Request('https://auth.example.org/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://example.org' },
        body: JSON.stringify({ refresh_token: 'old' }),
      }),
      env,
    )
  let upstream = Response.json({ error: 'bad_refresh_token' })
  t.mock.method(globalThis, 'fetch', async () => upstream)
  assert.equal((await refresh()).status, 401)
  upstream = Response.json({ error: 'unavailable' }, { status: 503 })
  assert.equal((await refresh()).status, 502)
  upstream = Response.redirect('https://example.net/', 307)
  const redirected = await refresh()
  assert.equal(redirected.status, 502)
  assert.equal(redirected.headers.get('Location'), null)
  assert.equal(redirected.headers.get('Access-Control-Allow-Origin'), 'https://example.org')
  upstream = new Response('Temporarily unavailable')
  assert.equal((await refresh()).status, 502)
})

test('the repository picker requires write access for the installation and the user', async (t) => {
  const repo = {
    full_name: 'user/notes',
    private: true,
    visibility: 'private',
    permissions: { push: true },
  }
  const installations = [
    { id: 1, permissions: { contents: 'read' } },
    { id: 2, permissions: { contents: 'write' }, suspended_at: '2026-02-01' },
    { id: 3, permissions: { contents: 'write' } },
  ]
  const entries = [
    { ...repo, id: 7 },
    { ...repo, id: 7 },
    { ...repo, id: 8, permissions: { push: false } },
    { ...repo, id: 9, archived: true },
    { ...repo, id: 10, fork: true },
    { ...repo, id: 11, disabled: true },
    { ...repo, id: 12, visibility: 'internal' },
    { ...repo, id: 13, full_name: 'user/../other' },
  ]
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.method, 'GET')
    const path = new URL(url).pathname
    if (path === '/user/installations')
      return Response.json({ total_count: installations.length, installations })
    assert.equal(path, '/user/installations/3/repositories')
    return Response.json({ total_count: entries.length, repositories: entries })
  })
  assert.deepEqual((await repositories('test')).choices, [{ repo: 'user/notes', id: 7 }])
})

test('one unreadable file or refused note never stops the others', async (t) => {
  const files: Record<string, Buffer> = {
    'latin1.md': Buffer.from([0x63, 0x61, 0x66, 0xe9]),
    'fine.md': Buffer.from('fine'),
  }
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = decodeURIComponent(new URL(url).pathname.replace('/repos/me/notes', ''))
    calls.push(init.method + ' ' + path)
    if (path.startsWith('/git/trees/'))
      return Response.json({
        tree: Object.keys(files).map((path) => ({ path, sha: path, type: 'blob', mode: '100644' })),
      })
    if (path.startsWith('/git/blobs/'))
      return Response.json({
        encoding: 'base64',
        content: files[path.split('/').at(-1)!].toString('base64'),
      })
    if (path === '/contents/refused.md') return new Response('{}', { status: 422 })
    if (init.method === 'PUT') return Response.json({ content: { sha: 'saved' } })
    return Response.json({
      id: 1,
      private: true,
      visibility: 'private',
      permissions: { push: true },
      default_branch: 'main',
    })
  })
  const { notes, apply } = fixture()
  notes.clear()
  for (const path of ['refused.md', 'draft.md'])
    notes.set(path, { path, text: path, cursor: 0, dirty: true })
  const github = new GitHub({ repo: 'me/notes', token: 'test' })
  for (let check = 0; check < 2; check++) {
    const { issues } = await reconcile(notes, github, apply)
    assert.deepEqual([...issues.keys()], ['latin1.md'])
    assert.match(issues.get('latin1.md')!, /UTF-8/)
  }
  assert.equal(notes.get('fine.md')?.text, 'fine')
  assert.equal(notes.has('latin1.md'), false)
  // An immutable blob that can't be decoded is not downloaded twice.
  assert.equal(calls.filter((call) => call === 'GET /git/blobs/latin1.md').length, 1)
  await assert.rejects(uploadOne(notes, github, apply), NoteError)
  await uploadOne(notes, github, apply, { skip: new Set(['refused.md']) })
  assert.deepEqual(
    pending(notes).map((n) => n.path),
    ['refused.md'],
  )
})

test('a deleted original stays on GitHub until its renamed copy has arrived', async () => {
  const { notes, note, api, apply } = fixture()
  note.deleted = true
  notes.set('new.md', { path: 'new.md', text: 'draft', cursor: 0, dirty: true, replaces: 'n.md' })
  const refused = new Set(['new.md'])
  assert.deepEqual(uploads(notes, refused), [])
  await uploadOne(notes, api, apply, { skip: refused })
  assert.equal(notes.get('n.md')?.dirty, true)
  await uploadOne(notes, api, apply)
  await uploadOne(notes, api, apply)
  assert.equal(notes.has('n.md'), false)
  assert.equal(notes.get('new.md')?.base, 'saved')
})

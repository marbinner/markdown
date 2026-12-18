import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  reconcile,
  uploadOne,
  pending,
  isNote,
  noteName,
  type Note,
  type Remote,
} from '../src/notebook.ts'
import { GitHub } from '../src/github.ts'
import worker from '../worker/index.ts'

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
    read: async () => 'remote',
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
  api.tree = async () => new Map()
  await reconcile(notes, api, apply)
  assert.deepEqual([...notes.keys()], ['n (local conflict).md'])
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
  await assert.rejects(() => github.write(fixture().note), /identity/)
  metadata.id = 456
  await assert.rejects(() => github.tree(), /Incomplete/)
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

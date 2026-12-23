import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retired, type Note } from '../src/notebook/notebook.ts'
import {
  blobId,
  NoteError,
  NotesMissing,
  reconcile,
  uploadOne,
  uploads,
  type Remote,
} from '../src/sync/reconcile.ts'
import { GitHub } from '../src/sync/github.ts'

// A device and a repository that names versions after their content, like Git.
async function setup(files: Record<string, string> = {}) {
  const notes = new Map<string, Note>()
  const tree = new Map<string, string>()
  const blobs = new Map<string, string>()
  const remote = {
    tree,
    async set(path: string, text: string) {
      const id = (await blobId(text))!
      blobs.set(id, text)
      tree.set(path, id)
      return id
    },
    text: (path: string) => blobs.get(tree.get(path) ?? ''),
  }
  const api: Remote = {
    tree: async () => new Map(tree),
    read: async (sha) => blobs.get(sha)!,
    async write({ path, text, base, deleted }) {
      assert.equal(tree.get(path), base, 'a write must name the version it replaces')
      if (!deleted) return remote.set(path, text)
      tree.delete(path)
      return undefined
    },
  }
  const apply = async (...changes: Note[]) => {
    for (const note of changes)
      if (note.deleted && !note.dirty) notes.delete(note.path)
      else notes.set(note.path, note)
  }
  const type = (path: string, text: string) => Object.assign(notes.get(path)!, { text, dirty: true })
  const sync = () => reconcile(notes, api, apply)
  for (const [path, text] of Object.entries(files)) await remote.set(path, text)
  await sync()
  return { notes, remote, api, apply, type, sync, upload: () => uploadOne(notes, api, apply) }
}
type Device = Awaited<ReturnType<typeof setup>>

// The upload arrives, but the connection drops before the reply.
async function loseReply({ api, upload }: Device) {
  const { write } = api
  api.write = async (note) => {
    await write(note)
    throw new Error('Connection lost')
  }
  await assert.rejects(upload(), /Connection lost/)
  api.write = write
}

test('version names match the ones Git gives', async () => {
  // From `printf 'Straße\n' | git hash-object --stdin` and so on.
  assert.equal(await blobId(''), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
  assert.equal(await blobId('hello\n'), 'ce013625030ba8dba906f756967f9e9ca394464a')
  assert.equal(await blobId('Straße\n'), '4b17e166d74fc9d17e5b6251bfe3130518068f9a')
})

test('an upload whose reply got lost is recognized after further typing', async () => {
  const device = await setup({ 'n.md': 'one' })
  const { notes, remote, type, sync, upload } = device
  type('n.md', 'one two')
  await loseReply(device)
  type('n.md', 'one two three')
  await sync()
  assert.deepEqual([...notes.keys()], ['n.md'])
  assert.equal(notes.get('n.md')?.text, 'one two three')
  await upload()
  assert.equal(remote.text('n.md'), 'one two three')
  assert.equal(notes.get('n.md')?.dirty, false)
  assert.equal(notes.get('n.md')?.sent, undefined)
})

test('a new note is recognized too, also after deleting it here', async () => {
  const device = await setup()
  const { notes, remote, apply, type, sync, upload } = device
  await apply({ path: 'new.md', text: 'draft', cursor: 0, dirty: true })
  await loseReply(device)
  type('new.md', 'draft, continued')
  await sync()
  assert.deepEqual([...notes.keys()], ['new.md'])
  await apply({ ...notes.get('new.md')!, deleted: true, dirty: true })
  await sync()
  await upload()
  assert.equal(notes.size, 0)
  assert.equal(remote.tree.size, 0)
})

test('an upload that arrives late is still recognized', async () => {
  const device = await setup({ 'n.md': 'one' })
  const { notes, remote, api, type, sync, upload } = device
  const { write } = api
  // The first try times out here while it is still on its way to GitHub.
  api.write = async () => {
    throw new Error('Timed out')
  }
  type('n.md', 'one two')
  await assert.rejects(upload())
  type('n.md', 'one two three')
  await assert.rejects(upload())
  api.write = write
  await remote.set('n.md', 'one two')
  await sync()
  assert.deepEqual([...notes.keys()], ['n.md'])
  assert.equal(notes.get('n.md')?.text, 'one two three')
})

test('full storage does not stop an upload', async () => {
  const { notes, remote, api, apply, type } = await setup({ 'n.md': 'one' })
  type('n.md', 'two')
  let full = true
  await uploadOne(notes, api, async (...changes) => {
    if (full) {
      full = false
      throw new Error('Storage is full')
    }
    await apply(...changes)
  })
  assert.equal(remote.text('n.md'), 'two')
})

test('a note with photos gets more time to download, since six share the connection', async (t) => {
  const waits: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    waits.push(ms)
    return new AbortController().signal
  })
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.includes('/git/blobs/')) return Response.json({ encoding: 'base64', content: '' })
    const file = { type: 'blob', mode: '100644' }
    return Response.json({
      ...{ id: 1, private: true, visibility: 'private', permissions: { push: true } },
      tree: [
        { ...file, path: 'Short.md', sha: 'short', size: 2000 },
        { ...file, path: 'Photo.md', sha: 'photo', size: 5e6 },
      ],
    })
  })
  const github = new GitHub({ repo: 'me/notes', token: 'test' })
  await github.tree()
  waits.length = 0
  for (const sha of ['short', 'photo', 'older version']) await github.read(sha)
  const [short, photo, older] = waits
  assert.ok(short < 25000)
  assert.ok(photo > 300000)
  assert.ok(older > 60000)
})

test('a file list that lags behind does not bring old text back', async (t) => {
  const files = new Map([['n.md', 'old']])
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'PUT') return Response.json({ content: { sha: 'new' } })
    if (init.method === 'DELETE') return Response.json({})
    if (!url.includes('/git/trees/'))
      return Response.json({
        id: 1,
        private: true,
        visibility: 'private',
        permissions: { push: true },
        default_branch: 'main',
      })
    const tree = [...files].map(([path, sha]) => ({ path, sha, type: 'blob', mode: '100644' }))
    return Response.json({ tree })
  })
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 })
  const github = new GitHub({ repo: 'me/notes', token: 'test' })
  const note = { path: 'n.md', text: 'text', cursor: 0, base: 'old' }
  await github.write(note)
  assert.equal((await github.tree()).get('n.md'), 'new')
  // Someone else's edit shows up at once.
  files.set('n.md', 'other')
  assert.equal((await github.tree()).get('n.md'), 'other')
  files.set('n.md', 'new')
  await github.write({ ...note, base: 'new', deleted: true })
  assert.equal((await github.tree()).has('n.md'), false)
  // An old version that stays is a real change.
  t.mock.timers.tick(61000)
  assert.equal((await github.tree()).get('n.md'), 'new')
})

test('edits from two devices are combined, including what is typed meanwhile', async () => {
  const { notes, remote, api, type, sync, upload } = await setup({ 'n.md': 'one\n\ntwo' })
  type('n.md', 'one,\n\ntwo')
  await remote.set('n.md', 'one\n\ntwo\n\nthree')
  const { read } = api
  api.read = async (sha) => {
    type('n.md', notes.get('n.md')!.text.replace(',', ',,'))
    return read(sha)
  }
  assert.deepEqual((await sync()).merged, ['n.md'])
  api.read = read
  const note = notes.get('n.md')!
  assert.equal(note.text, 'one,,,\n\ntwo\n\nthree')
  assert.equal(note.dirty, true)
  assert.equal(notes.size, 1)
  await upload()
  assert.equal(remote.text('n.md'), note.text)
})

test('edits to the same line keep both versions', async () => {
  const { notes, remote, type, sync } = await setup({ 'n.md': 'one\n\ntwo' })
  type('n.md', 'one, mine\n\ntwo')
  await remote.set('n.md', 'one, theirs\n\ntwo')
  assert.deepEqual((await sync()).merged, [])
  assert.equal(notes.get('n.md')?.text, 'one, theirs\n\ntwo')
  assert.equal(notes.get('n (local conflict).md')?.text, 'one, mine\n\ntwo')
})

test('a conflict mark stays when another device edits the copy', async () => {
  const { notes, remote, type, sync, upload } = await setup({ 'n.md': 'one' })
  type('n.md', 'mine')
  await remote.set('n.md', 'theirs')
  await sync()
  await upload()
  await remote.set('n (local conflict).md', 'mine, longer')
  await sync()
  const copy = notes.get('n (local conflict).md')
  assert.deepEqual([copy?.text, copy?.conflict], ['mine, longer', true])
})

test('only edits that differ are reported as combined', async () => {
  const { notes, remote, type, sync } = await setup({ 'n.md': 'one\n\ntwo' })
  type('n.md', 'ONE\n\ntwo')
  await remote.set('n.md', 'ONE\n\ntwo\n\nthree')
  assert.deepEqual((await sync()).merged, [])
  assert.deepEqual([notes.get('n.md')?.text, notes.get('n.md')?.dirty], ['ONE\n\ntwo\n\nthree', false])
})

test('without the last synced version, both versions are kept', async () => {
  const { notes, remote, api, type, sync } = await setup({ 'n.md': 'one\n\ntwo' })
  const base = notes.get('n.md')!.base
  const { read } = api
  api.read = async (sha) => {
    if (sha === base) throw new NoteError('Gone')
    return read(sha)
  }
  type('n.md', 'ONE\n\ntwo')
  await remote.set('n.md', 'one\n\nTWO')
  await sync()
  assert.equal(notes.get('n.md')?.text, 'one\n\nTWO')
  assert.equal(notes.get('n (local conflict).md')?.text, 'ONE\n\ntwo')
  // A failed connection is different. Wait and try the same thing again.
  type('n.md', 'ONE\n\nTWO')
  await remote.set('n.md', 'one\n\nTWO\n\nthree')
  api.read = async () => {
    throw new Error('Offline')
  }
  await assert.rejects(sync(), /Offline/)
  assert.equal(notes.size, 2)
  api.read = read
  await sync()
  assert.equal(notes.get('n.md')?.text, 'ONE\n\nTWO\n\nthree')
})

test('a refused note holds back only the file it was renamed from', async () => {
  const { notes, apply } = await setup({ 'old.md': 'long', 'other.md': 'other' })
  const [old, other] = [notes.get('old.md')!, notes.get('other.md')!]
  await apply(
    { path: 'new.md', text: 'long', cursor: 0, dirty: true, replaces: 'old.md' },
    retired(old),
    retired(other),
  )
  const paths = (skip: string[]) => uploads(notes, new Set(skip)).map((n) => n.path)
  assert.deepEqual(paths(['new.md']), ['other.md'])
  assert.deepEqual(paths([]), ['new.md', 'other.md'])
  // Deleting the new note as well leaves nothing to wait for.
  await apply(retired(notes.get('new.md')!))
  assert.deepEqual(paths([]), ['old.md', 'other.md'])
})

const many = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => ['Note ' + i + '.md', 'Text ' + i]))

test('sync asks before it removes most of the notebook, but not after a few deletions', async () => {
  const survives = async (total: number, removed: number) => {
    const { notes, remote, sync } = await setup(many(total))
    for (let i = 0; i < removed; i++) remote.tree.delete('Note ' + i + '.md')
    try {
      await sync()
      return false
    } catch (error) {
      assert.ok(error instanceof NotesMissing)
      assert.equal(error.paths.length, removed)
      assert.equal(notes.size, total)
      return true
    }
  }
  assert.equal(await survives(80, 80), true)
  assert.equal(await survives(80, 21), true)
  assert.equal(await survives(10, 6), true)
  assert.equal(await survives(2, 2), true)
  assert.equal(await survives(1, 1), false)
  assert.equal(await survives(6, 4), false)
  assert.equal(await survives(80, 15), false)
})

test('agreeing removes the notes, and moved notes do not count as missing', async () => {
  const { notes, remote, api, apply, type } = await setup(many(30))
  for (const [path, id] of [...remote.tree]) {
    remote.tree.delete(path)
    remote.tree.set('Moved/' + path, id)
  }
  await reconcile(notes, api, apply)
  assert.equal(notes.size, 30)
  assert.ok([...notes.keys()].every((path) => path.startsWith('Moved/')))

  type('Moved/Note 3.md', 'Not saved yet')
  remote.tree.clear()
  await assert.rejects(reconcile(notes, api, apply), NotesMissing)
  await reconcile(notes, api, apply, { agreed: new Set(notes.keys()) })
  // Text that never reached GitHub stays, as with any other deletion.
  assert.deepEqual([...notes.keys()], ['Moved/Note 3 (local conflict).md'])
})

test('notes that were moved and edited do not count as missing', async () => {
  const words = (i: number) => `# Lemma ${i}\n\nEvery vector space ${i} has a basis by Zorn.`
  const texts = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`Note ${i}.md`, words(i)]))
  const { notes, remote, api, apply } = await setup(texts)
  for (let i = 0; i < 5; i++) {
    remote.tree.delete(`Note ${i}.md`)
    await remote.set(`Moved/Note ${i}.md`, words(i) + '\nEdited there.')
  }
  await reconcile(notes, api, apply)
  assert.equal(notes.size, 8)
  assert.match(notes.get('Moved/Note 3.md')!.text, /Edited there/)
  // Something else in their place is no reason to let them go.
  const other = await setup(texts)
  for (let i = 0; i < 8; i++) {
    other.remote.tree.delete(`Note ${i}.md`)
    await other.remote.set(`src/file ${i}.md`, 'function unrelated() { return ' + i + ' }')
  }
  await assert.rejects(reconcile(other.notes, other.api, other.apply), NotesMissing)
})

test('notes download six at a time and arrive in order', async () => {
  const { notes, remote, api, apply } = await setup()
  for (const [path, text] of Object.entries(many(20))) await remote.set(path, text)
  const { read } = api
  let running = 0
  let most = 0
  api.read = async (sha) => {
    most = Math.max(most, ++running)
    // Later notes answer sooner.
    await new Promise((resolve) => setTimeout(resolve, 20 - (notes.size % 7)))
    running--
    return read(sha)
  }
  await reconcile(notes, api, apply)
  assert.equal(most, 6)
  assert.deepEqual([...notes.keys()], Object.keys(many(20)))
})

test('a failed download keeps what arrived before it and starts nothing new', async () => {
  const { notes, remote, api, apply, sync } = await setup()
  for (const [path, text] of Object.entries(many(40))) await remote.set(path, text)
  const ids = [...remote.tree.values()]
  const { read } = api
  const started: string[] = []
  api.read = async (sha) => {
    started.push(sha)
    if (sha === ids[2]) throw new NoteError('Not text')
    if (sha === ids[5]) throw new Error('Rate limit')
    return read(sha)
  }
  await assert.rejects(reconcile(notes, api, apply), /Rate limit/)
  assert.deepEqual([...notes.keys()], ['Note 0.md', 'Note 1.md', 'Note 3.md', 'Note 4.md'])
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.ok(started.length <= 11, started.length + ' downloads started')
  api.read = read
  await sync()
  assert.equal(notes.size, 40)
})

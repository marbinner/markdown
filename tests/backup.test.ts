import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Extras, type Extra, type Known, type Values } from '../src/sync/extras.ts'
import { NoteError } from '../src/sync/reconcile.ts'
import { Paused, RemoteChanged } from '../src/sync/request.ts'
import { defaults } from '../src/core/settings.ts'
import { listSettings, withList } from '../src/sync/ownFiles.ts'
import { pagesOf } from '../src/sync/versions.ts'
import { connectTo, device } from './remote.ts'
import { fakeGitHub } from './fakeGitHub.ts'

let disconnect = () => {}
afterEach(() => disconnect())
const many = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`Note ${i}.md`, 'Text ' + i]))

test('a first backup sends many notes in a few steps', async () => {
  const repo = fakeGitHub()
  disconnect = connectTo(repo)
  const laptop = device(repo, many(250))
  assert.equal(await laptop.sync(), 3)
  assert.equal(repo.tree.size, 250)
  assert.equal(repo.commits.length, 4)
  assert.equal(repo.commits[0].message.split('\n')[0], 'Save 50 notes')
  assert.ok([...laptop.notes.values()].every((note) => !note.dirty && note.base && !note.sent))
  // What nobody changes costs nothing.
  repo.requests.length = 0
  await laptop.sync()
  assert.deepEqual(repo.requests, ['GET ', 'GET /git/trees/main'])
})

test('an empty repository gets its first note the simple way and the rest together', async () => {
  const repo = fakeGitHub(null)
  disconnect = connectTo(repo)
  const laptop = device(repo, many(30))
  assert.equal(await laptop.sync(), 2)
  assert.equal(repo.tree.size, 30)
  assert.equal(repo.commits.length, 2)
})

test('a conflict while the repository is created does not count as empty', async () => {
  const repo = fakeGitHub({ 'A.md': 'a' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  repo.intercept = ({ path }) =>
    path.startsWith('/git/trees') ? { status: 409, json: { message: 'unavailable' } } : undefined
  await assert.rejects(laptop.sync(), RemoteChanged)
  assert.equal(laptop.text('A.md'), 'a')
})

test('a rename is one step, and its history goes on', async () => {
  const repo = fakeGitHub({ 'Old.md': 'one' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  laptop.write('Old.md', 'two')
  await laptop.sync()
  laptop.rename('Old.md', 'New.md')
  assert.equal(await laptop.sync(), 1)
  assert.deepEqual([...repo.tree.keys()], ['New.md'])
  const [latest] = repo.commits
  assert.equal(latest.message.split('\n')[0], 'Rename Old.md to New.md')
  const versions = await laptop.api.history({ path: 'New.md' })
  assert.equal(versions.length, 1)
  assert.equal(await laptop.api.formerPath('New.md', versions[0].sha), 'Old.md')
  const earlier = await laptop.api.history({ path: 'Old.md', from: versions[0].sha })
  assert.equal(earlier.length, 3)
  assert.equal(await laptop.api.version('Old.md', earlier[2].sha), 'one')
})

test('the history of a note goes on under its earlier names', async () => {
  const repo = fakeGitHub({ 'Lemma.md': 'unrelated' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  laptop.remove('Lemma.md')
  await laptop.sync()
  laptop.write('Draft.md', 'v1')
  await laptop.sync()
  laptop.write('Draft.md', 'v2')
  await laptop.sync()
  // The name belonged to another note before.
  laptop.rename('Draft.md', 'Lemma.md')
  await laptop.sync()
  for (let i = 1; i < 50; i++) repo.set('Lemma.md', 'later ' + i)
  let fail = false
  const next = pagesOf(
    {
      use(ask) {
        if (fail) throw new Error('No connection')
        return ask(laptop.api)
      },
    },
    'Lemma.md',
  )
  // The page ends exactly with the new name.
  const first = await next()
  assert.equal(first.entries.length, 50)
  assert.equal(first.more, true)
  fail = true
  await assert.rejects(next(), /No connection/)
  fail = false
  const second = await next()
  assert.deepEqual(
    second.entries.map(({ path, message }) => [path, message]),
    [
      ['Draft.md', 'Save Draft.md'],
      ['Draft.md', 'Save Draft.md'],
    ],
  )
  assert.equal(second.more, false)
})

test('the history follows notes that swap their names', async () => {
  const repo = fakeGitHub({ 'A.md': 'one', 'B.md': 'two' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  repo.change((files) => {
    const [a, b] = [files.get('A.md')!, files.get('B.md')!]
    files.set('A.md', b).set('B.md', a)
  }, 'Save 2 notes\n\nB.md → A.md\nA.md → B.md')
  const next = pagesOf({ use: (ask) => ask(laptop.api) }, 'A.md')
  const { entries, more } = await next()
  assert.deepEqual(
    entries.map(({ path }) => path),
    ['A.md', 'A.md'],
  )
  assert.equal(more, false)
})

test('a large note moves without being sent again', async () => {
  const text = 'photo '.repeat(400000)
  const repo = fakeGitHub({ 'Photo.md': text, 'Small.md': 'x' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  laptop.rename('Photo.md', 'Album.md')
  await laptop.sync()
  assert.equal(repo.commits[0].message.split('\n')[0], 'Rename Photo.md to Album.md')
  assert.ok(!repo.requests.includes('POST /git/blobs'))
  laptop.write('Album.md', text + 'more')
  laptop.rename('Album.md', 'Photo.md')
  const { length } = repo.commits
  await laptop.sync()
  assert.equal(repo.commits.length, length + 1)
  assert.equal(repo.text('Photo.md'), text + 'more')
  assert.deepEqual([...repo.tree.keys()].sort(), ['Photo.md', 'Small.md'])
})

test('a note that was rewritten and renamed at once keeps its history', async () => {
  const repo = fakeGitHub({ 'Old.md': 'one', 'Other.md': 'x' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  laptop.write('Old.md', 'something else')
  laptop.rename('Old.md', 'New.md')
  laptop.write('Other.md', 'y')
  await laptop.sync()
  const [{ message, sha }] = repo.commits
  assert.deepEqual(message.split('\n').slice(2).sort(), ['Old.md → New.md', 'Other.md'])
  assert.equal(await laptop.api.formerPath('New.md', sha), 'Old.md')
  assert.equal(await laptop.api.formerPath('Other.md', sha), undefined)
})

test('someone else who saves at the same moment is not overwritten', async () => {
  const repo = fakeGitHub({ 'A.md': 'a', 'B.md': 'b' })
  let interfere = () => {}
  disconnect = connectTo(repo, () => {
    if (!repo.requests.at(-1)!.startsWith('POST /git/commits')) return
    interfere()
    interfere = () => {}
  })
  const laptop = device(repo)
  await laptop.sync()
  laptop.write('A.md', 'laptop')
  laptop.write('B.md', 'laptop')
  interfere = () => repo.set('C.md', 'phone')
  await assert.rejects(laptop.sync(), RemoteChanged)
  assert.equal(repo.text('A.md'), 'a')
  await laptop.sync()
  assert.equal(repo.text('A.md'), 'laptop')
  assert.equal(repo.text('C.md'), 'phone')
  assert.equal(laptop.text('C.md'), 'phone')
})

test('one refused note is found, and all others arrive', async () => {
  const repo = fakeGitHub()
  disconnect = connectTo(repo)
  repo.refuse = (path) => (path === 'Note 60.md' ? 422 : undefined)
  const laptop = device(repo, many(100))
  const refused = new Set<string>()
  for (let round = 0; round < 60 && repo.tree.size < 99; round++)
    await laptop.round(refused).catch((error) => {
      assert.ok(error instanceof NoteError)
      if (repo.requests.at(-1) === 'PUT /contents/Note 60.md') refused.add('Note 60.md')
    })
  assert.equal(repo.tree.size, 99)
  assert.ok(laptop.notes.get('Note 60.md')!.dirty)
})

test('if saving together does not work at all, the notes go one by one', async () => {
  const repo = fakeGitHub({ 'A.md': 'a' })
  disconnect = connectTo(repo)
  repo.intercept = ({ method }) =>
    method === 'PATCH' ? { status: 422, json: { message: 'Protected' } } : undefined
  const laptop = device(repo, { 'B.md': 'b', 'C.md': 'c' })
  await assert.rejects(laptop.sync())
  await laptop.sync()
  assert.deepEqual([...repo.tree.keys()].sort(), ['A.md', 'B.md', 'C.md'])
  assert.equal(repo.requests.filter((request) => request.startsWith('PATCH')).length, 1)
})

test('several notes whose reply got lost are recognized after further typing', async () => {
  const repo = fakeGitHub({ 'A.md': 'a', 'B.md': 'b' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  laptop.write('A.md', 'a line')
  laptop.write('B.md', 'b line')
  repo.drop = () => true
  await assert.rejects(laptop.sync())
  repo.drop = undefined
  laptop.write('A.md', 'a line that went on')
  await laptop.sync()
  assert.equal(repo.text('A.md'), 'a line that went on')
  assert.deepEqual([...laptop.notes.keys()].sort(), ['A.md', 'B.md'])
})

test('a file list from before the own commit does not bring old text back', async () => {
  const repo = fakeGitHub({ 'A.md': 'a', 'B.md': 'b' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  const late = repo.answer({
    method: 'GET',
    url: 'https://api.github.com/repos/someone/notes/git/trees/main',
  })
  laptop.write('A.md', 'new a')
  laptop.write('B.md', 'new b')
  await laptop.sync()
  repo.intercept = ({ path }) => (path === '/git/trees/main' ? late : undefined)
  laptop.write('A.md', 'newer a')
  laptop.write('B.md', 'newer b')
  await laptop.sync()
  assert.equal(repo.text('A.md'), 'newer a')
  assert.equal(laptop.text('B.md'), 'newer b')
  assert.equal(laptop.notes.size, 2)
})

test('a late list does not hide what another window has just saved', async () => {
  const repo = fakeGitHub({ 'A.md': 'a', 'B.md': 'b' })
  disconnect = connectTo(repo)
  const first = device(repo)
  const second = device(repo)
  second.memory = first.memory
  await first.sync()
  await second.sync()
  const late = repo.answer({
    method: 'GET',
    url: 'https://api.github.com/repos/someone/notes/git/trees/main',
  })
  first.write('A.md', 'new a')
  await first.sync()
  second.write('B.md', 'new b')
  await second.sync()
  // Windows share their notes, and somebody is already typing on.
  first.notes.set('B.md', { ...second.notes.get('B.md')!, text: 'newer b', dirty: true })
  repo.intercept = ({ path }) => (path === '/git/trees/main' ? late : undefined)
  await assert.rejects(first.reconcile(), RemoteChanged)
  assert.deepEqual([...first.notes.keys()].sort(), ['A.md', 'B.md'])
  repo.intercept = undefined
  await first.sync()
  assert.equal(repo.text('B.md'), 'newer b')
})

test('a protected branch is told apart from a repository that keeps changing', async () => {
  const repo = fakeGitHub({ 'A.md': 'a' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  laptop.write('A.md', 'b')
  const message = 'Repository rule violations found\n\nChanges must be made through a pull request.'
  repo.intercept = ({ method, path }) =>
    method === 'PATCH' || (method === 'PUT' && path.startsWith('/contents/'))
      ? { status: method === 'PUT' ? 409 : 422, json: { message } }
      : undefined
  await assert.rejects(laptop.sync(), /rules of this repository/)
})

test('an older copy of the notebook is not an edit', async () => {
  const repo = fakeGitHub({ 'A.md': 'first', 'B.md': 'one\ntwo\n', 'C.md': 'theirs' })
  disconnect = connectTo(repo)
  repo.set('A.md', 'second')
  const laptop = device(repo, { 'A.md': 'first', 'B.md': 'one\r\ntwo', 'C.md': 'mine' })
  await laptop.reconcile(true)
  assert.equal(laptop.text('A.md'), 'second')
  assert.equal(laptop.text('B.md'), 'one\ntwo\n')
  assert.equal(laptop.text('C.md'), 'theirs')
  assert.equal(laptop.text('C (local conflict).md'), 'mine')
  assert.equal(laptop.notes.size, 4)
})

test('text that only got half way to GitHub is an edit and never gives way', async () => {
  const repo = fakeGitHub({ 'A.md': 'a' })
  let interfere = () => {}
  disconnect = connectTo(repo, () => {
    if (!repo.requests.at(-1)!.startsWith('POST /git/commits')) return
    interfere()
    interfere = () => {}
  })
  const laptop = device(repo)
  await laptop.sync()
  laptop.write('New.md', 'laptop')
  laptop.write('Other.md', 'laptop, too')
  interfere = () => repo.set('New.md', 'phone')
  await assert.rejects(laptop.sync(), RemoteChanged)
  await laptop.sync()
  assert.equal(laptop.text('New.md'), 'phone')
  assert.equal(repo.text('New (local conflict).md'), 'laptop')
})

/** Two devices with the same notes. */
async function pair(files: Record<string, string>) {
  const repo = fakeGitHub(files)
  disconnect = connectTo(repo)
  const laptop = device(repo)
  const phone = device(repo)
  await laptop.sync()
  await phone.sync()
  return { repo, laptop, phone }
}
/** The next write arrives, but nobody hears of it. */
function loseReply(repo: ReturnType<typeof fakeGitHub>) {
  repo.drop = () => {
    repo.drop = undefined
    return true
  }
}
const list = (repo: ReturnType<typeof fakeGitHub>) =>
  Object.fromEntries([...repo.tree.keys()].sort().map((path) => [path, repo.text(path)]))
const five = 'one\n\ntwo\n\nthree\n\nfour\n\nfive'

test('an edit on one device follows a note that another one renames', async () => {
  for (const first of ['laptop', 'phone'] as const) {
    const { repo, ...devices } = await pair({ 'A.md': five })
    devices.laptop.rename('A.md', 'Folder/B.md')
    devices.phone.write('A.md', five + '\n\nsix')
    await devices[first].sync()
    await devices[first === 'laptop' ? 'phone' : 'laptop'].sync()
    assert.deepEqual(list(repo), { 'Folder/B.md': five + '\n\nsix' })
    await devices[first].sync()
    for (const { notes } of Object.values(devices)) assert.deepEqual([...notes.keys()], ['Folder/B.md'])
  }
})

test('two devices that rename a note in opposite directions keep it', async () => {
  const { repo, laptop, phone } = await pair({ 'A.md': five })
  laptop.rename('A.md', 'B.md')
  loseReply(repo)
  await assert.rejects(laptop.sync())
  await phone.sync()
  phone.rename('B.md', 'A.md')
  await phone.sync()
  await laptop.sync()
  await phone.sync()
  assert.deepEqual(list(repo), { 'A.md': five })
  for (const { notes } of [laptop, phone])
    assert.deepEqual(
      [...notes.values()].map(({ path, text }) => [path, text]),
      [['A.md', five]],
    )
})

test('two notes that get the same new name on two devices are both kept', async () => {
  const { repo, laptop, phone } = await pair({ 'A.md': 'first', 'B.md': 'second' })
  laptop.rename('A.md', 'New.md')
  phone.rename('B.md', 'New.md')
  await laptop.sync()
  await phone.sync()
  assert.deepEqual(list(repo), { 'New (local conflict).md': 'second', 'New.md': 'first' })
})

test('text that is typed and taken back is no edit', async () => {
  const { repo, laptop, phone } = await pair({ 'A.md': five })
  phone.write('A.md', five + '!')
  phone.write('A.md', five)
  laptop.write('A.md', 'new')
  await laptop.sync()
  await phone.sync()
  assert.deepEqual(list(repo), { 'A.md': 'new' })
  assert.equal(phone.text('A.md'), 'new')
})

test('a lost reply is no conflict, even after another device has gone on', async () => {
  const { repo, laptop, phone } = await pair({ 'A.md': five })
  laptop.write('A.md', five + '\n\nlaptop')
  loseReply(repo)
  await assert.rejects(laptop.sync())
  await phone.sync()
  phone.write('A.md', five + '\n\nlaptop and phone')
  await phone.sync()
  await laptop.sync()
  assert.deepEqual(list(repo), { 'A.md': five + '\n\nlaptop and phone' })
  assert.deepEqual(list(repo)['A.md'], laptop.text('A.md'))
})

test('a new note with the old name of another one is left alone after a lost reply', async () => {
  const { repo, laptop, phone } = await pair({ 'A.md': five })
  laptop.rename('A.md', 'B.md')
  loseReply(repo)
  await assert.rejects(laptop.sync())
  await phone.sync()
  phone.write('A.md', 'something else')
  await phone.sync()
  await laptop.sync()
  assert.deepEqual(list(repo), { 'A.md': 'something else', 'B.md': five })
  assert.equal(laptop.text('A.md'), 'something else')
})

test('a list from before the last save is not mistaken for news', async () => {
  const { repo, laptop } = await pair({ 'A.md': 'a', 'B.md': 'b' })
  const old = repo.head
  laptop.write('A.md', 'new')
  laptop.write('C.md', 'c')
  await laptop.sync()
  repo.shown = old
  // The page that saved knows it by itself. After a reload, it asks GitHub.
  await laptop.sync()
  assert.equal(laptop.text('A.md'), 'new')
  laptop.reload()
  await assert.rejects(laptop.sync(), RemoteChanged)
  repo.shown = undefined
  await laptop.sync()
  assert.deepEqual([...laptop.notes.values()].map(({ text }) => text).sort(), ['b', 'c', 'new'])
})

test('a file that another device puts back at once is news', async () => {
  const { repo, laptop, phone } = await pair({ 'A.md': 'a', 'B.md': 'b' })
  laptop.remove('A.md')
  await laptop.sync()
  await phone.sync()
  phone.write('A.md', 'a')
  await phone.sync()
  await laptop.sync()
  assert.equal(laptop.text('A.md'), 'a')
  assert.equal(repo.text('A.md'), 'a')
})

test('a name that another device has just taken is looked at again', async () => {
  const { repo, laptop } = await pair({ 'A.md': 'a' })
  laptop.write('New.md', 'laptop')
  await laptop.reconcile()
  repo.set('New.md', 'phone')
  await assert.rejects(laptop.api.write(laptop.notes.get('New.md')!), RemoteChanged)
})

test('a note never replaces a folder with its name', async () => {
  const { repo, laptop } = await pair({ 'A.md/B.md': 'b' })
  laptop.write('A.md', 'a')
  await assert.rejects(laptop.sync(), NoteError)
  assert.deepEqual(list(repo), { 'A.md/B.md': 'b' })
})

test('a pause that GitHub asks for is told apart from a refusal', async () => {
  const repo = fakeGitHub({ 'A.md': 'a' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  const cases: [number, Record<string, string>, string, number | undefined][] = [
    [403, { 'Retry-After': '120' }, '', 120],
    [429, {}, '', 60],
    [403, {}, 'You have exceeded a secondary rate limit', 60],
    [
      403,
      { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Date.now() / 1000 + 600) },
      '',
      600,
    ],
    // A clock that is wrong must not stop the sync for days.
    [403, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '99999999999' }, '', 3600],
    [403, {}, 'Resource not accessible by personal access token', undefined],
  ]
  for (const [status, headers, message, seconds] of cases) {
    repo.intercept = () => ({ status, headers, json: { message } })
    const error = await laptop.api.tree().catch((error) => error)
    if (!seconds) assert.match(error.message, /read and write/)
    else {
      assert.ok(error instanceof Paused)
      assert.ok(Math.abs(error.until - Date.now() - seconds * 1000) < 2000, message)
    }
  }
})

test('a renamed repository is found by its number', async () => {
  const repo = fakeGitHub({ 'A.md': 'a' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  await laptop.sync()
  repo.name = 'someone/diary'
  laptop.write('A.md', 'b')
  await laptop.sync()
  assert.equal(laptop.api.session.repo, 'someone/diary')
  assert.equal(repo.text('A.md'), 'b')
})

test('all notes of an earlier day can be listed', async () => {
  const repo = fakeGitHub({ 'A.md': 'a', 'B.md': 'b' })
  disconnect = connectTo(repo)
  const laptop = device(repo)
  repo.now = () => Date.parse('2026-12-10T10:00:00Z')
  repo.remove('B.md')
  const at = async (day: string) => {
    const [latest] = await laptop.api.history({ until: new Date(day), count: 1 })
    return latest && [...(await laptop.api.notesAt(latest.sha)).keys()]
  }
  assert.deepEqual(await at('2026-12-09T23:59:59Z'), ['A.md', 'B.md'])
  assert.deepEqual(await at('2026-12-10T23:59:59Z'), ['A.md'])
  assert.equal(await at('2020-01-01T00:00:00Z'), undefined)
})

// A device with settings, without the rest of the editor.
function holder(initial: Values, now = { ...initial }) {
  const memory = new Map<string, Known>()
  let full = false
  const path = '.markdown/settings.json'
  const extra: Extra = {
    path,
    initial,
    read: () => ({ ...now }),
    use(values) {
      // Settings that this version does not know are left out. Comments have any name.
      const known = Object.keys(extra.initial)
      now = Object.fromEntries(
        Object.entries(values).filter(([name]) => !known.length || known.includes(name)),
      )
    },
  }
  const store = {
    get: async (path: string) => structuredClone(memory.get(path)),
    async set(path: string, known: Known) {
      if (full) throw new DOMException('No space', 'QuotaExceededError')
      memory.set(path, structuredClone(known))
    },
  }
  let extras = new Extras([extra], store)
  return {
    extra,
    set full(value: boolean) {
      full = value
    },
    get extras() {
      return extras
    },
    /** The next version of the editor, which knows more settings. */
    async update(more: Values) {
      now = { ...more, ...now }
      extra.initial = { ...more, ...initial }
      extras = new Extras([extra], store)
      await extras.load()
    },
    /** Something here is not shown, such as a comment whose passage is not there yet. */
    set hidden(names: string[]) {
      extra.read = () =>
        Object.fromEntries(Object.entries(now).filter(([name]) => !names.includes(name)))
    },
    get now() {
      return now
    },
    change: (values: Values) => void (now = { ...now, ...values }),
    drop: (name: string) => {
      const { [name]: _, ...rest } = now
      now = rest
    },
    async sync(repo: ReturnType<typeof fakeGitHub>) {
      const own = new Map([...repo.tree].filter(([name]) => name === path))
      await extras.reconcile({ own, read: async (sha) => repo.blobs.get(sha)! })
      for (const file of extras.pending()) await extras.landed(file, repo.set(file.path, file.text))
    },
  }
}

test('settings of two devices come together, and the latest choice wins', async () => {
  const repo = fakeGitHub()
  const initial = { theme: 'system', font: 'latex' }
  const laptop = holder(initial)
  const phone = holder(initial)
  await laptop.sync(repo)
  assert.equal(repo.tree.size, 0, 'defaults need no file')
  laptop.change({ theme: 'dark' })
  phone.change({ font: 'serif' })
  await laptop.sync(repo)
  await phone.sync(repo)
  await laptop.sync(repo)
  assert.deepEqual(phone.now, { theme: 'dark', font: 'serif' })
  assert.deepEqual(laptop.now, phone.now)
  // Going back to a default is a choice, too.
  phone.change({ theme: 'system' })
  await phone.sync(repo)
  await laptop.sync(repo)
  assert.equal(laptop.now.theme, 'system')
  // Nothing is left to say.
  const { length } = repo.commits
  await phone.sync(repo)
  await laptop.sync(repo)
  assert.equal(repo.commits.length, length)
})

test('a comment that one device removes does not come back from another', async () => {
  const repo = fakeGitHub()
  const laptop = holder({})
  const phone = holder({})
  laptop.change({ a: { text: 'one' }, b: { text: 'two' } })
  await laptop.sync(repo)
  phone.change({ c: { text: 'three' } })
  await phone.sync(repo)
  assert.deepEqual(Object.keys(phone.now).sort(), ['a', 'b', 'c'])
  laptop.drop('a')
  await laptop.sync(repo)
  await phone.sync(repo)
  assert.deepEqual(Object.keys(phone.now).sort(), ['b', 'c'])
  assert.deepEqual(Object.keys(laptop.now).sort(), ['b', 'c'])
})

test('a comment stays away even if its passage moved on this device', async () => {
  const repo = fakeGitHub()
  const laptop = holder({})
  const phone = holder({})
  laptop.change({ a: { text: 'one', from: 1 } })
  await laptop.sync(repo)
  await phone.sync(repo)
  laptop.drop('a')
  await laptop.sync(repo)
  // The text above the passage came along with the removal.
  phone.change({ a: { text: 'one', from: 9 } })
  await phone.sync(repo)
  assert.deepEqual(phone.now, {})
  assert.equal(repo.text('.markdown/settings.json'), '{}\n')
})

test('a comment that has changed there counts more than one that only moved here', async () => {
  const repo = fakeGitHub()
  const [laptop, phone] = [holder({}), holder({})]
  for (const { extra } of [laptop, phone])
    extra.minor = (before, now) => (before as Values).text === (now as Values).text
  laptop.change({ a: { text: 'one', from: 1 }, b: { text: 'two', from: 5 } })
  await laptop.sync(repo)
  await phone.sync(repo)
  laptop.change({ a: { text: 'better', from: 1 } })
  await laptop.sync(repo)
  phone.change({ a: { text: 'one', from: 9 }, b: { text: 'two', from: 14 } })
  await phone.sync(repo)
  assert.deepEqual(phone.now, { a: { text: 'better', from: 1 }, b: { text: 'two', from: 14 } })
  // What someone has really changed on both still ends as the latest choice.
  laptop.change({ a: { text: 'laptop', from: 1 } })
  await laptop.sync(repo)
  phone.change({ a: { text: 'phone', from: 9 } })
  await phone.sync(repo)
  assert.deepEqual(phone.now.a, { text: 'phone', from: 9 })
})

test('an update shows what the version before did not know', async () => {
  const repo = fakeGitHub()
  const [laptop, phone] = [holder({}), holder({})]
  const { use } = phone.extra
  phone.extra.use = ({ a: _, ...values }) => use(values, false)
  laptop.change({ a: { kind: 'new' }, b: { kind: 'old' } })
  await laptop.sync(repo)
  await phone.sync(repo)
  assert.deepEqual(Object.keys(phone.now), ['b'])
  phone.extra.use = use
  await phone.sync(repo)
  assert.deepEqual(Object.keys(phone.now), ['b'], 'the file is the same')
  await phone.update({})
  await phone.sync(repo)
  assert.deepEqual(Object.keys(phone.now), ['a', 'b'])
})

test('a comment that only moved along waits for the next note', async () => {
  const repo = fakeGitHub()
  const laptop = holder({})
  laptop.extra.minor = (before, now) => (before as Values).text === (now as Values).text
  laptop.change({ a: { text: 'one', from: 1 } })
  await laptop.sync(repo)
  laptop.change({ a: { text: 'one', from: 9 } })
  assert.equal(laptop.extras.pending().length, 0)
  assert.match(laptop.extras.pending(true)[0].text, /"from":9/)
  laptop.change({ a: { text: 'other', from: 9 } })
  assert.equal(laptop.extras.pending().length, 1)
})

test('settings arrive on a full device, too', async () => {
  const repo = fakeGitHub()
  const laptop = holder({ theme: 'system' })
  const phone = holder({ theme: 'system' })
  laptop.change({ theme: 'dark' })
  await laptop.sync(repo)
  phone.full = true
  await phone.sync(repo)
  assert.equal(phone.now.theme, 'dark')
})

test('a comment that arrived before its passage can be removed later', async () => {
  const repo = fakeGitHub()
  const laptop = holder({})
  const phone = holder({})
  laptop.change({ a: { text: 'one' } })
  await laptop.sync(repo)
  phone.hidden = ['a']
  await phone.sync(repo)
  phone.hidden = []
  await phone.sync(repo)
  phone.drop('a')
  await phone.sync(repo)
  assert.equal(repo.text('.markdown/settings.json'), '{}\n')
  await laptop.sync(repo)
  assert.deepEqual(laptop.now, {})
})

test('a setting that only a newer version knows is not undone by an older one', async () => {
  const repo = fakeGitHub()
  const laptop = holder({ theme: 'system', cards: true })
  const phone = holder({ theme: 'system' })
  laptop.change({ cards: false })
  await laptop.sync(repo)
  await phone.sync(repo)
  phone.change({ theme: 'dark' })
  await phone.sync(repo)
  assert.match(repo.text('.markdown/settings.json')!, /"cards": false/)
  await phone.update({ cards: true })
  await phone.sync(repo)
  assert.equal(phone.now.cards, false)
  await laptop.sync(repo)
  assert.deepEqual(laptop.now, { theme: 'dark', cards: false })
})

test('a broken settings file stays as it is and does not stop the notes', async () => {
  const repo = fakeGitHub({ '.markdown/settings.json': '{ broken' })
  const laptop = holder({ theme: 'system' })
  laptop.change({ theme: 'dark' })
  await laptop.sync(repo)
  assert.equal(repo.text('.markdown/settings.json'), '{ broken')
  assert.equal(laptop.now.theme, 'dark')
})

test('each kind of device keeps its own size, and a new one starts with it', () => {
  const laptop = { ...defaults(false), fontSize: 18, font: 'serif' as const }
  const list = listSettings(laptop, 'desktop')
  assert.equal(list['desktop.fontSize'], 18)
  assert.ok(!('sidebar' in list) && !('fontSize' in list))
  const second = withList(defaults(false), list, 'desktop', true)
  assert.equal(second.fontSize, 18)
  assert.equal(withList(defaults(false), list, 'desktop', false).fontSize, 15)
  const phone = withList(defaults(true), list, 'touch', true)
  assert.equal(phone.fontSize, 15)
  assert.equal(phone.font, 'serif')
  assert.equal(phone.vim, false)
  // Two shortcuts that change places are never the same in between.
  const swapped = structuredClone(defaults(false))
  const [one, other] = Object.keys(swapped.keys) as (keyof typeof swapped.keys)[]
  swapped.keys = { ...swapped.keys, [one]: swapped.keys[other], [other]: swapped.keys[one] }
  const there = withList(defaults(false), listSettings(swapped, 'desktop'), 'desktop', false)
  assert.deepEqual(there.keys, swapped.keys)
  // A newer version may know more than this one.
  assert.deepEqual(
    withList(defaults(false), { theme: 'purple', later: 1 }, 'desktop', true),
    defaults(false),
  )
  // What cannot be read leaves the settings of this device alone.
  const own = { ...laptop, theme: 'dark' as const }
  own.agent = { ...own.agent, instructions: 'Be brief.' }
  const broken = { theme: 'drak', 'agent.model': 'not a model', font: 'latex' }
  const kept = withList(own, broken, 'desktop', false)
  assert.equal(kept.theme, 'dark')
  assert.equal(kept.font, 'latex')
  assert.deepEqual(kept.agent, own.agent)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moveLinks, prepareLinks } from '../src/notebook/links.ts'
import { folderName, folderOf, moved, notesAt, planMove, restored } from '../src/notebook/moves.ts'
import { retired, type Note } from '../src/notebook/notebook.ts'
import { reconcile, uploadOne, uploads, type Remote } from '../src/sync/reconcile.ts'

const notebook = (...paths: string[]) =>
  new Map(paths.map((path): [string, Note] => [path, { path, text: path, cursor: 0 }]))

test('folders are found by their notes, and their names are checked', () => {
  const notes = notebook('A/B/c.md', 'A/d.md', 'AB/e.md', 'A.md')
  notes.get('A/d.md')!.deleted = true
  assert.deepEqual(
    notesAt(notes, 'A/').map(({ path }) => path),
    ['A/B/c.md'],
  )
  assert.equal(notesAt(notes, 'A.md').length, 1)
  assert.deepEqual(['A/B/c.md', 'A/B/', 'A/', 'd.md'].map(folderOf), ['A/B/', 'A/', '', ''])
  assert.equal(folderName(' /Math/Real analysis/ '), 'Math/Real analysis/')
  for (const bad of ['', '/', 'a//b', '.git', 'a/.b', '../a', 'a\\b'])
    assert.throws(() => folderName(bad), /Use a folder name/, bad)
})

test('a plan names every new path and whatever is in the way', () => {
  const notes = notebook('A/x.md', 'A/Sub/y.md', 'B/x.md', 'B/z.md', 'a.md')
  assert.deepEqual(planMove(notes, 'A/', 'C/D/'), {
    moves: new Map([
      ['A/x.md', 'C/D/x.md'],
      ['A/Sub/y.md', 'C/D/Sub/y.md'],
    ]),
    taken: [],
    others: 0,
  })
  const merge = planMove(notes, 'A/', 'B/')
  assert.deepEqual([merge.taken, merge.others], [['B/x.md'], 2])
  // A different spelling is a new name, not a clash with itself.
  assert.deepEqual(planMove(notes, 'A/', 'a/').taken, [])
  assert.equal(planMove(notes, 'A/', 'A/').moves.size, 0)
  assert.throws(() => planMove(notes, 'A/', 'A/Sub/'), /into itself/)
  assert.throws(() => planMove(notes, 'A/', 'long '.repeat(110).trim() + '/'), /shorter/)
  // A folder can go up into the one around it.
  assert.deepEqual([...planMove(notes, 'A/Sub/', 'A/').moves.values()], ['A/y.md'])
  assert.deepEqual(planMove(notes, 'a.md', 'B/x.md').taken, ['B/x.md'])
  // A deleted note does not block its old name.
  notes.set('B/x.md', { ...notes.get('B/x.md')!, deleted: true })
  assert.deepEqual(planMove(notes, 'a.md', 'B/x.md').taken, [])
})

test('links follow a whole folder, and come back as they were', async () => {
  const texts = {
    'Algebra/Groups/A.md':
      '[b](B.md) [r](../Rings.md) ![](plot.png) ![](gaussian.svg) [web](https://a.b/)',
    'Algebra/Groups/B.md': 'No links',
    'Algebra/Rings.md': '[a](Groups/A.md#x) [index](../Index.md)',
    'Index.md': '[a](Algebra/Groups/A.md) [r](Algebra/Rings.md)',
    'Other.md': 'Groups are mentioned in `[a](Algebra/Groups/A.md)`',
  }
  const list = (texts: Record<string, string>) =>
    Object.entries(texts).map(([path, text]) => ({ path, text }))
  const moves = new Map([
    ['Algebra/Groups/A.md', 'Archive/2026/A.md'],
    ['Algebra/Groups/B.md', 'Archive/2026/B.md'],
  ])
  const changed = moveLinks(list(texts), moves)
  assert.deepEqual(Object.fromEntries(changed), {
    'Algebra/Groups/A.md':
      '[b](B.md) [r](../../Algebra/Rings.md) ![](../../Algebra/Groups/plot.png) ![](gaussian.svg) [web](https://a.b/)',
    'Algebra/Rings.md': '[a](../Archive/2026/A.md#x) [index](../Index.md)',
    'Index.md': '[a](Archive/2026/A.md) [r](Algebra/Rings.md)',
  })
  const after = Object.fromEntries(
    list(texts).map(({ path, text }) => [moves.get(path) ?? path, changed.get(path) ?? text]),
  )
  const back = new Map([...moves].map(([from, to]) => [to, from]))
  const restored = moveLinks(list(after), back)
  for (const [path, text] of restored)
    assert.equal(text, texts[(back.get(path) ?? path) as keyof typeof texts])
  assert.equal(restored.size, changed.size)

  // A note that changes while the links are being collected is read again.
  const notes = list(texts)
  const links = await prepareLinks(() => notes, moves)
  notes[3].text = 'Now [a](Algebra/Groups/A.md)'
  assert.equal(links().get('Index.md'), 'Now [a](Archive/2026/A.md)')
  assert.equal(links().size, 3)
})

test('a move that is undone at any stage of a sync leaves one file on GitHub', async () => {
  for (let stage = 0; stage < 4; stage++) {
    const files = new Map([['a/N.md', 'v1']])
    const notes = new Map<string, Note>([
      ['a/N.md', { path: 'a/N.md', text: 'text', cursor: 0, base: 'v1' }],
    ])
    const apply = async (...changes: Note[]) => {
      for (const note of changes)
        if (note.deleted && !note.dirty) notes.delete(note.path)
        else notes.set(note.path, note)
    }
    let version = 1
    const api: Remote = {
      tree: async () => files,
      read: async () => 'text',
      async write({ path, base, deleted }) {
        // GitHub refuses a write that does not name the version it replaces.
        assert.equal(files.get(path), base, path)
        if (deleted) files.delete(path)
        else files.set(path, 'v' + ++version)
        return files.get(path)
      },
    }
    async function move(from: string, to: string) {
      const note = notes.get(from)!
      await apply(moved(note, to, notes.get(to)), retired(note))
    }
    await move('a/N.md', 'A/N.md')
    for (let i = 0; i < stage; i++) await uploadOne(notes, api, apply)
    await move('A/N.md', 'a/N.md')
    while (uploads(notes).length) await uploadOne(notes, api, apply)
    assert.deepEqual([...files.keys()], ['a/N.md'], 'after ' + stage)
    assert.deepEqual([...notes.keys()], ['a/N.md'], 'after ' + stage)
    assert.equal(notes.get('a/N.md')!.dirty, false)
  }
})

test('a planned note stays next to the notes that mention it', () => {
  const notes = [
    { path: 'A/x.md', text: '[later](Planned.md#a) [other](../B/Planned.md) [y](y.md) ![](plot.png)' },
    { path: 'A/y.md', text: '' },
  ]
  assert.deepEqual(
    [...moveLinks(notes, new Map([['A/x.md', 'C/D/x.md']]))],
    [
      [
        'A/x.md',
        '[later](Planned.md#a) [other](../../B/Planned.md) [y](../../A/y.md) ![](../../A/plot.png)',
      ],
    ],
  )
})

test('a note comes back even if the reply about its deletion got lost', async () => {
  for (const change of ['deletion', 'move']) {
    const files = new Map([['a/N.md', 'v1']])
    const original: Note = { path: 'a/N.md', text: 'text', cursor: 0, base: 'v1' }
    const notes = new Map([[original.path, original]])
    const apply = async (...changes: Note[]) => {
      for (const note of changes)
        if (note.deleted && !note.dirty) notes.delete(note.path)
        else notes.set(note.path, note)
    }
    let connected = false
    const api: Remote = {
      tree: async () => files,
      read: async () => 'text',
      async write({ path, base, deleted }) {
        assert.equal(files.get(path), base, path)
        if (!deleted) files.set(path, 'v2')
        else files.delete(path)
        if (deleted && !connected) throw new Error('Connection lost')
        return files.get(path)
      },
    }
    if (change === 'move') {
      await apply(moved(original, 'b/N.md'), retired(original))
      await uploadOne(notes, api, apply)
    } else await apply(retired(original))
    await assert.rejects(uploadOne(notes, api, apply), /Connection lost/)

    const gone = notes.get('a/N.md')
    if (change === 'move') {
      const copy = notes.get('b/N.md')!
      await apply(moved(copy, 'a/N.md', gone), retired(copy))
    } else await apply(restored(original, gone))
    connected = true
    do {
      await reconcile(notes, api, apply)
      await uploadOne(notes, api, apply)
    } while (uploads(notes).length)
    assert.deepEqual([...notes.keys()], ['a/N.md'], change)
    assert.deepEqual([...files.keys()], ['a/N.md'], change)
  }
})

test('a deleted note comes back without a needless upload', () => {
  const note: Note = { path: 'a.md', text: 'x', cursor: 3, base: 'v1', dirty: false }
  // GitHub has not heard of the deletion.
  assert.deepEqual(restored(note, retired(note)), { ...note, sent: undefined, since: undefined })
  // It has, so the note is new there.
  const again = restored(note)
  assert.deepEqual([again.base, again.dirty], [undefined, true])
  // A draft that nobody wrote in stays on this device.
  assert.equal(restored({ path: 'b.md', text: '', cursor: 0, example: true }).dirty, false)
})

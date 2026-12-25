import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { bindings, commandSearch } from '../src/core/commands.ts'
import { archiveName, planImport, readNotes, topFolder } from '../src/notebook/import.ts'
import type { Note } from '../src/notebook/notebook.ts'

const book = (notes: Record<string, string>, more: Partial<Note> = {}) =>
  new Map<string, Note>(
    Object.entries(notes).map(([path, text]) => [path, { path, text, cursor: 0, ...more }]),
  )
const file = (path: string, data: string | Uint8Array) => ({
  path,
  file: new File(
    [new Uint8Array(typeof data === 'string' ? strToU8(data) : data)],
    path.split('/').pop()!,
  ),
})
const zip = (path: string, files: Zippable) => file(path, zipSync(files))
const texts = (notes: { path: string; text: string }[]) =>
  Object.fromEntries(notes.map(({ path, text }) => [path, text]))

test('a ZIP gives back every path and text, and says what it left out', async () => {
  const notes = {
    'Index.md': 'See [compactness](Analysis/Compact%20operators.md)\n',
    'Analysis/Compact operators.md': 'Poincaré, $\\lVert x \\rVert$ and 数学\n',
    'Analysis/Empty.md': '',
    'Windows.md': 'one\r\ntwo\r\n',
  }
  const found = await readNotes([
    zip('notes.zip', {
      ...Object.fromEntries(Object.entries(notes).map(([path, text]) => [path, strToU8(text)])),
      'Analysis/gaussian.svg': strToU8('<svg/>'),
      'photo.png': new Uint8Array([137, 80, 78, 71]),
      '.obsidian/app.md': strToU8('{}'),
      '__MACOSX/._Index.md': strToU8('resource fork'),
      'Folder/.DS_Store': strToU8('x'),
      'Latin.txt': new Uint8Array([72, 0xf6, 108, 100, 101, 114]),
      'Binary.md': new Uint8Array([80, 75, 3, 4, 0, 0]),
      ' Spaced /Note.md': strToU8('x'),
    }),
  ])
  assert.deepEqual(texts(found.notes), notes)
  assert.deepEqual(Object.fromEntries(found.left), {
    'not Markdown or text': ['photo.png'],
    hidden: ['.obsidian/app.md', '__MACOSX/._Index.md', 'Folder/.DS_Store'],
    'not readable as UTF-8 text': ['Latin.txt', 'Binary.md'],
    'named in a way the editor cannot use': [' Spaced /Note.md'],
  })
})

test('text files from other systems keep their letters and get the name of a note', async () => {
  const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([0x48, 0xf6]).buffer)])
  const { notes } = await readNotes([
    file('Ideas.txt', '\ufeffFirst'),
    file('Proof.markdown', 'Second'),
    file('Vault/Poincare\u0301.MD', 'Third'),
    file('Notepad.txt', utf16),
  ])
  assert.deepEqual(texts(notes), {
    'Ideas.md': 'First',
    'Proof.md': 'Second',
    'Vault/Poincaré.MD': 'Third',
    'Notepad.md': 'Hö',
  })
  assert.equal(archiveName(strToU8('Hölder.md')), 'Hölder.md')
  assert.equal(archiveName(new Uint8Array([72, 0x94, 108, 100, 101, 114])), 'Hölder')
})

test('a damaged or oversized file does not take the others with it', async () => {
  const packed = zipSync({
    'A.md': strToU8('fine'),
    'B.md': strToU8('a longer text that is compressed '.repeat(20)),
    'C.md': strToU8('fine too'),
    // Little to download, far too much to hold.
    'Bomb.md': new Uint8Array(30e6),
  })
  const at = Buffer.from(packed).indexOf('B.md') + 4
  packed.fill(0xff, at, at + 12)
  const found = await readNotes([file('notes.zip', packed), file('other.zip', 'not a ZIP')])
  assert.deepEqual(texts(found.notes), { 'A.md': 'fine', 'C.md': 'fine too' })
  assert.deepEqual(Object.fromEntries(found.left), {
    'too large': ['Bomb.md'],
    'damaged or locked with a password': ['B.md', 'other.zip'],
  })
})

test('a folder around all notes stays, unless it only wraps a notebook', async () => {
  const wrapped = await readNotes([
    zip('Vault.zip', { Vault: { 'A.md': strToU8('a'), Deep: { 'B.md': strToU8('b') } } }),
  ])
  const folder = await readNotes([file('Vault/A.md', 'a'), file('Vault/Deep/B.md', 'b')])
  // An export of a notebook with a single folder has no entry for the folder.
  const exported = await readNotes([zip('Vault.zip', { 'Vault/A.md': strToU8('a') })])
  const starter = book({ 'Gaussian integral.md': 'Sample' }, { example: true })
  assert.deepEqual(topFolder(wrapped, starter), { name: 'Vault', keep: false })
  assert.deepEqual(topFolder(folder, starter), { name: 'Vault', keep: false })
  assert.deepEqual(topFolder(exported, starter), { name: 'Vault', keep: true })
  // Next to other notes, keep the folder. Follow the notes that are here already.
  assert.equal(topFolder(folder, book({ 'Other.md': 'x' }))?.keep, true)
  assert.equal(topFolder(folder, book({ 'A.md': 'old' }))?.keep, false)
  assert.equal(topFolder(exported, book({ 'A.md': 'old' }))?.keep, false)
  assert.equal(topFolder(folder, book({ 'Vault/A.md': 'old' }))?.keep, true)
  const loose = await readNotes([file('A.md', 'a'), file('Vault/B.md', 'b')])
  assert.equal(topFolder(loose, starter), undefined)
})

test('an import never replaces another text and skips what is here already', () => {
  const here = book({
    'Same.md': 'one\r\ntwo',
    'Limits.md': 'mine',
    'Limits (imported).md': 'earlier import',
    'Empty.md': '',
  })
  here.set('Deleted.md', { path: 'Deleted.md', text: 'old', cursor: 0, deleted: true, dirty: true })
  here.set('Starter.md', { path: 'Starter.md', text: 'sample', cursor: 0, example: true })
  const plan = planImport(
    [
      { path: 'Same.md', text: 'one\ntwo' },
      { path: 'Limits.md', text: 'theirs' },
      { path: 'Empty.md', text: 'filled' },
      { path: 'Deleted.md', text: 'back' },
      { path: 'Starter.md', text: 'my own' },
      { path: 'New.md', text: 'from .md' },
      { path: 'New.md', text: 'from .txt' },
      { path: 'New.md', text: 'from .md' },
    ],
    here,
  )
  assert.equal(plan.same, 2)
  assert.deepEqual(plan.differing, [
    { path: 'Limits.md', text: 'theirs', copy: 'Limits (imported) 2.md' },
  ])
  assert.deepEqual(texts(plan.added), {
    'Empty.md': 'filled',
    'Deleted.md': 'back',
    'Starter.md': 'my own',
    'New.md': 'from .md',
    'New 2.md': 'from .txt',
  })
  const again = planImport([{ path: 'Limits.md', text: 'earlier import' }], here)
  assert.deepEqual([again.same, again.differing.length], [1, 0])
})

test('the palette finds the way back for a backup', () => {
  const search = commandSearch(bindings)
  for (const [query, id] of [
    ['restore backup', 'import'],
    ['import zip', 'import'],
    ['import markdown', 'import'],
    ['import folder', 'import folder'],
    ['import obsidian vault', 'import folder'],
    ['restore deleted note', 'recover'],
    ['backup', 'export zip'],
  ])
    assert.equal(search(query)[0].action.execute, id, query)
})

test('voice messages come along, also from a folder around everything', async () => {
  const sound = 'Stream of thought/Recordings/2026-12-23-090507.m4a'
  const other = sound.replace('09', '10')
  const found = await readNotes([
    zip('notes.zip', { 'A.md': strToU8('a'), [sound]: new Uint8Array(3) }),
    zip('Backup.zip', { 'Backup/B.md': strToU8('b'), ['Backup/' + other]: new Uint8Array(4) }),
  ])
  assert.deepEqual([...found.sounds.keys()], [sound, other])
  assert.equal(found.left.size, 0)
})

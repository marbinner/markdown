import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conflicts, otherVersion, settle } from '../src/notebook/conflicts.ts'
import type { Note } from '../src/notebook/notebook.ts'

const book = (...notes: Note[]) => new Map(notes.map((note) => [note.path, note]))
const copy: Note = {
  path: 'A/Lemma (local conflict) 2.md',
  text: 'mine',
  cursor: 3,
  dirty: true,
  conflict: true,
}
const original: Note = { path: 'A/Lemma.md', text: 'theirs', cursor: 0, base: 'v1' }

test('a conflict copy knows the other version', () => {
  const notes = book(original, copy)
  assert.deepEqual(conflicts(notes), [copy])
  assert.equal(otherVersion(notes, copy), original)
  assert.equal(otherVersion(book(copy), copy), undefined)
  // A note that came back after a deletion has no second version.
  assert.equal(otherVersion(notes, { ...original, conflict: true }), undefined)
})

test('the chosen text takes the original name and the copy goes away', () => {
  const [note, gone] = settle(book(original, copy), copy, 'combined')
  assert.deepEqual([note.path, note.text, note.base, note.dirty], ['A/Lemma.md', 'combined', 'v1', true])
  assert.equal(note.replaces, copy.path)
  // This copy never reached GitHub, so nobody else needs to hear of it.
  assert.deepEqual([gone.path, gone.deleted, gone.dirty, gone.text], [copy.path, true, false, 'mine'])
  const uploaded = { ...copy, base: 'v2', dirty: false }
  assert.equal(settle(book(original, uploaded), uploaded, 'mine')[1].dirty, true)
})

test('choosing the version on GitHub sends nothing new', () => {
  assert.equal(!!settle(book(original, copy), copy, 'theirs')[0].dirty, false)
})

test('an edit that met a deletion can get its name back', () => {
  const [note] = settle(book(copy), copy, copy.text)
  assert.deepEqual([note.path, note.dirty, note.base], ['A/Lemma.md', true, undefined])
  const deleted = { ...original, deleted: true, dirty: true }
  const [again] = settle(book(deleted, copy), copy, copy.text)
  assert.deepEqual([again.deleted, again.dirty, again.base], [false, true, 'v1'])
  const returned = { ...original, conflict: true }
  assert.deepEqual(settle(book(returned), returned, returned.text), [{ ...returned, conflict: false }])
})

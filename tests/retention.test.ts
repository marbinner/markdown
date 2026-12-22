import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Note } from '../src/notebook/notebook.ts'
import { expired, needsCopy } from '../src/notebook/retention.ts'

const list = (count: number, path: string, first: number, size = 1000, deleted = false) =>
  Array.from({ length: count }, (_, i) => ({ key: first + i, path, deleted, size }))

test('long editing sessions keep deleted notes and the history of other notes', () => {
  const gone = list(1, 'Gone.md', 1, 1000, true)
  const other = list(3, 'Other.md', 2)
  const busy = list(102, 'Busy.md', 10)
  assert.deepEqual(expired([...gone, ...other]), [])
  // Other.md has two older copies and Busy.md 101, three over the limit.
  assert.deepEqual(expired([...gone, ...other, ...busy]), [10, 11, 12])
})

test('a bulk change never pushes out the last draft of an unrelated note', () => {
  const thesis = list(1, 'Thesis.md', 1)
  const deleted = list(1, 'Deleted.md', 2, 1000, true)
  const bulk = Array.from({ length: 500 }, (_, i) => list(1, `Linked ${i}.md`, 100 + i)).flat()
  assert.deepEqual(expired([...thesis, ...deleted, ...bulk]), [])
  // Notes with photos run out of space first. The newest copy always stays.
  const photos = Array.from({ length: 6 }, (_, i) => list(1, `Photo ${i}.md`, 700 + i, 5e6 + i)).flat()
  assert.deepEqual(expired([...thesis, ...deleted, ...bulk, ...photos]), [704, 703])
})

test('older copies share a limited space', () => {
  const thesis = list(20, 'Thesis.md', 1, 30000)
  const photo = list(5, 'Photo.md', 100, 4e6)
  // Four older copies of the photo note do not fit. The thesis keeps all of its own.
  assert.deepEqual(expired([...thesis, ...photo]), [100, 101])
})

test('one huge note keeps the copy that was just made', () => {
  assert.deepEqual(expired([...list(1, 'Small.md', 1), ...list(1, 'Huge.md', 2, 50e6)]), [])
})

test('copies are made for text that exists nowhere else', () => {
  const draft: Note = { path: 'n.md', text: 'Some draft text', cursor: 0, dirty: true }
  const synced: Note = { ...draft, base: 'v1', dirty: false }
  const next = (note: Note, change: Partial<Note>) => ({ ...note, dirty: true, ...change })
  const typed = { text: 'Some draft text!' }
  assert.equal(needsCopy(draft, next(draft, typed), { age: 1000 }), false)
  assert.equal(needsCopy(draft, next(draft, typed), { age: 61000 }), true)
  assert.equal(needsCopy(draft, next(draft, typed), { agent: true }), true)
  assert.equal(needsCopy(draft, next(draft, { text: 'Some' }), {}), true)
  assert.equal(needsCopy(draft, next(draft, { cursor: 4 }), { age: 61000 }), false)
  assert.equal(needsCopy(draft, next(draft, { deleted: true }), {}), true)
  // GitHub already has this version. A deleted note is still easier to find here.
  assert.equal(needsCopy(synced, next(synced, { text: '' }), { age: 61000, agent: true }), false)
  assert.equal(needsCopy(synced, next(synced, { deleted: true }), {}), true)
  // Sync changed a draft, or another version was chosen after a conflict.
  assert.equal(needsCopy({ ...synced, dirty: true }, next(synced, { ...typed, base: 'v2' }), {}), true)
  assert.equal(needsCopy(synced, next(synced, typed), { settled: true }), true)
  assert.equal(needsCopy(synced, next(synced, { dirty: false }), { settled: true }), false)
})

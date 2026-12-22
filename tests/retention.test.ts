import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expired } from '../src/notebook/retention.ts'

const list = (count: number, path: string, first: number, deleted = false) =>
  Array.from({ length: count }, (_, i) => ({ key: first + i, path, deleted }))

test('long editing sessions keep deleted notes and the history of other notes', () => {
  const gone = list(1, 'Gone.md', 1, true)
  const other = list(3, 'Other.md', 2)
  const busy = list(50, 'Busy.md', 10)
  assert.deepEqual(expired([...gone, ...other]), [])
  // Three over the limit, all taken from the oldest copies of the busy note.
  assert.deepEqual(expired([...gone, ...other, ...busy]), [10, 11, 12])
})

test('deleted notes have their own limit and drop the oldest first', () => {
  assert.deepEqual(expired([...list(52, 'Gone.md', 1, true), ...list(50, 'Kept.md', 100)]), [1, 2])
})

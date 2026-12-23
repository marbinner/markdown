import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Note } from '../src/notebook/notebook.ts'
import type { Pending } from '../src/notebook/persistence.ts'
import { lengthen, shorten } from '../src/notebook/unload.ts'

const note = (text: string): Note => ({ path: 'A.md', text, cursor: 0, dirty: true })
const intent = (before: string | undefined, after: string): Pending => ({
  notes: [note(after)],
  before: [before === undefined ? undefined : note(before)],
})
const image = 'data:image/png;base64,' + 'Ab1+'.repeat(50000)

test('a long note is handed to the next page without what did not change', () => {
  const cases: [string | undefined, string][] = [
    [`one ${image} two`, `one ${image} two and three`],
    [`one ${image} two`, `new one ${image} two`],
    [`one ${image} two`, 'one two'],
    [`one ${image} two`, `one ${image} two`],
    [`${image}${image}`, image],
    ['aaaa', 'aaaaaa'],
    ['', 'a new one'],
    [undefined, 'a new one'],
    ['gone', ''],
  ]
  for (const [before, after] of cases) {
    const whole = intent(before, after)
    const short = JSON.parse(JSON.stringify(shorten(whole)))
    assert.ok(JSON.stringify(short).length < 600)
    short.before = short.before.map((note: Note | null) => note ?? undefined)
    const texts = () => ['something else', before ?? '']
    assert.deepEqual(lengthen(short, texts), whole)
  }
})

test('a change to a text that is not there is left alone', () => {
  const short = shorten(intent('one two', 'one two three'))
  assert.equal(
    lengthen(short, () => ['one TWO', 'one']),
    undefined,
  )
})

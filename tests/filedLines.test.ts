import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linesAbout, placesOf } from '../src/plugins/stream/filed.ts'
import { writeSession } from '../src/notebook/archive.ts'

// From the archive to the lines that came from a thought.

const note = `# Continuity

A function is continuous if it has no jumps.

## Examples

- $x^2$ is continuous everywhere.
- The sign function is not continuous at $0$.
- The sum of two continuous functions is continuous.
- $x^2 + 1$ is a nice one.

## Questions

- Why does the proof need compactness?
`
const thought =
  'the sum of two continous functions is continuous put that next to the examples and x squared plus one is a nice one'

test('a link in the archive leads to the lines that say the same', () => {
  assert.deepEqual(linesAbout(thought, note, 'examples'), [8, 9])
  assert.deepEqual(linesAbout('what does the proof need compactness for', note, 'questions'), [13])
  // Line breaks of other systems count the same.
  assert.deepEqual(linesAbout(thought, note.replaceAll('\n', '\r\n'), 'examples'), [8, 9])
  // Nothing in this section has these words, or in one that has another name now.
  assert.deepEqual(linesAbout('buy oat milk', note, 'examples'), [])
  assert.deepEqual(linesAbout('what does the proof need compactness for', note, 'open'), [13])
})

test('a link does not stop at the name of the note, or at what was done before', () => {
  const bread = '# Bread\n\nFlour, water, salt.\n\n- 24 December: much better with 70 % water\n'
  assert.deepEqual(linesAbout('bread was much better with 70 percent water', bread), [4])
  const shopping = '# Shopping\n\n- [x] Buy oat milk\n- [x] Buy bread\n- [ ] Buy oat milk\n'
  assert.deepEqual(linesAbout('buy oat milk', shopping), [4])
  assert.deepEqual(placesOf(new Set(['Buy oat milk']), shopping), [4])
  assert.deepEqual(linesAbout('buy bread', shopping), [3])
})

test('it knows better if the agent has just written them', () => {
  const added = new Set(['The sign function is not continuous at $0$.', 'Gone.'])
  assert.deepEqual(
    linesAbout('is there a jump at zero for the sign function', note, 'examples', added),
    [7],
  )
  assert.deepEqual(linesAbout('something else', note, 'examples', added), [7])
  assert.deepEqual(placesOf(added, note), [7])
})

test('links in the archive have short names', () => {
  const at = (path: string, title?: string) => ({
    path,
    ...(title && { heading: { title, name: title.toLowerCase() } }),
  })
  const went = (...places: ReturnType<typeof at>[]) =>
    writeSession(new Date(2026, 11, 24, 9, 5), [{ words: 'a', places }])
      .split('\n→ ')[1]
      .trim()
  assert.equal(
    went(at('Talk.md', 'Opening'), at('Talk.md', 'End'), at('Bread.md')),
    '[Talk · Opening](../Talk.md#opening), [End](../Talk.md#end), [Bread](../Bread.md)',
  )
  assert.equal(
    went(at('Talk.md', 'Opening'), at('Talk.md')),
    '[Talk · Opening](../Talk.md#opening), [Talk](../Talk.md)',
  )
  assert.equal(
    went(at('Daily/2026-12-24.md'), at('Daily/2026-12-25.md')),
    '[Daily note](../Daily/2026-12-24.md), [Daily/2026-12-25](../Daily/2026-12-25.md)',
  )
  assert.equal(went(at('2026-12-24.md')), '[2026-12-24](../2026-12-24.md)')
})

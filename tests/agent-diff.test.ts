import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changedLine, diffLines } from '../src/agent/diff.ts'

const signs = { same: ' ', added: '+', removed: '-', gap: '~' }
const show = (before: string, after: string) =>
  diffLines(before, after).map(({ kind, text }) => signs[kind] + text)
const marked = (before: string, after: string) =>
  diffLines(before, after).map(({ text, marks }) => marks?.map(([a, b]) => text.slice(a, b)))

test('a diff lists changed lines with a little context and skips the rest', () => {
  assert.deepEqual(show('One\nTwo', 'One\nTwo\nThree'), [' One', ' Two', '+Three'])
  assert.deepEqual(show('One\nTwo\nThree', 'One\nThree'), [' One', '-Two', ' Three'])
  assert.deepEqual(show('a\r\nb', 'a\nc'), [' a', '-b', '+c'])
  assert.deepEqual(show('same', 'same'), [])
  const lines = 'abcdefghijkl'.split('')
  const after = lines.map((s) => (s === 'c' || s === 'k' ? s.toUpperCase() : s))
  assert.deepEqual(show(lines.join('\n'), after.join('\n')), [
    ...[' a', ' b', '-c', '+C', ' d', ' e'],
    ...['~', ' i', ' j', '-k', '+K', ' l'],
  ])
})

test('unchanged lines between two edits stay unchanged, even in one paragraph', () => {
  const before = 'so the claim follows.\n\n## Remarks\n\n- The bound matters.\n- It fails.'
  const after = 'so we get\n\n$$x$$\n\n## Remarks\n\n- It fails.'
  assert.deepEqual(show(before, after), [
    '-so the claim follows.',
    '+so we get',
    '+',
    '+$$x$$',
    ' ## Remarks',
    '-- The bound matters.',
    ' - It fails.',
  ])
})

test('new and emptied notes list only their own lines', () => {
  assert.deepEqual(show('', '# New\n$\\R$'), ['+# New', '+$\\R$'])
  assert.deepEqual(show('One\nTwo', ''), ['-One', '-Two'])
})

test('the changed words of a line are marked and long paragraphs are cut around them', () => {
  assert.deepEqual(marked('Let $f$ be a function', 'Let $g$ be a function'), [['f'], ['g']])
  const [before, after] = ['old', 'new'].map((s) => 'word '.repeat(100) + s + ' word'.repeat(100))
  const rows = diffLines(before, after)
  assert.deepEqual(marked(before, after), [['old'], ['new']])
  for (const { text } of rows) assert.match(text, /^….{70,100}…$/)
  // Nothing of a new paragraph is ever cut.
  assert.equal(diffLines('', after)[0].text, after)
})

test('embedded images stay out of a diff', () => {
  const image = '![Plot](data:image/png;base64,' + 'iVBORw0KGgo'.repeat(6000) + ')'
  assert.deepEqual(show(image + '\nOne', image + '\nTwo'), [
    ' ![Plot](data:image/png;base64,[image data omitted])',
    '-One',
    '+Two',
  ])
})

test('a change opens at its line, wherever that line is by now', () => {
  const before = 'a\nb\nc',
    after = 'a\nB is new\nc'
  const rows = diffLines(before, after)
  assert.equal(changedLine(rows, after, after), 2)
  assert.equal(changedLine(rows, after, 'typed\nlater\n' + after), 4)
  assert.equal(changedLine(rows, after, 'gone'), 2)
  assert.equal(changedLine(diffLines('a\nb', 'a'), 'a', 'a'), 2)
})

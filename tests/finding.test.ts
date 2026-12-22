import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findFiles, grep } from '../src/search/search.ts'
import { highlights } from '../src/search/words.ts'

const note = (path: string, text = '') => ({ path, text, cursor: 0 })
const paths = (hits: { path: string }[]) => hits.map((hit) => hit.path)
const marked = (text: string, positions: number[]) => positions.map((pos) => text[pos]).join('')

const theorem = note(
  'Analysis/Functional/Spectral theorem.md',
  '# Spectral theorem\n\nLet $T$ be compact.\n\nThe converse fails.\n\nHilbert spaces are complete.',
)
const proof = note('Analysis/Functional/Spectral theorem proof.md', 'Take a unitary map.')
const measure = note('Analysis/Measure/Outer measure.md', 'See [it](Analysis/Functional/Foo.md).')
const operator = note(
  'Algebra/Rings.md',
  'Every string.\n\nA compact map on a Hilbert space, compact again.',
)
const notes = [measure, operator, theorem, proof]

test('the finder accepts words in any order, from folders, names and text', () => {
  for (const query of ['spectral proof', 'proof spectral', 'functional proof', 'Proof Analysis/Fun'])
    assert.equal(findFiles(notes, query)[0].path, proof.path, query)
  assert.deepEqual(paths(findFiles(notes, 'spectral converse')), [theorem.path])
  assert.deepEqual(paths(findFiles(notes, 'theorem analysis')), [theorem.path, proof.path])
  assert.deepEqual(paths(findFiles(notes, 'spectral banana')), [])
  // Both notes have the words, but only one of them on the same line.
  assert.deepEqual(paths(findFiles(notes, 'hilbert compact')), [operator.path, theorem.path])
})

test('phrases come first, then names, folders and text', () => {
  const ranked = [
    note('Compact operator.md'),
    note('Diary.md', 'We met a compact operator.'),
    note('Operators that are compact.md'),
    note('Compact/Operators.md'),
    note('Compact/Diary.md', 'An operator.'),
    note('Week 1.md', 'An operator is compact.'),
    note('Week 2.md', 'An operator.\n\nIt is compact.'),
  ]
  assert.deepEqual(paths(findFiles([...ranked].reverse(), 'compact operator')), paths(ranked))
  // The plural of a phrase is still the phrase.
  const plural = note('Diary.md', 'We study compact operators.')
  assert.deepEqual(paths(findFiles([ranked[2], plural], 'compact operator')), [
    plural.path,
    ranked[2].path,
  ])
})

test('earlier notes win ties, so recent ones can go first', () => {
  const [a, b, c] = ['A/Limits.md', 'B/Limits of sets.md', 'C/Limits of maps.md'].map((path) =>
    note(path),
  )
  assert.deepEqual(paths(findFiles([c, a, b], 'limits of')), [c.path, b.path])
  assert.deepEqual(paths(findFiles([b, a, c], 'limits of')), [b.path, c.path])
  assert.deepEqual(paths(findFiles([c, b, a], 'limits')), [a.path, c.path, b.path])
  assert.equal(findFiles([proof, theorem], 'theorem spectral')[0].path, theorem.path)
})

test('a slash can skip folders and a query without one still prefers names', () => {
  const [hit] = findFiles(notes, 'analysis/spectral')
  assert.equal(hit.path, theorem.path)
  assert.equal(hit.loose, false)
  assert.equal(marked(hit.path, hit.names), 'Analysis/Spectral')
  assert.equal(findFiles(notes, 'functional/')[0].path, theorem.path)
})

test('names tolerate abbreviations and typos, but never above whole words', () => {
  const gauss = note('Calculus/Gaussian integral.md')
  const cat = note('Diary.md', 'The cat sleeps.')
  const compact = note('Compact.md')
  for (const query of ['gsn', 'guassian', 'gausian integral', 'integral gsn']) {
    const [hit] = findFiles([compact, gauss], query)
    assert.equal(hit?.path, gauss.path, query)
    assert.equal(hit.loose, true, query)
  }
  assert.deepEqual(paths(findFiles([compact, cat], 'cat')), [cat.path, compact.path])
  assert.deepEqual(
    findFiles([note('Strings.md'), note('A.md', 'during'), note('B.md', 'A ring.')], 'ring').map(
      ({ path, loose }) => [path, loose],
    ),
    [
      ['Strings.md', false],
      ['B.md', false],
      ['A.md', true],
    ],
  )
})

test('accents, dashes and quotes do not have to be typed', () => {
  const list = [note('Poincaré duality.md'), note('B.md', 'Hahn–Banach’s theorem by Łoś and Hölder')]
  assert.equal(findFiles(list, 'poincare')[0].path, list[0].path)
  assert.equal(marked(list[0].path, findFiles(list, 'POINCARE')[0].names), 'Poincaré')
  assert.equal(findFiles(list, 'Poincaré')[0].path, list[0].path)
  for (const query of ["hahn-banach's", 'los', 'holder', 'Hölder'])
    assert.equal(grep(list, query)[0]?.path, 'B.md', query)
})

test('pasted images do not match', () => {
  const image = note('A.md', '![Plot](data:image/png;base64,iVBzornAAA=) after')
  assert.deepEqual(findFiles([image], 'zorn'), [])
  assert.deepEqual(grep([image], 'zorn'), [])
  assert.equal(grep([image], 'after')[0].column, image.text.indexOf('after'))
  assert.equal(grep([image], 'data:image').length, 1)
})

test('the extension is not part of the name', () => {
  assert.deepEqual(findFiles([theorem, proof], 'md'), [])
  for (const query of ['rings.', 'Rings.m', 'Algebra/Rings.md'])
    assert.equal(findFiles(notes, query)[0]?.path, operator.path, query)
})

test('searching all notes matches words in any order, also from the path or other lines', () => {
  const lines = (query: string) => grep(notes, query).map((hit) => [hit.path, hit.line])
  assert.deepEqual(lines('spectral converse'), [[theorem.path, 5]])
  // First the line with both words, then one line of the note that has them apart.
  assert.deepEqual(lines('hilbert compact'), [
    [operator.path, 3],
    [theorem.path, 3],
  ])
  assert.deepEqual(lines('hilbert banana'), [])
  const list = [note('A.md', 'Compact and closed.\nA closed operator, compact.\nA compact operator.')]
  assert.deepEqual(
    grep(list, 'compact operator').map((hit) => hit.line),
    [3, 2],
  )
})

test('results highlight every word and leave out the text between them', () => {
  const long = note(
    'A.md',
    'A compact map. ' + 'Filler text. '.repeat(20) + 'On a Hilbert space it is fine.',
  )
  const [hit] = grep([long], 'hilbert compact')
  assert.equal(marked(hit.label, hit.positions), 'compactHilbert')
  assert.match(hit.label, /^A compact map\..* … .*On a Hilbert space/)
  assert.ok(hit.label.length < 140)
  assert.equal(hit.column, 2)
  // A line can be one long address, or a language without spaces.
  const address = note('B.md', 'x'.repeat(3000) + '/target/' + 'y'.repeat(3000))
  const [far] = grep([address], 'target')
  assert.equal(far.label.slice(0, 40), 'x'.repeat(23) + '/target/' + 'y'.repeat(9))
  assert.equal(marked(far.label, far.positions), 'target')
  assert.ok(far.label.length < 140)
  assert.equal(marked(theorem.path, grep(notes, 'spectral converse')[0].names), 'Spectral')

  // Overlapping words mark each letter once.
  assert.equal(marked(theorem.path, findFiles([theorem], 'spec spectral')[0].names), 'Spectral')

  const text = 'A ring of strings and rings'
  assert.equal(highlights(text, 'ring').length, 8)
  assert.deepEqual(highlights(text, ''), [])
  assert.deepEqual(highlights('Quantum', 'qntm'), [])
  assert.equal(marked('Quantum', highlights('Quantum', 'qntm', true)), 'Qntm')
})

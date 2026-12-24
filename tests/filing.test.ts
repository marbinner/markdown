import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dateOf } from '../src/agent/dates.ts'
import { addTo, akin, closeSections, sameName, sectionsOf } from '../src/agent/filing.ts'
import { ranges, prepared } from '../src/agent/filingArgs.ts'
import { covered, leftOut, numbersLeftOut, repeated, stems } from '../src/agent/filedText.ts'
import { takeOut, thoughtsIn } from '../src/agent/thoughts.ts'

const words = (text: string) => thoughtsIn(text).map(({ text }) => text)
const lineBelow = (text: string, section: string, own = 'NEW') =>
  addTo(text, section, own).text.split('\n')[addTo(text, section, own).line - 1]

test('dates, abbreviations and factorials end no sentence', () => {
  for (const one of [
    'Klausur am 14. Januar um 10 Uhr',
    'treffen am 22.1. mit z.B. Anna',
    'see Fig. 3 and eq. 4 of the paper',
    'there are (n-1)! ways and 3! = 6',
    'the norm || . || is fine',
  ])
    assert.deepEqual(words(one), [one])
  assert.deepEqual(words('买牛奶。然后回家。明天见！好的'), [
    '买牛奶。',
    '然后回家。',
    '明天见！',
    '好的',
  ])
})

test('a dictation without full stops comes apart into pieces of a sentence or two', () => {
  const said =
    'okay so the talk on friday should really start with the picture of the hairy ball because everyone remembers that one oh and i have to buy milk and eggs on the way home today um anyway the proof in section three has a gap where i use that the space is compact but i never said so and also mail anna about the room for the seminar next week she said the big one is free after four'
  const pieces = words(said)
  assert.ok(pieces.length >= 4)
  assert.ok(pieces.every((piece) => piece.split(' ').length <= 50))
  assert.ok(pieces.some((piece) => piece.startsWith('oh and i have to buy milk')))
  assert.equal(pieces.join(' '), said)
})

test('a formula that starts at the end of a line belongs to its sentence', () => {
  assert.deepEqual(words('that is fine. we get $$\na\n=\nb\n$$\nand so on'), [
    'that is fine.',
    'we get $$\na\n=\nb\n$$',
    'and so on',
  ])
})

test('taking thoughts out never touches words inside of those that are still open', () => {
  assert.equal(
    takeOut('buy milk\n\nwe should buy milk every day', ['buy milk'], ['we should buy milk every day']),
    'we should buy milk every day',
  )
  assert.equal(takeOut('milkshake', ['milk']), 'milkshake')
  assert.equal(
    takeOut('one here. two there. three', ['two there.'], ['one here.', 'three']),
    'one here. three',
  )
})

test('the agent can name a heading the way people do', () => {
  const note =
    '# Course\n\n## Week 4: Compact operators\n\nc\n\n## 2.3 Exercises\n\ne\n\n## C\n\nplain\n\n## C++\n\nplus\n\n## C#\n\nsharp\n'
  assert.equal(addTo(note, 'compact operators', 'x').heading?.title, 'Week 4: Compact operators')
  assert.equal(addTo(note, 'Exercises', 'x').heading?.title, '2.3 Exercises')
  for (const name of ['C', 'C++', 'C#']) assert.equal(addTo(note, name, 'x').heading?.title, name)
  assert.equal(addTo(note, 'Something else', 'x').newHeading, true)
  assert.deepEqual(closeSections('# T\n\n## Open questions\n\nq\n', 'Questions'), ['Open questions'])
  assert.ok(sameName('Résumé', 'resume') && sameName('Übungen', 'uebungen') && !sameName('C', 'C++'))
  assert.ok(akin('Sheet 9', 'Prob sheet 09') && !akin('Sheet 8', 'Sheet 9'))
})

test('headings that start with other numbers are other headings', () => {
  const diary = '# Diary\n\n## 16. Dezember 2026\n\nmüde\n'
  const { text, newHeading } = addTo(diary, '17. Dezember 2026', 'wach')
  assert.ok(newHeading)
  assert.equal(text, diary + '\n## 17. Dezember 2026\n\nwach\n')
  assert.match(
    addTo('# D\n\n## 16. Dezember 2026\n\nb\n\n## 13. Dezember 2026\n\na\n', '17. Dezember 2026', 'c')
      .text,
    /# D\n\n## 17\. Dezember 2026\n\nc\n\n## 16/,
  )
  assert.equal(addTo('## 1. Akt\n\na\n', '2. Akt', 'b').newHeading, true)
  // A number tells below which chapter a new one goes.
  const lecture =
    '# L\n\n## 3 Derivatives\n\n### 3.1 One\n\na\n\n## 4 Integrals\n\nb\n\n## Questions\n\nq\n'
  assert.match(
    addTo(lecture, '3.2 Chain rule', 'c').text,
    /a\n\n### 3\.2 Chain rule\n\nc\n\n## 4 Integrals/,
  )
})

test('what looks like a heading in a formula, a quote or a list is none', () => {
  const note = '# T\n\n## Math\n\n$$\na\n=\nb\n$$\n\n> ## Quoted\n\n- ## Listed\n\n## End\n\ne\n'
  assert.deepEqual(sectionsOf(note), ['T', 'Math', 'End'])
  assert.match(addTo(note, 'Math', 'NEW').text, /- ## Listed\n\nNEW\n\n## End/)
})

test('where the latest is at the top, new dates go there', () => {
  const log = '# Log\n\n- 2026-12-23: ran\n- 2026-12-20: swam\n'
  assert.equal(
    addTo(log, undefined, '- 2026-12-24: rested').text,
    '# Log\n\n- 2026-12-24: rested\n- 2026-12-23: ran\n- 2026-12-20: swam\n',
  )
  assert.equal(
    addTo(log, undefined, '- 2026-12-21: read').text,
    '# Log\n\n- 2026-12-23: ran\n- 2026-12-21: read\n- 2026-12-20: swam\n',
  )
  const meetings =
    '# Anna\n\n## Meetings\n\n### 2026-12-17\n\nb\n\n### 2026-12-10\n\na\n\n## Ideas\n\ni\n'
  const { text } = addTo(meetings, 'Meetings > 2026-12-24', 'c')
  assert.match(text, /## Meetings\n\n### 2026-12-24\n\nc\n\n### 2026-12-17/)
  // Otherwise the latest is at the end.
  const later = '# Anna\n\n## Meetings\n\n### 2026-12-10\n\na\n\n### 2026-12-17\n\nb\n\n## Ideas\n\ni\n'
  assert.match(
    addTo(later, 'Meetings > 2026-12-24', 'c').text,
    /17\n\nb\n\n### 2026-12-24\n\nc\n\n## Ideas/,
  )
  assert.ok(dateOf('24. Dezember 2026')! > dateOf('2026-12-23')!)
})

test('new rows go below a table without its first lines', () => {
  const note = '# T\n\n| day | km |\n|---|---|\n| Mon | 3 |\n'
  assert.equal(
    addTo(note, undefined, '| day | km |\n|---|---|\n| Tue | 5 |').text,
    note + '| Tue | 5 |\n',
  )
  // Also if something else stands below the table, or below the new row.
  assert.equal(
    addTo(note + '\nGoal: 5\n', undefined, '| Tue | 5 |\n\nMy knee hurt.').text,
    note + '| Tue | 5 |\n\nGoal: 5\n\nMy knee hurt.\n',
  )
  assert.equal(lineBelow('# T\n\n## A\n\nx\n\n## B\n\ny\n', 'A'), 'NEW')
})

test('the editor sees which words no note has', () => {
  const said = 'start with the ball and also call the landlord about the broken window'
  const known = stems('Start with the ball.')
  const [gap] = leftOut(said, known, false)
  assert.match(gap.text, /call the landlord about the broken window/)
  assert.deepEqual(leftOut(said, stems(said), false), [])
  // Another form of a word is the same word, and a formula can stand for words.
  assert.deepEqual(leftOut('she walked to the shops', stems('Walking to a shop'), false), [])
  // Spoken math and short forms are no words that a note has to have.
  assert.deepEqual(leftOut("so that's minus cosine and I'll say it's sine", stems(''), true), [])
  const long = 'landlord window kitchen garden recipe '.repeat(6)
  assert.equal(covered(long, stems('The window of the kitchen')), 2 / 5)
})

test('what a note says already comes back, also with other signs', () => {
  const note = '# T\n\n- Let the dough rest for an hour.\n'
  assert.equal(repeated(note, '* let the dough rest for an hour').length, 1)
  assert.deepEqual(repeated(note, '- Bake it for an hour.'), [])
  // Every second formula starts with the same line.
  const formula = '$$\n\\begin{pmatrix}\n1 & 2\n\\end{pmatrix}\n$$\n\n```python\nprint(1)\n```'
  assert.deepEqual(repeated(formula, formula.replace('1 & 2', '3 & 4').replace('print(1)', 'x')), [])
})

test('times, codes and prices are not forgotten', () => {
  const texts = (said: string, known: string) => numbersLeftOut(said, known).map(({ text }) => text)
  assert.deepEqual(texts('the dentist is on the 21.1. at 10:45 now', 'Dentist: new time'), [
    'is on the 21.1. at 10:45 now',
  ])
  assert.deepEqual(texts('the dentist is on the 21.1. at 10:45 now', 'Dentist: 21 January, 10:45'), [])
  assert.deepEqual(texts('it costs 10,000 and $x^{12}$, see [it](a-33.md)', '10000'), [])
  assert.deepEqual(texts('the code is 48213077', 'There is a code.'), ['the code is 48213077'])
})

test('numbers come in many forms', () => {
  assert.equal(ranges([1, 2, 3, 5, 7, 8]), '1–3, 5, 7–8')
  for (const thoughts of ['1-3', '[1, 2, 3]', [1, 2, 3], ['1', '2', '3'], '1, 2 and 3'])
    assert.deepEqual(
      (prepared({ thoughts }) as { thoughts: number[] }).thoughts,
      [1, 2, 3],
      String(thoughts),
    )
})

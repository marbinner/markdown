import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dateOf, vagueDays } from '../src/agent/dates.ts'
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

test('a dictation does not come apart between a name and “and i”', () => {
  const said =
    'the error is h to the fifth over ninety times the fourth derivative so it is exact for cubics which is kind of magic ' +
    'jonas and i want to do adaptive simpson against gauss with five points for the project and python is fine i asked and we ' +
    'meet tomorrow after algebra to plan the plots'
  assert.ok(thoughtsIn(said).every(({ text }) => !text.startsWith('and i ')))
})

test('an answer stays with its question', () => {
  const said =
    'the windows come on the twelfth and somebody has to be home when they measure i cant thats the offsite no thats january ' +
    'okay i can and dad called he needs a new cuff for the blood pressure thing and he says not to come this sunday but on ' +
    'saturday next week because of the choir'
  assert.ok(thoughtsIn(said).some(({ text }) => text.includes('thats january okay i can')))
  assert.ok(thoughtsIn(said).length > 1)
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

test('a list of coming days stays in order', () => {
  const now = new Date(2026, 9, 14)
  const add = (note: string, text: string, section?: string) => addTo(note, section, text, now).text
  const plan = '# Plan\n\n- 20 Oct: a\n- 5 Nov: b\n- 8 Jan: c\n'
  assert.equal(add(plan, '- 15 Oct: x'), plan.replace('- 20', '- 15 Oct: x\n- 20'))
  assert.equal(add(plan, '- 5 Nov: x'), plan.replace('- 8', '- 5 Nov: x\n- 8'))
  assert.equal(add(plan, '- 9 Jan: x'), plan + '- 9 Jan: x\n')
  // Several at once find their places as well.
  assert.equal(
    add(plan, '- 15 Oct: x\n  more\n- she said so\n- 16–17 Oct: y\n- 1 Dec: z'),
    '# Plan\n\n- 15 Oct: x\n  more\n- she said so\n- 16–17 Oct: y\n- 20 Oct: a\n- 5 Nov: b\n- 1 Dec: z\n- 8 Jan: c\n',
  )
  const table = '# On call\n\n| Week | Who |\n|---|---|\n| 19 Oct | Ana |\n| 21 Dec | Ben |\n'
  assert.equal(
    add(table, '| 16 Nov | Yuna |\n| 28 Dec | Kofi |'),
    table.replace('| 21', '| 16 Nov | Yuna |\n| 21') + '| 28 Dec | Kofi |\n',
  )
  // Something for today comes first in a plan, and at the end of a log, also if its last entry is from spring.
  assert.equal(add(plan, '- 14 Oct: x'), plan.replace('- 20', '- 14 Oct: x\n- 20'))
  const log = '# Savings\n\n- 20 Feb: 100\n- 10 March: 200\n'
  assert.equal(add(log, '- 14 Oct: 300'), log + '- 14 Oct: 300\n')
  assert.equal(add(log, '- 1 March: 50'), log.replace('- 10', '- 1 March: 50\n- 10'))
  // Some dates in another list say nothing about its order.
  const mixed = '# A\n\n- one\n- 20 Oct: a\n- two\n- 5 Nov: b\n'
  assert.equal(add(mixed, '- 15 Oct: x'), mixed + '- 15 Oct: x\n')
  // The numbers of a list go on.
  const numbered = '# Physio\n\n1. 22 Sept: a\n2. 6 Oct: b\n'
  assert.equal(add(numbered, '- 14 Oct: c'), numbered + '3. 14 Oct: c\n')
  assert.equal(add('# A\n\n1. one\n2. two\n', '- 14 Oct: c'), '# A\n\n1. one\n2. two\n\n- 14 Oct: c\n')
})

test('a new day gets a heading like the others', () => {
  const now = new Date(2026, 9, 30)
  const add = (note: string, section: string) => addTo(note, section, 'x', now).text
  const kofi = '# Kofi\n\n### 6 October\n\na\n\n### 20 October\n\nb\n'
  for (const section of ['Kofi > 30 October', '30 October'])
    assert.equal(add(kofi, section), kofi + '\n### 30 October\n\nx\n')
  // Also if they are all below one of several headings.
  const anna = '# Anna\n\n## Meetings\n\n### 6 October\n\na\n\n### 20 October\n\nb\n\n## Ideas\n\ni\n'
  for (const section of ['Meetings > 30 October', 'Anna > 30 October', '30 October'])
    assert.equal(add(anna, section), anna.replace('## Ideas', '### 30 October\n\nx\n\n## Ideas'))
  assert.equal(add(anna, 'Plans'), anna + '\n## Plans\n\nx\n')
})

test('days without a year count as well', () => {
  const day = (text: string) => dateOf(text, 20261224)
  for (const text of [
    '3 June',
    '- June 3: x',
    '**3rd June**',
    '3.6. x',
    '2. 3 Jun – x',
    '| 3. Juni | x |',
  ])
    assert.equal(day(text), 20260603, text)
  assert.equal(day('- [ ] Mon, 28 Dec'), 20251228)
  assert.equal(day('22. 10. 2026'), 20261022)
  for (const text of ['2 Mars bars', '- 3 eggs', '45 May', '9.13. x', 'maybe 3', '3 x 12'])
    assert.equal(day(text), undefined, text)
  const now = new Date(2026, 5, 18)
  const add = (log: string, text: string) => addTo(log, undefined, text, now).text
  const log = '# Flat\n\n- 3 June: heating\n- 12 May: key\n- 28 Dec: moved in\n'
  assert.equal(add(log, '- 18 June: boiler'), log.replace('- 3', '- 18 June: boiler\n- 3'))
  assert.equal(add(log, '- 1 Jan: snow'), log.replace('- 28', '- 1 Jan: snow\n- 28'))
  const later = '# Runs\n\n- 28 Dec: 3 km\n- 12 May: 4 km\n- 3 June: 5 km\n'
  assert.equal(add(later, '- 18 June: 6 km'), later + '- 18 June: 6 km\n')
  // The days of the next weeks are no days of last year.
  const plan = '# Plan\n\n- 2026-06-17: a\n- 2026-06-10: b\n'
  assert.equal(add(plan, '- 2 July: c'), plan.replace('- 2026-06-17', '- 2 July: c\n- 2026-06-17'))
})

test('days that nobody can place later are found', () => {
  const found = (text: string) => vagueDays(text).join()
  assert.equal(found('Plant tulips this weekend'), 'this weekend')
  assert.equal(found('- [ ] be home on the 12th when they measure'), 'the 12th')
  assert.equal(found('- [ ] Morgen der Hausverwaltung schreiben'), 'Morgen')
  assert.equal(found('Elternabend ist am Mittwoch'), 'Mittwoch')
  assert.equal(found('cancel before the end of the month'), 'end of the month')
  assert.equal(found('send it before the 20th, and call'), 'the 20th')
  for (const text of [
    'on Friday 23 October',
    'am Dienstag (29.9.)',
    'every Monday',
    'Friday: always do a quiz',
    'it is on the 12th floor',
    'jeden Morgen',
    'Mondays are bad',
    'the last week of August',
    'the 19th century',
    '2026-10-13: tomorrow it goes on',
    'She says “If it’s fine tomorrow, we go” and it rains',
    '"Yes, of course, if it\'s fine tomorrow," said Mrs Ramsay',
    '> tomorrow is another day',
    'I am fifty-two now, and yesterday I heard myself say it to somebody else, in the same voice that you had back then in the kitchen, or is that too bitter',
  ])
    assert.equal(found(text), '', text)
})

test('new items go to the end of their list, also above a last remark', () => {
  const ideas = '# Ideas\n\n- one\n- two\n\nAsk people from the year above.\n'
  const add = (note: string, text: string) => addTo(note, undefined, text).text
  assert.equal(add(ideas, '- three'), ideas.replace('- two', '- two\n- three'))
  // A short line becomes an item, but a paragraph stays one.
  // An entry with a date is no remark.
  const log = '# A\n\n- one\n- two\n\n12 Sept: +150\n'
  assert.equal(add(log, '- three'), log + '\n- three\n')
  assert.equal(add('# A\n\n- one\n- two\n', 'three'), '# A\n\n- one\n- two\n- three\n')
  assert.equal(
    add('# A\n\n- [ ] one\n- [ ] two\n', 'Paid it.'),
    '# A\n\n- [ ] one\n- [ ] two\n- Paid it.\n',
  )
  const long = 'word '.repeat(50).trim()
  assert.equal(add('# A\n\n- one\n- two\n', long), `# A\n\n- one\n- two\n\n${long}\n`)
  assert.equal(add('# A\n\nSome text.\n', 'three'), '# A\n\nSome text.\n\nthree\n')
  // This list has a name, so what is new may not belong to it.
  const named = '# A\n\nProgramme:\n\n- one\n- two\n\nMore is to come.\n'
  assert.equal(add(named, '- three'), named + '\n- three\n')
  // So may a formula, a table or several paragraphs.
  const notes = '# A\n\n- one\n- two\n\nLemma.\n\nProof.\n'
  assert.equal(add(notes, '- three'), notes + '\n- three\n')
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

test('numbers, units and formulas count as filed when a note writes them in its own way', () => {
  const lacks = (said: string, note: string) => {
    const math = /[$\\]/.test(note)
    return [...leftOut(said, stems(note), math), ...numbersLeftOut(said, note)].map(({ text }) => text)
  }
  assert.deepEqual(
    lacks('exam moved from fourth of february to the ninth', 'Exam: 4 Feb to 9 Feb, moved'),
    [],
  )
  assert.deepEqual(
    lacks('fifth over ninety times the fourth derivative', '$-\\frac{h^5}{90} f^{(4)}(\\xi)$'),
    [],
  )
  assert.deepEqual(lacks('412 ng/ul for P2-4 and 388 for P2-5', '- P2-4 412 ng/µl, P2-5 388 ng/µl'), [])
  assert.deepEqual(lacks('its insured for 22 thousand not 20', 'Insured for 22,000, not 20,000'), [])
  assert.deepEqual(lacks('on the 30th, and thats for Nell', '30 October, Nell'), [])
  // What is really missing still shows.
  assert.equal(lacks('insured for 45 thousand', 'Insured for 22,000').length, 1)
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

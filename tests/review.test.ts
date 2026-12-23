import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { combiners } from '../src/notebook/merge.ts'
import type { Note } from '../src/notebook/notebook.ts'
import { cardsIn } from '../src/plugins/review/cards.ts'
import {
  cardReader,
  choose,
  chooseCard,
  deckOf,
  entryOf,
  follow,
  nextDay,
  queueOf,
  tidy,
  type Deck,
} from '../src/plugins/review/deck.ts'
import {
  brokenLines,
  carry,
  combine,
  edit,
  entriesOf,
  newFile,
  read,
  readLine,
  write,
  writeLine,
} from '../src/plugins/review/file.ts'
import {
  addDays,
  daysBetween,
  dueAfter,
  isDay,
  memoryOf,
  today,
  type Answer,
  type Grade,
} from '../src/plugins/review/schedule.ts'
import { comeBack, span } from '../src/plugins/review/words.ts'
import { renderer } from '../src/render/render.ts'
import { blobId, NoteError, reconcile, type Remote } from '../src/sync/reconcile.ts'

const day = '2026-12-22'

// The expected values are those of the tests of py-fsrs 6.3.4, tests/test_basic.py.
test('cards come back after the intervals that FSRS publishes', () => {
  const given: Grade[] = [
    ...Array<Grade>(6).fill('good'),
    ...Array<Grade>(2).fill('again'),
    ...Array<Grade>(5).fill('good'),
  ]
  // Zero stands for a step on the same day, which py-fsrs plans in minutes.
  const published = [0, 2, 11, 46, 163, 498, 0, 0, 2, 4, 7, 12, 21]
  const answers: Answer[] = []
  let now = day
  given.forEach((grade, i) => {
    answers.push({ day: now, grade })
    if (published[i]) assert.equal(daysBetween(now, dueAfter(answers)!), published[i], `answer ${i + 1}`)
    now = addDays(now, published[i])
  })

  const pauses = [0, 0, 1, 3, 8, 21]
  now = day
  const memory = memoryOf(
    pauses.map((pause, i) => ({ day: (now = addDays(now, pause)), grade: i ? 'good' : 'again' })),
  )!
  assert.ok(Math.abs(memory.stability - 53.62691) < 1e-4, String(memory.stability))
  assert.ok(Math.abs(memory.difficulty - 6.3574867) < 1e-4, String(memory.difficulty))
})

test('a better answer never brings a card back earlier', () => {
  const histories: Answer[][] = [
    [],
    [{ day: '2026-12-01', grade: 'again' }],
    [{ day: '2026-01-01', grade: 'easy' }],
    [
      { day: '2026-12-01', grade: 'good' },
      { day, grade: 'again' },
    ],
  ]
  for (const history of histories) {
    const days = (['again', 'hard', 'good', 'easy'] as const).map((grade) =>
      daysBetween(day, dueAfter([...history, { day, grade }])!),
    )
    assert.deepEqual(
      days,
      days.toSorted((a, b) => a - b),
    )
    assert.equal(days[0], 0)
    assert.ok(days[1] >= 1)
  }
  // An answer from tomorrow, given before a flight west.
  const early = dueAfter([
    { day: '2026-12-23', grade: 'good' },
    { day, grade: 'good' },
  ])!
  assert.ok(early > day)
})

const zone = process.env.TZ
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})
test('a day lasts until four in the morning, wherever that is', () => {
  for (const place of ['America/Los_Angeles', 'Asia/Tokyo', 'Europe/Berlin', 'Pacific/Kiritimati']) {
    process.env.TZ = place
    assert.equal(today(new Date(2026, 11, 22, 23, 59)), day, place)
    assert.equal(today(new Date(2026, 11, 23, 3, 59)), day, place)
    assert.equal(today(new Date(2026, 11, 23, 4, 0)), '2026-12-23', place)
    // Clocks change on these days in some of the places.
    for (const [month, date] of [
      [2, 8],
      [2, 29],
      [9, 25],
      [10, 1],
    ])
      assert.equal(
        daysBetween(
          today(new Date(2026, month, date, 3, 30)),
          today(new Date(2026, month, date, 4, 30)),
        ),
        1,
        `${place} ${month + 1}/${date}`,
      )
  }
  assert.ok(isDay('2028-02-29'))
  assert.ok(!isDay('2026-02-29') && !isDay('2026-13-01') && !isDay('26-1-1'))
})

test('intervals and dates read like a sentence', () => {
  assert.deepEqual([0, 1, 12, 46, 163, 498, 3650].map(span), [
    'soon',
    '1 day',
    '12 days',
    '2 months',
    '5 months',
    '1.4 years',
    '10 years',
  ])
  assert.equal(comeBack('2026-12-23', day), 'The next cards come tomorrow.')
  assert.match(comeBack('2026-12-25', day), /^The next cards come on Friday\.$/)
  assert.match(comeBack('2028-01-02', day), /2028/)
})

const note = (path: string, ...lines: string[]) => ({ path, text: lines.join('\n') })
const analysis = note(
  'Analysis.md',
  '# Analysis',
  '',
  '> [!definition] Banach space',
  '> A complete normed space.',
  '',
  '> [!theorem] (Baire) \\label{baire}',
  '> A countable intersection of dense open sets',
  'is dense.',
  '',
  '> [!proof]',
  '> Take a ball.',
  '',
  '> [!lemma]',
  '> Without a name.',
  '',
  '> [!example] $\\ell^2$',
  '> A space.',
  '',
  '```md',
  '> [!theorem] In code',
  '```',
  '- ```md',
  '  > [!theorem] In code in a list',
  '  ```',
  '> [!card]+ Is $c_0$ closed in $\\ell^\\infty$?',
  '> Yes.',
  '```',
  '> [!theorem] In code below a quote',
  '```',
  '',
  '    > [!theorem] Indented code',
  '',
  '> Just a quote',
  '> [!theorem] In a quote',
)

test('named definitions, theorems and cards are found with their proofs', () => {
  const { cards, unnamed } = cardsIn(analysis)
  assert.deepEqual(
    cards.map(({ kind, title, line, endLine, proof }) => [kind, title, line, endLine, proof]),
    [
      ['definition', 'Banach space', 2, 4, undefined],
      ['theorem', 'Baire', 5, 8, 9],
      ['card', 'Is $c_0$ closed in $\\ell^\\infty$?', 24, 26, undefined],
    ],
  )
  assert.equal(unnamed, 1)
  // Lines end differently on Windows.
  const windows = cardsIn({ ...analysis, text: analysis.text.replaceAll('\n', '\r\n') })
  assert.deepEqual(windows.cards, cards)
})

test('code in a list hides nothing below it', () => {
  const card = '> [!theorem] Fatou\n> Text'
  for (const code of [
    '- a\n  - ```\n    code\n    ```',
    '10. ```\n    code\n    ```',
    '- ```\n  > [!theorem] In code\n  ```',
  ]) {
    const { cards } = cardsIn(note('A.md', code, '', card))
    assert.deepEqual(
      cards.map(({ title }) => title),
      ['Fatou'],
      code,
    )
  }
})

test('a proof somewhere else says what it proves', () => {
  const { cards } = cardsIn(
    note(
      'A.md',
      '> [!theorem] First \\label{one}',
      '> Statement.',
      '',
      '> [!theorem] Second',
      '> Statement.',
      '',
      'Some words.',
      '',
      '> [!proof] of Theorem \\ref{one}',
      '> Later.',
      '',
      '> [!proof]',
      '> Of nothing in particular.',
    ),
  )
  assert.deepEqual(
    cards.map(({ proof }) => proof),
    [8, undefined],
  )
})

test('a card shows its question and answer in a note, without the word card', () => {
  const [block] = renderer('', ['theorems'])('> [!card] What is $\\ell^2$?\n> A space.')
  const words = block.html.replace(/<span class="katex">.*<\/span>\?/, 'l2?').replace(/<[^>]*>/g, '')
  assert.equal(words.trim(), 'What is l2? A space.')
  assert.match(block.html, /<strong>What is/)
})

/** The cards of some notes, with everything in review unless the file says something else. */
const everything = write(edit(read(newFile), choose(deckOf(read(newFile), [], '', cardsIn), '', true)))
const deck = (notes: readonly { path: string; text: string }[], text = everything) =>
  deckOf(read(text), notes, '', cardsIn)
const find = ({ cards }: Deck, title: string) => {
  const card = [...cards.values()].find((card) => card.title === title)
  assert.ok(card, title)
  return card
}
/** Give answers to cards and return the file. */
function answer(from: Deck, title: string, ...answers: Answer[]) {
  const card = find(from, title)
  const all = [...entryOf(card).answers, ...answers]
  const entry = { ...entryOf(card), answers: all, due: dueAfter(all) }
  return write(edit(from.doc, new Map([[card.id, entry]])))
}
const good = (on = day): Answer => ({ day: on, grade: 'good' })
const again = (on = day): Answer => ({ day: on, grade: 'again' })

test('the file is ordinary Markdown that reads back as it was', () => {
  const text = answer(deck([analysis]), 'Baire', again(), good(), good('2026-12-23'))
  assert.match(text, /^# Review\n/)
  assert.match(text, /\n## In review\n\n- \[x\] \[All notes\]\(\.\/ "all cards"\)\n\n## Cards\n\n/)
  assert.match(
    text,
    /\n- \[Baire\]\(Analysis\.md "\w{7} \w{7}"\) · theorem · due 2026-12-\d\d · 2026-12-22 again good, 2026-12-23 good\n$/,
  )
  assert.equal(write(read(text)), text)
  assert.deepEqual(find(deck([analysis], text), 'Baire').entry?.answers, [
    again(),
    good(),
    good('2026-12-23'),
  ])

  // Names and paths with characters that mean something in Markdown.
  for (const title of ['$[0,1]$ and $f(x)$', 'A] (b "c")', 'x · y · due 2026-01-01', '\\[a\\]'])
    for (const path of ['A b/(c) [d].md', 'Größe.md', '100%.md']) {
      const card = cardsIn(note(path, `> [!card] ${title}`, '> Text'))
      const entry = { ...card.cards[0], id: 'abcdefg', answers: [good()], due: day }
      const { line: _line, endLine: _endLine, place: _place, ...kept } = entry
      assert.deepEqual(readLine(writeLine(entry)), kept, title + path)
    }
})

test('lines that make no sense stay where they are and are reported', () => {
  const text = answer(deck([analysis]), 'Baire', good())
  const line = text.split('\n').find((line) => line.includes('[Baire]'))!
  const broken = [
    line.replace(/due \S+/, 'due 2026-02-31'),
    line.replace('good', 'goood'),
    line.replace(' · theorem', ''),
    line.replace(/ "\w+ \w+"/, ''),
  ]
  for (const bad of broken) {
    const file = text.replace(line, bad)
    assert.notEqual(file, text)
    const doc = read(file)
    assert.equal(write(doc), file)
    assert.deepEqual(brokenLines(doc), [{ text: bad, line: 11 }])
    // The rest works, and a new answer does not touch the line.
    const next = answer(deck([analysis], file), 'Banach space', good())
    assert.ok(next.includes(bad))
    assert.equal(entriesOf(read(next)).length, 2)
  }
  // Someone's own lists are nobody's business.
  assert.deepEqual(brokenLines(read('- [Fatou](Measure.md) is nice\n- [ ] read\n* a · b')), [])
  // A line that is there twice counts as one, with all answers.
  const twice = text + line.replace('2026-12-22 good', '2026-12-20 again, 2026-12-22 good') + '\n'
  assert.deepEqual(
    entriesOf(read(twice))
      .filter(({ kind }) => kind)
      .map(({ answers }) => answers.length),
    [2],
  )
})

test('a card keeps its schedule when its text, its name or its place changes', () => {
  const text = answer(deck([analysis]), 'Banach space', good())
  const { id } = find(deck([analysis], text), 'Banach space')
  const block = '> [!definition] Banach space\n> A complete normed space.\n'
  const rest = analysis.text.replace(block, '')
  const changes: Record<string, { path: string; text: string }[]> = {
    text: [{ ...analysis, text: analysis.text.replace('A complete', 'A nice, complete') }],
    name: [{ ...analysis, text: analysis.text.replace('Banach space', 'Banach spaces') }],
    kind: [{ ...analysis, text: analysis.text.replace('[!definition]', '[!theorem]') }],
    place: [{ ...analysis, text: rest + '\n\n' + block }],
    note: [
      { ...analysis, text: rest },
      { path: 'Spaces/Banach.md', text: block },
    ],
    'renamed note': [{ ...analysis, path: 'Functional analysis.md' }],
  }
  for (const [what, notes] of Object.entries(changes)) {
    const after = deck(notes, text)
    const card = after.cards.get(id)
    assert.deepEqual(card?.entry?.answers, [good()], what)
    assert.deepEqual(after.missing, [], what)
    // The file learns the new name and place, so that the next change works, too.
    const [entry] = entriesOf(after.doc).filter(({ kind }) => kind)
    assert.deepEqual([entry.path, entry.title, entry.print], [card.path, card.title, card.print], what)
  }
  // Replacing a word everywhere changes the name and the text at once.
  const before = deck([analysis], text)
  const replaced = { ...analysis, text: analysis.text.replaceAll('space', 'algebra') }
  assert.equal(replaced.text.match(/algebra/g)?.length, 3)
  const replacedDeck = deckOf(before.doc, [replaced], '', cardsIn, before)
  assert.deepEqual(find(replacedDeck, 'Banach algebra').entry?.answers, [good()])
  // Without having seen the note before, nobody can tell. Then the card is new.
  assert.equal(find(deck([replaced], text), 'Banach algebra').entry, undefined)
  // Two blocks that say the same are still two cards.
  const twins = deck([{ ...analysis, text: block + '\n' + block }], text)
  assert.equal(twins.cards.size, 2)
  assert.equal([...twins.cards.values()].filter(({ entry }) => entry).length, 1)
})

test('a card that is gone waits a month for someone who takes that back', () => {
  const text = answer(deck([analysis]), 'Banach space', good())
  const without = { ...analysis, text: analysis.text.replace('Banach space', '') }
  const gone = tidy(deck([without], text), day)
  assert.match(write(gone), /\[Banach space\].* · gone 2026-12-22\n/)
  assert.equal(write(tidy(deckOf(gone, [without], '', cardsIn), '2027-01-10')), write(gone))

  const back = tidy(deckOf(gone, [analysis], '', cardsIn), '2027-01-10')
  assert.equal(write(back), text)

  const after = tidy(deckOf(gone, [without], '', cardsIn), '2027-01-21')
  assert.doesNotMatch(write(after), /Banach/)
})

test('the closest choice says whether a card is in review', () => {
  const notes = ['Math/Topology/A.md', 'Math/B.md', 'C.md'].map((path) => ({ ...analysis, path }))
  let file = newFile
  const on = () => {
    const paths = [...deck(notes, file).cards.values()].filter((card) => card.on).map(({ path }) => path)
    return [...new Set(paths)].map((path) => path + ' ' + paths.filter((p) => p === path).length)
  }
  const set = (path: string, value: boolean) => {
    const now = deck(notes, file)
    file = write(edit(now.doc, choose(now, path, value)))
  }
  assert.deepEqual(on(), [])
  set('Math/', true)
  assert.deepEqual(on(), ['Math/Topology/A.md 3', 'Math/B.md 3'])
  set('Math/B.md', false)
  assert.deepEqual(on(), ['Math/Topology/A.md 3'])
  assert.match(
    file,
    /- \[x\] \[Math\]\(Math\/ "all cards"\)\n- \[ \] \[B\]\(Math\/B\.md "all cards"\)\n/,
  )

  // A single block, against what its note says.
  const card = [...deck(notes, file).cards.values()].find(({ path }) => path === 'Math/Topology/A.md')!
  let now = deck(notes, file)
  file = write(edit(now.doc, chooseCard(now, card, false)))
  assert.match(file, /- \[ \] \[Banach space\]\(.* · definition\n/)
  assert.deepEqual(on(), ['Math/Topology/A.md 2'])
  now = deck(notes, file)
  const excluded = file
  file = write(edit(now.doc, chooseCard(now, now.cards.get(card.id)!, true)))
  assert.deepEqual(on(), ['Math/Topology/A.md 3'])
  assert.doesNotMatch(file, /Banach/)

  // A choice for a folder settles everything inside.
  file = excluded
  set('', true)
  assert.deepEqual(on(), ['Math/Topology/A.md 3', 'Math/B.md 3', 'C.md 3'])
  assert.equal(entriesOf(read(file)).length, 1)
  set('', false)
  // Nothing piles up, however often that happens.
  const empty = file
  assert.deepEqual(entriesOf(read(empty)), [])
  set('', true)
  set('', false)
  assert.equal(file, empty)
})

test('choices follow notes and folders that move', () => {
  const notes = ['F/A.md', 'F/In/B.md', 'C.md'].map((path) => ({ ...analysis, path }))
  let now = deck(notes, newFile)
  let doc = edit(now.doc, choose(now, 'F/', true))
  now = deckOf(doc, notes, '', cardsIn)
  doc = edit(doc, choose(now, 'F/In/', false))
  const go = (moves: [string, string][]) => {
    const map = new Map(moves)
    const after = notes.map((note) => ({ ...note, path: map.get(note.path) ?? note.path }))
    const next = edit(doc, follow(doc, map, after))
    return entriesOf(next).map(({ path, on }) => `${on ? '+' : '-'}${path}`)
  }
  assert.deepEqual(
    go([
      ['F/A.md', 'G/H/A.md'],
      ['F/In/B.md', 'G/H/In/B.md'],
    ]),
    ['+G/H/', '-G/H/In/'],
  )
  // One note leaves the folder and stays in review.
  assert.deepEqual(go([['F/A.md', 'A.md']]), ['+F/', '-F/In/', '+A.md'])
  assert.deepEqual(go([['C.md', 'D.md']]), ['+F/', '-F/In/'])
  // Going back leaves nothing behind.
  const there = new Map([['F/A.md', 'A.md']])
  const away = edit(doc, follow(doc, there, []))
  const again = edit(away, follow(away, new Map([['A.md', 'F/A.md']]), notes))
  assert.equal(write(again), write(doc))
})

test('due cards come first, and new ones a few at a time', () => {
  const many = (path: string, from: number, count: number) =>
    note(
      path,
      ...Array.from({ length: count }, (_, i) => `> [!theorem] T${from + i}\n> Text ${from + i}\n`),
    )
  const notes = [many('B 10.md', 20, 8), many('B 2.md', 0, 8)]
  const titles = (text: string, more = 0, on = day) => {
    const now = deck(notes, text)
    return queueOf(now, on, more).queue.map((id) => now.cards.get(id)!.title)
  }
  const fresh = ['T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T20', 'T21']
  assert.deepEqual(titles(everything), fresh)
  assert.deepEqual(titles(everything, 2), [...fresh, 'T22', 'T23'])

  // One was new today, and one is due today.
  let text = answer(deck(notes), 'T5', good())
  text = answer(deck(notes, text), 'T21', good('2026-12-01'))
  assert.deepEqual(titles(text), ['T21', 'T0', 'T1', 'T2', 'T3', 'T4', 'T6', 'T7', 'T20', 'T22'])
  assert.equal(titles(text, 0, '2026-12-24').slice(0, 2).toSorted().join(), 'T21,T5')

  assert.equal(nextDay(deck(notes, text), day), '2026-12-23')
  assert.equal(nextDay(deck([analysis], newFile), day), undefined)
  const only = note('One.md', '> [!theorem] T\n> Text')
  assert.equal(nextDay(deck([only], answer(deck([only]), 'T', good())), day), '2026-12-24')
})

test('two devices that review on the same day end up with all answers', () => {
  const base = answer(deck([analysis]), 'Baire', good('2026-12-10'))
  const titles = ['Baire', 'Banach space', 'Is $c_0$ closed in $\\ell^\\infty$?']
  const answers = (text: string) =>
    titles.map((title) => find(deck([analysis], text), title).entry?.answers)
  const mine = answer(deck([analysis], base), 'Banach space', good())
  const theirs = answer(deck([analysis], base), titles[2], again())
  for (const merged of [combine(base, mine, theirs)!, combine(base, theirs, mine)!])
    assert.deepEqual(answers(merged), [[good('2026-12-10')], [good()], [again()]])

  // The same card on both, one of them after a sync that the other has not seen.
  const first = answer(deck([analysis], base), 'Baire', again('2026-12-21'), good('2026-12-21'))
  const second = answer(deck([analysis], base), 'Baire', good())
  const both = [good('2026-12-10'), again('2026-12-21'), good('2026-12-21'), good()]
  for (const merged of [combine(base, first, second)!, combine(base, second, first)!]) {
    assert.deepEqual(answers(merged)[0], both)
    assert.equal(find(deck([analysis], merged), 'Baire').entry?.due, dueAfter(both))
  }

  // The same grade twice counts once, also if one device has the other's answer already.
  const copy = answer(deck([analysis], first), 'Baire', good())
  const reached = combine(base, copy, second)!
  assert.deepEqual(answers(reached)[0], both)
  assert.equal(combine(base, copy, reached), reached)
  // The day fits the answers, also if the other device has nothing new.
  const failed = answer(deck([analysis], base), 'Baire', again())
  const twice = answer(deck([analysis], base), 'Baire', good(), again())
  assert.equal(find(deck([analysis], combine(base, twice, failed)), 'Baire').entry?.due, day)

  // Both start with a file of their own, and meet later.
  const alone = combine(undefined, answer(deck([analysis]), 'Baire', good()), theirs)!
  assert.deepEqual(answers(alone), [[good('2026-12-10'), good()], undefined, [again()]])
  assert.equal(combine(undefined, theirs, theirs), theirs)
})

test('taking back an answer or a choice keeps what came after it', () => {
  // The same as merging, from the version after the change to the one before it.
  const before = answer(deck([analysis]), 'Baire', good('2026-12-10'))
  const after = answer(deck([analysis], before), 'Baire', again())
  const later = answer(deck([analysis], after), 'Baire', good())
  const back = (from: string, to: string, now: string) => write(carry(read(from), read(to), read(now)))
  assert.equal(back(after, before, after), before)
  assert.deepEqual(find(deck([analysis], back(after, before, later)), 'Baire').entry?.answers, [
    good('2026-12-10'),
    good(),
  ])
  const now = deck([analysis], before)
  const out = write(edit(now.doc, choose(now, '', false)))
  const answered = answer(deck([analysis], out), 'Baire', good())
  const restored = deck([analysis], back(out, before, answered))
  assert.ok([...restored.cards.values()].every(({ on }) => on))
  assert.equal(find(restored, 'Baire').entry?.answers.length, 2)
})

test('merging keeps edits to the rest of the file, and leaves clashes to a person', () => {
  const base = answer(deck([analysis]), 'Baire', good('2026-12-10'))
  const mine = answer(deck([analysis], base), 'Baire', good())
  const words = base.replace('# Review', '# My review')
  assert.equal(combine(base, mine, words), mine.replace('# Review', '# My review'))
  assert.equal(combine(base, words, mine), mine.replace('# Review', '# My review'))
  assert.equal(combine(base, words, base.replace('# Review', '# Cards')), undefined)

  // One device sees that a card is gone, while it is answered on the other.
  const removed = base.replace(/\n- \[Baire\].*/, '')
  assert.equal(combine(base, removed, base), removed)
  assert.equal(entriesOf(read(combine(base, removed, mine)!)).at(-1)?.answers.length, 2)
  assert.equal(entriesOf(read(combine(base, mine, removed)!)).at(-1)?.answers.length, 2)
})

test('sync combines the file without a copy or a message, also if both devices made one', async (t) => {
  combiners.set('Review.md', combine)
  t.after(() => combiners.delete('Review.md'))
  const theirs = answer(deck([analysis]), 'Baire', good())
  const mine = answer(deck([analysis]), 'Banach space', again())
  const id = (await blobId(theirs))!
  const api: Remote = {
    tree: async () => new Map([['Review.md', id]]),
    read: async (sha) => {
      if (sha !== id) throw new NoteError('Not there')
      return theirs
    },
    write: async () => assert.fail('uploads come later'),
  }
  const notes = new Map<string, Note>([
    ['Review.md', { path: 'Review.md', text: mine, cursor: 0, dirty: true }],
  ])
  const result = await reconcile(notes, api, async (...changes: Note[]) => {
    for (const note of changes) notes.set(note.path, note)
  })
  assert.deepEqual([...notes.keys()], ['Review.md'])
  const { text, dirty } = notes.get('Review.md')!
  assert.equal(dirty, true)
  assert.match(text, /\[Baire\]/)
  assert.match(text, /\[Banach space\]/)
  assert.ok(!JSON.stringify(result).includes('Review.md'), JSON.stringify(result))
})

test('a large notebook with many cards stays fast', () => {
  const filler = 'Some words about a space and a map between two of them.\n\n'.repeat(40)
  const notes = Array.from({ length: 5000 }, (_, i) =>
    note(
      `Folder ${i % 50}/Note ${i}.md`,
      filler,
      ...(i % 5 ? [] : [0, 1].map((k) => `> [!theorem] T${i}.${k}\n> Text ${i} ${k}\n\n`)),
    ),
  )
  const cardsOf = cardReader()
  let now = deckOf(read(everything), notes, '', cardsOf)
  assert.equal(now.cards.size, 2000)
  const changes = [...now.cards.values()].map((card, i) => {
    const answers = [good(addDays(day, -(i % 90))), good(addDays(day, 9))]
    return [card.id, { ...entryOf(card), answers, due: dueAfter(answers) }] as const
  })
  const text = write(edit(now.doc, new Map(changes)))
  // A hundred texts change their names, and as many are gone.
  const later = notes.map((note, i) =>
    i % 25 ? note : { ...note, text: note.text.replace(/T\d+\.0/, i % 50 ? 'New name' : '') },
  )
  const start = performance.now()
  now = deckOf(read(text), later, '', cardsOf)
  queueOf(now, day)
  const time = performance.now() - start
  assert.equal(now.missing.length, 100)
  assert.equal(now.cards.size, 1900)
  assert.ok(time < 1000, `took ${Math.round(time)} ms`)
  if (process.env.SHOW_TIME) console.log(Math.round(time))
})

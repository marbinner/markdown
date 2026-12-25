import { test } from 'node:test'
import assert from 'node:assert/strict'
import { undoRun, undoTitle, type Entry } from '../src/agent/notebook.ts'
import { sortedText, undoneText } from '../src/agent/sorted.ts'
import { sorting } from '../src/agent/stream.ts'
import { combineDays, passagesIn, sessions } from '../src/notebook/archive.ts'
import { combineStreams } from '../src/notebook/combineStreams.ts'
import type { Note } from '../src/notebook/notebook.ts'
import { streamPath } from '../src/notebook/stream.ts'

// What can go wrong between the stream, the notes and the archive.

const now = new Date(2026, 11, 24, 14, 32)
const archive = 'Stream of thought/2026-12-24.md'

function fixture(stream: string, others: Record<string, string> = {}) {
  const notes = new Map<string, Note>()
  const put = (path: string, text: string) => notes.set(path, { path, text, cursor: 0 })
  put(streamPath, stream)
  for (const [path, text] of Object.entries(others)) put(path, text)
  const log: Entry[] = []
  const names = new Map<string, string>()
  const nameOf = (path: string) => names.get(path) ?? path
  const start = (options = {}) => {
    const work = sorting(
      {
        notes,
        nameOf,
        async commit(entry, ...changes) {
          log.push(...[entry].flat())
          for (const note of changes) notes.set(note.path, note)
        },
      },
      { run: 'sort', now, ...options },
    )
    const [{ text: brief }] = work.input().content as { text: string }[]
    async function call(name: string, args: object) {
      const { content } = await work.tools
        .find((tool) => tool.name === name)!
        .execute('id', args as never)
      return (content[0] as { text: string }).text
    }
    const file = (thoughts: number[], path: string, text: string, section?: string) =>
      call('file_thoughts', { thoughts, path, text, section })
    const skip = (thoughts: number[], reason?: string) => call('skip_thoughts', { thoughts, reason })
    return { work, brief, file, skip }
  }
  const read = (path: string) => notes.get(path)?.text
  function undo(only?: string) {
    const { entry, changes } = undoRun(log, notes, { nameOf, find: () => undefined }, only)
    log.push(entry)
    for (const note of changes)
      if (note.deleted && !note.dirty) notes.delete(note.path)
      else notes.set(note.path, note)
    return undoTitle(entry)
  }
  return { notes, log, names, put, start, read, undo }
}

test('a call that did not go through gives the agent another turn', async () => {
  const { start, read } = fixture('one idea about two things.', {
    'A.md': 'a\n',
    'B.md': '# B\n\n## One\n\n## Two\n',
  })
  const { work, file } = start()
  await file([1], 'A.md', 'One idea.')
  await assert.rejects(file([1], 'B.md', 'Two things.'), /has sections/)
  assert.equal(work.done(), false)
  await file([1], 'B.md', 'Two things.', 'Two')
  assert.equal(work.done(), true)
  assert.match(read('B.md')!, /## Two\n\nTwo things\.\n$/)
  assert.equal(read(archive)!.match(/> one idea/g)!.length, 1)
  // One that never gets it right does not go on forever.
  const other = fixture('one idea.', { 'A.md': 'a\n', 'B.md': '# B\n\n## One\n' }).start()
  await other.file([1], 'A.md', 'One idea.')
  let turns = 0
  do await assert.rejects(other.file([1], 'B.md', 'One idea.'), /has sections/)
  while (!other.work.done() && ++turns < 20)
  assert.equal(turns, 4)
})

test('a refused call counts also if another one to the same note goes through', async () => {
  const { start } = fixture('drop the letter and add a photo.\n\nmore.', {
    'A.md': 'a\n',
    'Web.md': '# Web\n\n## Tasks\n',
  })
  const { work, file } = start()
  await file([1], 'A.md', 'Drop the letter.')
  await assert.rejects(file([1], 'Web.md', 'Add a photo.'), /has sections/)
  assert.match(await file([2], 'Web.md', 'More.', 'Tasks'), /the call failed: 1 in Web\.md/)
  assert.equal(work.done(), false)
})

test('the agent and the user hear of a short thought that a long list forgot', async () => {
  const said = ['print sheet', 'call the dentist', 'pay the rent', 'buy yeast', 'ask Tom about the keys']
  const { start, read } = fixture(said.map((one) => '- ' + one).join('\n'))
  const { work, file, skip } = start()
  const answer = await file(
    [1, 2, 3, 4, 5],
    'Inbox.md',
    '- [ ] Print sheet\n- [ ] Buy yeast\n- [ ] Ask Tom about the keys',
  )
  assert.match(answer, /words are in no note: “- call the dentist”, “- pay the rent”/)
  assert.equal(work.done(), false)
  await file([3], 'Inbox.md', '- [ ] Pay the rent')
  // Skipping the rest is fine, but the user should know.
  await skip([2])
  assert.deepEqual(work.missing(), ['- call the dentist'])
  assert.match(read(archive)!, /> - call the dentist\n[^>]*Left out in part/)
  assert.equal(read(archive)!.match(/Left out/g)!.length, 1)
})

test('a perfect reply needs no second one', async () => {
  const { start } = fixture(
    'the talk starts with the hairy ball and also call the landlord about the window',
  )
  const { work, file } = start()
  assert.match(
    await file([1], 'Talk.md', 'Start with the hairy ball.'),
    /Only these words are in no note/,
  )
  await file([1], 'Inbox.md', '- [ ] Call the landlord about the window')
  assert.ok(work.done())
  assert.deepEqual(work.missing(), [])
})

test('the same line can be right on another day, but not twice in one list', async () => {
  const { start, read } = fixture('ran 5 km again.\n\noat milk is empty.', {
    'Log.md': '# Log\n\n## 2026-12-15\n\n- 5 km run\n',
    'Shop.md': '# Shop\n\n- oat milk\n',
  })
  const { file } = start()
  await file([1], 'Log.md', '- 5 km run', '2026-12-24')
  assert.match(read('Log.md')!, /## 2026-12-24\n\n- 5 km run/)
  await assert.rejects(file([2], 'Shop.md', '- Oat milk'), /says this already/)
  assert.match(await file([2], 'Shop.md', '- Oat milk'), /nothing has changed.*You are done/s)
  assert.equal(read('Shop.md'), '# Shop\n\n- oat milk\n')
})

test('a new folder next to others comes back once', async () => {
  const { start } = fixture('pancakes need three eggs.', { 'Rezepte/Suppe.md': '# Suppe\n' })
  const { file } = start()
  await assert.rejects(
    file([1], 'Recipes/Pancakes.md', 'Three eggs.'),
    /no folder Recipes\/ yet, only Rezepte\//,
  )
  assert.match(await file([1], 'Recipes/Pancakes.md', 'Three eggs.'), /in the new note Recipes/)
})

test('two thoughts that say the same are both done, and the note says it once', async () => {
  const { start, read } = fixture('buy milk\n\nbuy milk', { 'Shopping.md': '# Shopping\n\n- eggs\n' })
  const { work, file } = start()
  await file([1], 'Shopping.md', '- buy milk')
  assert.match(await file([2], 'Shopping.md', '- buy milk'), /has this already.*You are done/)
  assert.ok(work.done())
  assert.equal(read('Shopping.md'), '# Shopping\n\n- eggs\n- buy milk\n')
  assert.equal(read(streamPath), '')
  assert.equal(read(archive)!.match(/> buy milk/g)!.length, 2)
})

test('a new note with a name close to one that is there comes back once', async () => {
  const { start, read } = fixture('one idea.', { 'Course/Prob sheet 09.md': '# Prob sheet 09\n' })
  const { file } = start()
  await assert.rejects(file([1], 'Sheet 9.md', 'One.'), /Do you mean Course\/Prob sheet 09\.md/)
  await file([1], 'Sheet 9.md', 'One.')
  assert.equal(read('Sheet 9.md'), '# Sheet 9\n\nOne.\n')
})

test('the agent hears once that it skips something no note says', async () => {
  const said = 'the landlord wants money for the broken kitchen window and a new garden fence'
  const { start, read } = fixture(said)
  const { work, skip } = start()
  await assert.rejects(skip([1]), /No note says what 1 says/)
  assert.equal(read(streamPath), said)
  assert.equal(await skip([1]), 'All thoughts are sorted. You are done.')
  assert.deepEqual(work.missing(), [said])
})

test('the agent hears once that a day has no date', async () => {
  const { start, read } = fixture('gym tomorrow. slept badly. ruth called today.', {
    'Gym.md': '# Gym\n\nx\n',
    'Sleep.md': '# Sleep\n\n- 20 Dec: 7 h\n- 21 Dec: 6 h\n',
  })
  const day = { path: 'Daily/2026-12-24.md', text: '# Thursday\n' }
  const { file } = start({ fallback: day })
  await assert.rejects(
    file([1], 'Gym.md', 'Go tomorrow'),
    /This says “tomorrow”.* from Thursday, December 24, 2026/,
  )
  await file([1], 'Gym.md', 'Go tomorrow (25 Dec)')
  await assert.rejects(
    file([2], 'Sleep.md', '- slept badly'),
    /start with a date, such as “21 Dec: 6 h”/,
  )
  await file([2], 'Sleep.md', '- 23 Dec: slept badly')
  assert.match(read('Sleep.md')!, /21 Dec: 6 h\n- 23 Dec: slept badly\n$/)
  // The daily note has its date already.
  assert.match(await file([3], day.path, 'Ruth called today.'), /All thoughts are sorted/)
})

test('what the place itself says is not missing', async () => {
  const { start } = fixture('has to go in the protocol before i forget', {
    'Protocol.md': '# Protocol\n\nx\n',
  })
  const { work, file } = start()
  await file([1], 'Protocol.md', 'Spin at 4 degrees.')
  assert.deepEqual(work.missing(), [])
})

test('words that only say who is meant are not missing', async () => {
  const { start, read } = fixture('milo needs his inhaler. the one with the dad i mean not glasses', {
    'Pupils.md': '# Pupils\n\n- Milo Hartley: his dad picks him up\n- Milo Brandt: glasses\n',
  })
  const { work, file } = start()
  // The agent hears of it, since it could have forgotten this.
  assert.match(await file([1, 2], 'Pupils.md', '- Milo Hartley: inhaler'), /in no note: “the one/)
  assert.deepEqual(work.missing(), [])
  assert.doesNotMatch(read(archive)!, /Left out/)
})

test('people hear of a thought that is made of words of the note', async () => {
  const { start, read } = fixture('stairs are loud. window in jonahs room first, then the stairs', {
    'House.md': '# House\n\n- [ ] stairs, the third one\n- [ ] window in Jonah’s room, first floor\n',
  })
  const { work, file } = start()
  await file([1, 2], 'House.md', '- They are loud')
  assert.deepEqual(work.missing(), ['window in jonahs room first, then the stairs'])
  assert.match(read(archive)!, /Left out in part/)
})

test('the name of a note is no new heading in it', async () => {
  const table = '# Marking\n\n| What | How many |\n|---|---|\n| Test 7b | 24 |\n'
  const { start, read } = fixture('got the 9c essays, 22', {
    'Marking.md': table.replace('# Marking\n\n', ''),
  })
  await start().file([1], 'Marking.md', '| Essays 9c | 22 |', 'Marking')
  assert.equal(read('Marking.md'), table.replace('# Marking\n\n', '') + '| Essays 9c | 22 |\n')
})

test('a line does not start with “so” where nobody knows why', async () => {
  const { start } = fixture('dilys reads the postcards. so the news is round the village', {
    'People.md': '# People\n\n- Dilys\n',
    'Outline.md': '# Outline\n\nx\n',
  })
  const { file } = start()
  await file([1], 'People.md', '- Dilys reads the postcards')
  await assert.rejects(file([2], 'Outline.md', '- So the news is round the village'), /starts with “So”/)
  await file([2], 'Outline.md', '- Dilys reads the postcards, so the news is round the village')
})

test('a list that starts with months gets one as well', async () => {
  const { start } = fixture('worktop costs 240 more. "see you tomorrow" she said', {
    'Budget.md': '# Budget\n\n- April: roof 900\n- August: kitchen 3,000\n',
    'Mum.md': '# Mum\n\nx\n',
  })
  const { file } = start()
  await assert.rejects(file([1], 'Budget.md', '- worktop: 240 more'), /such as “August: kitchen 3,000”/)
  // What comes along with a date needs none of its own.
  await file([1], 'Budget.md', '- Dec: worktop\n- it costs 240 more')
  // A quote stays as it is.
  await file([2], 'Mum.md', 'She said “see you tomorrow”.')
})

test('the stream of another day says which day it is from', () => {
  const { start } = fixture('do it tomorrow')
  assert.match(
    start({ written: () => new Date(2026, 11, 22) }).brief,
    /I wrote this on Tuesday, December 22, 2026/,
  )
  assert.doesNotMatch(start({ written: () => now }).brief, /I wrote this on/)
})

test('an undo takes back one sort, and says what it could not take back', async () => {
  const { start, read, undo, put } = fixture('one idea.', { 'A.md': 'a\n', 'B.md': 'b\n' })
  await start({ run: 'first' }).file([1], 'A.md', 'One idea.')
  put(streamPath, 'two ideas.\n\nthree ideas.')
  const second = start({ run: 'second' })
  await second.file([1], 'A.md', 'Two ideas.')
  await second.file([2], 'B.md', 'Three ideas.')
  // The first sort, although there was another one since.
  assert.match(undo('first'), /A\.md.*back in the stream/)
  assert.equal(read('A.md'), 'a\n\nTwo ideas.\n')
  assert.equal(read(streamPath), 'one idea.')
  assert.throws(() => undo('first'), /undone already/)
  put('B.md', 'b\n\nThree much better ideas.\n')
  assert.match(undo(), /Not undone in B\.md, which changed since/)
  assert.equal(read('B.md'), 'b\n\nThree much better ideas.\n')
  assert.match(read(streamPath)!, /two ideas\.\n\nthree ideas\./)
  assert.equal(read(archive), undefined)
})

test('an undo leaves the same words of a minute ago in the archive', async () => {
  const { start, read, undo, put } = fixture('call the bank', { 'A.md': 'a\n' })
  await start({ run: 'first' }).file([1], 'A.md', '- [ ] Call the bank')
  const day = read(archive)
  put(streamPath, 'call the bank')
  await start({ run: 'second' }).file([1], 'A.md', '- [ ] Call the bank, too')
  undo()
  assert.equal(read(archive), day)
  assert.equal(read(streamPath), 'call the bank')
})

test('an undo finds a note that got another name', async () => {
  const { start, read, undo, put, notes, names } = fixture('one idea.', { 'A.md': 'a\n' })
  await start().file([1], 'A.md', 'One idea.')
  put('Work/Alpha.md', read('A.md')!)
  notes.delete('A.md')
  names.set('A.md', 'Work/Alpha.md')
  undo()
  assert.equal(read('Work/Alpha.md'), 'a\n')
  assert.equal(notes.has('A.md'), false)
})

test('a new name in the middle of a sort leaves nothing behind', async () => {
  const { start, read, undo, put, notes, names } = fixture('one idea.\n\ntwo ideas.', {
    'A.md': '# A\n\n## Ideas\n\n- zero\n',
  })
  const { work, file } = start()
  await file([1], 'A.md', '- one', 'Ideas')
  put('Work/Alpha.md', read('A.md')!)
  notes.delete('A.md')
  names.set('A.md', 'Work/Alpha.md')
  await file([2], 'A.md', '- two', 'Ideas')
  assert.equal(read('Work/Alpha.md'), '# A\n\n## Ideas\n\n- zero\n- one\n- two\n')
  assert.deepEqual(work.places(), ['Work/Alpha.md'])
  assert.doesNotMatch(read(archive)!, /\.\.\/A\.md/)
  assert.equal(undo(), 'Undid changes to Work/Alpha.md · Your thoughts are back in the stream')
  assert.equal(read('Work/Alpha.md'), '# A\n\n## Ideas\n\n- zero\n')
})

test('an undo keeps the template of a daily note in which someone has written since', async () => {
  const fallback = { path: 'Daily/2026-12-24.md', text: '# Thursday\n\n## Tasks\n\n## Notes\n' }
  const { start, read, undo, put } = fixture('call the bank.')
  await start({ fallback }).file([1], fallback.path, '- [ ] Call the bank', 'Tasks')
  put(fallback.path, read(fallback.path)! + '\nMet Anna.\n')
  undo()
  assert.equal(read(fallback.path), '# Thursday\n\n## Tasks\n\n## Notes\n\nMet Anna.\n')
})

test('an undo finds lines that someone has moved, and an archive with a changed link', async () => {
  const { start, read, undo, put } = fixture('see [the plan](Plan.md) again and again.', {
    'A.md': '# A\n\n- zero\n\n## End\n\nbye\n',
    'Plan.md': '',
  })
  await start().file([1], 'A.md', '- see [the plan](Plan.md) again', 'A')
  put('A.md', '# A\n\n- zero\n\n## End\n\nbye\n\n- see [the plan](Plan.md) again\n')
  put(archive, read(archive)!.replace('../Plan.md', '../Big%20plan.md'))
  undo()
  assert.doesNotMatch(read('A.md')!, /see/)
  assert.equal(read(archive), undefined)
})

test('short errands are no filler', async () => {
  const { start, read } = fixture(
    'Ask Weber about lemma two. Call mom. Ok so. Hmm, interesting.\n\nmilk',
  )
  const { work, file, skip } = start()
  await file([1], 'Talk.md', 'Ask Weber about lemma two.')
  await assert.rejects(skip([2, 3, 4, 5]), /No note says what 2, 5 say/)
  await skip([2, 3, 4, 5])
  assert.deepEqual(work.missing(), ['Call mom.', 'milk'])
  assert.match(read(archive)!, /> Call mom\. Ok so\. Hmm, interesting\.\n>\n> milk\n\nLeft out/)
})

test('what people change in the archive during a sort stays', async () => {
  const { start, read, put } = fixture('one idea.\n\ntwo ideas.', { 'A.md': 'a\n' })
  const { file } = start()
  await file([1], 'A.md', 'One idea.')
  put(archive, read(archive)!.replace('> one idea.', '> one idea. (a good one)'))
  await file([2], 'A.md', 'Two ideas.')
  assert.match(
    read(archive)!,
    /> one idea\. \(a good one\)\n\n→ \[A\]\(\.\.\/A\.md\)\n\n## 14:32\n\n> two ideas\./,
  )
  assert.doesNotMatch(read(archive)!, /> one idea\.\n/)
})

test('links in the words lead to the same notes from the archive', async () => {
  const { start, read } = fixture('see [the plan](Work/Plan.md#next) and [this](#here)', {
    'Work/Plan.md': '# Plan\n\n## Next\n',
    'A.md': '',
  })
  await start().file([1], 'A.md', 'See [the plan](Work/Plan.md#next).')
  assert.match(read(archive)!, /> see \[the plan\]\(\.\.\/Work\/Plan\.md#next\) and \[this\]\(#here\)/)
})

test('the archive shows whatever people keep in there', () => {
  const text =
    '# Thursday\n\nMy remark.\n\n## 9:05\n\n> ## Quoted heading\n> words\n\n→ [A](../A.md)\n\n## 2:30 pm\n\n> later\n\n## No time\n\nbelow\n'
  const all = sessions([
    { path: archive, text },
    { path: 'Stream of thought/Older.md', text: 'without a day' },
    { path: 'Stream of thought/2026-12-20 imported.md', text: '## 8:00\n\n> early\n' },
  ])
  assert.deepEqual(
    all.map(({ text, line, day, date }) => [
      text.split('\n')[0],
      line,
      day?.getDate(),
      date && `${date.getHours()}:${date.getMinutes()}`,
    ]),
    [
      ['## No time', 15, 24, undefined],
      ['> later', 11, 24, '14:30'],
      ['> ## Quoted heading', 4, 24, '9:5'],
      ['My remark.', 0, 24, undefined],
      ['> early', 0, 20, '8:0'],
      ['without a day', 0, undefined, undefined],
    ],
  )
  assert.deepEqual(passagesIn('> a\n>\n> b\n\n→ [A](a)\n\n> c\n\nLeft out').length, 2)
})

test('two devices that sort on the same day keep the sessions of both', () => {
  const day = (...parts: string[]) => ['# Day', ...parts].join('\n\n') + '\n'
  const [nine, ten, eleven] = ['## 09:00\n\n> a', '## 10:00\n\n> b', '## 11:00\n\n> c']
  assert.equal(combineDays(day(nine), day(nine, eleven), day(nine, ten)), day(nine, ten, eleven))
  assert.equal(combineDays(undefined, day(eleven), day(ten)), day(ten, eleven))
  // One device has undone the first.
  assert.equal(combineDays(day(nine), day(eleven), day(nine)), day(eleven))
  assert.equal(combineDays(day(nine), day(nine), day(nine)), day(nine))
  // What someone wrote above them stays, too.
  assert.equal(combineDays(undefined, day(nine), day('A good day.', ten)), day('A good day.', nine, ten))
})

test('a stream that one device sorts and another one goes on with keeps only what is new', () => {
  assert.equal(combineStreams('a\n\nb', '', 'a\n\nb\n\nc'), 'c')
  assert.equal(combineStreams('a', 'a\n\nmine', 'a\n\ntheirs'), 'a\n\ntheirs\n\nmine')
  assert.equal(combineStreams('a\n\nb', 'b', 'a\n\nb'), 'b')
  // One device can know the start of a line that the other one has written on.
  assert.equal(combineStreams('a', 'a\n\nbuy milk', 'a\n\nbuy mi'), 'a\n\nbuy milk')
  assert.equal(combineStreams('a', 'a\n\nbuy mi', 'x\n\nbuy milk\n\ny'), 'x\n\nbuy milk\n\ny')
  // Whoever has just started a new line writes on there.
  assert.equal(combineStreams('a', 'a\n\nb\n\n', ''), 'b\n\n')
  // It makes no difference who has sorted.
  const both = (original: string, sorted: string, longer: string) => {
    const text = combineStreams(original, sorted, longer)
    assert.equal(combineStreams(original, longer, sorted), text)
    return text
  }
  const three = 'use more water\n\nfold the dough\n\nbake with steam'
  const [, last] = three.split('\n\nfold the dough\n\n')
  // Whoever writes on behind or in front of something sorted keeps only the new words.
  assert.equal(both(three, '', three + ' and tell Anna'), 'and tell Anna')
  assert.equal(both(three, last, three.replace('water', 'water and tell ')), 'and tell \n\n' + last)
  assert.equal(both(three, '', 'and I should \n' + three), 'and I should ')
  assert.equal(both(three + ' and te', 'and te', three + ' and tell Anna'), 'and tell Anna')
  assert.equal(
    both(three, 'use more water', three + ', and tell Anna'),
    'use more water\n\nand tell Anna',
  )
  assert.equal(both(three, last, three.replace('dough', 'dough\n\nnew')), 'new\n\n' + last)
  // A sentence that has changed stays as a whole.
  assert.equal(both(three, last, three.replace('the', 'the wet')), 'fold the wet dough\n\n' + last)
  // The last words can be the new ones, too.
  assert.equal(both('call Ana', '', 'call Ben. call Ana'), 'call Ben. ')
  // Alone, what stands in front of a thought could mean the opposite.
  assert.equal(
    both('call Ana\n\neggs', 'eggs', 'don’t call Ana again\n\neggs'),
    'don’t call Ana again\n\neggs',
  )
})

test('the message after an undo names the notes as the one before did', () => {
  const day = 'Daily/2026-12-24.md'
  const paths = [streamPath, archive, day, 'Work/Talk.md']
  const back = 'Your thoughts are back in the stream.'
  assert.equal(undoneText({ paths }, day), back + ' Undone in today’s note and Talk.')
  assert.equal(
    undoneText({ paths: [streamPath], kept: ['Work/Talk.md'] }),
    back + ' Talk has changed since and stays as it is.',
  )
  assert.equal(
    undoneText({ paths: [streamPath], kept: [day, 'A.md'] }, day),
    back + ' Today’s note and A have changed since and stay as they are.',
  )
})

test('the message at the end leaves nothing out', () => {
  const text = (outcome: object) => sortedText({ paths: [], open: 0, ...outcome }).text
  const long = 'the landlord wants money for the broken kitchen window'
  assert.equal(
    text({
      paths: ['Work/Talk.md', 'Daily/2026-12-24.md'],
      daily: 'Daily/2026-12-24.md',
      missing: [long],
    }),
    'Sorted into Talk and today’s note. Only in the archive: “the landlord wants money for the broken …”.',
  )
  assert.equal(
    text({ paths: ['A.md'], missing: ['keep it', '![x](picture-1) nice'], open: 1 }),
    'Sorted into A. Only in the archive: “keep it” and “a picture nice”. 1 thought is still in the stream.',
  )
  assert.equal(text({ missing: ['a', 'b', 'c', 'd'] }), 'Only in the archive: “a”, “b” and 2 more.')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { history } from '../src/agent/context.ts'
import { addTo } from '../src/agent/filing.ts'
import { undoRun, undoTitle, type Entry } from '../src/agent/notebook.ts'
import { mapNotes } from '../src/agent/notesMap.ts'
import { sortedText } from '../src/agent/sorted.ts'
import { sorting } from '../src/agent/stream.ts'
import { takeOut, thoughtsIn } from '../src/agent/thoughts.ts'
import type { Note } from '../src/notebook/notebook.ts'
import { sessions } from '../src/notebook/archive.ts'
import { archivePath, streamPath } from '../src/notebook/stream.ts'

const words = (text: string) => thoughtsIn(text).map(({ text }) => text)
const now = new Date(2026, 11, 24, 14, 32)
const archive = 'Stream of thought/2026-12-24.md'

function fixture(stream: string, others: Record<string, string> = {}) {
  const notes = new Map<string, Note>()
  for (const [path, text] of Object.entries({ [streamPath]: stream, ...others }))
    notes.set(path, { path, text, cursor: 0 })
  const log: Entry[] = []
  const start = (options = {}) => {
    const work = sorting(
      {
        notes,
        async commit(entry, ...changes) {
          log.push(...[entry].flat())
          for (const note of changes) notes.set(note.path, note)
        },
      },
      { run: 'sort', now, ...options },
    )
    const [brief, title] = (work.input().content as { text: string }[]).map(({ text }) => text)
    async function call(name: string, args: object) {
      const tool = work.tools.find((tool) => tool.name === name)!
      const ready = tool.prepareArguments ? tool.prepareArguments(args) : args
      const { content } = await tool.execute('id', ready as never)
      return content[0].type === 'text' ? content[0].text : ''
    }
    async function file(thoughts: unknown, path: string, text: string, section?: string) {
      const args = { thoughts, path, text, section }
      const answer = await call('file_thoughts', args)
      if (!answer.startsWith('Nothing is filed yet')) return answer
      // It has to look at the note first, and hears what that says by its next turn.
      work.done()
      return call('file_thoughts', args)
    }
    const skip = (thoughts: unknown, reason?: string) => call('skip_thoughts', { thoughts, reason })
    return { work, brief, title, call, file, skip }
  }
  const read = (path: string) => notes.get(path)?.text
  function undo() {
    const { entry, changes } = undoRun(log, notes)
    log.push(entry)
    for (const note of changes)
      if (note.deleted && !note.dirty) notes.delete(note.path)
      else notes.set(note.path, note)
    return entry
  }
  return { notes, log, start, read, undo }
}

test('a stream comes apart into sentences, lines and list items', () => {
  assert.deepEqual(
    words('ok start with the picture, e.g. the hairy ball. not the definition! buy milk'),
    ['ok start with the picture, e.g. the hairy ball.', 'not the definition!', 'buy milk'],
  )
  assert.deepEqual(words('Hmm. maybe not... or yes. ask Prof. Weber\nsecond line'), [
    'Hmm. maybe not... or yes.',
    'ask Prof. Weber',
    'second line',
  ])
  assert.deepEqual(words('- call mom. and dad\n  on friday\n- [ ] mail'), [
    '- call mom. and dad\n  on friday',
    '- [ ] mail',
  ])
})

test('formulas, code and tables stay in one piece', () => {
  assert.deepEqual(words('wrong when $a. b$ is odd. so we get\n$$\nx. y\n\nz\n$$\nand done'), [
    'wrong when $a. b$ is odd.',
    'so we get\n$$\nx. y\n\nz\n$$',
    'and done',
  ])
  assert.deepEqual(words('```py\na. b\n\nc\n```\n| a. b | c |\n|---|---|\ntext'), [
    '```py\na. b\n\nc\n```',
    '| a. b | c |\n|---|---|',
    'text',
  ])
  // Nobody has to close anything while they think.
  assert.deepEqual(words('$$x^2'), ['$$x^2'])
  assert.deepEqual(words('```\ncode'), ['```\ncode'])
})

test('every word of a stream is in exactly one piece', () => {
  const pieces = [
    'Hmm. ',
    'a b. c\n',
    '\n\n',
    '- x. y\n',
    '  z\n',
    '$$\n',
    'e.g. f ',
    '```\n',
    '> q\n',
    '| t |\n',
    '# h\n',
    '1. n\n',
  ]
  let seed = 7
  const next = () => (seed = (seed * 48271) % 2147483647)
  for (let round = 0; round < 3000; round++) {
    const text = Array.from({ length: 1 + (next() % 9) }, () => pieces[next() % pieces.length]).join('')
    const found = thoughtsIn(text)
    let end = 0
    for (const { text: own, from, to } of found) {
      assert.equal(text.slice(from, to), own)
      assert.equal(text.slice(end, from).trim(), '', JSON.stringify(text))
      end = to
    }
    assert.equal(text.slice(end).trim(), '', JSON.stringify(text))
    assert.equal(
      takeOut(
        text,
        found.map(({ text }) => text),
      ).trim(),
      '',
      JSON.stringify(text),
    )
  }
})

test('taking thoughts out leaves the others, and what someone types meanwhile', () => {
  const text = 'one here. two here. three here.\n\n- four\n- five'
  assert.equal(takeOut(text, ['two here.', '- four']), 'one here. three here.\n\n- five')
  assert.equal(
    takeOut(text + ' more ', ['one here.', 'two here.', 'three here.']),
    '- four\n- five more ',
  )
  assert.equal(takeOut('milkshake milk', ['milk']), 'milkshake')
  assert.equal(takeOut('changed', ['gone']), 'changed')
})

test('text goes to the end of its section, and the rest of the note stays as it is', () => {
  const note =
    '# Talk\n\nIntro.  \n\n## Opening\n\n- picture\n\n---\n\n## Steps\n1. one\n2. two\n\n## To do\n\n- [ ] \n'
  const add = (section: string | undefined, text: string, from = note) => addTo(from, section, text).text
  assert.equal(add('opening:', '* story'), note.replace('- picture\n', '- picture\n- story\n'))
  assert.equal(
    add('Steps', '1. three\n   more\n1. four'),
    note.replace('2. two\n', '2. two\n3. three\n   more\n4. four\n'),
  )
  assert.equal(add('Talk', 'More.'), note.replace('Intro.  \n', 'Intro.  \n\nMore.\n'))
  // A template leaves an empty item for the first one.
  assert.equal(add('to-do', '- [ ] mail'), note.replace('- [ ] \n', '- [ ] mail\n'))
  assert.equal(add('Ideas', 'New.'), note + '\n## Ideas\n\nNew.\n')
  assert.throws(() => add(undefined, 'New.'), /has sections.*“Opening”/)
  assert.equal(add(undefined, '- b', '- a'), '- a\n- b\n')
  assert.equal(add(undefined, 'b', '---\ntitle: x\n---\n'), '---\ntitle: x\n---\n\nb\n')
  assert.equal(add('B', 'new', 'A\n---\na\n\nB\n---\n\nC\n---'), 'A\n---\na\n\nB\n---\n\nnew\n\nC\n---')
})

test('of two sections with the same name, the agent has to say which', () => {
  const note = '# T\n\n## Groups\n### Examples\nx\n## Rings\n### Examples\ny\n'
  assert.throws(() => addTo(note, 'Examples', 'z'), /“Groups > Examples”, “Rings > Examples”/)
  assert.equal(addTo(note, 'Rings > Examples', 'z').text, note + '\nz\n')
  assert.equal(addTo(note, 'Groups > Examples', 'z').heading?.name, 'examples')
})

test('thoughts go into notes, and their own words into the archive', async () => {
  const stream = 'start the talk with the picture. buy milk tmrw\n\nok so'
  const { start, read, log, notes } = fixture(stream, {
    'Work/Talk.md': '# Talk\n\n## Opening\n\n- Say hello\n\n## End\n\nThanks.\n',
  })
  const fallback = { path: 'Daily/2026-12-24.md', text: '# Thursday\n\n## To do\n\n- [ ] \n' }
  const { work, brief, title, file, skip } = start({ fallback })
  assert.equal(title, 'Sort my stream of thought')
  assert.match(brief, /\[1\] start the talk with the picture\. \[2\] buy milk tmrw\n\n\[3\] ok so/)
  assert.match(brief, /<note path="Work\/Talk\.md">\n# Talk/)
  assert.match(
    brief,
    /Today is Thursday, December 24, 2026.*Daily\/2026-12-24\.md, which does not exist yet/,
  )
  assert.equal(
    await file([1], 'talk', '- Start with the picture', 'Opening'),
    'Filed 1 in Work/Talk.md under “Opening”, line 6. Still open: 2–3.',
  )
  assert.equal(read(streamPath), 'buy milk tmrw\n\nok so')
  await file('2', 'Daily/2026-12-24.md', '- [ ] Buy milk', 'To do')
  assert.equal(await skip([3], 'filler'), 'All thoughts are sorted. You are done.')
  assert.ok(work.done())
  assert.equal(
    read('Work/Talk.md'),
    '# Talk\n\n## Opening\n\n- Say hello\n- Start with the picture\n\n## End\n\nThanks.\n',
  )
  assert.equal(read('Daily/2026-12-24.md'), '# Thursday\n\n## To do\n\n- [ ] Buy milk\n')
  assert.equal(read(streamPath), '')
  assert.equal(
    read(archive)!.replace(/^.*\n/, ''),
    '\n## 14:32\n\n> start the talk with the picture. buy milk tmrw\n\n' +
      '→ [Talk · Opening](../Work/Talk.md#opening), [Daily note · To do](../Daily/2026-12-24.md#to-do)\n\n' +
      '> ok so\n\nLeft out: filler\n',
  )
  assert.deepEqual(work.places(), ['Work/Talk.md', 'Daily/2026-12-24.md'])
  assert.deepEqual(work.missing(), [])
  // Each step moves words in one go, so that a crash in between loses and doubles nothing.
  assert.ok(log.every((entry) => 'run' in entry && entry.run === 'sort'))
  assert.deepEqual(
    [...notes.values()].map(({ dirty }) => dirty),
    [true, true, true, true],
  )
})

test('one undo takes a sort back, also after someone has written on', async () => {
  const { start, read, undo, notes, log } = fixture('one idea here. another idea there.', {
    'A.md': '# A\n\nText.\n\n## End\n\nBye.\n',
  })
  const { file } = start()
  await file([1], 'A.md', 'One idea.', 'A')
  await file([2], 'New.md', 'Another idea.')
  assert.equal(read('New.md'), '# New\n\nAnother idea.\n')
  notes.get('A.md')!.text = read('A.md')!.replace('Bye.', 'Bye, my own words.')
  notes.get(streamPath)!.text = 'a new thought'
  const entry = undo()
  assert.equal(read('A.md'), '# A\n\nText.\n\n## End\n\nBye, my own words.\n')
  assert.equal(notes.has('New.md'), false)
  assert.equal(notes.has(archive), false)
  assert.equal(read(streamPath), 'one idea here. another idea there.\n\na new thought')
  assert.equal(undoTitle(entry), 'Undid changes to A.md, New.md · Your thoughts are back in the stream')
  assert.throws(() => undoRun(log, notes), /No agent edits/)
})

test('an undo brings the words back even if the stream is gone, and keeps what was changed since', async () => {
  const { start, read, undo, notes } = fixture('one idea here.', { 'A.md': 'Text.' })
  const { file } = start()
  await file([1], 'A.md', 'One idea.')
  notes.get('A.md')!.text = 'Text.\n\nOne much better idea.\n'
  notes.delete(streamPath)
  assert.deepEqual(undo().kept, ['A.md'])
  assert.equal(read('A.md'), 'Text.\n\nOne much better idea.\n')
  assert.equal(read(streamPath), 'one idea here.')
})

test('the archive says so if a part of a paragraph was left out', async () => {
  const { start, read } = fixture('ok so. the talk is too long.\n\nhmm what else')
  const { file, skip } = start()
  await skip([1], 'filler')
  await file([2], 'Talk.md', 'It is too long.')
  await skip([3])
  assert.match(
    read(archive)!,
    /> ok so\. the talk is too long\.\n\n→ \[Talk\]\(\.\.\/Talk\.md\)\n\n> hmm what else\n\nLeft out\n$/,
  )
})

test('a second sort on the same day gets a place of its own in the archive', async () => {
  const { start, read, notes } = fixture('first idea.', { 'A.md': '' })
  await start().file([1], 'A.md', 'First idea.')
  notes.get(streamPath)!.text = 'second idea.'
  await start({ now: new Date(2026, 11, 24, 18, 5) }).file([1], 'A.md', 'Second idea.')
  const all = sessions([
    { path: archive, text: read(archive)! },
    { path: 'A.md', text: '## 1:00\nno' },
  ])
  assert.deepEqual(
    all.map(({ date, text }) => [date?.getHours(), text]),
    [
      [18, '> second idea.\n\n→ [A](../A.md)'],
      [14, '> first idea.\n\n→ [A](../A.md)'],
    ],
  )
  assert.equal(read(archive)!.split('\n')[all[0].line], '## 18:05')
})

test('the agent reads a note before it adds to it, and says nothing twice', async () => {
  const long = 'Something quite different from all that.\n'.repeat(200)
  const { start, read } = fixture('knead the dough for longer, ten minutes.', {
    'Bread.md': '# Bread\n\nLet the dough rest for an hour at least.\n' + long,
  })
  const { file, call } = start()
  const first = await call('file_thoughts', { thoughts: [1], path: 'Bread.md', text: 'Knead longer.' })
  assert.match(first, /^Nothing is filed yet.*\n\n# Bread\n\nLet the dough/)
  assert.ok(first.length < 4000)
  await assert.rejects(
    file([1], 'Bread.md', '- Let the dough rest for an hour at least.\n- Knead longer.'),
    /says this already: “Let the dough/,
  )
  assert.equal(read(archive), undefined)
  await file([1], 'Bread.md', 'Knead longer: ten minutes.')
  assert.match(read('Bread.md')!, /all that\.\n\nKnead longer: ten minutes\.\n$/)
})

test('the agent cannot add much of its own, or file into notes that are kept for something else', async () => {
  const { start } = fixture('one idea.', { 'AGENTS.md': 'Rules', 'Prompts/X.md': 'Prompt' })
  const { file, brief } = start()
  assert.doesNotMatch(brief, /AGENTS|Prompts/)
  await assert.rejects(file([1], 'A.md', 'word '.repeat(200)), /much longer/)
  for (const path of ['AGENTS.md', 'Prompts/X.md', streamPath, archive, 'Templates/Daily.md'])
    await assert.rejects(file([1], path, 'One.'), /Nothing can go into/, path)
  await assert.rejects(file([1], '../x.md', 'One.'), /Use a path/)
  await assert.rejects(file([7], 'A.md', 'One.'), /These are 1\./)
  await assert.rejects(file([1], 'A.md', '  '), /Give the text/)
})

test('models can be sloppy with numbers, names and headings', async () => {
  const { start, read } = fixture('aa bb. cc dd. ee ff. gg hh.', {
    'Work/Plan.md': '# Plan\n\n## Next\n\nx\n',
  })
  const { call, work } = start()
  await call('file_thoughts', {
    numbers: '1-2',
    note: 'work/plan.md',
    content: '## Next\n\n[1] Aa bb. [2] Cc dd.',
  })
  assert.equal(read('Work/Plan.md'), '# Plan\n\n## Next\n\nx\n\nAa bb. Cc dd.\n')
  await call('file_thoughts', {
    thoughts: 3,
    path: 'Fresh',
    section: '## Ideas',
    text: '# Fresh\n\nEe ff.',
  })
  assert.equal(read('Fresh.md'), '# Fresh\n\n## Ideas\n\nEe ff.\n')
  await call('file_thoughts', {
    thoughts: ['4'],
    path: 'work/Other.md',
    text: '# Something else\n\nGg hh.',
  })
  assert.equal(read('Work/Other.md'), '# Something else\n\nGg hh.\n')
  assert.deepEqual(work.open(), [])
})

test('one thought can go to two notes', async () => {
  const { start, read, work } = (() => {
    const all = fixture('mail Ana about the talk and buy milk', { 'A.md': '', 'B.md': '' })
    const started = all.start()
    return { ...all, start: started, work: started.work }
  })()
  await start.file([1], 'A.md', '- [ ] Mail Ana about the talk')
  await start.file([1], 'B.md', '- [ ] Buy milk')
  assert.equal(read(streamPath), '')
  assert.match(
    read(archive)!,
    /> mail Ana about the talk and buy milk\n\n→ \[A\]\(\.\.\/A\.md\), \[B\]\(\.\.\/B\.md\)\n$/,
  )
  assert.equal(read(archive)!.match(/## 14:32/g)!.length, 1)
  assert.deepEqual(work.places(), ['A.md', 'B.md'])
})

test('the agent hears what it has left out of a long sentence, once', async () => {
  const { start } = fixture(
    'so the talk should start with the picture of the hairy ball and also i really have to call the landlord about the broken window in the kitchen before friday',
  )
  const { file, work } = start()
  const first = await file([1], 'Talk.md', 'Start with the picture of the hairy ball.')
  assert.match(first, /words are in no note: “.*call the landlord about the broken window.*”/)
  assert.equal(work.done(), false)
  assert.equal(
    await file([1], 'Home.md', '- [ ] Call the landlord about the broken window in the kitchen'),
    'Filed 1 in the new note Home.md, line 3. All thoughts are sorted. You are done.',
  )
  assert.equal(work.done(), true)
  // Leaving something out on purpose takes just one more turn.
  const other = fixture(
    'i wonder whether anyone reads these long chapters about grammar at all these days',
  ).start()
  assert.match(await other.file([1], 'A.md', 'Nobody reads.'), /words are in no note/)
  assert.equal(other.work.done(), false)
  assert.equal(other.work.done(), true)
})

test('pictures and links survive the move', async () => {
  const data = 'data:image/png;base64,' + 'iVBORw0KGgo'.repeat(20)
  const { start, read } = fixture(
    `the board from Anna ![Board](${data})\n\nsee [the plan](Work/Plan.md#next)`,
    {
      'Work/Plan.md': '# Plan',
      'Work/Talk.md': '# Talk',
    },
  )
  const { brief, file } = start()
  assert.ok(!brief.includes('iVBOR'))
  assert.match(brief, /!\[Board\]\(picture-1\)/)
  await file([1], 'Work/Talk.md', 'The board from Anna.')
  await file([2], 'Work/Talk.md', 'See [the plan](Work/Plan.md#next).')
  assert.equal(
    read('Work/Talk.md'),
    `# Talk\n\nThe board from Anna.\n\n![Board](${data})\n\nSee [the plan](Plan.md#next).\n`,
  )
  assert.ok(read(archive)!.includes(data))
})

test('a formula that does not render comes back once', async () => {
  const { start, read } = fixture('x squared over', { 'A.md': '' })
  const { file } = start()
  await assert.rejects(file([1], 'A.md', '$\\oops x^2$'), /Nothing is filed yet.*does not render/s)
  assert.equal(read(streamPath), 'x squared over')
  await file([1], 'A.md', '$\\oops x^2$')
  assert.equal(read(streamPath), '')
})

test('a failed save leaves the thoughts open', async () => {
  const { notes } = fixture('one idea.')
  const work = sorting(
    { notes, commit: () => Promise.reject(new Error('No space')) },
    { run: 'sort', now },
  )
  work.input()
  const file = work.tools.find(({ name }) => name === 'file_thoughts')!
  await assert.rejects(
    file.execute('id', { thoughts: [1], path: 'A.md', text: 'One.' } as never),
    /No space/,
  )
  assert.deepEqual(work.open(), [1])
})

test('a long stream goes out in parts, with only what is still open', async () => {
  const long = Array.from({ length: 30 }, (_, i) => `thought ${i} ` + 'and on '.repeat(100)).join('\n')
  const { start } = fixture(long, { 'A.md': '' })
  const { work, brief, file } = start()
  assert.ok(brief.length < 20000)
  assert.ok(!brief.includes('thought 25'))
  assert.equal(work.done(), false)
  const last = Number([...brief.matchAll(/^\[(\d+)\] thought \d/gm)].at(-1)![1])
  const all = [...brief.matchAll(/\[(\d+)\] (?:thought \d|and on)/g)].length
  assert.ok(all > last)
  await file(`1-${all}`, 'A.md', Array.from({ length: 30 }, (_, i) => i).join(' '))
  assert.ok(work.done())
  assert.equal(work.open()[0], all + 1)
  assert.match(JSON.stringify(work.input()), new RegExp(`\\[${all + 1}\\] `))
  assert.doesNotMatch(JSON.stringify(work.input()), /\[1\] thought/)
})

test('the map starts with notes that share rare words with the stream', () => {
  const note = (path: string, text: string): [string, Note] => [path, { path, text, cursor: 0 }]
  const notes = new Map([
    note('Garden.md', '# Garden\n\nTomatoes need the sun and water.'),
    note('Algebra.md', '# Algebra\n\n## Rings\n\nThe ideal and the quotient.'),
    ...Array.from({ length: 40 }, (_, i) =>
      note(`Day ${i}.md`, `# Day ${i}\n\nThe day and the weather.`),
    ),
  ])
  const { text, shown } = mapNotes(notes, 'the tomatoes and an ideal day')
  assert.deepEqual(shown, ['Garden.md', 'Algebra.md'])
  assert.match(text, /- Day 3\.md: Day 3/)
  // A large notebook does not fit, and says so.
  const many = new Map(
    Array.from({ length: 3000 }, (_, i) => note(`Folder/Note number ${i}.md`, '# A\n## B')),
  )
  const large = mapNotes(many, 'nothing').text
  assert.ok(large.length < 10000)
  assert.match(large, /There are \d+ more notes/)
})

test('a sort stays out of the conversation, which only hears where thoughts went', () => {
  const message = { role: 'user' as const, content: 'Sort', timestamp: 0 }
  const { active } = history([
    { kind: 'message', message: { ...message, content: 'Hi' } },
    { kind: 'message', message, aside: true },
    { kind: 'summary', count: 5, text: 'x', aside: true },
    { kind: 'sorted', run: 'sort', paths: ['A.md'], archive },
  ])
  assert.equal(active.length, 2)
  assert.match(
    JSON.stringify(active[1]),
    /sorted into \[\\"A\.md\\"\].*Stream of thought\/2026-12-24\.md/,
  )
})

test('people hear where their thoughts are', () => {
  const none = { paths: [], open: 0 }
  const text = (outcome: object) => sortedText({ ...none, ...outcome }).text
  assert.equal(text({ paths: ['A/One.md'] }), 'Sorted into One.')
  assert.equal(text({ paths: ['One.md', 'Two.md', 'Three.md'] }), 'Sorted into One, Two and Three.')
  assert.equal(
    text({ paths: ['1.md', '2.md', '3.md', '4.md'], open: 2 }),
    'Sorted into 1, 2 and 2 more notes. 2 thoughts are still in the stream.',
  )
  assert.equal(
    text({ stopped: true, open: 3 }),
    'The agent stopped. Your thoughts are still in the stream.',
  )
  assert.equal(
    text({ open: 1 }),
    'The agent did not sort anything. Your thoughts are still in the stream.',
  )
  assert.equal(
    text({ paths: ['A.md'], missing: ['- ugh, long day.'] }),
    'Sorted into A. Only in the archive: “ugh, long day”.',
  )
  assert.equal(archivePath(new Date(2026, 0, 2)), 'Stream of thought/2026-01-02.md')
})

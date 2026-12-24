import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plain, history, latestEditorContext } from '../src/agent/context.ts'
import { commentHere, locate, tally } from '../src/agent/comments.ts'
import { askedCheck, checkPrompt, feedback, proof } from '../src/agent/checks.ts'
import { undoRun, type Entry, type Notebook, type Remark } from '../src/agent/notebook.ts'
import { passageAt } from '../src/agent/proof.ts'
import { notebookTools } from '../src/agent/tools.ts'
import type { EditorSnapshot } from '../src/core/editorContext.ts'
import { commentAt, place, type Comment } from '../src/notebook/comments.ts'
import type { Note } from '../src/notebook/notebook.ts'

const note = String.raw`# Series

Some words about $a_n$.

## Convergence

> [!theorem] Ratio test \label{thm:ratio}
> If $\limsup |a_{n+1}/a_n| < 1$, then $\sum a_n$ converges.

> [!lemma]
> Every convergent sequence is bounded.

A remark in between.

> [!proof]
> Choose $N$ with $|a_n - a| < 1$ for $n \ge N$.
> Then $|a_n| \le 1 + |a|$ for all $n$.

> [!proof] of Theorem \ref{thm:ratio}
> Compare with
> $$
> \sum r^n.
> $$

## Notes

Plain text with "quotes".
`
function fixture(text = note) {
  const notes = new Map<string, Note>([['A.md', { path: 'A.md', text, cursor: 0 }]])
  const log: Entry[] = []
  let list: Comment[] = []
  const book: Notebook = {
    notes,
    async commit(entry, ...changes) {
      log.push(...[entry].flat())
      for (const change of changes) notes.set(change.path, change)
    },
    comments: {
      of: () => list.filter(({ dismissed }) => !dismissed),
      dismissed: () => list.filter(({ dismissed }) => dismissed),
      at: (_path, offset) => commentAt(list, offset),
      async change(remark) {
        log.push(remark)
        drop(remark.comment.id)
        if (!remark.gone) list.push(remark.comment)
      },
    },
  }
  const call = async (name: string, args: object, run = 'run') => {
    const tool = notebookTools(book, run, async () => true).find((tool) => tool.name === name)!
    const ready = tool.prepareArguments ? tool.prepareArguments(args) : args
    const [result] = (await tool.execute('id', ready as never)).content
    return result.type === 'text' ? result.text : ''
  }
  function drop(...ids: string[]) {
    list = list.filter(({ id }) => !ids.includes(id))
  }
  const dismiss = (which: string) => {
    list = list.map((comment) => (comment.id === which ? { ...comment, dismissed: 1 } : comment))
  }
  /** What `/undo` does. */
  function undo() {
    const { text } = notes.get('A.md')!
    list = list.map((comment) => place(comment, text))
    const find = (id: string) => {
      const comment = list.find((comment) => comment.id === id)
      return comment && { path: 'A.md', comment }
    }
    const { entry, changes, remove, restore } = undoRun(log, notes, { find, nameOf: (path) => path })
    log.push(entry)
    for (const change of changes) notes.set(change.path, change)
    drop(...remove, ...restore.map(({ comment }) => comment.id))
    list.push(...restore.map(({ comment }) => comment))
    return entry
  }
  return { notes, log, book, call, drop, dismiss, undo, comments: () => list }
}

test('a comment lands on the quoted passage and leaves the note alone', async () => {
  const { call, comments, notes, log } = fixture()
  const text = 'Only for $n \\ge N$.'
  const args = { path: './A.md', quote: 'for all $n$', kind: 'problem', text }
  assert.match(await call('comment', args), /^Commented on line 17 of A\.md\. The id is [\da-f]{8}\.$/)
  assert.equal(await call('comment', args), 'This comment is already there.')
  const [comment] = comments()
  assert.equal(note.slice(comment.from).startsWith('for all $n$'), true)
  assert.deepEqual([comment.kind, comment.text, comment.replacement], ['problem', text, undefined])
  assert.equal(notes.get('A.md')!.text, note)
  assert.equal(log.length, 1)
})

test('a quote is found despite other spaces, callout markers and quotation marks', () => {
  const found = (quote: string) => {
    const { from, to } = locate(note, quote)
    return note.slice(from, to)
  }
  assert.equal(found('for $n \\ge N$.\nThen $|a_n|'), 'for $n \\ge N$.\n> Then $|a_n|')
  assert.equal(found('Compare  with $$ \\sum'), 'Compare with\n> $$\n> \\sum')
  assert.equal(found('> Compare  with\n> $$'), '> Compare with\n> $$')
  assert.equal(found('with “quotes”'), 'with "quotes"')
  assert.throws(() => found('for every $n$'), /does not have this quote/)
  assert.throws(() => found('[!proof]'), /2 times\. Keep the quote and add before/)
  assert.throws(() => found('>\n>'), /does not have this quote/)
  assert.throws(() => locate('a '.repeat(50), 'a'), /50 times\./)
})

test('the arguments of smaller models make sense, too', async () => {
  const { call, comments } = fixture()
  await call('comment', {
    note: 'A.md',
    passage: 'Every convergent',
    kind: 'Logical gap',
    comment: 'Why?',
    replacement: null,
  })
  await call('comment', { path: 'A.md', quote: 'is bounded', text: 'Say by what.', replacement: '' })
  await call('comment', {
    path: 'A.md',
    quote: 'in between',
    kind: 'unclear',
    text: 'Between what?',
    replacement: 'in between',
  })
  assert.deepEqual(
    comments().map(({ kind, replacement }) => [kind, replacement]),
    [
      ['problem', undefined],
      ['remark', undefined],
      ['question', undefined],
    ],
  )
})

test('a suggested text stays in its callout and has to work', async () => {
  const { call, comments } = fixture()
  const suggest = (quote: string, replacement: string, text = 'Better.') =>
    call('comment', { path: 'A.md', quote, kind: 'suggestion', text, replacement })
  await suggest('Compare with', 'Compare it with\n\nthis:')
  assert.equal(comments()[0].replacement, 'Compare it with\n> \n> this:')
  await suggest('A remark', 'A remark\nor two')
  assert.equal(comments()[1].replacement, 'A remark\nor two')
  // The quote has other spaces than the note, and the markers of the callout.
  await suggest('> Choose  $N$', '> Take $N$')
  const { from, passage, replacement } = comments()[2]
  assert.deepEqual(
    [note.slice(from - 1, from), passage, replacement],
    ['\n', '> Choose $N$', '> Take $N$'],
  )
  await assert.rejects(suggest('$|a_n - a| < 1$', '$\\frac{1$'), /Nothing was saved.*not render/s)
  await assert.rejects(suggest('Choose', 'Take', 'As $\\nope$'), /This formula does not render/)
  await assert.rejects(suggest('Every', 'Every convergent sequence'), /already says/)
  assert.equal(comments().length, 3)
})

test('comments have limits that say what to do instead', async () => {
  const { book, comments } = fixture(Array.from({ length: 40 }, (_, i) => `word${i}.`).join('\n'))
  const [tool] = notebookTools(book, 'run', async () => true).filter(({ name }) => name === 'comment')
  const add = (quote: string, text: string) =>
    tool.execute('id', { path: 'A.md', quote, kind: 'question', text } as never)
  await assert.rejects(add('word1.', 'x'.repeat(1501)), /Keep the text below 1500/)
  await assert.rejects(add('word1.'.repeat(200), 'Why?'), /Keep the quote below 1000/)
  await assert.rejects(add(' ', 'Why?'), /Quote the passage/)
  await assert.rejects(add('word1.', ' '), /no text/)
  for (let i = 0; i < 30; i++) await add(`word${i}.`, 'Why?')
  await assert.rejects(add('word30.', 'Why?'), /30 comments, which is enough/)
  assert.equal(comments().length, 30)
})

test('nobody gets the tool while the site does not show comments', () => {
  const { book } = fixture()
  const names = () =>
    notebookTools(book, 'run', async () => true)
      .map(({ name }) => name)
      .filter((name) => name.includes('comment'))
  assert.deepEqual(names(), ['comment', 'revise_comment', 'remove_comment'])
  delete book.comments
  assert.deepEqual(names(), [])
})

test('undo takes back the comments of a run together with its edits', async () => {
  const { call, comments, notes, log, drop, undo } = fixture()
  const why = { path: 'A.md', kind: 'question', text: 'Why?' }
  await call('edit', { path: 'A.md', edits: [{ oldText: 'Some', newText: 'A few' }] }, 'first')
  await call('comment', { ...why, quote: 'Every convergent' }, 'first')
  await call('comment', { ...why, quote: 'for all $n$' }, 'second')
  await call('comment', { ...why, quote: 'Choose' }, 'second')
  await call('comment', { ...why, quote: 'Compare' }, 'third')
  // The person has dismissed the only comment of the last run.
  drop(comments()[3].id)
  // That says so and leaves the run before alone until someone asks again.
  assert.deepEqual(undo(), { kind: 'undo', run: 'third', paths: [], more: true })
  assert.equal(comments().length, 3)
  assert.deepEqual(undo(), { kind: 'undo', run: 'second', paths: [], comments: 2 })
  assert.equal(comments().length, 1)
  assert.deepEqual(undo(), { kind: 'undo', run: 'first', paths: ['A.md'], comments: 1 })
  assert.equal(notes.get('A.md')!.text, note)
  assert.throws(undo, /No agent edits to undo/)
  assert.deepEqual(history(log).active.map(plain), [
    '[Editor event] User removed comments that you left: 2.',
    '[Editor event] User undid agent changes to ["A.md"]. Read before editing. User removed comments that you left: 1.',
  ])
})

test('undo also takes back comments whose passage is gone', async () => {
  const { call, comments, notes, undo } = fixture()
  const typo = { path: 'A.md', quote: 'Some words', kind: 'suggestion', text: 'Say which.' }
  await call('comment', typo, 'first')
  const [{ id }] = comments()
  await call('revise_comment', { path: 'A.md', id, text: 'Say which ones.' }, 'second')
  await call('comment', { ...typo, quote: 'Choose', replacement: 'Pick' }, 'second')
  const edits = [
    { oldText: 'Some words', newText: 'Two sentences' },
    { oldText: 'Choose', newText: 'Pick' },
  ]
  await call('edit', { path: 'A.md', edits }, 'second')
  // Nobody has seen the one that the edit has settled, so it does not count.
  assert.deepEqual(undo(), { kind: 'undo', run: 'second', paths: ['A.md'], restored: 1 })
  assert.equal(notes.get('A.md')!.text, note)
  assert.deepEqual(
    comments().map(({ text }) => text),
    ['Say which.'],
  )
  // Someone who rewrites the passage gets the comment back with an undo, unless its run is undone.
  notes.set('A.md', { ...notes.get('A.md')!, text: note.replace('Some words', 'Nothing') })
  assert.deepEqual(undo(), { kind: 'undo', run: 'first', paths: [] })
  assert.equal(comments().length, 0)
})

test('during a check, the notes cannot change', async () => {
  const { book, call, notes } = fixture()
  book.checking = true
  await assert.rejects(
    call('edit', { path: 'A.md', edits: [{ oldText: 'Some', newText: '' }] }),
    /check/,
  )
  await assert.rejects(call('write', { path: 'B.md', content: 'New' }), /check/)
  assert.equal(notes.size, 1)
  await call('comment', { path: 'A.md', quote: 'Some', kind: 'question', text: 'Which?' })
})

test('a check is about the selection, the proof or the section at the cursor', () => {
  const at = (words: string, selected = '') => {
    const from = note.indexOf(words)
    const range = selected ? { from, to: from + selected.length } : undefined
    const { what, statement, ...passage } = passageAt(note, from, range)
    const first = (range?: { from: number; to: number }) =>
      range && note.slice(range.from, range.to).split('\n')[0]
    return [what, first(passage), first(statement)]
  }
  const ratio = '> [!theorem] Ratio test \\label{thm:ratio}'
  const second = '> [!proof] of Theorem \\ref{thm:ratio}'
  // The nearest statement above, unless the proof names another one.
  assert.deepEqual(at('Choose'), ['proof', '> [!proof]', '> [!lemma]'])
  assert.deepEqual(at('Compare'), ['proof', second, ratio])
  // From a statement, its proof.
  assert.deepEqual(at('Every'), ['proof', '> [!proof]', '> [!lemma]'])
  assert.deepEqual(at('Ratio'), ['proof', second, ratio])
  assert.deepEqual(at('Compare', 'Compare with'), ['selection', 'Compare with', ratio])
  assert.deepEqual(at('Every', 'Every convergent'), ['selection', 'Every convergent', '> [!lemma]'])
  const [from, to] = [note.indexOf('> [!lemma]'), note.indexOf('A remark')]
  assert.equal(passageAt(note, from, { from, to }).statement, undefined, 'it is selected as well')
  assert.equal(passageAt(note, from, { from: from - 2, to: from }).what, 'proof', 'only blank lines')
  assert.deepEqual(at('A remark'), ['section', '## Convergence', undefined])
  assert.deepEqual(at('Plain'), ['section', '## Notes', undefined])
  assert.deepEqual(at('Some words'), ['note', '# Series', undefined])
  const intro = 'One line about $x$.\n\n# Empty\n# Full\nText.'
  const part = (offset: number) => {
    const { what, from, to } = passageAt(intro, offset)
    return [what, intro.slice(from, to).trim()]
  }
  assert.deepEqual(part(3), ['section', 'One line about $x$.'])
  assert.deepEqual(part(intro.length), ['section', '# Full\nText.'])
  assert.deepEqual(part(intro.indexOf('Empty')), ['note', intro])

  const nested = '> [!theorem]\n> $1 < 2$\n>\n> > [!proof]\n> > Clear.\n\nMore'
  assert.deepEqual(passageAt(nested, 5), { what: 'proof', from: 0, to: nested.indexOf('\n\nMore') })
  const elsewhere = '> [!lemma]\n> A\n\n> [!proof] of \\ref{thm:far}\n> B'
  assert.equal(passageAt(elsewhere, elsewhere.length).statement, undefined)
})

test('an example in code is neither a proof nor a statement', () => {
  const fence = '```markdown\n> [!proof]\n> An example.\n```'
  const text = `Intro\n\n# How to\n\n> [!lemma]\n> Real.\n\n${fence}\n\n> [!proof]\n> Also real.`
  assert.equal(passageAt(text, text.indexOf('An example')).what, 'section')
  const { what, from, statement } = passageAt(text, text.indexOf('Also'))
  assert.deepEqual([what, from], ['proof', text.lastIndexOf('> [!proof]')])
  assert.ok(text.slice(statement!.from, statement!.to).endsWith('Real.'))
  // From the lemma, the way leads past the example to its proof.
  assert.equal(passageAt(text, text.indexOf('Real')).from, from)
})

test('a check sends the proof with its statement, and shows only what it is about', async () => {
  const { book, call } = fixture()
  await call('comment', { path: 'A.md', quote: 'Choose', kind: 'question', text: 'Why?' })
  await call('comment', { path: 'A.md', quote: 'Compare', kind: 'question', text: 'With what?' })
  const context = { path: 'A.md', offset: note.indexOf('Choose') } as EditorSnapshot
  const message = checkPrompt(book, context, proof, ' Is it sharp?')!
  const [, brief, shown] = (message.input.content as { text: string }[]).map(({ text }) => text)
  assert.equal(shown, 'Check this proof · A.md, lines 15–17\nIs it sharp?')
  assert.match(brief, /^Check this proof like a careful referee/)
  assert.doesNotMatch(brief, /\{\{/)
  assert.ok(brief.includes('<statement note="A.md" lines="10–11">\n> [!lemma]\n> Every'))
  assert.ok(brief.includes('<proof note="A.md" lines="15–17">\n> [!proof]\n> Choose'))
  assert.match(brief, /with their ids:\n- \[[\da-f]{8}\] line 16, question, on “Choose”: Why\?/)
  assert.ok(!brief.includes('With what?'))

  // A note replaces the text, and needs no slot for the proof.
  const path = 'Prompts/Check Proof.md'
  book.notes.set(path, { path, text: 'Prüfe das.', cursor: 0 })
  const own = checkPrompt(book, context, proof)!
  assert.match((own.input.content as { text: string }[])[1].text, /^Prüfe das\.\n\n<statement/)
  assert.equal(checkPrompt(book, { ...context, path: 'Gone.md' }, proof), undefined)

  assert.deepEqual(askedCheck('/check-proof'), { check: proof, remark: '' })
  assert.equal(askedCheck('/check-proof of the\nlemma')!.remark, ' of the\nlemma')
  assert.equal(askedCheck('/Feedback please')!.check, feedback)
  for (const other of ['/check-proofs', '/feedbacks', 'feedback', '/undo'])
    assert.equal(askedCheck(other), undefined, other)
})

test('feedback is about the whole note or the selection, whatever is at the cursor', () => {
  const { book } = fixture()
  const context = { path: 'A.md', offset: note.indexOf('Choose') } as EditorSnapshot
  const texts = (context: EditorSnapshot, remark?: string) =>
    (checkPrompt(book, context, feedback, remark)!.input.content as { text: string }[]).map(
      (c) => c.text,
    )
  const [, brief, shown] = texts(context, 'Too long?')
  assert.equal(shown, 'Feedback on this note · A.md\nToo long?')
  assert.match(brief, /<note note="A\.md" lines="1–\d\d">\n# Series/)
  assert.ok(!brief.includes('<statement'))
  assert.doesNotMatch(brief, /with their ids/)

  const from = note.indexOf('Every')
  const ranges = [{ anchor: from + 16, head: from }]
  const [, part, title] = texts({ ...context, ranges } as EditorSnapshot)
  assert.equal(title, 'Feedback on this selection · A.md, line 11')
  assert.ok(part.includes('<selection note="A.md" lines="11">\nEvery convergent\n</selection>'))
})

test('the agent sees its comments and can change or remove them', async () => {
  const { book, call, comments, log, undo, notes } = fixture()
  const first = await call('comment', {
    path: 'A.md',
    quote: 'Every convergent sequence',
    kind: 'suggestion',
    text: 'Shorter.',
    replacement: 'Convergent sequences',
  })
  await call('comment', { path: 'A.md', quote: 'A remark', kind: 'remark', text: 'On what?' })
  const id = first.match(/id is (\w+)/)![1]
  // Reading a note shows what stands next to these lines.
  const read = await call('read', { path: 'A.md', offset: 9, limit: 4 })
  assert.ok(
    read.endsWith(
      `[Comments next to these lines. They are not part of the note.]\nYour comments, with their ids:\n- [${id}] line 11, suggestion, on “Every convergent sequence”: Shorter. | Suggested instead: “Convergent sequences”`,
    ),
    read,
  )
  assert.doesNotMatch(await call('read', { path: 'A.md', limit: 3 }), /Comments/)

  const old = comments()[0]
  const revise = (args: object) => call('revise_comment', { path: 'A.md', id, ...args }, 'second')
  assert.equal(await revise({}), 'This comment says that already.')
  assert.equal(await revise({ text: 'Say it shorter.' }), 'Changed the comment on line 11 of A.md.')
  const [, now] = comments()
  assert.deepEqual([now.id, now.text], [old.id, 'Say it shorter.'])
  assert.deepEqual([now.kind, now.replacement], [old.kind, old.replacement])
  // Another passage needs another suggestion.
  await call('revise_comment', { path: 'A.md', comment_id: `[${id}]`, quote: 'is bounded' }, 'second')
  assert.deepEqual([comments()[1].passage, comments()[1].replacement], ['is bounded', undefined])
  await assert.rejects(revise({ text: 'As $\\nope$' }), /Nothing was saved/)

  const other = comments()[0].id
  await call('remove_comment', { path: 'A.md', id: other.slice(0, 8) }, 'second')
  assert.equal(comments().length, 1)
  for (const id of [other, ''])
    assert.match(await call('remove_comment', { path: 'A.md', id }), /no longer there/)
  await assert.rejects(call('revise_comment', { path: 'A.md', id: other }), /There is no comment/)
  assert.equal(tally(log, 'run'), '2 new comments')
  assert.equal(tally(log, 'second'), 'No new comments, 1 changed, 1 removed')

  // One undo takes all of it back, and the next one the comments themselves.
  assert.deepEqual(undo(), { kind: 'undo', run: 'second', paths: [], restored: 2 })
  assert.deepEqual(new Set(comments().map(({ text }) => text)), new Set(['Shorter.', 'On what?']))
  assert.equal(comments().find((comment) => comment.id === old.id)!.passage, old.passage)
  assert.deepEqual(undo(), { kind: 'undo', run: 'run', paths: [], comments: 2 })
  assert.equal(comments().length, 0)
  assert.match(plain(history(log).active[0]), /brought back comments that you changed or removed: 2/)
  assert.equal(notes.get('A.md')!.text, note)
  assert.equal(commentHere(book.comments!, { path: 'A.md', offset: 0 }), undefined)
})

test('the agent hears what someone dismissed and cannot say it again', async () => {
  const { book, call, comments, dismiss } = fixture()
  const args = { path: 'A.md', quote: 'Compare with', kind: 'question', text: 'With what?' }
  await call('comment', args)
  const offset = note.indexOf('Compare')
  assert.deepEqual(commentHere(book.comments!, { path: 'A.md', offset }), {
    id: comments()[0].id.slice(0, 8),
    passage: 'Compare with',
    text: 'With what?',
  })
  dismiss(comments()[0].id)
  await assert.rejects(call('comment', args), /dismissed your comment on these words: “With what\?”/)
  const brief = (
    checkPrompt(book, { path: 'A.md', offset: 0 } as EditorSnapshot, feedback)!.input.content as {
      text: string
    }[]
  )[1].text
  assert.match(brief, /dismissed these.*\n- on “Compare with”: With what\?/)
  assert.doesNotMatch(brief, /with their ids:/)
})

test('a round of feedback repeats neither old comments nor dismissed ones', async () => {
  const { book, call, comments, dismiss } = fixture()
  const say = (quote: string, text: string, run = 'second') =>
    call('comment', { path: 'A.md', quote, kind: 'problem', text }, run)
  await say('Every convergent sequence', 'Of what?', 'first')
  await say('is bounded', 'By what?', 'first')
  dismiss(comments()[1].id)
  book.checking = true
  await assert.rejects(say('Every convergent', 'Which ones?'), /Your comment \w{8} is on these words/)
  await assert.rejects(say('is bounded.', 'Bounded in which norm?'), /has dismissed your comment/)
  await say('convergent', 'Say where it converges.')
  assert.equal(comments().length, 3)
  // One that only showed where something is does not stand in the way.
  const show = { path: 'A.md', quote: 'Compare with', kind: 'remark', text: 'Here you do.' }
  await call('comment', show, 'third')
  await call('comment', { ...show, kind: 'question', text: 'With what?' }, 'fourth')
  await assert.rejects(call('comment', { ...show, text: 'Here.' }, 'fourth'), /on these words/)
  assert.equal(comments().length, 5)
  dismiss(comments()[3].id)
  // In a conversation, someone may ask for just that.
  book.checking = false
  await say('is bounded', 'In the norm of the space.')
  await call('comment', show)
  assert.equal(comments().length, 7)
})

test('a replacement stands for the quoted words only', async () => {
  const { call, comments } = fixture('This is why it is called entropy like in physics, clearly.\n')
  const args = { path: 'A.md', quote: 'clearly', kind: 'suggestion', text: 'Cut this word.' }
  const replacement = 'This is why it is called entropy, as in physics.'
  await assert.rejects(
    call('comment', { ...args, replacement }),
    /“This is why it” would stand there twice/,
  )
  await assert.rejects(
    call('comment', { ...args, replacement: 'as it is called entropy like in physics' }),
    /“entropy like in physics” would stand there twice/,
  )
  assert.equal(comments().length, 0)
  await call('comment', { ...args, quote: 'in physics, clearly', replacement: 'in physics' })
  const [{ id }] = comments()
  const change = { path: 'A.md', id, quote: 'physics, clearly' }
  assert.match(await call('revise_comment', change), /It no longer suggests a new text/)
  assert.equal(comments()[0].replacement, undefined)
})

test('words before a quote tell which one it is', () => {
  const text = 'It rained.\n\n# May\n> It “rained” a lot.\n> It rained.\n\n# June\nIt rained.'
  const where = (before?: string) => locate(text, 'It rained.', before).from
  assert.throws(() => where(), /has this quote 3 times. Keep the quote and add before/)
  assert.equal(where('# June'), text.lastIndexOf('It'))
  assert.equal(where('It "rained" a  lot.'), text.indexOf('It rained.\n\n# June'))
  assert.throws(() => where('July'), /never after these words/)
  assert.equal(locate(text, '# May', 'anything').from, text.indexOf('# May'))
  assert.throws(() => locate('a. b, a. b, a. b', 'b', 'a.'), /still has this 3 times/)
})

test('a note keeps its comments when someone renames it while the agent works', async () => {
  const { book, call, notes, log } = fixture()
  await call('comment', { path: 'A.md', quote: 'Some words', kind: 'remark', text: 'Which?' })
  book.nameOf = (path) => (path === 'A.md' && !notes.has(path) ? 'B.md' : path)
  notes.set('B.md', { ...notes.get('A.md')!, path: 'B.md' })
  notes.delete('A.md')
  const more = { path: './A.md', quote: 'Choose', kind: 'question', text: 'How?' }
  assert.match(await call('comment', more), /line 16 of B\.md/)
  // What someone writes under the old name later is another note.
  await call('write', { path: 'A.md', content: 'New' })
  assert.deepEqual([...notes.keys()], ['B.md', 'A.md'])

  const comment = { ...(log[0] as Remark).comment }
  const gone: Entry[] = [{ kind: 'comment', run: 'x', path: 'Old.md', comment, gone: true }]
  const places = { find: () => undefined, nameOf: (path: string) => path }
  const lost = { kind: 'undo', run: 'x', paths: [], kept: ['Old.md'] }
  assert.deepEqual(undoRun(gone, notes, places).entry, lost)
  const { restore } = undoRun(gone, notes, { ...places, nameOf: () => 'B.md' })
  assert.deepEqual(restore, [{ path: 'B.md', comment }])
})

test('only the last text that someone sent for a check goes along again', () => {
  const { book } = fixture()
  const context = { path: 'A.md', line: 1, offset: 0 } as EditorSnapshot
  const [first, second] = [1, 2].map(() => checkPrompt(book, context, feedback)!.input)
  const later = { ...first, content: first.content.slice(0, 1) } as typeof first
  const sent = latestEditorContext([first, second, later]).map((m) => JSON.stringify(m.content))
  assert.ok(!sent[0].includes('# Series') && sent[0].includes('left out here'))
  assert.ok(sent[0].includes('Feedback on this note'))
  assert.ok(sent[1].includes('# Series'))
})

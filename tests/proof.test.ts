import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plain, history } from '../src/agent/context.ts'
import { locate } from '../src/agent/comments.ts'
import { checkRemark, proofPrompt } from '../src/agent/checkProof.ts'
import { undoRun, type Entry, type Notebook } from '../src/agent/notebook.ts'
import { passageAt } from '../src/agent/proof.ts'
import { notebookTools } from '../src/agent/tools.ts'
import type { EditorSnapshot } from '../src/core/editorContext.ts'
import type { Comment } from '../src/notebook/comments.ts'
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
      log.push(entry)
      for (const change of changes) notes.set(change.path, change)
    },
    comments: {
      of: () => list,
      async add(remark) {
        log.push(remark)
        list.push(remark.comment)
      },
    },
  }
  const call = async (name: string, args: object, run = 'run') => {
    const tool = notebookTools(book, run, async () => true).find((tool) => tool.name === name)!
    const ready = tool.prepareArguments ? tool.prepareArguments(args) : args
    const [result] = (await tool.execute('id', ready as never)).content
    return result.type === 'text' ? result.text : ''
  }
  const drop = (...ids: string[]) => (list = list.filter(({ id }) => !ids.includes(id)))
  return { notes, log, book, call, drop, comments: () => list }
}

test('a comment lands on the quoted passage and leaves the note alone', async () => {
  const { call, comments, notes, log } = fixture()
  const text = 'Only for $n \\ge N$.'
  const args = { path: './A.md', quote: 'for all $n$', kind: 'problem', text }
  assert.equal(await call('comment', args), 'Commented on line 17 of A.md.')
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
  assert.throws(() => found('[!proof]'), /2 times, on lines 15, 19\. Quote more/)
  assert.throws(() => found('>\n>'), /does not have this quote/)
  assert.throws(() => locate('a '.repeat(50), 'a'), /50 times, on lines 1(, 1){9} and more/)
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
      ['suggestion', undefined],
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
  await assert.rejects(suggest('$|a_n - a| < 1$', '$\\frac{1$'), /Nothing was added.*not render/s)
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
  const names = () => notebookTools(book, 'run', async () => true).map(({ name }) => name)
  assert.ok(names().includes('comment'))
  delete book.comments
  assert.ok(!names().includes('comment'))
})

test('undo takes back the comments of a run together with its edits', async () => {
  const { call, comments, notes, log, drop } = fixture()
  const has = (id: string) => comments().some((comment) => comment.id === id)
  const undo = () => {
    const { entry, changes, comments } = undoRun(log, notes, has)
    log.push(entry)
    for (const change of changes) notes.set(change.path, change)
    drop(...comments)
    return entry
  }
  const why = { path: 'A.md', kind: 'question', text: 'Why?' }
  await call('edit', { path: 'A.md', edits: [{ oldText: 'Some', newText: 'A few' }] }, 'first')
  await call('comment', { ...why, quote: 'Every convergent' }, 'first')
  await call('comment', { ...why, quote: 'for all $n$' }, 'second')
  await call('comment', { ...why, quote: 'Choose' }, 'second')
  await call('comment', { ...why, quote: 'Compare' }, 'third')
  // The person has dismissed the only comment of the last run.
  drop(comments()[3].id)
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
  const message = proofPrompt(book, context, ' Is it sharp?')!
  const [, brief, shown] = (message.content as { text: string }[]).map(({ text }) => text)
  assert.equal(shown, 'Check this proof · A.md, lines 15–17\nIs it sharp?')
  assert.match(brief, /^Check this proof like a careful referee/)
  assert.doesNotMatch(brief, /\{\{/)
  assert.ok(brief.includes('<statement note="A.md" lines="10–11">\n> [!lemma]\n> Every'))
  assert.ok(brief.includes('<proof note="A.md" lines="15–17">\n> [!proof]\n> Choose'))
  assert.ok(brief.includes('Do not repeat them:\n- "Choose": Why?'))
  assert.ok(!brief.includes('With what?'))

  // A note replaces the text, and needs no slot for the proof.
  const path = 'Prompts/Check Proof.md'
  book.notes.set(path, { path, text: 'Prüfe das.', cursor: 0 })
  const own = proofPrompt(book, context)!
  assert.match((own.content as { text: string }[])[1].text, /^Prüfe das\.\n\n<statement/)
  assert.equal(proofPrompt(book, { ...context, path: 'Gone.md' }), undefined)

  assert.equal(checkRemark('/check-proof'), '')
  assert.equal(checkRemark('/check-proof of the\nlemma'), ' of the\nlemma')
  assert.equal(checkRemark('/check-proofs'), undefined)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ChangeSet, Text } from '@codemirror/state'
import { endOf, follow, isComment, newComment, place, type Comment } from '../src/notebook/comments.ts'
import { stack } from '../src/plugins/comments/stack.ts'

const text = [
  '# Limits',
  '',
  'Let $f$ be continuous on $[0, 1]$. Then $f$ is bounded, since every sequence converges.',
  '',
  'Let $g$ be continuous on $[0, 1]$. Then $g$ is bounded, by the same argument.',
  '',
].join('\n')

function on(
  quote: string,
  more: Partial<Pick<Comment, 'replacement'>> = {},
  from = text.indexOf(quote),
) {
  return newComment(text, { from, to: from + quote.length }, { kind: 'problem', text: 'Why?', ...more })
}

/** Follow edits as the editor does, each one an offset, a length and what to write there. */
function edit(comment: Comment, ...edits: [at: number, remove: number, insert: string][]) {
  let doc = Text.of(text.split('\n'))
  for (const [from, remove, insert] of edits) {
    const changes = ChangeSet.of({ from, to: from + remove, insert }, doc.length)
    doc = changes.apply(doc)
    comment = follow(comment, changes, doc)
    if (!comment.lost)
      assert.equal(doc.sliceString(comment.from, endOf(comment)), comment.passage, 'on its passage')
  }
  return comment
}
const quote = 'since every sequence converges'
const at = text.indexOf(quote)

test('a comment follows its passage through edits', () => {
  const comment = on(quote)
  assert.equal(comment.lost, false)
  assert.equal(edit(comment, [0, 0, 'New first line\n']).from, at + 15)
  assert.equal(edit(comment, [at, 0, 'maybe ']).passage, quote, 'text before it is not part of it')
  assert.equal(edit(comment, [at + quote.length, 0, ' slowly']).passage, quote, 'nor is text after it')
  const changed = edit(comment, [at + 6, 5, 'some'])
  assert.equal(changed.passage, 'since some sequence converges')
  assert.equal(changed.quote, quote, 'it still knows what it was about')
  // The first or last word, replaced key by key
  const first = edit(comment, [at, 5, ''], [at, 0, 'a'], [at + 1, 0, 's'])
  assert.equal(first.passage, 'as every sequence converges')
  const end = at + quote.length
  const last = edit(
    comment,
    [end - 9, 9, ''],
    [end - 9, 0, 'h'],
    [end - 8, 0, 'as'],
    [end - 6, 0, ' one'],
  )
  assert.equal(last.passage, 'since every sequence has')
})

test('a comment goes away with its passage and comes back with an undo', () => {
  const comment = on(quote)
  assert.ok(edit(comment, [at, quote.length, '']).lost)
  assert.ok(edit(comment, [at, quote.length, 'by compactness']).lost)
  assert.ok(edit(comment, [at + 1, quote.length - 1, 'o']).lost, 'little of it is left')
  assert.ok(edit(comment, [0, text.length, 'Something else']).lost)
  const back = edit(comment, [at, quote.length, ''], [0, 0, 'More\n'], [at + 5, 0, quote])
  assert.equal(back.lost, false)
  assert.equal(back.from, at + 5)
  // Backspace takes one character after the other. Undo brings all of them back.
  const backspace = [...quote].map((_, i): [number, number, string] => [
    at + quote.length - i - 1,
    1,
    '',
  ])
  assert.ok(edit(comment, ...backspace).lost)
  assert.equal(edit(comment, ...backspace, [at, 0, quote]).passage, quote)
  const end = quote.length - 10
  assert.equal(edit(comment, [at + end, 10, ''], [at + end, 0, quote.slice(end)]).passage, quote)
})

test('a comment moves along when its passage is cut and pasted, or dragged', () => {
  const comment = on(quote)
  const moved = edit(comment, [at, quote.length, ''], [0, 0, quote + '\n\n'])
  assert.deepEqual([moved.lost, moved.from], [false, 0])
  // Dragging does both in one edit.
  const doc = Text.of(text.split('\n'))
  const drag = ChangeSet.of(
    [
      { from: 0, insert: quote + '\n\n' },
      { from: at, to: at + quote.length },
    ],
    doc.length,
  )
  const dragged = follow(comment, drag, drag.apply(doc))
  assert.deepEqual([dragged.lost, dragged.from], [false, 0])
})

test('a comment that lost its passage stays inside of a note that gets shorter', () => {
  const comment = on('by the same argument')
  // Most of the passage goes, together with most of the note before it.
  const cut: [number, number, string] = [2, comment.from + 12, '']
  const gone = edit(comment, cut)
  assert.ok(gone.lost)
  assert.ok(gone.from <= text.length - cut[1])
  assert.ok(edit(comment, cut, [0, 0, 'More']).lost)
  const back = edit(comment, cut, [2, 0, text.slice(2, 2 + cut[1])])
  assert.deepEqual([back.lost, back.from], [false, comment.from])
  // The same after a change from elsewhere.
  const other = place(comment, 'Short')
  assert.ok(other.lost && other.from <= 5)
})

test('a comment comes back when an undo only removes something', () => {
  const comment = on('converges')
  const typo: [number, number, string] = [comment.from + 3, 0, ' ']
  assert.ok(edit(comment, typo).lost)
  assert.equal(edit(comment, typo, [comment.from + 3, 1, '']).lost, false)
})

test('a comment is done once the note says what it suggests', () => {
  const replacement = 'since $[0, 1]$ is compact'
  assert.ok(edit(on(quote, { replacement }), [at, quote.length, replacement]).lost)
  const longer = quote + ' to a limit in it'
  assert.ok(edit(on(quote, { replacement: longer }), [at + quote.length, 0, ' to a limit in it']).lost)
  assert.ok(!edit(on(quote, { replacement: longer }), [0, 0, 'New\n']).lost)
})

test('a passage is found again after the note changed elsewhere', () => {
  const comment = on(quote)
  assert.deepEqual(place(comment, text), comment)
  assert.equal(place(comment, 'Intro\n\n' + text).from, at + 7)
  assert.ok(place(comment, text.replace(quote, 'by compactness')).lost)
  // Of two passages that read the same, the one between the same words counts.
  const second = on('$g$ is bounded')
  const f = on('$[0, 1]$', {}, text.lastIndexOf('$[0, 1]$'))
  const edited = 'Let $h$ be continuous on $[0, 1]$.\n' + text
  assert.equal(place(second, edited).from, edited.indexOf('$g$ is bounded'))
  assert.equal(place(f, edited).from, edited.lastIndexOf('$[0, 1]$'))
})

test('a comment never points at something else', () => {
  const twice = 'We have $x > 0$.\n\nWe have $x > 0$.\n'
  const span = { from: twice.lastIndexOf('$x > 0$'), to: twice.lastIndexOf('$x > 0$') + 7 }
  const comment = newComment(twice, span, { kind: 'question', text: 'Why?' })
  assert.equal(place(comment, twice).from, span.from)
  const more = 'We have $x > 0$.\n\nWe have $x > 0$.\n\nWe have $x > 0$.\n'
  assert.ok(place(comment, 'x '.repeat(30) + more + 'y '.repeat(30)).lost, 'it could be any of them')
  const short = newComment('Let $x$ be real.', { from: 4, to: 7 }, { kind: 'question', text: 'Why?' })
  assert.ok(place(short, 'A different text about $x$ and more.').lost)
})

test('a comment without its passage does not go to similar words elsewhere', () => {
  // The same words stand in both paragraphs, and the ones around them are similar.
  const interval = '$[0, 1]$. Then'
  const [first, second] = [text.indexOf(interval), text.lastIndexOf(interval)]
  const comment = on(interval, {}, second)
  const sentence = text.indexOf('Let $g$')
  const cut: [number, number, string] = [sentence, text.length - sentence - 1, '']
  assert.ok(edit(comment, cut).lost)
  assert.ok(edit(comment, cut, [first - 3, 0, 'all of ']).lost, 'after an edit near the others')
  assert.ok(place(comment, text.slice(0, sentence)).lost, 'nor after a change from elsewhere')
  const undone = edit(
    comment,
    cut,
    [first - 3, 0, 'x'],
    [first - 3, 1, ''],
    [sentence, 0, text.slice(sentence, -1)],
  )
  assert.deepEqual([undone.lost, undone.from], [false, second])
})

test('only comments are read from storage', () => {
  assert.ok(isComment(structuredClone(on(quote))))
  for (const value of [
    undefined,
    null,
    'text',
    {},
    { ...on(quote), kind: 'joke' },
    { ...on(quote), from: '1' },
  ])
    assert.ok(!isComment(value))
})

test('cards make room for each other and for the one that is open', () => {
  const rows = [10, 12, 14, 400].map((top) => ({ top, height: 50 }))
  assert.deepEqual(stack(rows, -1, 10), [10, 70, 130, 400])
  const low = rows.map((row) => ({ ...row, top: row.top + 200 }))
  assert.deepEqual(stack(low, 2, 10), [94, 154, 214, 600], 'the open one is where it belongs')
  assert.deepEqual(stack(rows, 2, 10), [0, 60, 120, 400], 'as far as there is room above it')
  assert.deepEqual(stack([], -1), [])
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { activity, cursorContext } from '../src/editor/activity.ts'
import { latestEditorContext } from '../src/agent/context.ts'
import type { UserMessage } from '@earendil-works/pi-ai'

function notebook(text: string) {
  const log = activity()
  let state = EditorState.create({ doc: text })
  function change(from: number, to: number, insert: string, userEvent = 'input.type') {
    const tr = state.update({ changes: { from, to, insert }, userEvent })
    log.record('Draft.md', tr)
    state = tr.state
  }
  return { change, log, summary: (path = 'Draft.md') => log.summary(path, state.doc) }
}

test('cursor context splits at the caret and caps both lines and characters', () => {
  const doc = EditorState.create({ doc: 'far above\n1\n2\n3\nabcde\n4\n5\n6\nfar below' }).doc
  assert.deepEqual(cursorContext(doc, doc.line(5).from + 3), {
    before: '1\n2\n3\nabc',
    after: 'de\n4\n5\n6',
  })
  const long = EditorState.create({ doc: 'test '.repeat(1000) }).doc
  assert.equal(cursorContext(long, 2000).before.length, 480)
  assert.equal(cursorContext(long, 2000).after.length, 480)
  assert.deepEqual(cursorContext(EditorState.create().doc, 0), { before: '', after: '' })
})

test('neighboring edits collapse to a net replacement, with earlier edits newest first', () => {
  const { change, summary } = notebook('Header\nHello old World')
  change(13, 16, '', 'delete.backward')
  change(13, 13, 'n')
  change(14, 14, 'o')
  change(14, 15, '', 'delete.backward')
  change(14, 14, 'ew')
  const [diff] = summary().recentActions!
  assert.deepEqual(
    { ...diff, secondsAgo: 0 },
    { line: 2, column: 7, before: 'old', after: 'new', inserted: 3, removed: 3, secondsAgo: 0 },
  )
  change(0, 0, '# ')
  assert.deepEqual(
    summary().recentActions?.map((d) => d.after),
    ['# ', 'new'],
  )
  change(0, 2, '', 'undo')
  assert.deepEqual(
    summary().recentActions?.map((d) => d.after),
    ['new'],
  )
  assert.equal(summary('Unrelated.md').recentActions, undefined)
  change(0, 0, 'Replacement', 'external')
  assert.equal(summary().recentActions, undefined)
})

test('recent changes are short, exclude likely credentials, and expire', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 })
  const { change, summary } = notebook('a b c d e')
  change(8, 9, 'f')
  change(6, 7, 'g')
  change(4, 5, 'secret=private-value')
  change(0, 1, 'first '.repeat(500) + 'last')
  const changes = summary().recentActions!
  assert.equal(changes.length, 3)
  assert.ok(changes[0].after.length <= 181)
  assert.ok(changes[0].after.endsWith('last'))
  assert.doesNotMatch(JSON.stringify(changes), /private-value/)
  const doc = EditorState.create({ doc: 'value sk-or-v1-fake-test-password 123' }).doc
  assert.doesNotMatch(JSON.stringify(cursorContext(doc, 16)), /sk-or|fake-test|password/)
  t.mock.timers.tick(601000)
  assert.equal(summary().recentActions, undefined)
})

test('only the latest snapshot replays automatic excerpts, leaving the trace and selections intact', () => {
  const input = (text: string): UserMessage => ({
    role: 'user',
    timestamp: 0,
    content: [
      {
        type: 'text',
        text:
          'Editor context: ' +
          JSON.stringify({
            path: 'A.md',
            line: 2,
            selection: 'keep this',
            cursorContext: { before: text },
            recentActions: [text],
          }),
      },
      { type: 'text', text: 'Question' },
    ],
  })
  const messages = [input('stale'), input('fresh')]
  const result = latestEditorContext(messages)
  assert.doesNotMatch(JSON.stringify(result[0]), /stale|recentActions|cursorContext/)
  assert.match(JSON.stringify(result[0]), /keep this/)
  assert.match(JSON.stringify(messages[0]), /stale/)
  assert.equal(result[1], messages[1])
})

test('automatic context omits quoted credentials even when the cursor splits the value', () => {
  const doc = EditorState.create({ doc: 'before password="private two words" after' }).doc
  const { before, after } = cursorContext(doc, 27)
  assert.equal(before, 'before [omitted]')
  assert.equal(after, '[omitted] after')
})

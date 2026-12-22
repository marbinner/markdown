import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EditorState } from '@codemirror/state'
import { documentChange } from '../src/core/changes.ts'
import { commandSearch, bindings, exNames, normalKeys } from '../src/core/commands.ts'
import { editorPosition } from '../src/core/editorContext.ts'
import { createEventStream } from '../src/core/events.ts'
import { wordCount } from '../src/plugins/word-count/index.ts'

test('feature commands keep their palette hints, Vim names and normal-mode keys together', () => {
  const search = commandSearch(bindings)
  for (const [term, command] of [
    ['insert boilerplate', 'template'],
    ['who links here', 'backlinks'],
    ['gf', 'follow'],
  ]) {
    assert.equal(search(term)[0].action.execute, command)
    assert.ok(exNames.has(command))
  }
  assert.equal(normalKeys.get('gf'), 'follow')
})

test('word count reads on demand, coalesces edits and stops cleanly', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const events = createEventStream()
  const item = { textContent: '', remove: t.mock.fn() }
  const state = EditorState.create({ doc: 'Éléphant' })
  const position = editorPosition(state, 'A.md', 'normal')
  const change = documentChange('A.md', state.update({ changes: { from: 0, insert: 'α ' } }))
  let current = state.doc.toString()
  const text = t.mock.fn(() => current)
  const stop = wordCount({ on: events.on, text, status: () => item })
  t.mock.timers.tick(180)
  assert.equal(item.textContent, '1 word')
  events.publish({ type: 'selection.changed', ...position })
  t.mock.timers.tick(180)
  assert.equal(text.mock.calls.length, 1)
  events.publish(change)
  t.mock.timers.tick(100)
  current = 'α Éléphant ![ignored image](image.png) 42'
  events.publish(change)
  t.mock.timers.tick(180)
  assert.equal(item.textContent, '3 words')
  assert.equal(text.mock.calls.length, 2)
  current = ''
  events.publish({ type: 'note.opened', ...position, path: 'B.md' })
  t.mock.timers.tick(180)
  assert.equal(item.textContent, '0 words')
  events.publish(change)
  stop()
  t.mock.timers.tick(180)
  events.publish({ type: 'note.opened', ...position })
  events.publish(change)
  t.mock.timers.tick(180)
  assert.equal(text.mock.calls.length, 3)
  assert.equal(item.remove.mock.calls.length, 1)
})

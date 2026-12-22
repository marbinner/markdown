import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EditorSelection, EditorState } from '@codemirror/state'
import { editorPosition, editorSnapshot } from '../src/core/editorContext.ts'
import { documentChange, touches } from '../src/core/changes.ts'
import { createEventStream, type EditorEvent } from '../src/core/events.ts'
import { editorPrompt, readEditorContext } from '../src/agent/context.ts'

test('events are immutable JSON metadata, isolate listener errors and unsubscribe', (t) => {
  const errors = t.mock.method(console, 'error', () => {})
  const stream = createEventStream()
  const seen: EditorEvent[] = []
  const stop = stream.subscribe(() => {
    throw new Error('broken observer')
  })
  const unsubscribe = stream.subscribe((e) => seen.push(e))
  const payload = { type: 'settings.changed', fields: ['agent'], origin: 'agent', saved: true } as const
  stream.publish(payload)
  stop()
  stream.publish(payload)
  unsubscribe()
  stream.publish(payload)
  assert.equal(errors.mock.calls.length, 1)
  assert.deepEqual(
    seen.map(({ sequence }) => sequence),
    [1, 2],
  )
  assert.ok(seen.every((e) => Object.isFrozen(e) && e.time > 0 && e.version === 1))
  assert.ok(seen[0].type === 'settings.changed' && Object.isFrozen(seen[0].fields))
  assert.deepEqual(JSON.parse(JSON.stringify(seen)), seen)
})

test('change summaries count disjoint edits without revealing content or gaps', () => {
  const state = EditorState.create({ doc: 'abc original xyz' })
  for (const origin of ['user', 'undo', 'redo', 'external', 'agent'] as const) {
    const tr = state.update({
      userEvent: origin === 'user' ? 'input.paste' : origin,
      changes: [
        { from: 0, to: 3, insert: 'private' },
        { from: 13, to: 16, insert: 'data' },
      ],
    })
    assert.deepEqual(documentChange('A.md', tr), {
      type: 'document.changed',
      path: 'A.md',
      origin,
      from: 0,
      to: 16,
      length: 21,
      rangeCount: 2,
      inserted: 11,
      removed: 6,
    })
  }
})

test('snapshots and serialized prompts share the Vim visual cursor and selection coordinates', () => {
  const state = EditorState.create({ doc: 'one\ntwo', selection: { anchor: 4, head: 7 } })
  const pos = editorPosition(state, 'A.md', 'visual', { line: 1, ch: 2 })
  assert.deepEqual(pos, {
    path: 'A.md',
    offset: 6,
    mode: 'visual',
    line: 2,
    column: 3,
    rangeCount: 1,
    lines: '2–2',
  })
  const context = editorSnapshot(state, pos, { recentlyEdited: [] })
  assert.equal(context.selection, 'two')
  assert.deepEqual(context.ranges, [{ anchor: 4, head: 7 }])
  assert.equal(context.cursorContext.after, 'o')
  const { content } = editorPrompt('Explain', context)
  assert.ok(typeof content !== 'string' && content[0].type === 'text')
  assert.deepEqual(readEditorContext(content[0].text), context)
  assert.equal(readEditorContext('Editor context: {'), undefined)
  assert.equal(readEditorContext('Editor context: {}'), undefined)
})

test('multi-selection shares a single text budget including separators and caps range metadata', () => {
  const capture = (count: number, length: number) => {
    const state = EditorState.create({
      extensions: [EditorState.allowMultipleSelections.of(true)],
      doc: ('x'.repeat(length) + '\n').repeat(count),
      selection: EditorSelection.create(
        Array.from({ length: count }, (_, i) => {
          const start = i * (length + 1)
          return EditorSelection.range(start, start + length)
        }),
      ),
    })
    return editorSnapshot(state, editorPosition(state, 'A.md', 'text'), { recentlyEdited: [] })
  }
  assert.equal(capture(1, 12000).selection?.length, 12000)
  const clipped = capture(2, 6000)
  assert.equal(clipped.selection, 'x'.repeat(6000) + '\n' + 'x'.repeat(5999) + ' [truncated]')
  const many = capture(100, 2)
  assert.equal(many.rangeCount, 100)
  assert.equal(many.ranges?.length, 64)
  assert.ok(many.selection?.endsWith(' [truncated]'))
})

test('bulk change lookup includes insertion points, boundaries and empty gaps', () => {
  const spans = Array.from({ length: 1000 }, (_, i) => ({ from: 5 * i, to: 5 * i + (i % 3) }))
  for (let from = 0; from <= 5000; from++) {
    const to = from + (from % 4)
    assert.equal(
      touches(spans, from, to),
      spans.some((s) => s.from <= to && s.to >= from),
    )
  }
})

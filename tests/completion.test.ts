import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { guard, together } from '../src/editor/completion.ts'

test('suggestions that fail count as none, at once and later', async (t) => {
  const log = t.mock.method(console, 'error', () => {})
  const context = new CompletionContext(EditorState.create({ doc: 'a' }), 1, false)
  const suggest = guard(() => ({ from: 0, options: [{ label: 'abc' }] }))
  assert.equal((await suggest(context))?.options[0].label, 'abc')
  const fail = () => {
    throw new Error('broken')
  }
  assert.equal(guard(fail)(context), null)
  assert.equal(await guard(async () => fail())(context), null)
  // This one is asked again for every letter, while the note takes it in.
  const result = await guard(() => ({ from: 0, options: [], update: fail }))(context)
  assert.equal(result?.update?.(result, 0, 1, context), null)
  assert.equal(log.mock.callCount(), 3)
})

test('plugins answer as one, at once if they can', async () => {
  const context = new CompletionContext(EditorState.create({ doc: 'a' }), 1, false)
  const offer = (from: number, label: string) => guard(() => ({ from, options: [{ label }] }))
  const nothing = guard(() => null)
  const labels = (result: Awaited<ReturnType<ReturnType<typeof together>>>) =>
    result?.options.map(({ label }) => label)

  const now = together([nothing, offer(0, 'a1'), offer(0, 'a2'), offer(1, 'b')])(context)
  assert.ok(!(now instanceof Promise))
  assert.deepEqual(labels(now), ['a1', 'a2'])
  assert.equal(together([nothing])(context), null)
  const slow = guard(async () => ({ from: 0, options: [{ label: 'slow' }] }))
  assert.deepEqual(labels(await together([slow, offer(0, 'a')])(context)), ['slow', 'a'])
})

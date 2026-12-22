import { test } from 'node:test'
import assert from 'node:assert/strict'
import { navigation } from '../src/notebook/navigation.ts'

test('a new jump discards the forward branch, skips missing notes and follows renames', () => {
  const history = navigation()
  const a = { path: 'One.md', offset: 20 }
  const b = { path: 'Two.md', offset: 40 }
  const c = { path: 'Three.md', offset: 80 }
  history.leave(a)
  history.leave(b)
  assert.deepEqual(
    history.jump(-1, c, () => true),
    b,
  )
  history.move('One.md', 'Moved.md')
  history.leave(b)
  assert.equal(
    history.jump(1, c, () => true),
    undefined,
  )
  assert.deepEqual(
    history.jump(-1, c, (p) => p !== 'Two.md'),
    { ...a, path: 'Moved.md' },
  )
  history.move('Three.md')
  assert.equal(
    history.jump(1, a, () => true),
    undefined,
  )
})

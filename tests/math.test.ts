import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderCache } from '../src/render/cache.ts'

test('the cache keeps everything that the latest render used', () => {
  let created = 0
  const { get, settle } = renderCache<number>(10)
  const pass = () => {
    for (let i = 0; i < 25; i++) get(String(i), () => ++created)
    settle()
  }
  for (let i = 0; i < 4; i++) pass()
  assert.equal(created, 25)
  // What is no longer used goes away in the end.
  for (let round = 0; round < 3; round++) {
    for (let i = 100; i < 125; i++) get(String(i), () => ++created)
    settle()
  }
  assert.equal(created, 50)
  get('0', () => ++created)
  assert.equal(created, 51)
})

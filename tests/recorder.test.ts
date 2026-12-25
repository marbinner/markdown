import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loudness, shorten, whyNot } from '../src/plugins/voice/recorder.ts'

test('loudness goes from a quiet room to a voice right at the microphone', () => {
  assert.equal(loudness(0), 0)
  assert.equal(loudness(1e-6), 0)
  assert.equal(loudness(1), 1)
  assert.equal(loudness(1e-3), 0.5)
})

test('a long line gets shorter and keeps the loud words', () => {
  assert.deepEqual(shorten([0.123, 1], 4), [0.12, 1])
  const levels = Array.from({ length: 1000 }, (_, i) => (i === 500 ? 0.9 : 0.1))
  const short = shorten(levels, 120)
  assert.equal(short.length, 120)
  assert.equal(short.filter((level) => level === 0.9).length, 1)
})

test('whoever cannot record hears what helps', () => {
  const error = (name: string) => new DOMException('No', name)
  assert.match(whyNot(error('NotAllowedError'), false), /settings of your browser/)
  // An installed app on an iPhone can lose the right to ask, and answers at once.
  assert.match(whyNot(error('NotAllowedError'), true, 'apple'), /Close this app/)
  assert.match(whyNot(error('NotAllowedError'), true, 'other'), /for this app in the settings/)
  assert.match(whyNot(error('NotFoundError'), false), /no microphone/)
  assert.match(whyNot(error('NotReadableError'), false), /Another app/)
})

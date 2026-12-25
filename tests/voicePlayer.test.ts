import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fittingPassages, passagesIn, sessions, withoutVoice } from '../src/notebook/archive.ts'
import { voiceLink } from '../src/notebook/voice.ts'
import { barsPath, resample } from '../src/plugins/voice/bars.ts'

const day = 'Stream of thought/2026-12-23.md'
const recording = (time: string) => `Stream of thought/Recordings/2026-12-23-${time}.webm`
const [first, second] = [recording('090507'), recording('101112')]
const link = (path: string) => voiceLink({ path, seconds: 42 }, day)
const text = `# Wednesday

## 09:12

${link(first)}

> We need milk.

→ [Shopping](../Shopping.md)

> Start with the hairy ball.

→ [Talk](../Talk.md)

${link(second)}

> More milk.

→ [Shopping](../Shopping.md)

## 11:00

> Written by hand.
`
const [, session] = sessions([{ path: day, text }])

test('levels become as many bars as there is room for', () => {
  assert.deepEqual(resample([0.25, 0.75, 0.125, 0.125], 2), [1, 0.25])
  assert.deepEqual(resample([0.5, 1], 4), [0.5, 0.5, 1, 1])
  assert.deepEqual(resample([], 5), [])
  // The noise of an empty room is not a speech.
  assert.ok(Math.max(...resample([0.001, 0.002], 2)) < 0.05)
})

test('a line of bars is as wide as its room, and plain without levels', () => {
  const places = [...barsPath([0.1, 0.9, 0.5], 101, 24).matchAll(/M([\d.]+) /g)].map(([, x]) =>
    Number(x),
  )
  assert.equal(places.length, 25)
  assert.deepEqual([places[0], places.at(-1)], [1, 100])
  assert.equal(barsPath([], 100, 24), 'M1 12H99')
  // Before the page has a size, nothing in there may be broken.
  assert.doesNotMatch(barsPath([1], 0, 24) + barsPath([], 0, 24), /NaN|Infinity/)
})

test('a part that someone looks for stands below its recording', () => {
  assert.equal(passagesIn(session.text).length, 5)
  const look = (word: string) => fittingPassages(session, (part) => part.includes(word))
  assert.deepEqual(look('hairy'), [link(first), '> Start with the hairy ball.\n\n→ [Talk](../Talk.md)'])
  assert.deepEqual(
    look('milk').map((part) => part.split('\n')[0]),
    [link(first), '> We need milk.', link(second), '> More milk.'],
  )
  assert.deepEqual(look('nothing like this'), [])
  // The name of a recording is not what someone said.
  assert.deepEqual(look('090507'), [])
})

test('the words stay when the link to a recording goes', () => {
  const after = withoutVoice({ path: day, text }, first)
  assert.equal(after, text.replace(link(first) + '\n\n', ''))
  assert.equal(withoutVoice({ path: day, text: after }, first), after)
})

test('a time with nothing below it goes together with the recording', () => {
  const silent = `# Wednesday\n\n## 09:12\n\n${link(first)}\n\n## 11:00\n\n> By hand.\n`
  assert.equal(
    withoutVoice({ path: day, text: silent }, first),
    '# Wednesday\n\n## 11:00\n\n> By hand.\n',
  )
  const last = `# Wednesday\n\n## 09:12\n\n${link(first)}\n`
  assert.equal(withoutVoice({ path: day, text: last }, first).trim(), '# Wednesday')
})

test('a link in a sentence is not the link of a recording', () => {
  const sentence = `See ${link(first)} for more.\n`
  assert.equal(withoutVoice({ path: day, text: sentence }, first), sentence)
})

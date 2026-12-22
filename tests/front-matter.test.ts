import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderer } from '../src/render/render.ts'

const render = (text: string) => renderer('', ['front-matter'])(text, undefined, true)

test('front matter is one block without a heading or a number', () => {
  const text =
    '---\ntitle: "Lecture <3>"\ntags:\n- analysis\n# a comment\n\nDate created: 2026-10-01\naliases: [\n  a,\n]\n---\n# Lecture'
  const [front, heading] = render(text)
  assert.deepEqual([front.line, front.endLine, front.heading], [0, 11, undefined])
  assert.match(front.html, /^<div class="front-matter live-only" data-title="Lecture &lt;3&gt;">title:/)
  assert.doesNotMatch(front.html, /---/)
  assert.deepEqual(heading.heading, { level: 1, line: 12, title: 'Lecture', number: '1' })
})

test('a title is only taken when it is there', () => {
  assert.match(render('---\ntitle: It’s: a title  \n---')[0].html, /data-title="It’s: a title"/)
  assert.doesNotMatch(render('---\ntitle: |\n  Long\n---')[0].html, /data-title/)
  assert.doesNotMatch(render('---\ntitle:\nsubtitle: x\n---')[0].html, /data-title/)
  assert.doesNotMatch(render('---\ntitle: ""\n---')[0].html, /data-title/)
})

test('a rule at the start of a note stays a rule', () => {
  for (const text of [
    '---',
    '---\n---',
    '---\n\nNote: text\n\n---',
    '---\nNote: text\n\n---',
    '---\nNote: text\nMore text\n---',
    '---\ntitle: never closed',
    '---\nhttps://example.org\n---',
    '***\ntitle: x\n***',
    'Text\n\n---\ntitle: x\n---',
    '> ---\n> title: x\n> ---',
  ])
    assert.deepEqual(render(text), renderer('')(text, undefined, true), text)
})

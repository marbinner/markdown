import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toggleBox, toggleTask } from '../src/plugins/tasks/toggle.ts'
import { renderer } from '../src/render/render.ts'

const render = renderer('', ['tasks', 'theorems'])

// Every box knows its line, counted from the start of its block. Clicking it
// changes that line, so both have to agree about where the boxes are.
test('each box leads back to its own line', () => {
  const text = [
    '- [ ] same',
    '- [x] same',
    '',
    '  - [X] loose',
    '',
    'Text',
    '',
    '> 1. [ ] same',
    '> 2) plain',
    '>    - - [x] deep',
    '',
    '-',
    '  [ ] below',
    '',
    '> [!example]',
    '> * [ ] same',
    '> + [x]',
  ].join('\n')
  const lines = text.split('\n')
  const found = render(text).flatMap((block) =>
    [...block.html.matchAll(/aria-checked="(\w+)" data-line="(\d+)"/g)].map(
      ([, done, line]) => [block.line + Number(line), done === 'true'] as const,
    ),
  )
  assert.deepEqual(found, [
    [0, false],
    [1, true],
    [3, true],
    [7, false],
    [9, true],
    [12, false],
    [15, false],
    [16, true],
  ])
  for (const [line, done] of found) {
    const change = toggleBox(lines[line], 0)!
    assert.equal(change.insert, done ? ' ' : 'x', lines[line])
    assert.match(lines[line].slice(change.from - 1, change.to! + 1), /^\[[ xX]\]$/)
  }
})

test('brackets elsewhere are not boxes', () => {
  const text =
    '[ ] a\n\n- b [ ] c\n- [ ](d.md)\n- [y] e\n- [x]f\n- `[ ]` g\n\n~~~\n- [ ] h\n~~~\n\n- # [ ] i'
  assert.doesNotMatch(
    render(text)
      .map((block) => block.html)
      .join(''),
    /task-box/,
  )
})

test('the command ticks the item at the cursor or gives it a box', () => {
  // The cursor is at |.
  function toggled(marked: string) {
    const offset = marked.indexOf('|')
    const text = marked.replace('|', '')
    const change = toggleTask(text, offset)
    return change && text.slice(0, change.from) + change.insert + text.slice(change.to ?? change.from)
  }
  assert.equal(toggled('- [ ] on|e\n- [ ] two'), '- [x] one\n- [ ] two')
  assert.equal(toggled('- [x] one\n|- [x] two'), '- [x] one\n- [ ] two')
  assert.equal(toggled('- [ ] one\n|  - [ ] two'), '- [ ] one\n  - [x] two')
  assert.equal(toggled('- [ ] one\n\n  more te|xt'), '- [x] one\n\n  more text')
  assert.equal(toggled('> 1. on|e'), '> 1. [ ] one')
  assert.equal(toggled('- - on|e'), '- - [ ] one')
  assert.equal(toggled('- a\n  - > on|e'), '- a\n  - [ ] > one')
  assert.equal(toggled('- |'), '- [ ] ')
  assert.equal(toggled('-|'), '- [ ] ')
  assert.equal(toggled('|Text'), undefined)
  assert.equal(toggled('|'), undefined)
  assert.equal(toggled('- a\n\nTe|xt'), undefined)
  assert.equal(toggled('~~~\n- [ ] co|de\n~~~'), undefined)
  assert.equal(toggled('---|'), undefined)
})
test('a box is named after its task', () => {
  const name = (text: string) => /role="checkbox" aria-label="([^]*?)"/.exec(render(text)[0].html)?.[1]
  assert.equal(name('- [ ] Read **chapter** 3'), 'Read chapter 3')
  assert.equal(name('- [x] Prove `"`a < b'), 'Prove &quot;a &lt; b')
  assert.equal(name('- [ ] Read\n  the rest'), 'Read the rest')
  assert.equal(name('- [ ]'), 'Task')
})

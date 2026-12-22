import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findLinks,
  headingLine,
  headingNames,
  moveLinks,
  relativePath,
  resolveLink,
} from '../src/notebook/links.ts'

test('addresses lead to notes, headings and web pages but never to scripts', () => {
  const from = 'Math/Real analysis.md'
  assert.deepEqual(resolveLink(from, 'Limits.md#the-end'), {
    path: 'Math/Limits.md',
    heading: 'the-end',
  })
  assert.deepEqual(resolveLink(from, '../Plan%20(1).md'), { path: 'Plan (1).md', heading: '' })
  assert.deepEqual(resolveLink(from, '#here'), { path: from, heading: 'here' })
  assert.deepEqual(resolveLink(from, 'https://a.test/x.md'), { url: 'https://a.test/x.md' })
  for (const href of ['', 'javascript:alert(1)', 'data:text/html,x', '//a.test/x', 'file:///x', '%zz'])
    assert.equal(resolveLink(from, href), undefined, href)
  assert.equal(relativePath('A/B/c.md', 'A/D (1)/é.md'), '../D%20%281%29/%C3%A9.md')
})

test('links are found in every Markdown form but not in code or images', () => {
  const text = [
    'A [note](B.md "Title"), <https://a.test> and https://b.test/x.',
    '[pointy](<My note.md>)\r\n![image](B.md) `[code](B.md)`',
    '',
    '    [indented](B.md)',
    '',
    '[ref]: C.md#part',
  ].join('\n')
  const links = findLinks({ path: 'A.md', text })
  assert.deepEqual(
    links.map(({ target }) => ('url' in target ? target.url : target.path + '#' + target.heading)),
    ['B.md#', 'https://a.test', 'https://b.test/x', 'My note.md#', 'C.md#part'],
  )
  assert.equal(text.slice(links[0].from, links[0].to), '[note](B.md "Title")')
})

test('heading names match GitHub, including repeats and formatting', () => {
  const name = headingNames()
  assert.deepEqual(
    ["What's **new**?", 'Notes', 'Notes', 'Über [us](x.md) & them', 'snake_case-x'].map(name),
    ['whats-new', 'notes', 'notes-1', 'über-us--them', 'snake_case-x'],
  )
  const text = '# Top\n\n~~~\n# Notes\n~~~\n\nNotes\n-----\n\n## Notes ##\n'
  assert.equal(headingLine(text, 'notes'), 7)
  assert.equal(headingLine(text, 'Notes-1'), 10)
  assert.equal(headingLine(text, 'missing'), undefined)
})

test('renaming updates links from other notes and those of a note that changed folder', () => {
  const notes = [
    { path: 'Old name.md', text: 'See [b](Sub/B.md#x), [me](Old%20name.md), [top](#top)' },
    {
      path: 'Sub/B.md',
      text: '[a](<../Old name.md>) [c](../Other.md)\n\n[r]: ../Old%20name.md#end "T"',
    },
    { path: 'Other.md', text: 'Old name, `[a](Old%20name.md)` and [web](https://x.test/Old%20name.md)' },
  ]
  const changed = moveLinks(notes, new Map([['Old name.md', 'Archive/New (1).md']]))
  assert.deepEqual(Object.fromEntries(changed), {
    'Old name.md': 'See [b](../Sub/B.md#x), [me](New%20%281%29.md), [top](#top)',
    'Sub/B.md':
      '[a](<../Archive/New%20%281%29.md>) [c](../Other.md)\n\n[r]: ../Archive/New%20%281%29.md#end "T"',
  })
  // A neighbor leaves out the folder, whose name is the longer word here.
  assert.deepEqual(
    [
      ...moveLinks(
        [{ path: 'Mathematics/A.md', text: '[b](B.md)' }],
        new Map([['Mathematics/B.md', 'B.md']]),
      ),
    ],
    [['Mathematics/A.md', '[b](../B.md)']],
  )
  // A new name in the same folder leaves the note's own links alone.
  assert.deepEqual(
    [...moveLinks([{ path: 'A.md', text: '[b](B.md)' }], new Map([['A.md', 'C.md']])).keys()],
    [],
  )
})

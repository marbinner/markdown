import assert from 'node:assert/strict'
import { test } from 'node:test'
import { insertAt, places } from '../src/notebook/places.ts'

// The bar marks a place.
const split = (marked: string) => ({ text: marked.replace('|', ''), at: marked.indexOf('|') })
const insert = (marked: string, markdown: string) => {
  const { text, at } = split(marked)
  const result = insertAt(text, at, markdown)
  // It says where the new text starts, perhaps after the mark of a quote or an item.
  const line = result.text.slice(result.from).split('\n')[0]
  assert.ok(line.includes(markdown.split('\n')[0]))
  return result.text
}

test('a place stays between the same words', () => {
  const { text, at } = split('One two.\n\nThree| four.')
  const place = places().add('A.md', text, at)
  const now = (text: string) => place.insert(text, '$x$').text
  assert.equal(now('One two.\n\nThree four.'), 'One two.\n\nThree $x$ four.')
  assert.equal(
    now('# Title\n\nOne two.\n\nThree four. Five.'),
    '# Title\n\nOne two.\n\nThree $x$ four. Five.',
  )
  // What someone types right there comes after it.
  assert.equal(now('One two.\n\nThree and four.'), 'One two.\n\nThree $x$ and four.')
  assert.equal(now('One two.'), 'One two. $x$')
  assert.equal(now(''), '$x$')
})

test('a place goes along when its note is renamed, until nobody needs it', () => {
  const { add, move } = places()
  const one = add('A.md', '', 0)
  const two = add('B.md', '', 0)
  move(new Map([['A.md', 'Math/A.md']]))
  assert.deepEqual([one.path, two.path], ['Math/A.md', 'B.md'])
  one.release()
  move(new Map([['Math/A.md', 'C.md']]))
  assert.equal(one.path, 'Math/A.md')
})

test('what waits for the same place keeps its order', () => {
  const { add } = places()
  const note = 'One.\n\nTwo.'
  const [first, second, below] = [add('A.md', note, 4), add('A.md', note, 4), add('A.md', note, 10)]
  const other = add('B.md', note, 4)
  const { text } = first.insert(note, 'Page 1.\n\n$x$')
  assert.equal(text, 'One.\n\nPage 1.\n\n$x$\n\nTwo.')
  assert.equal(
    second.insert(text, 'Page 2.\n\n$y$').text,
    'One.\n\nPage 1.\n\n$x$\n\nPage 2.\n\n$y$\n\nTwo.',
  )
  assert.equal(below.insert(text, '$z$').text, text + ' $z$')
  assert.equal(other.insert(note, '$z$').text, 'One. $z$\n\nTwo.')
})

test('a phrase goes into the line, with spaces around it', () => {
  assert.equal(insert('So| holds.', '$x > 0$'), 'So $x > 0$ holds.')
  assert.equal(insert('So |.', '$x > 0$'), 'So $x > 0$.')
  assert.equal(insert('(|)', 'a phrase'), '(a phrase)')
  assert.equal(insert('a|b', 'and'), 'a and b')
  assert.equal(insert('|', 'and'), 'and')
})

test('longer text goes below the paragraph, on lines of its own', () => {
  const two = 'New.\n\nText.'
  assert.equal(insert('|', two), two)
  assert.equal(insert('One.\n\n|\n\nTwo.', two), 'One.\n\nNew.\n\nText.\n\nTwo.')
  assert.equal(insert('One.\n|\nTwo.', two), 'One.\n\nNew.\n\nText.\n\nTwo.')
  assert.equal(insert('On|e\nand two.\n\nThree.', two), 'One\nand two.\n\nNew.\n\nText.\n\nThree.')
  assert.equal(insert('One|', '$$\nx\n$$'), 'One\n\n$$\nx\n$$')
  assert.equal(insert('One|\n', '# Title'), 'One\n\n# Title\n')
  assert.equal(insert('|One.\n\nTwo.', '> [!proof]'), 'One.\n\n> [!proof]\n\nTwo.')
})

test('text stays inside the quote or the list item around the place', () => {
  const two = 'New.\n\n$$\nx\n$$'
  assert.equal(
    insert('> [!theorem]\n> One|\n\nTwo.', two),
    '> [!theorem]\n> One\n>\n> New.\n>\n> $$\n> x\n> $$\n\nTwo.',
  )
  assert.equal(insert('> [!proof]\n> |', two), '> [!proof]\n>\n> New.\n>\n> $$\n> x\n> $$')
  assert.equal(insert('- One|\n- Two', two), '- One\n\n  New.\n\n  $$\n  x\n  $$\n\n- Two')
  assert.equal(insert('- One\n- |', two), '- One\n- New.\n\n  $$\n  x\n  $$')
})

test('a heading is no part of the paragraph next to it', () => {
  const two = 'New.\n\nText.'
  assert.equal(insert('# Tit|le\nOne.', two), '# Title\n\nNew.\n\nText.\n\nOne.')
  assert.equal(insert('One|.\n# Title', two), 'One.\n\nNew.\n\nText.\n\n# Title')
})

test('nothing joins a line that only works alone', () => {
  assert.equal(insert('$$\nx\n$$|\n\nTwo.', '$y$'), '$$\nx\n$$\n\n$y$\n\nTwo.')
  assert.equal(insert('\\[\nx\n\\]|', '$y$'), '\\[\nx\n\\]\n\n$y$')
  assert.equal(insert('-|--\ntitle: One\n---\n\nTwo.', '$y$'), '---\ntitle: One\n---\n\n$y$\n\nTwo.')
  assert.equal(insert('```js|\nx\n```', '$y$'), '```js\nx\n```\n\n$y$')
})

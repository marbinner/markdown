import assert from 'node:assert/strict'
import { test } from 'node:test'
import katex from 'katex'
import { describeLabel, namesIn, notesWithLabels } from '../src/notebook/labels.ts'
import { labelLine, linkAt, targetLine } from '../src/notebook/links.ts'
import { linesAt } from '../src/plugins/link-previews/target.ts'
import { fillOutside, Labels } from '../src/render/equations.ts'
import { documentRenderer, renderer } from '../src/render/render.ts'

test('labels and references count in formulas and theorems, but not in code', () => {
  const text = [
    '`\\label{code}` and ``a ` \\ref{code}`` but \\ref{a}, \\eqref {b} and `loose \\ref{c}',
    '',
    '$$x \\label{one} \\\\\\label{two} \\\\label{none}$$',
    '',
    '> 1. ~~~tex',
    '>    \\label{fenced}',
    '>    ~~~',
    '',
    '```math',
    'y \\label{math}',
    '```',
    '> [!lemma] Name \\label{lem:one}',
    '',
    '$$z \\label{one}$$',
    '',
    '```',
    '\\label{open} \\ref{open}',
  ].join('\r\n')
  const { labels, references } = namesIn(text)
  assert.deepEqual([...labels.keys()], ['one', 'two', 'math', 'lem:one'])
  assert.deepEqual([...references.keys()], ['a', 'b', 'c'])
  for (const [name, at] of labels) assert.ok(text.startsWith(`\\label{${name}}`, at), name)
  assert.equal(labelLine(text, 'math'), 10)
  assert.equal(labelLine(text, 'fenced'), undefined)
})

test('the part after # finds a heading first and then a label', () => {
  const text = '# Main\n\n$$a \\label{main}$$\n\n> [!theorem] Fatou \\label{thm:fatou}\n> x'
  assert.equal(targetLine(text, 'main'), 1)
  assert.equal(targetLine(text, 'equation:main'), 3)
  assert.equal(targetLine(text, 'thm:fatou'), 5)
  assert.equal(targetLine(text, 'fatou'), undefined)
  const line = 'See [this](B.md#thm:fatou) and \\ref{main}'
  const target = (at: number) => linkAt({ path: 'A.md', text: line }, at)?.target
  assert.deepEqual(target(6), { path: 'B.md', heading: 'thm:fatou' })
  assert.deepEqual(target(35), { path: 'A.md', heading: 'equation:main' })
  assert.equal(target(1), undefined)
})

test('a preview shows a section up to the next one, a labelled block or the start of the note', () => {
  const long = '\n\nText'.repeat(100)
  const text = '# A\n\n## B\n\ntext\n\n### C\n\n$$c \\label{c1}$$\n\n## D' + long
  assert.deepEqual(linesAt(text, 'b'), { line: 2, endLine: 10 })
  assert.deepEqual(linesAt(text, 'c'), { line: 6, endLine: 10 })
  assert.deepEqual(linesAt(text, 'd'), { line: 10, endLine: 70 })
  assert.deepEqual(linesAt(text, 'c1'), { line: 8, endLine: 9 })
  assert.deepEqual(linesAt(text, 'equation:c1'), { line: 8, endLine: 9 })
  assert.deepEqual(linesAt(text, ''), { line: 0, endLine: 60 })
  assert.equal(linesAt(text, 'e'), undefined)
})

test('a label is described by its theorem, its equation or the next line', () => {
  function describe(text: string) {
    return describeLabel({ note: { path: '', text }, at: text.indexOf('\\label') })
  }
  assert.equal(describe('> [!theorem] Fatou \\label{a}\n> Let'), 'Theorem (Fatou)')
  assert.equal(describe('> [!lemma] \\label{a}\n> Let $x$ be'), 'Lemma. Let $x$ be')
  assert.equal(describe('$$\na &= b \\label{a} \\\\\n$$'), 'a = b')
  assert.equal(describe('$$\n\\label{a}\nc = d\n$$'), 'c = d')
})

test('notes are read again once their text changes', () => {
  const a = { path: 'A.md', text: '$$a \\label{x}$$' }
  const b = { path: 'B.md', text: '$$a \\label{x} \\label{y}$$' }
  const paths = (except: string) =>
    Array.from(notesWithLabels(['x', 'y', 'z'], except, [a, b]), ([name, notes]) => [
      name,
      notes.map(({ path }) => path).join(),
    ])
  assert.deepEqual(paths(''), [
    ['x', 'A.md,B.md'],
    ['y', 'B.md'],
  ])
  assert.deepEqual(paths('B.md'), [['x', 'A.md']])
  a.text = '$$a \\label{z}$$'
  assert.deepEqual(paths(''), [
    ['z', 'A.md'],
    ['x', 'B.md'],
    ['y', 'B.md'],
  ])
})

const elsewhere = new Map([
  ['far', { note: 'R&D <1>', number: '3' }],
  ['plain', { note: 'Notes' }],
  ['many', {}],
])
function draw(text: string) {
  const blocks = documentRenderer()({ text, macros: '', plugins: ['theorems'], numbered: true })
  return blocks.map((block) => fillOutside(block, elsewhere))
}
const words = (html: string) => html.replace(/<[^>]*>/g, '').trim()

test('a reference shows the number in another note and its name, unless this note has the label', () => {
  const text =
    'By \\ref{far}, \\eqref{far}, \\ref{plain}, \\eqref{many}, \\ref{gone} and \\ref{own}.\n\n$$a \\label{own}$$'
  const [{ html }] = draw(text)
  assert.equal(
    words(html),
    'By 3 in R&amp;D &lt;1&gt;, (3) in R&amp;D &lt;1&gt;, plain in Notes, (many) in several notes, gone? and 1.',
  )
  assert.match(html, /<a class="equation-link" href="#equation:far">3<span class="elsewhere"> in /)
  assert.match(
    html,
    /<a class="equation-link missing" title="Several notes[^"]*" href="#equation:many">/,
  )
  assert.match(html, /<span class="equation-link missing" title="No note has this label.">gone\?/)
  assert.equal(draw('## By \\ref{far} and \\ref{own}')[0].heading?.title, 'By 3 in R&D <1> and own?')
  const [own] = draw('$$a \\label{far}$$\n\n\\ref{far}').slice(1)
  assert.equal(words(own.html), '1')
})

test('a formula has the number only, with the note in its title', () => {
  const [{ html }] = draw('$x_{\\eqref{far}}$')
  assert.match(
    html,
    /<a class="equation-link elsewhere" title="in R&amp;D &lt;1&gt;" href="#equation:far">\(3\)</,
  )
  assert.match(html, /<mtext>\(3\) in R&amp;D &lt;1&gt;<\/mtext>/)
})

test('a label that is there twice says so where it is used', () => {
  for (const text of [
    '$$a \\label{x}$$\n\n$$b \\label{x}$$\n\nBy \\ref{x}',
    '> [!lemma] \\label{x}\n> a\n\n> [!lemma] \\label{x}\n> b\n\nBy \\ref{x}',
  ]) {
    const last = draw(text).at(-1)!
    assert.match(
      last.html,
      /class="equation-link missing" title="This note has this label more than once/,
    )
    assert.equal(words(last.html), 'By 1')
  }
  // Chat and the guide only know their own text.
  assert.match(renderer('')('\\ref{x}')[0].html, /title="Nothing here has this label."/)
})

test('a part of a note is drawn as it is in the whole note', () => {
  const input = {
    text: [
      '# One',
      '$$a \\label{a}$$',
      '- $$b \\label{b}$$',
      '> [!theorem] T \\label{t}\n> $$c \\label{c}$$',
      '```math\n\\begin{align} d \\label{d1} \\\\ d \\label{d2} \\end{align}\n```',
      '$$\\broken$$',
      '## Two',
      '> [!lemma] L \\label{l}\n> By \\eqref{d2} and \\ref{far}:\n> $$e \\tag{E} \\label{e}$$',
      '## Three',
    ].join('\n\n'),
    macros: '',
    plugins: ['theorems'],
    numbered: true,
  }
  const labels = new Labels()
  const all = documentRenderer()(input, labels)
  const numbers = { t: '1', l: '2', a: '1', b: '2', c: '3', d1: '4', d2: '5', e: 'E' }
  assert.deepEqual(Object.fromEntries(labels), numbers)
  const render = documentRenderer()
  for (const block of all) {
    const counted = new Labels()
    const only = { line: block.line, endLine: block.line + 1 }
    assert.deepEqual(render({ ...input, only }, counted), [block])
    assert.deepEqual([...counted], [...labels])
  }
  assert.deepEqual(render({ ...input, only: { line: 0, endLine: 0 } }), [])
})

test('looking at a long note leaves the formulas of the open one in the cache', () => {
  const formulas = (name: string, count: number) =>
    Array.from({ length: count }, (_, i) => `$${name}_{${i}}$`).join(' ')
  const render = documentRenderer()
  const open = { text: formulas('a', 1300), macros: '' }
  render(open)
  render({ text: formulas('b', 1300), macros: '', only: { line: 0, endLine: 1 } })
  const typeset = katex.renderToString
  let count = 0
  katex.renderToString = (...formula) => (count++, typeset(...formula))
  try {
    render(open)
  } finally {
    katex.renderToString = typeset
  }
  assert.equal(count, 0)
})

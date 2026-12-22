import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labelLine } from '../src/notebook/links.ts'
import { renderCache } from '../src/render/cache.ts'
import { complete } from '../src/render/draft.ts'
import { referenceAt } from '../src/render/equations.ts'
import { mathRenderer } from '../src/render/math.ts'
import { renderer } from '../src/render/render.ts'

const render = renderer('\\R = \\mathbb{R}\n\\pair = \\langle #1, #2 \\rangle')
const html = (source: string, numbered = true) =>
  render(source, undefined, numbered)
    .map((block) => block.html)
    .join('')
const plain = (markup: string) => markup.replace(/<annotation.*?<\/annotation>|<[^>]*>/g, '')
/** The numbers and tags that a reader sees, in order. */
const numbers = (source: string, numbered = true) =>
  Array.from(
    html(source, numbered).matchAll(/class="equation-number">(.*?)<|class="mord text">(.*?\)<)/g),
    (match) => match[1] ?? plain(match[2] + '/i>'),
  )

test('an equation has a preview after every key', () => {
  const { draft } = mathRenderer('\\pair = \\langle #1, #2 \\rangle')
  const equations = [
    '\\begin{align} a &= \\frac{1}{2} \\\\ b &= \\sqrt[3]{x}^2 \\end{align}',
    'f(x) = \\begin{cases} 1 & \\text{if } x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}',
    '\\left( \\begin{pmatrix} a & b \\\\ c & \\hat{d} \\end{pmatrix} \\right] \\cdot \\left\\{ x \\right.',
    '\\int_0^\\infty e^{-x^2} \\, dx = \\overset{!}{=} \\pair{a}{b_{i_j}}',
    '\\begin{align} \\begin{bmatrix} 1 & \\left[ \\frac{a}{b} \\right] \\end{bmatrix} \\end{align}',
  ]
  for (const equation of equations)
    for (let end = 1; end <= equation.length; end++) {
      const typed = equation.slice(0, end)
      assert.ok(draft(typed, true).html, 'No preview for ' + typed)
    }
})
test('a preview drops nothing but the unknown command', () => {
  const { draft } = mathRenderer('')
  assert.equal(plain(draft('\\foo x + y', true).html).replace(/\s/g, '').match(/x\+y/g)?.length, 2)
  assert.match(draft('\\', true).html, /katex-display/)
  assert.match(plain(draft('\\begin{pm}', false).html), /□/)
})
test('an equation whose closing marks are missing ends at the next dollar sign', () => {
  const { draft } = mathRenderer('')
  const { html, error } = draft('x + y\n\n$$b', true, false)
  assert.match(html, /<annotation[^>]*>x \+ y\s*</)
  assert.equal(error, 'Closing marks are missing before $')
})
test('typing in the middle of an environment keeps its other rows', () => {
  const { draft } = mathRenderer('')
  const [before, after] = ['\\begin{align} a &= b \\\\ c &= ', ' \\\\ e &= f \\end{align}']
  const typed = '\\frac{\\sqrt{x}}{\\left(y\\right)}'
  for (let end = 0; end <= typed.length; end++) {
    const { html } = draft(before + typed.slice(0, end) + after, true, false)
    assert.match(plain(html), /a.*b.*c.*e.*f/, 'Lost a row after ' + typed.slice(0, end))
  }
})
test('open groups close in order and a complete equation stays as it is', () => {
  assert.equal(
    complete('\\begin{align} \\left( \\frac{a'),
    '\\begin{align} \\left( \\frac{a}{\\square}\\right.\\end{align}',
  )
  const whole = '\\left\\{ \\begin{matrix} a & \\{ \\\\ \\frac12 & b^2 \\end{matrix} \\right. % {'
  assert.equal(complete(whole), whole)
})

test('empty arguments get a square, except where only words fit', () => {
  const texts = {
    '\\frac{}{}': '\\frac{{\\square}}{{\\square}}',
    'x^{} + \\sqrt[3]{a}': 'x^{{\\square}} + \\sqrt[3]{a}',
    '\\text{}': '\\text{}',
    '\\tag{} {}': '\\tag{} {}',
  }
  for (const [text, whole] of Object.entries(texts)) assert.equal(complete(text), whole)
})

test('errors say what is wrong in plain words', () => {
  const { formula, draft } = mathRenderer('')
  const errors = {
    'x + \\foo': 'Unknown command \\foo',
    '\\frac{a}{b': 'Missing } or argument',
    'a & b': 'Unexpected &',
    '\\begin{algin} x \\end{algin}': 'Unknown environment algin',
  }
  for (const [source, error] of Object.entries(errors)) assert.equal(formula(source, true).error, error)
  // The command at the end may still grow, but one before it is wrong.
  assert.equal(draft('x + \\fo', true).error, undefined)
  assert.equal(draft('\\foo + x', true).error, 'Unknown command \\foo')
  // KaTeX can also fail in ways that it did not foresee.
  assert.equal(draft('\\begin{CD} A @', true).error, 'KaTeX cannot draw this')
  assert.match(html('Then $\\foo{x}$'), /<code class="math-error" title="Unknown command \\foo">/)
})

test('rows of environments and plain equations share one count', () => {
  const source = [
    '$$a$$',
    '$$\n\\begin{align} b &= 1 \\\\ c &= 2 \\notag \\\\ d &= 3 \\tag{X} \\\\ e &= 4 \\end{align}\n$$',
    '$$\\begin{gather} f \\\\ g \\end{gather}$$',
    '$$\\begin{align*} h &= 1 \\\\ i &= 2 \\end{align*}$$',
    '$$j \\notag$$',
    '$$\\begin{equation} k \\end{equation}$$',
    '- In a list\n\n  $$l$$',
    '```math\nm\n```',
  ].join('\n\n')
  assert.deepEqual(numbers(source), ['(1)', '(2)', '(X)', '(3)', '(4)', '(5)', '(6)', '(7)', '(8)'])
  assert.deepEqual(numbers(source, false), ['(X)'])
  assert.doesNotMatch(html(source), /eqn-num/)
  assert.doesNotMatch(html(source, false), /eqn-num/)
  // Screen readers get the numbers of the same rows.
  const spoken = [...html(source).matchAll(/<mtd><mtext>(\(\d\))<\/mtext><\/mtd>/g)].map((m) => m[1])
  assert.deepEqual(spoken, ['(2)', '(3)', '(4)', '(5)', '(6)'])
})
test('a broken equation takes no number, except while it is edited', () => {
  const source = '$$a$$\n\n$$\n\\frac{b\n$$\n\n$$c$$'
  assert.deepEqual(numbers(source), ['(1)', '(2)'])
  const blocks = render(source, undefined, true, 3)
  assert.match(blocks[2].html, /\(3\)/)
  assert.match(blocks[1].html, /math-error/)
  assert.match(blocks[1].math!.preview!, /\(2\)/)
  assert.equal(blocks[1].math!.held, true)
  // A complete one is not held back by the caret in it.
  const [edited] = render('$$\nx\n$$', undefined, true, 1)
  assert.match(edited.html, /\(1\)/)
  assert.equal(edited.math!.held, undefined)
})
test('an equation that cannot be drawn at all keeps its number while it is edited', () => {
  const source = '$$a$$\n\n$$\nb \\color\n$$\n\n$$c$$'
  assert.deepEqual(numbers(source), ['(1)', '(2)'])
  const [, edited, last] = render(source, undefined, true, 3)
  assert.equal(edited.math!.preview, '')
  assert.equal(edited.math!.held, true)
  assert.match(last.html, /\(3\)/)
})
test('an equation in a list or a quote has a preview of its own', () => {
  const [list, quote] = render('- Words\n\n  $$\n  x\n  $$\n\n> $$\n> y + \\foo\n> $$')
  assert.equal(list.nested!.length, 1)
  assert.match(list.nested![0].preview!, /katex-display/)
  assert.doesNotMatch(list.nested![0].preview!, /Words/)
  assert.deepEqual([list.nested![0].line, list.nested![0].endLine], [2, 5])
  assert.equal(quote.nested![0].error, 'Unknown command \\foo')
})

test('references show the number of their equation and lead to it', () => {
  const source = [
    'See \\eqref{second}, \\ref{first}, $x_{\\eqref{tagged}}$ and \\eqref{gone}.',
    '$$a \\label{first}$$',
    '$$\\begin{align} b &= 1 \\\\ c &= 2 \\label{second} \\\\ d &= 3 \\tag{X} \\label{tagged} \\end{align}$$',
  ].join('\n\n')
  const [text] = render(source, undefined, true)
  assert.match(text.html, /<a class="equation-link" href="#equation:second">\(3\)<\/a>/)
  assert.match(text.html, /<a class="equation-link" href="#equation:first">1<\/a>/)
  assert.match(text.html, /href="#equation:tagged"[^>]*>.*?\(X\)/)
  assert.match(text.html, /<span class="equation-link missing" title="[^"]+">\(gone\?\)<\/span>/)
  for (const name of ['first', 'second', 'tagged'])
    assert.equal(html(source).split(`id="equation:${name}"`).length, 2)
  // Without numbers, the name is the best there is.
  const [unnumbered] = render(source)
  assert.match(unnumbered.html, /href="#equation:second">\(second\)</)
  assert.match(unnumbered.html, /\(X\)/)
})
test('references work with a space or from a macro', () => {
  assert.match(html('$$a \\label{main}$$\n\n$\\eqref {main}$'), /href="#equation:main"[^>]*>.*?\(1\)/)
  assert.match(html('$$a \\label{main}$$\n\nBy \\eqref {main}'), /By <a [^>]*>\(1\)</)
  const [, text] = renderer('\\main = \\eqref{main}')('$$a \\label{main}$$\n\n$\\main$', undefined, true)
  assert.match(text.html, /href="#equation:main"[^>]*>.*?\(1\)/)
})
test('references leave code, escapes and links alone', () => {
  assert.match(html('Write `\\eqref{a}`'), /<code>\\eqref\{a\}<\/code>/)
  assert.doesNotMatch(html('Write \\\\eqref{a}'), /equation-link/)
  assert.equal(html('[\\ref{a}](b.md)').split('<a ').length, 2)
  // A link in a formula could lead anywhere, so only references become one.
  assert.doesNotMatch(html('$\\href{https://example.org}{x}$'), /href=/)
})
test('a reference is found in the source, and so is the line of its equation', () => {
  const text = 'By \\eqref{main}\n\n```\n\\label{main}\n```\n\n$$\nx \\label{main}\n$$'
  assert.equal(referenceAt(text, 5)?.name, 'main')
  assert.equal(referenceAt(text, 1), undefined)
  assert.equal(labelLine(text, 'main'), 8)
  assert.equal(labelLine(text, 'other'), undefined)
  assert.equal(labelLine('$$\nx \\label {main}\n$$', 'main'), 2)
})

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

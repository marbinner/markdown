import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { displayFormulas, formulaAt } from '../src/editor/math.ts'
import { headings } from '../src/notebook/links.ts'
import { commonCommands, otherCommands } from '../src/plugins/tex/commands.ts'
import { environmentNames, environments, newEnvironment } from '../src/plugins/tex/environments.ts'
import { matching } from '../src/plugins/tex/suggestions.ts'
import { nextStop } from '../src/plugins/tex/tab.ts'
import { mathRenderer } from '../src/render/math.ts'

test('KaTeX draws every command and environment that is suggested', () => {
  const { formula } = mathRenderer('')
  const all = [...commonCommands, ...otherCommands]
  const names = all.map(({ text }) => text)
  assert.deepEqual(
    names.filter((name, i) => names.indexOf(name) !== i),
    [],
  )
  // These only make sense together with others.
  const partial =
    /^\\(?:begin|end|left|right|middle|[bB]igg?[lrm]?|label|limits|nolimits|not|atop|over|choose|hline|hdashline|newline|href|url|tag\*?|notag|nonumber)$/
  const samples = all.filter(({ name }) => !partial.test('\\' + name)).map(({ sample }) => sample)
  const examples = environmentNames.map((name) =>
    newEnvironment(name, '').join(name === 'CD' ? 'A' : 'x'),
  )
  assert.deepEqual(
    [...samples, ...examples].filter((source) => formula(source, examples.includes(source)).error),
    [],
  )
})

test('suggestions start with what was typed and keep the order of the list', () => {
  const find = (typed: string) => matching(commonCommands, typed).map(({ text }) => text)
  assert.equal(find('al')[0], '\\alpha')
  assert.equal(find('fr')[0], '\\frac{}{}')
  assert.deepEqual(find('in').slice(0, 3), ['\\in', '\\int', '\\int_{}^{}'])
  assert.deepEqual(find('Del'), ['\\Delta', '\\delta'])
  assert.deepEqual(find('del'), ['\\delta', '\\Delta'])
  assert.ok(find('set').includes('\\emptyset'))
  assert.deepEqual(find('xyz'), [])
})

test('Tab goes through arguments, brackets, cells and rows', () => {
  function stops(text: string) {
    const found = []
    for (let at: number | undefined = 0; (at = nextStop(text, at)) !== undefined;)
      found.push(text.slice(0, at) + '|' + text.slice(at))
    return found
  }
  assert.deepEqual(stops('\\frac{}{}'), ['\\frac{|}{}', '\\frac{}{|}', '\\frac{}{}|'])
  assert.deepEqual(stops('x_{}^{}'), ['x_{|}^{}', 'x_{}^{|}', 'x_{}^{}|'])
  assert.deepEqual(stops('a + b'), [])
  assert.equal(nextStop('(a[b])', 1), 6)
  assert.equal(nextStop('(a[b])', 3), 5)
  assert.equal(nextStop('\\left( x \\right) y', 7), 16)
  assert.equal(nextStop('a &= b', 0), 5)
  assert.equal(nextStop('a & b \\\\\n  c', 4), 11)
  assert.equal(nextStop('\\begin{a} x \\end{a} y', 10), 19)
  // Escaped braces are only brackets to look at.
  assert.equal(nextStop('\\{ x \\}', 2), undefined)
})

function at(marked: string) {
  const at = marked.indexOf('‸')
  const extensions = [markdown({ base: markdownLanguage })]
  const state = EditorState.create({ doc: marked.replace('‸', ''), extensions })
  const formula = formulaAt(state, at)
  return formula && state.sliceDoc(formula.start, formula.end)
}
test('formulas are found around the cursor the way the page shows them', () => {
  const found = {
    'a $x‸$ b': 'x',
    'a $‸': '',
    'a $x + ‸ b': 'x +  b',
    '$a$ b ‸ $c$': undefined,
    '\\(x‸\\)': 'x',
    '$a\nb‸$': 'a\nb',
    '$$\nx\n‸\n$$': '\nx\n\n',
    '\\[ ‸x \\]': ' x ',
    '> $$\n> x‸\n> $$': '\n> x\n> ',
    '```math\nx‸\n```': 'x',
    '$$\nx\n$$\n‸\n$$\ny\n$$': undefined,
    // Prices and code.
    'costs $5 and ‸ $6': undefined,
    '(or $5) ‸': undefined,
    '`$x‸$`': undefined,
    '`$x‸': undefined,
    '```sh\n$x‸\n```': undefined,
    '    $x‸$': undefined,
    'US$x‸': undefined,
  }
  for (const [text, formula] of Object.entries(found)) assert.equal(at(text), formula, text)
  const state = EditorState.create({ doc: '$$\na\n$$\n\n# b\n\n$$\nc\n\nd' })
  assert.deepEqual(
    displayFormulas(state, state.doc.length).map(({ closed }) => closed),
    [false],
  )
})

test('environments nest, and headings come with their names and lines', () => {
  const { done, open } = environments('\\begin{a}\\begin{b}\\end{b}\\begin{c}')
  assert.deepEqual(
    done.map(({ name }) => name),
    ['b'],
  )
  assert.deepEqual(
    open.map(({ name }) => name),
    ['a', 'c'],
  )
  assert.deepEqual(headings('# A *b*\n\n```\n# no\n```\n\nC\n---\n\n## A *b*'), [
    { title: 'A *b*', level: 1, name: 'a-b', line: 1 },
    { title: 'C', level: 2, name: 'c', line: 7 },
    { title: 'A *b*', level: 2, name: 'a-b-1', line: 10 },
  ])
})

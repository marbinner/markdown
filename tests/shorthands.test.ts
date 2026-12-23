import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accents, expand, symbols, wordsAround } from '../src/plugins/shorthands/rules.ts'
import { commonCommands, otherCommands } from '../src/plugins/tex/commands.ts'
import { mathRenderer } from '../src/render/math.ts'

const macros = new Map([
  ['R', true],
  ['norm', false],
  ['muhat', true],
  ...[...'cvlh'].map((name): [string, boolean] => [name, true]),
])
const after = (text: string) => {
  const found = expand(text, macros)
  return found && text.slice(0, found.from) + found.insert
}
const all: Record<string, string> = {
  // Bold, with the comma and the dot in any order.
  'x,.': '\\mathbf{x}',
  'x.,': '\\mathbf{x}',
  'A = B,.': 'A = \\mathbf{B}',
  'Ax,.': 'A\\mathbf{x}',
  '\\alpha,.': '\\boldsymbol{\\alpha}',
  '\\alpha ,.': '\\boldsymbol{\\alpha}',
  '\\nabla f,.': '\\nabla \\mathbf{f}',
  'x = 0,.': 'x = \\mathbf{0}',
  '\\\\x,.': '\\\\\\mathbf{x}',
  // A letter keeps its index, power or prime.
  'x_1,.': '\\mathbf{x}_1',
  'x_{ij}^2,.': '\\mathbf{x}_{ij}^2',
  'A^T,.': '\\mathbf{A}^T',
  "x',.": "\\mathbf{x}'",
  'x_\\alpha,.': '\\mathbf{x}_\\alpha',
  x_ihat: '\\hat{x}_i',
  'x_i^k,.': '\\mathbf{x}_i^k',
  'x^i_j,.': '\\mathbf{x}^i_j',
  'W^l_{ij}hat': '\\hat{W}^l_{ij}',
  'x^\\top,.': '\\mathbf{x}^\\top',
  '\\theta^\\star hat': '\\hat{\\theta}^\\star',
  'x^\\top_i,.': '\\mathbf{x}^\\top_i',
  // Otherwise the last letter counts, with the braces that TeX wants.
  'e^x,.': 'e^{\\mathbf{x}}',
  'x_{i,.': 'x_{\\mathbf{i}',
  '\\nabla_\\theta,.': '\\nabla_{\\boldsymbol{\\theta}}',
  '\\mathbb{E}_x,.': '\\mathbb{E}_{\\mathbf{x}}',
  '\\sum_xhat': '\\sum_{\\hat{x}}',
  ')_xbar': ')_{\\bar{x}}',
  // The same goes for commands that take the next letter.
  '\\hat x,.': '\\hat {\\mathbf{x}}',
  '\\hat x_i,.': '\\hat {\\mathbf{x}}_i',
  '\\sqrt xhat': '\\sqrt {\\hat{x}}',
  '\\frac12xhat': '\\frac12\\hat{x}',
  '\\frac1xhat': '\\frac1{\\hat{x}}',
  '\\frac{1}xhat': '\\frac{1}{\\hat{x}}',
  // Accents, also on top of each other and of bold letters.
  xhat: '\\hat{x}',
  '2ybar': '2\\bar{y}',
  '\\thetatilde': '\\tilde{\\theta}',
  '\\theta hat': '\\hat{\\theta}',
  xdot: '\\dot{x}',
  xddot: '\\ddot{x}',
  vvec: '\\vec{v}',
  '\\Rhat': '\\hat{\\R}',
  '\\mathbf{x}hat': '\\hat{\\mathbf{x}}',
  '\\mathbf{x}_1hat': '\\hat{\\mathbf{x}}_1',
  '\\hat{x},.': '\\hat{\\mathbf{x}}',
  '\\hat{\\theta},.': '\\hat{\\boldsymbol{\\theta}}',
  '\\hat{x}bar': '\\bar{\\hat{x}}',
  '\\mathcal{L}hat': '\\hat{\\mathcal{L}}',
  // Letters for sets and the like.
  Rbb: '\\mathbb{R}',
  'x \\in Rbb': 'x \\in \\mathbb{R}',
  Lcal: '\\mathcal{L}',
  x_Rbb: 'x_{\\mathbb{R}}',
  // Dots.
  '1, ...': '1, \\dots',
  'x_1,...': 'x_1,\\dots',
}

test('shorthands become TeX that renders', () => {
  const { formula } = mathRenderer('\\R = \\mathbb{R}')
  for (const [typed, tex] of Object.entries(all)) {
    assert.equal(after(typed), tex, typed)
    if (!tex.startsWith('\\\\') && tex.split('{').length === tex.split('}').length)
      assert.equal(formula(tex, false).error, undefined, tex)
  }
})

test('what only looks like a shorthand stays as it is', () => {
  for (const text of [
    // Commands that end in the same letters.
    '\\hbar \\hat \\bar \\dot \\ddot \\tilde \\vec \\widehat \\cdot \\mathbb \\Bbb \\mathcal \\that',
    'x_\\hbar x^\\cdot x_\\widehat x^\\that \\vdot \\ldot 1., 2.,',
    // A macro of the writer, and one with arguments.
    '\\muhat \\normhat \\norm,.',
    // Numbers, brackets and what is bold already.
    '10,. x2,. 3.1,. ),. },. 1hat )hat \\mathbf{x},. \\hat{\\mathbf{x}},. \\frac{a}{b}hat',
    'rbb lcal \\Rbb \\cdots,. , . .. ....',
    '\\{,. \\,,. \\\\,.',
  ].flatMap((texts) => texts.split(' ')))
    assert.equal(after(text), undefined, text)
})

test('no command starts as a symbol with an accent does', () => {
  const names = [...commonCommands, ...otherCommands].map(({ name }) => name)
  const typed = symbols.flatMap((symbol) => accents.map((accent) => symbol + accent))
  assert.deepEqual(
    names.filter((name) => typed.some((start) => name.startsWith(start))),
    [],
  )
  const { formula } = mathRenderer('')
  for (const symbol of symbols)
    for (const typed of [',.', 'hat']) {
      const tex = expand('\\' + symbol + typed)!.insert
      assert.equal(formula(tex, false).error, undefined, tex)
    }
})

test('words and names in a formula are found', () => {
  const found = {
    'x + ': undefined,
    '\\text{if ': 'text',
    '\\text{if } x': undefined,
    '\\textbf{a {b} ': 'textbf',
    '\\frac{\\operatorname*{arg': 'operatorname',
    '\\frac{\\text{a}}{': undefined,
    '\\text{for $x': undefined,
    '\\text{for $x$ and ': 'text',
    '\\text{\\} ': 'text',
    '\\label{eq:': 'label',
    '\\mathbf{': undefined,
    '\\textcolor{red}{x': undefined,
  }
  for (const [text, around] of Object.entries(found)) assert.equal(wordsAround(text), around, text)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindings, commandSearch, registerPlugins } from '../src/core/commands.ts'
import { editorEvents } from '../src/core/events.ts'
import { allMacros, defineMacros } from '../src/core/macros.ts'
import { plugins } from '../src/plugins/index.ts'
import { onlyDefines, readDefinitions } from '../src/render/definitions.ts'
import { brokenFormulas } from '../src/render/mathCheck.ts'
import { parseMacros, renderer } from '../src/render/render.ts'

registerPlugins(plugins)
const raw = String.raw
const bodies = (text: string) =>
  Object.fromEntries(readDefinitions(text).definitions.map(({ name, body }) => [name, body]))

test('definitions are found in every form, and the rest of the note is explanation', () => {
  const note = raw`# Macros

The reals are \R = nothing, and $\R$ or ${'`'}\Q = \mathbb{Q}${'`'} stay text.
$\alpha = 1$

- \N = \mathbb{N} % the naturals
\pct = 100\%
$$ \Z = \mathbb{Z} $$

~~~tex
\newcommand{\R}{\mathbb{R}} \newcommand\C{\mathbb{C}} % two on a line
\newcommand*{\norm}[1]{%
  \left\lVert #1 % the inside
  \right\rVert
}
\renewcommand{\epsilon}{\varepsilon}
\def\pair#1#2{(#1, #2)}
~~~

$$
\DeclareMathOperator{\tr}{tr}
\DeclareMathOperator*{\argmax}{arg\,max}
$$
\E = \mathbb{E}
\E = \operatorname{E}
\providecommand{\E}{nope}
\providecommand{\Var}{\ensuremath{\operatorname{Var}}\xspace}
\set = \{ #1 \}
`
  assert.deepEqual(readDefinitions(note).mistakes, [])
  assert.deepEqual(bodies(note), {
    '\\N': raw`\mathbb{N}`,
    '\\pct': raw`100\%`,
    '\\Z': raw`\mathbb{Z}`,
    '\\R': raw`\mathbb{R}`,
    '\\C': raw`\mathbb{C}`,
    '\\norm': raw`\left\lVert #1 \right\rVert`,
    '\\epsilon': raw`\varepsilon`,
    '\\pair': '(#1, #2)',
    '\\tr': raw`\operatorname{tr}`,
    '\\argmax': raw`\operatorname*{arg\,max}`,
    '\\E': raw`\operatorname{E}`,
    '\\Var': raw`{\operatorname{Var}}`,
    '\\set': raw`\{ #1 \}`,
  })
  assert.deepEqual(bodies(note.replaceAll('\n', '\r\n')), bodies(note))
})

test('a broken definition is reported with its line and leaves the others alone', () => {
  const { definitions, mistakes } = readDefinitions(raw`\newcommand{\A}{\mathbb{A}
\newcommand{\B}{\mathbb{B}}
\C = \mathbb{C
\D = \mathbb{D}}
\F =
\newcommand{\G}[1][x]{#1}
\newcommand{\H}[1]{#1 #2}
\newcommand{\I1}{x}
\newcommand{\J}x
\def\K#1.{x}
\L = #x
\newcommand{\M}{\mathbb{M}

\N = \mathbb{N}
\let\eps\varepsilon
\newcommand{\O}{`)
  assert.deepEqual(
    definitions.map(({ name, line }) => [name, line]),
    [
      ['\\B', 2],
      ['\\N', 14],
    ],
  )
  assert.deepEqual(
    mistakes.map(({ line, reason }) => line + ': ' + reason),
    [
      '1: Missing }',
      '3: Missing }',
      '4: Missing {',
      raw`5: Nothing follows \F =`,
      '6: Optional arguments do not work here',
      '7: Uses #2, but takes 1 argument',
      raw`8: Use a name with only letters, such as \R`,
      '9: Put the definition in braces',
      '10: Put the definition in braces',
      '11: Write an argument as #1, #2 and so on',
      '12: Missing }',
      raw`15: Use \newcommand instead of \let`,
      '16: Missing }',
    ],
  )
})

test('whatever a note defines, KaTeX can take it', () => {
  const note =
    raw`\newcommand{\second}[2]{#2}
\newcommand{\nothing}{}
\newcommand{\odd}{a` + '\u2028b\rc}\n\\line = a\u2028b'
  const macros = readDefinitions(note).definitions.map(({ name, body }) => name + ' = ' + body)
  assert.deepEqual(Object.keys(parseMacros(macros.join('\n'))), [
    '\\second',
    '\\nothing',
    '\\odd',
    '\\line',
  ])
  // An argument that the body leaves out disappears. It must not stay in the text.
  const [{ html }] = renderer(macros.join('\n'))(raw`$\second{hidden}{\text{kept}}\nothing$`)
  assert.match(html, /<mtext>kept<\/mtext>/)
  assert.doesNotMatch(html, /<mi>h<\/mi>|math-error/)
})

test('a number sign is a sign, and # with a digit is an argument', () => {
  const note = raw`\card = \#\{#1\}
\newcommand{\size}[1]{\##1}
\gdef\first{\#1}
\newcommand{\column}[2]{\begin{matrix}#1\\#2\end{matrix}}`
  const { definitions, mistakes } = readDefinitions(note)
  assert.deepEqual(mistakes, [])
  const macros = definitions.map(({ name, body }) => name + ' = ' + body).join('\n')
  const show = (formula: string) =>
    renderer(macros)(`$${formula}$`)[0]
      .html.replace(/<annotation[^]*?<\/annotation>|^[^]*<math[^>]*>|<\/math>[^]*$/g, '')
      .replace(/<[^>]*>/g, '')
  assert.equal(show(raw`\card{A}`), '#{A}')
  assert.equal(show(raw`\size{A}`), '#A')
  assert.equal(show(raw`\first{A}`), '#1A')
  assert.equal(show(raw`\column{a}{b}`), 'ab')
  assert.ok(!onlyDefines(raw`\chi = \#\{x\}`))
  assert.ok(onlyDefines(raw`\card = \#\{#1\}`))
})

test('a long note with nothing but broken definitions is read quickly', () => {
  const text = '\\newcommand{\\a}{\n\\b = {\n'.repeat(50_000)
  // Time on the processor, so that a busy machine does not matter.
  const start = process.cpuUsage()
  assert.equal(readDefinitions(text).mistakes.length, 100_000)
  assert.ok(process.cpuUsage(start).user < 3000_000)
})

test('macros from plugins win over config.json until they are taken back', (t) => {
  const events: string[] = []
  t.after(editorEvents.on('macros.changed', ({ type }) => events.push(type)))
  const owner = {}
  const before = allMacros()
  assert.match(before, /\\R = \\mathbb\{R\}/)
  defineMacros(owner, ['\\R = \\mathbf{R}', '\\N = \\mathbb{N}'])
  defineMacros(owner, ['\\R = \\mathbf{R}', '\\N = \\mathbb{N}'])
  assert.equal(allMacros().match(/\\R =/g)?.length, 1)
  assert.match(allMacros(), /\\R = \\mathbf\{R\}[^]*\\N = /)
  defineMacros(owner, [])
  assert.equal(allMacros(), before)
  assert.equal(events.length, 2)
})

test('a math block that only defines commands shows them and takes no number', () => {
  const definitions = raw`\newcommand{\R}{\mathbb{R}} % reals
\DeclareMathOperator{\tr}{tr}`
  assert.ok(onlyDefines(definitions))
  for (const formula of [raw`\def\x{1} \x + 1`, raw`\R = \mathbb{R}`, raw`\newcommand{\x}{`, 'x^2', ''])
    assert.ok(!onlyDefines(formula), formula)
  const text = `$$\n${definitions}\n$$\n\n$$\nx\n$$\n`
  const [block, equation] = renderer('\\R = \\mathbb{R}')(text, undefined, true)
  assert.match(block.html, /^<pre><code>\\newcommand\{\\R\}/)
  assert.equal(block.math, undefined)
  assert.equal(equation.math?.number, 1)
  assert.deepEqual(brokenFormulas('', text, '\\R = \\mathbb{R}'), [])
})

test('the palette finds the macros note', () => {
  const search = commandSearch(bindings)
  for (const query of ['macros', 'newcommand', 'latex macros', 'define macro'])
    assert.equal(search(query)[0].action.execute, 'macros', query)
})

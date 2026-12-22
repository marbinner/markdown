import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brokenFormulas } from '../src/render/mathCheck.ts'
import { renderer } from '../src/render/render.ts'

const macros = '\\R = \\mathbb{R}'
const note = String.raw`# Title $\bad$

Fine $x \in \R$ and
then $g \in L^1(\RR^n)$ on
the third \(x^2^3\) line.

$$
\begin{aligned}
a &= b \\
c &= x^2^3
\end{aligned}
$$

> $$
> \frac{x}{
> $$

$$ \foo $$

\[
\oops
\]

| a | b |
| - | - |
| $x$ | $y$ |
| $\cell$ | 2 |

~~~math
x
\fence
~~~

Code ${'`$\\code$`'} is not math. See [^1].
Nor is https://example.com/$\link$ but ^[this $\aside$] is.

[^1]: Foot $\note$
`

test('broken formulas come with the reason and the line of the mistake', () => {
  const lines = note.split('\n')
  const found = brokenFormulas('', note, macros)
  for (const { line, source } of found) assert.ok(lines[line - 1].includes(source), line + ' ' + source)
  assert.deepEqual(
    found.map(({ line, reason }) => [line, reason]),
    [
      [1, 'Unknown command \\bad'],
      [4, 'Unknown command \\RR'],
      [5, 'Double superscript'],
      [10, 'Double superscript'],
      [15, 'Missing } or argument'],
      [18, 'Unknown command \\foo'],
      [21, 'Unknown command \\oops'],
      [27, 'Unknown command \\cell'],
      [31, 'Unknown command \\fence'],
      [37, 'Unknown command \\note'],
      [35, 'Unknown command \\aside'],
    ],
  )
})

// The check reads notes with its own parser. It has to agree with the preview.
test('the check finds exactly the formulas that the preview cannot render', () => {
  const html = renderer(macros)(note)
    .map((block) => block.html)
    .join('')
  assert.equal(brokenFormulas('', note, macros).length, html.match(/math-error/g)?.length)
})

test('only new or changed formulas are reported, each one once', () => {
  assert.deepEqual(brokenFormulas(note, 'Moved up\n\n' + note, macros), [])
  assert.deepEqual(brokenFormulas(note, note + '\n$\\new$ and $\\new$ again', macros), [
    { line: note.split('\n').length + 1, source: '\\new', reason: 'Unknown command \\new' },
  ])
})

test('the macros from the settings count as defined', () => {
  assert.equal(brokenFormulas('', '$\\Var X$', macros).length, 1)
  assert.deepEqual(brokenFormulas('', '$\\Var X$', macros + '\n\\Var = \\operatorname{Var}'), [])
})

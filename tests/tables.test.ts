import { test } from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import { brokenFormulas } from '../src/render/mathCheck.ts'
import { renderer } from '../src/render/render.ts'
import { mathInTables } from '../src/render/tables.ts'

const draw = renderer('')
const html = (text: string) => draw(text).map((block) => block.html)
/** The cells of a row, and what the same text looks like outside a table. */
function check(row: string, texts: string[], quote = '') {
  const lines = [texts.map(() => 'x').join(' | '), texts.map(() => '---').join(' | '), row, '', 'End']
  const [table, end] = html(lines.map((line) => quote + line).join('\n'))
  const cells = Array.from(table.matchAll(/<td>(.*?)<\/td>/gs), ([, cell]) => cell)
  const [, ...expected] = html(['Start', ...texts].join('\n\n'))
  assert.deepEqual(
    cells.map((cell) => `<p>${cell}</p>\n`),
    expected,
    row,
  )
  return end ?? table
}

test('formulas with bars look the same in a table as in the text', () => {
  check(String.raw`| $L^2$ | $\|f\|_2$ | $|x|$ |`, ['$L^2$', String.raw`$\|f\|_2$`, '$|x|$'])
  check(String.raw`$|a|$ and $|b|$ | \(|c| + \|d\|\)`, ['$|a|$ and $|b|$', String.raw`\(|c| + \|d\|\)`])
  const norm = String.raw`$\left(\int |f|^p\right)^{1/p}$`
  check(`| ${norm} | **$|x|$** |`, [norm, '**$|x|$**'])
  check(String.raw`| $\text{a $ | b}$ | c |`, [String.raw`$\text{a $ | b}$`, 'c'])
  check('| ``` $|x|$ `` | c |', ['``` $|x|$ ``', 'c'])
  assert.match(check('| $|x|$ | y |', ['$|x|$', 'y'], '> '), /End/)
})

test('formulas with bars can stand in the head of a table', () => {
  const [table] = html('| $|x|$ | y |\n| - | - |\n| 1 | 2 |')
  assert.equal(table.match(/<th>/g)?.length, 2)
  assert.doesNotMatch(table, /\$/)
})

test('other bars still end a cell of a table', () => {
  check('| $5 | $6 |', ['$5', '$6'])
  check('| 5$ | 6$ |', ['5$', '6$'])
  check('| a $ | $ b |', ['a $', '$ b'])
  check('| `$` | `$` |', ['`$`', '`$`'])
  check(String.raw`| \$a | b\$ | c |`, [String.raw`\$a`, String.raw`b\$`, 'c'])
  check(String.raw`| costs $5 | a \| b | $x$ |`, ['costs $5', 'a | b', '$x$'])
})

test('formulas below a table are left alone', () => {
  const [, text] = html('| a | b |\n| - | - |\n| 1 | 2 |\n\n$|x|$')
  assert.equal(text, html('$|x|$')[0])
})

test('a formula with bars in a table counts as one for the agent, too', () => {
  const table = (formula: string) => `| a | b |\n| - | - |\n| $|x|$ | ${formula} |`
  assert.deepEqual(brokenFormulas('', table(String.raw`$\|f\|$`), ''), [])
  const [broken] = brokenFormulas('', table(String.raw`$|\foo|$`), '')
  assert.deepEqual([broken.line, broken.source], [3, String.raw`|\foo|`])
})

test('a long note with many bars or tables is read quickly', () => {
  const start = performance.now()
  html(('a | b $x$\n' + '-'.repeat(2000) + 'x\n').repeat(200) + '| `$ '.repeat(3000))
  // The rule alone, since formulas in ordinary text have a rule of their own.
  const md = new MarkdownIt().use(mathInTables)
  const table = '| a | b |\n| - | - |\n'
  md.parse(table + '| ' + '\\( '.repeat(80000) + '|', {})
  md.parse(('Some text. '.repeat(60) + '\n\n' + table + '| $|x|$ | y |\n\n').repeat(3000), {})
  md.parse('| | |\n'.repeat(8000), {})
  assert.ok(performance.now() - start < 2000)
})

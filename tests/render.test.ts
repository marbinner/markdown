import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderer } from '../src/render.ts'
import { sample } from '../src/sample.ts'

const render = renderer('\\R = \\mathbb{R}')
const html = (s: string) =>
  render(s)
    .map((t) => t.html)
    .join('')
test('renders equations, macros, tables and footnotes', () => {
  assert.equal(render(sample).filter((t) => t.html.includes('katex-display')).length, 3)
  assert.doesNotMatch(html(sample), /math-error/)
  const output = html('Test $x$ and \\(y\\) [^1]\n\n| a | b |\n| - | - |\n| 2 | 3 |\n\n[^1]: note')
  assert.equal(output.match(/class="katex"/g)?.length, 2)
  assert.match(output, /<table>/)
  assert.match(output, /footnote-ref/)
})
test('private note markup cannot load external images or inject active content', () => {
  const result = html(
    '<script>alert(1)</script>\n\n![x](https://outside.test/a.png)\n\n[x](javascript:alert(1))\n\n$\\htmlClass{foo}{x}$',
  )
  assert.doesNotMatch(result, /<script|<img|href="javascript|class="foo"/)
  assert.match(result, /Image: x/)
})
test('a half-written formula preserves surrounding paragraphs', () => {
  const result = html('top\n\n$\\frac{x}{$\n\nbottom')
  assert.match(result, /math-error/)
  assert.match(result, /bottom/)
})

test('live blocks cover complete source ranges and skip generated footnotes', () => {
  const blocks = render('# Heading\n\nfirst with [^a]\nsecond\n\n$$\nx^2\n$$\n\n[^a]: hello')
  assert.deepEqual(
    blocks.filter((b) => b.endLine !== undefined).map((b) => [b.line, b.endLine]),
    [
      [0, 1],
      [2, 4],
      [5, 8],
    ],
  )
})

test('outline follows real Markdown headings and keeps source lines', () => {
  const blocks = render(
    [
      '# Hello **world**',
      '## [Read me](notes.md) and `code`',
      '',
      '~~~md',
      '# Fenced',
      '~~~',
      '',
      '> # Quoted',
      '',
      'A section',
      '----------',
      '',
      '#### Later ###',
    ].join('\n'),
  )
  assert.deepEqual(
    blocks.flatMap((b) => b.heading ?? []),
    [
      { title: 'Hello world', level: 1, line: 1 },
      { title: 'Read me and code', level: 2, line: 2 },
      { title: 'A section', level: 2, line: 10 },
      { title: 'Later', level: 4, line: 13 },
    ],
  )
})

test('draft math stays out of exports and ordinary code never gets speculative math', () => {
  const block = render('$$\n\\frac{n}{')[0]
  assert.match(block.math?.preview ?? '', /katex-display/)
  assert.doesNotMatch(block.html, /katex-display|square/)
  assert.equal(render('~~~txt\n$$\nx_\n~~~')[0].math, undefined)
  assert.equal(render('$$\nx^2\n$$')[0].math?.open, false)
})

test('a draft ends at the last typed line and keeps its literal source safe for export', () => {
  const text = '$$\nx < y\n## Next\n\n$$\nz\n$$'
  const [draft, heading, equation] = render(text, { line: 0, endLine: 2 })
  assert.equal(draft.html, '<pre>$$\nx &lt; y</pre>')
  assert.match(draft.math?.preview ?? '', /katex-display/)
  assert.equal(heading.heading?.line, 3)
  assert.equal(equation.math?.open, false)
  const code = '~~~txt\n$$\nx < y\n~~~'
  assert.deepEqual(render(code, { line: 1, endLine: 3 }), render(code))
})

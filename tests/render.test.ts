import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentRenderer, renderer } from '../src/render/render.ts'
import { sample } from '../src/notebook/sample.ts'

const render = renderer('\\R = \\mathbb{R}')
const html = (s: string) =>
  render(s)
    .map((t) => t.html)
    .join('')
test('renders equations, macros, tables and footnotes', () => {
  assert.equal(render(sample(true)).filter((t) => t.html.includes('katex-display')).length, 3)
  assert.doesNotMatch(html(sample(true)), /math-error/)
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
test('labels like (c) stay literal while dashes, ellipses and quotes are typeset', () => {
  assert.equal(
    html('Prove (a), (b) and (c). *Part (R)* -- "see (tm)"...').trim(),
    '<p>Prove (a), (b) and (c). <em>Part (R)</em> – “see (tm)”…</p>',
  )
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

test('numbered sections track six levels, siblings, skipped levels and Markdown syntax', () => {
  const text = [
    '# Part **one**',
    '## Topic',
    '### Item',
    '#### Case',
    '##### Note',
    '###### Detail',
    '### Sibling',
    '## Next',
    '> # Quoted',
    '',
    '~~~md',
    '# Example',
    '$$fake$$',
    '~~~',
    '',
    '# Part two',
    '### Jump',
    '## Another',
    '',
    'Section',
    '-------',
  ].join('\n')
  const blocks = documentRenderer()({ text, macros: '', numbered: true })
  const sections = blocks.flatMap((b) => b.heading ?? [])
  assert.deepEqual(
    sections.map((h) => h.number),
    [
      '1',
      '1.1',
      '1.1.1',
      '1.1.1.1',
      '1.1.1.1.1',
      '1.1.1.1.1.1',
      '1.1.2',
      '1.2',
      '2',
      '2.1',
      '2.2',
      '2.3',
    ],
  )
  assert.equal(sections[0].title, 'Part one')
  assert.match(blocks[0].html, /<h1><span class="section-number">1<\/span> Part <strong>one<\/strong>/)
  assert.equal(blocks.filter((b) => b.html.includes('section-number')).length, sections.length)
  assert.ok(blocks.every((b) => !b.html.includes('equation-number')))
})

test('display numbers are per document, outside the formula cache, and respect manual tags', () => {
  const run = documentRenderer()
  const input = {
    text: [
      '$$x$$',
      '# Heading',
      'Inline $x$ and \\(x\\).',
      '',
      '$$',
      'x',
      '$$',
      '## More',
      '$$y \\tag{A}$$',
      '\\[x\\]',
      '~~~tex',
      '$$x$$',
      '~~~',
      '$$x$$',
    ].join('\n'),
    macros: '',
    numbered: true,
  }
  const result = run(input)
  assert.deepEqual(
    result.flatMap((b) => b.math?.number ?? []),
    [1, 2, 3, 4],
  )
  const html = result.map((b) => b.html).join('')
  assert.deepEqual(
    [...html.matchAll(/class="equation-number">\((\d+)\)/g)].map((m) => m[1]),
    ['1', '2', '3', '4'],
  )
  assert.match(html, /class="katex-tag"/)
  assert.equal(run({ ...input, text: '$$x$$' })[0].math?.number, 1)
  assert.deepEqual(run({ ...input, numbered: false }), renderer('')(input.text))
  assert.deepEqual(run(input), result)
})

test('unfinished display drafts do not consume numbers or add speculative markup to exports', () => {
  const [draft, heading, equation] = documentRenderer()({
    text: '$$\nx < y\n## Next\n\n$$\nz\n$$',
    macros: '',
    numbered: true,
    draft: { line: 0, endLine: 2 },
  })
  assert.equal(draft.html, '<pre>$$\nx &lt; y</pre>')
  assert.equal(draft.math?.number, undefined)
  assert.equal(heading.heading?.number, '1')
  assert.equal(equation.math?.number, 1)
})

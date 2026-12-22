import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MarkdownIt } from 'markdown-it'
import { syntaxes } from '../src/plugins/syntax.ts'
import { plugins } from '../src/plugins/index.ts'
import { brokenFormulas } from '../src/render/mathCheck.ts'
import { documentRenderer, renderer } from '../src/render/render.ts'

const all = Object.keys(syntaxes)
const html = (text: string, plugins: string[] = all) =>
  renderer(
    '',
    plugins,
  )(text)
    .map((block) => block.html)
    .join('')

test('everything listed for the renderer belongs to a plugin', () => {
  const ids = new Set(plugins.map(({ id }) => id))
  for (const id of all) assert.ok(ids.has(id), id)
})

test('rules apply only while their plugin is on', () => {
  const render = documentRenderer()
  const input = { text: '- [ ] a\n\n> [!note]\n> b', macros: '' }
  const draw = (plugins?: string[]) =>
    render({ ...input, plugins })
      .map((block) => block.html)
      .join('')
  const plain = draw()
  assert.match(plain, /\[ \] a[^]*<blockquote>[^]*\[!note\]/)
  assert.match(draw(['tasks']), /task-box[^]*<blockquote>/)
  assert.match(draw(['tasks', 'theorems']), /task-box[^]*callout/)
  // Plugins that do not add to Markdown, or are unknown, change nothing.
  assert.equal(draw(['outline', 'toString']), plain)
  assert.equal(draw([]), plain)
})

test('a rule that throws leaves out its plugin and nothing else', (t) => {
  const report = t.mock.method(console, 'error', () => {})
  const oops = () => {
    throw new Error('Oops')
  }
  const text = '# Title $x$\n\n- [ ] $\\bad$\n\n> [!lemma]\n> b'
  const expected = html(text)
  for (const broken of [
    oops,
    (md: MarkdownIt) => void md.core.ruler.push('broken', oops),
    (md: MarkdownIt) => void (md.renderer.rules.heading_close = oops),
  ]) {
    syntaxes.broken = broken
    t.after(() => delete syntaxes.broken)
    assert.equal(html(text, ['tasks', 'broken', 'theorems', 'front-matter']), expected)
    assert.match(String(report.mock.calls.at(-1)!.arguments[0]), /broken/)
    assert.equal(brokenFormulas('', text, '', [...all, 'broken']).length, 1)
  }
  // Two broken ones are too many to tell apart. The note is still there.
  syntaxes.worse = oops
  t.after(() => delete syntaxes.worse)
  assert.equal(html(text, [...all, 'broken', 'worse']), html(text, []))
})

test('the formula check reads the same formulas as the preview', () => {
  const text = [
    '---',
    'title: $\\front$ matter',
    '---',
    '',
    '> [!theorem] On $\\name$ \\label{a}',
    '> and $\\body$',
    '>',
    '> $$',
    '> \\display',
    '> $$',
    '',
    '- [x] $\\task$',
    '',
    '> [!proof]',
    '>',
    '> By $\\later$',
  ].join('\n')
  assert.deepEqual(
    brokenFormulas('', text, '', all).map(({ line, source }) => [line, source]),
    [
      [5, '\\name'],
      [6, '\\body'],
      [9, '\\display'],
      [12, '\\task'],
      [16, '\\later'],
    ],
  )
  assert.equal(html(text).match(/math-error/g)?.length, 5)
})

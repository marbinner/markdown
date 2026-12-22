import assert from 'node:assert/strict'
import { test } from 'node:test'
import { align, withMarks } from '../src/editor/align.ts'

const { raw } = String

/** The source of a part of the rendered text. */
function sourceOf(rendered: string, source: string, part: string, after = 0) {
  const spans = align(rendered, source)
  const at = rendered.indexOf(part, after)
  return source.slice(spans[at].from, spans[at + part.length - 1].to)
}

test('repeated words and formulas are matched in order', () => {
  const source = raw`Let $x$ be the limit. The *limit* $x$ is the limit of $x$.`
  const rendered = 'Let x be the limit. The limit x is the limit of x.'
  const spans = align(rendered, source)
  for (const word of [/limit/g, /\bx\b/g, /the/gi]) {
    const shown = Array.from(rendered.matchAll(word), ({ index }) => spans[index].from)
    const written = Array.from(source.matchAll(word), ({ index }) => index)
    assert.deepEqual(shown, written)
  }
})

test('quotes, dashes, dots, escapes and entities stand for their source', () => {
  const source = raw`It's "so" -- or --- not... \*here\* & &copy; R&amp;D`
  const rendered = 'It’s “so” – or — not… *here* & © R&D'
  assert.equal(sourceOf(rendered, source, 'It’s'), "It's")
  assert.equal(sourceOf(rendered, source, '“so”'), '"so"')
  assert.equal(sourceOf(rendered, source, '–'), '--')
  assert.equal(sourceOf(rendered, source, '—'), '---')
  assert.equal(sourceOf(rendered, source, 'not…'), 'not...')
  assert.equal(sourceOf(rendered, source, '*here*'), raw`\*here\*`)
  assert.equal(sourceOf(rendered, source, '& ©'), '& &copy;')
  assert.equal(sourceOf(rendered, source, 'R&D'), 'R&amp;D')
})

test('text that never shows is not mistaken for text that does', () => {
  const link = 'A [map](the/map.md "the map") and the map'
  assert.equal(align('A map and the map', link).at(-1)!.to, link.length)
  assert.equal(sourceOf('A map and the map', link, 'and the map'), 'and the map')
  const code = '```python\npython = 1\n```'
  assert.equal(align('python = 1\n', code)[0].from, code.indexOf('python ='))
  const list = '1. 1 is odd\n2. 2 is even'
  assert.equal(align('\n1 is odd\n2 is even\n', list)[1].from, 3)
  const table = '| a | b |\n| - | - |\n| b | a |'
  assert.equal(sourceOf('\na\nb\n\nb\na\n', table, 'b\na', 5), 'b | a')
})

test('a long list is matched quickly and completely', () => {
  const words = Array.from({ length: 3000 }, (_, i) => `the item ${i} of the list`)
  const source = words.map((text) => `- *${text}*`).join('\n')
  const rendered = '\n' + words.join('\n') + '\n'
  // Time on the processor, so that a busy machine does not matter.
  const start = process.cpuUsage()
  const spans = align(rendered, source)
  assert.ok(process.cpuUsage(start).user < 1000_000)
  for (const [i, { from }] of spans.entries())
    if (rendered[i].trim()) assert.equal(source[from], rendered[i])
  assert.equal(sourceOf(rendered, source, words[2999]), words[2999])
})

test('a selection includes both marks or none', () => {
  function select(source: string, first: string, last: string) {
    const span = { from: source.indexOf(first), to: source.indexOf(last) + last.length }
    const { from, to } = withMarks(source, span)
    return source.slice(from, to)
  }
  const text = 'A *slanted word* and **bold** or `code` in [a link](x.md) here'
  assert.equal(select(text, 'slanted', 'and'), '*slanted word* and')
  assert.equal(select(text, 'A', 'word'), 'A *slanted word*')
  assert.equal(select(text, 'word', 'bold'), 'word* and **bold**')
  assert.equal(select(text, 'code', 'a link'), '`code` in [a link](x.md)')
  assert.equal(select(text, 'a link', 'here'), '[a link](x.md) here')
  // The words themselves are enough.
  assert.equal(select(text, 'slanted', 'word'), 'slanted word')
  assert.equal(select(text, 'a link', 'a link'), 'a link')
  assert.equal(select(text, 'and', ' or'), 'and **bold** or')
})

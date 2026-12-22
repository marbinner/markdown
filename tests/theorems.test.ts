import assert from 'node:assert/strict'
import { test } from 'node:test'
import { labelLine } from '../src/notebook/links.ts'
import { renderer } from '../src/render/render.ts'

const render = renderer('', ['theorems'])
const draw = (text: string, numbered = true) => render(text, undefined, numbered)
const html = (text: string, numbered = true) =>
  draw(text, numbered)
    .map((block) => block.html)
    .join('')
const names = (text: string, numbered = true) =>
  [...html(text, numbered).matchAll(/<span class="callout-name">(.*?)<\/span>/g)].map(([, name]) =>
    name.replace(/<[^>]*>/g, '').trim(),
  )

test('theorems share one count, while proofs, remarks and notes only have a name', () => {
  const text = [
    '> [!theorem] Fatou\n> Text',
    '> [!Lemma]\n> Text',
    '> [!proof]\n> Text',
    '> [!REMARK]\n> Text',
    '> > [!definition] *Nested*\n> > Text',
    '- > [!axiom]\n  > Text',
    '> [!open question]- Sharp?\n> Text',
    '> [!lemma] (Zorn)\n> Text',
  ].join('\n\n')
  assert.deepEqual(names(text), [
    'Theorem 1 (Fatou).',
    'Lemma 2.',
    'Proof.',
    'Remark.',
    'Definition 3 (Nested).',
    'Axiom 4.',
    'Open question (Sharp?).',
    'Lemma 5 (Zorn).',
  ])
  assert.deepEqual(names(text, false).slice(0, 3), ['Theorem (Fatou).', 'Lemma.', 'Proof.'])
  assert.ok(draw(text).every(({ heading }) => !heading))
})

test('the name runs into the first words, or stands alone above anything else', () => {
  const name = '<p>\\s*<span class="callout-name"><strong>Note</strong>. </span>'
  assert.match(html('> [!note]\n> a\n> b\n>\n> c'), RegExp(name + 'a\\nb</p>\\s*<p>c</p>'))
  assert.match(html('> [!note]\n>\n> a\n>\n> b'), RegExp(name + 'a</p>\\s*<p>b</p>'))
  assert.match(html('> [!note]\n> - a'), RegExp(name + '</p>\\s*<ul>'))
  assert.match(html('> [!note]'), RegExp(name + '</p>\\s*</div>'))
})

test('other quotes stay quotes', () => {
  for (const text of [
    '>',
    '> Text',
    '> # [!note]',
    '> [!note](a.md)',
    '> [!note]: x',
    '> Text\n>\n> [!note]\n> b',
    '> ```\n> [!note]\n> ```',
    '> [!]\n> a',
    '> [!"><script>]\n> a',
  ])
    assert.equal(html(text), renderer('')(text)[0]?.html ?? '', text)
})

test('a label names the number of a theorem, and references lead to it', () => {
  const text = [
    'See \\ref{thm:fatou}, \\ref{rem} and $x_{\\ref{eq}}$.',
    '> [!theorem] Fatou \\label{thm:fatou}\n> Then\n>\n> $$a \\label{eq}$$',
    '> [!theorem] Again \\label{thm:fatou}\n> Text',
    '> [!remark] \\label{rem}\n> Text',
    '> [!proof] of Theorem \\ref{thm:fatou}\n> $$b$$',
    '$$c$$',
  ].join('\n\n')
  const result = html(text)
  assert.match(result, /href="#equation:thm:fatou">1<\/a>/)
  assert.match(result, /href="#equation:rem">rem<\/a>/)
  assert.match(result, /href="#equation:eq"[^>]*>.*?1/)
  assert.equal(result.match(/id="equation:thm:fatou"/g)?.length, 1)
  assert.doesNotMatch(result, /\\label\{(?:thm|rem)/)
  assert.deepEqual(names(text), [
    'Theorem 1 (Fatou).',
    'Theorem 2 (Again).',
    'Remark.',
    'Proof of Theorem 1.',
  ])
  // Equations inside keep the count of the note, and following finds the title.
  assert.deepEqual(
    [...result.matchAll(/class="equation-number">\((\d)\)/g)].map(([, number]) => number),
    ['1', '2', '3'],
  )
  assert.equal(labelLine(text, 'thm:fatou'), 3)
})

test('a proof ends with one box, next to its last words', () => {
  const box = '<span class="proof-end"[^>]*></span>'
  assert.match(html('> [!proof]\n> a\n>\n> b'), RegExp('b' + box + '</p>'))
  assert.match(html('> [!proof]\n> - a\n> - b'), RegExp('b' + box + '</li>'))
  assert.match(html('> [!proof]\n> a\n>\n> | b |\n> | - |'), RegExp('</table>\\s*' + box))
  assert.match(html('> [!proof]\n> $$a$$'), RegExp('</div>' + box + '</div>'))
  assert.equal(html('> [!proof]\n> a\n>\n> > [!lemma]\n> > b').match(/proof-end/g)?.length, 1)
  assert.doesNotMatch(html('> [!lemma]\n> a'), /proof-end/)
})

test('an open equation has a preview while typing, also below the first words', () => {
  function drafts(text: string) {
    return draw(text)[0].nested?.map(({ line, endLine, open }) => [line, endLine, open])
  }
  assert.deepEqual(drafts('> [!theorem] Name\n> $$\n> x^2'), [[1, 3, true]])
  assert.deepEqual(drafts('> [!theorem] Name\n> Let $x$. Then\n>   $$\n> x^2\n> y'), [[2, 5, true]])
  assert.deepEqual(drafts('> [!theorem] Name\n> $$a$$\n> $$b'), [
    [1, 2, false],
    [2, 3, true],
  ])
  assert.equal(drafts('> [!theorem] Name\n> Costs $$ and more'), undefined)
  assert.equal(drafts('> [!theorem] Name\n> $$a\n> $$ b'), undefined)
})

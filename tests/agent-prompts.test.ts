import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillPrompt, savedPrompts } from '../src/agent/prompts.ts'
import type { Note } from '../src/notebook/notebook.ts'

const notebook = (texts: Record<string, string>) =>
  new Map<string, Note>(
    Object.entries(texts).map(([path, text]) => [
      path,
      { path, text, cursor: 0, deleted: path.includes('Gone') },
    ]),
  )

test('notes in Prompts become commands described by their first sentence', () => {
  const prompts = savedPrompts(
    notebook({
      'Prompts/Proof/From sketch.md': '\nTurn this sketch into a proof:\n\n{{selection}}\n',
      'Prompts/Check derivation.md': '# Check derivation\n\n- Check each step of {{selection}}.',
      'Prompts/Title only.md': '# Find the definition\n\n{{selection}}',
      'Prompts/Selection only.md': '{{selection}}',
      'Prompts/Empty.md': ' \n',
      'Prompts/Gone.md': 'Deleted',
      'Notes/Prompts/Other.md': 'Not a prompt',
      'Prompts.md': 'Not a prompt',
    }),
  )
  assert.deepEqual(
    prompts.map(({ command, label }) => [command, label]),
    [
      ['/check-derivation', 'Check each step of the selection.'],
      ['/proof/from-sketch', 'Turn this sketch into a proof:'],
      ['/selection-only', 'Saved prompt'],
      ['/title-only', 'Find the definition'],
    ],
  )
  assert.equal(prompts[1].text, 'Turn this sketch into a proof:\n\n{{selection}}')
})

test('the selection lands in a prompt exactly as written, dollar signs included', () => {
  const math = "$$\n\\int f\\,d\\mu\n$$ and $&, $1, $'"
  const filled = fillPrompt('Check {{selection}}\nand {{ Selection }} again.', math)
  assert.equal(filled.text, 'Check ' + math + '\nand ' + math + ' again.')
  assert.equal(filled.missing, false)
  assert.equal(filled.caret, filled.text.length)
})

test('without a selection the caret waits where the text belongs', () => {
  assert.deepEqual(fillPrompt('Check {{selection}} now.'), {
    text: 'Check  now.',
    missing: true,
    caret: 6,
  })
  assert.deepEqual(fillPrompt('Summarize.'), { text: 'Summarize.', missing: false, caret: 10 })
})

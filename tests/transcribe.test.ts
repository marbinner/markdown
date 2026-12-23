import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tidy, transcriptionPrompt } from '../src/agent/transcribe.ts'
import { registerPlugins } from '../src/core/commands.ts'
import { settings } from '../src/core/config.ts'
import { plugins } from '../src/plugins/index.ts'

registerPlugins(plugins)

test('an answer keeps its text and loses its wrapping', () => {
  assert.equal(tidy('\n```markdown\nLet $x$.\n\n```js\n1\n```\n```\n'), 'Let $x$.\n\n```js\n1\n```')
  assert.equal(tidy('One\r\n\r\n\r\n\r\nTwo \n  \n'), 'One\n\nTwo')
  const text = 'Let $x$ be [?].\n\n> [!proof]\n> $$\n> a \\\\[2pt] b\n> $$'
  assert.equal(tidy(text), text)
})

test('formulas get dollars, whichever marks the model prefers', () => {
  assert.equal(tidy('Let \\( x \\) and \\(y\\) be.'), 'Let $x$ and $y$ be.')
  assert.equal(tidy('So\n\n\\[\nx = 1\n\\]\n\nand'), 'So\n\n$$\nx = 1\n$$\n\nand')
  assert.equal(tidy('> \\[x\\]'), '> $$x$$')
  // Not a mark, but the end of a line in a matrix.
  assert.equal(tidy('$$\na \\\\[4pt]\nb\n$$'), '$$\na \\\\[4pt]\nb\n$$')
})

test('the model learns the rules, the macros and how theorems look here', () => {
  settings.macros = ['\\R = \\mathbb{R}', '\\e = \\varepsilon']
  settings.plugins = { ...settings.plugins, theorems: true }
  const prompt = transcriptionPrompt()
  assert.match(prompt, /Never solve, continue, correct, complete/)
  assert.match(prompt, /Write \[\?\] in place of every word or symbol that you cannot read/)
  assert.match(prompt, /no others:\n\\R = \\mathbb\{R\}\n\\e = \\varepsilon$/)
  assert.match(prompt, /> \[!theorem\] Fatou/)
  settings.plugins = { ...settings.plugins, theorems: false }
  settings.macros = []
  assert.doesNotMatch(transcriptionPrompt(), /\[!theorem\]|macros/)
})

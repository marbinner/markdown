import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PluginEditor } from '../src/core/pluginEditor.ts'
import { pluginHost } from '../src/core/pluginHost.ts'
import { cleanMessage, cleanStack, explain, isBug } from '../src/core/problems.ts'

const home = 'https://example.org/markdown/'
const secrets = {
  names: ['Algebra/Secret lemma.md', 'Diary.md', 'someone/private-notes'],
  text: 'Let G be a finite group.\n\nThen $x^2 = 1$ holds and salary is 100.',
}
const clean = (error: unknown) => cleanMessage(error, secrets, home)

test('messages from the browser keep names from the code and nothing from a note', () => {
  const cases: [Error, string][] = [
    [
      new TypeError("Cannot read properties of undefined (reading 'length')"),
      "Cannot read properties of undefined (reading 'length')",
    ],
    [
      new TypeError('can\'t access property "length", row is undefined'),
      "can't access property 'length', row is undefined",
    ],
    [
      new TypeError("undefined is not an object (evaluating 'row.length')"),
      "undefined is not an object (evaluating 'row.length')",
    ],
    [
      new RangeError('Invalid position 12 in document of length 10'),
      'Invalid position 12 in document of length 10',
    ],
    // Any other note could be the source of these.
    [
      new TypeError("Cannot use 'in' operator to search for 'x' in Every compact space"),
      'Cannot use … operator to search for …',
    ],
    [
      new TypeError("Cannot assign to read only property 'x1' of string 'Compactness'"),
      "Cannot assign to read only property 'x1' of string …",
    ],
    // The same word is in the note, so it may come from there.
    [
      new TypeError("Cannot read properties of undefined (reading 'salary')"),
      'Cannot read properties of undefined (reading …)',
    ],
    [
      new TypeError("Cannot create property 'x1' on string 'Let G be a finite group.'"),
      "Cannot create property 'x1' on string …",
    ],
    [
      new TypeError("Cannot use 'in' operator to search for 'a' in Let G be a finite group."),
      'Cannot use … operator to search for …',
    ],
  ]
  for (const [error, expected] of cases) assert.equal(clean(error), expected)
})

test('no message lets note text, names, addresses, keys or formulas through', () => {
  const messages = [
    'Could not move Algebra/Secret lemma.md',
    'Secret lemma is open in another window',
    'Could not find Another note/That was deleted.md here',
    'Could not write to someone/private-notes today',
    'KaTeX parse error: Expected EOF at position 5: x^2 = 1',
    'Unexpected token, "Let G be a finite group" is not valid JSON',
    'Cannot parse Let G be a finite group',
    'Cannot parse line x^2 = 1 of it',
    'Unterminated “Diary entry',
    'Selector \'[data-path="Algebra/"]\' failed',
    'GET https://api.github.com/repos/someone/private-notes/contents/Diary.md failed',
    'Rejected sk-or-v1-0123456789abcdef and ghp_abc',
    'Rejected 0123456789abcdef0123456789abcdef0123456789',
    'Cannot parse salary',
    'Cannot parse line finite group',
    'Prompt was: tell me about my salary',
  ]
  const leaks =
    /secret|lemma|algebra|another note|deleted|private-notes|someone|x\^2|finite|group|diary|sk-|ghp_|0123|salary/i
  for (const message of messages)
    for (const Type of [Error, TypeError]) {
      if (Type === TypeError && /KaTeX|Prompt/.test(message)) continue // Never from a browser.
      assert.doesNotMatch(clean(new Type(message)), leaks, message)
    }
  assert.equal(clean('Could not start. No room for clash'), 'Could not start. No room for clash')
  assert.equal(
    clean(new TypeError(`Failed to fetch dynamically imported module: ${home}assets/chat-Ab12.js?t=1`)),
    'Failed to fetch dynamically imported module',
  )
  assert.ok(clean('word '.repeat(5000)).length <= 200)
})

test('a stack names places in the app and nothing else', () => {
  const chrome = `Error: Let G be a finite group
    at Diary (https://elsewhere.org/x.js:1:2)
    at Object.run (${home}assets/index-Ab1.js:12:345)
    at async ${home}assets/chat-Cd2.js?t=5:3:4
    at chrome-extension://abc/content.js:1:1`
  assert.deepEqual(cleanStack({ message: 'Let G be a finite group', stack: chrome }, home), [
    'Object.run index-Ab1.js:12:345',
    'chat-Cd2.js:3:4',
  ])
  const firefox = `run@${home}assets/index-Ab1.js:12:345\n@${home}assets/chat-Cd2.js:3:4\n`
  assert.deepEqual(cleanStack({ stack: firefox }, home), ['run index-Ab1.js:12:345', 'chat-Cd2.js:3:4'])
  assert.deepEqual(cleanStack({}, home), [])
})

test('people read what they can do, not what the browser said', () => {
  assert.match(
    explain(new TypeError("Cannot read properties of undefined (reading 'x')")),
    /problem report/,
  )
  assert.match(explain(new TypeError('Failed to fetch')), /Check your internet connection/)
  assert.match(explain(new TypeError('Importing a module script failed.')), /editor/)
  assert.match(explain(new DOMException('Full', 'QuotaExceededError')), /no space left/)
  assert.equal(explain(new Error('Choose a shorter name.')), 'Choose a shorter name.')
  assert.equal(explain('Stopped'), 'Stopped')
  assert.equal(isBug(new TypeError('Failed to fetch')), false)
  assert.equal(isBug(new TypeError('x is not a function')), true)
})

test('a plugin that breaks tells people what to do instead of what the browser said', (t) => {
  t.mock.method(console, 'error', () => {})
  const messages: string[] = []
  const plugin = {
    id: 'outline',
    label: 'Outline',
    description: '',
    start() {
      throw new TypeError("Cannot read properties of undefined (reading 'x')")
    },
  }
  pluginHost({
    plugins: [plugin],
    enabled: () => true,
    editor: () => ({}) as PluginEditor,
    extend: () => {},
    notify: (text) => messages.push(text),
  }).update()
  assert.deepEqual(messages, ['Outline could not start. Reload the page, or turn it off with :plugins.'])
})

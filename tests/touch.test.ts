import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EditorState } from '@codemirror/state'
import { defaults, parseSettings } from '../src/core/settings.ts'
import { registerPlugins } from '../src/core/commands.ts'
import { plugins } from '../src/plugins/index.ts'
import { nextHeading, toggleList } from '../src/plugins/touch-keys/keys.ts'

registerPlugins(plugins)

/** The cursor is at |. Two of them select the text in between. */
function state(text: string) {
  const anchor = text.indexOf('|')
  const head = Math.max(anchor, text.lastIndexOf('|') - 1)
  return EditorState.create({
    doc: text.replaceAll('|', ''),
    selection: { anchor, head },
  })
}
function shown({ doc, selection }: EditorState) {
  const { from, to } = selection.main
  const text = doc.toString()
  return text.slice(0, from) + '|' + (from < to ? text.slice(from, to) + '|' : '') + text.slice(to)
}
/** What someone gets by pressing a key again and again. */
function presses(key: typeof nextHeading, text: string, times: number) {
  let now = state(text)
  return Array.from({ length: times }, () => shown((now = key(now).state)))
}

test('a plugin can be on from the start on touch screens only', () => {
  assert.equal(defaults(true).plugins['touch-keys'], true)
  assert.equal(defaults(false).plugins['touch-keys'], false)
  // The same for a config from before the plugin was there.
  assert.equal(parseSettings('{"plugins":{"outline":true}}', true).plugins['touch-keys'], true)
  assert.equal(parseSettings('{"plugins":{"outline":true}}', false).plugins['touch-keys'], false)
  // A choice stays.
  assert.equal(parseSettings('{"plugins":{"touch-keys":false}}', true).plugins['touch-keys'], false)
  assert.equal(parseSettings('{"plugins":{"touch-keys":true}}', false).plugins['touch-keys'], true)
})

test('the heading key goes through the levels and back to text', () => {
  assert.deepEqual(presses(nextHeading, 'One|', 4), ['# One|', '## One|', '### One|', 'One|'])
  assert.deepEqual(presses(nextHeading, '|', 2), ['# |', '## |'])
  assert.deepEqual(presses(nextHeading, 'a\n#### b|', 1), ['a\nb|'])
  // A tag is no heading.
  assert.deepEqual(presses(nextHeading, '#tag|', 1), ['# #tag|'])
  // It takes the place of a list mark and stays in a quote.
  assert.deepEqual(presses(nextHeading, '- a|', 1), ['# a|'])
  assert.deepEqual(presses(nextHeading, '> a|', 1), ['> # a|'])
})

test('the list key makes a list and turns it back into text', () => {
  assert.deepEqual(presses(toggleList, '|', 2), ['- |', '|'])
  assert.deepEqual(presses(toggleList, '|a\n\nb|', 2), ['- |a\n\n- b|', '|a\n\nb|'])
  assert.deepEqual(presses(toggleList, '|a\n- b|', 1), ['- |a\n- b|'])
  assert.deepEqual(presses(toggleList, 'a\n  2. b|', 2), ['a\n  b|', 'a\n  - b|'])
  assert.deepEqual(presses(toggleList, '-1 is odd|', 1), ['- -1 is odd|'])
  assert.deepEqual(presses(toggleList, '## a|', 1), ['- a|'])
  assert.deepEqual(presses(toggleList, '- [x] a|', 1), ['a|'])
  assert.deepEqual(presses(toggleList, '> a|', 2), ['> - a|', '> a|'])
})

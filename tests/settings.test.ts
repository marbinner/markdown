import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, migrate, parseSettings } from '../src/settings.ts'
import { findFiles, grep } from '../src/search.ts'

test('existing preferences migrate without including credentials or app state', () => {
  const storage: Record<string, string> = {
    vim: 'off',
    relative: 'on',
    scrollSync: 'off',
    theme: 'dark',
    layout: 'split',
    size: '17',
    split: '56.48',
    macros: '\\C = \\mathbb{C}',
    wrap: 'off',
    lastNote: 'x.md',
    token: 'never include this',
  }
  const config = migrate({ getItem: (key) => storage[key] ?? null }, false)
  assert.deepEqual(config, {
    ...defaults(false),
    vim: false,
    relativeNumbers: true,
    scrollSync: false,
    theme: 'dark',
    layout: 'split',
    fontSize: 17,
    splitPercent: 56,
    wrap: false,
    macros: [storage.macros],
  })
  assert.deepEqual(parseSettings(JSON.stringify(config), false), config)
})

test('the config accepts partial settings and rejects unknown or unsafe inputs', () => {
  assert.equal(parseSettings('{}', true).vim, false)
  assert.equal(parseSettings('{"keys":{"notes":"l"}}', false).keys.findnote, 'ff')
  for (const value of [
    { token: 'x' },
    { keys: { new: 'f' } },
    { keys: { new: 'ff' } },
    { keys: { notes: '<CR>' } },
    { keys: { typo: 'u' } },
    { fontSize: 4 },
    { layout: 'wrong' },
    { macros: ['bad'] },
    { wrap: 'false' },
    { alignment: 'middle' },
    { editorWidth: 50000 },
    { splitPercent: 80 },
    { keys: null },
  ])
    assert.throws(() => parseSettings(JSON.stringify(value), false))
  assert.throws(() => parseSettings('{"__proto__":{"vim":true}}', false))
})

test('file search ranks basenames and grep keeps individual line matches', () => {
  const notes = ['Plans/Math notes.md', 'Math/notes.md', 'Math.md'].map((path) => ({
    path,
    text: 'first\r\nNext Proof\nproof',
    cursor: 0,
  }))
  assert.equal(findFiles(notes, 'math')[0].path, 'Math.md')
  assert.equal(findFiles(notes, 'plsmth')[0].path, notes[0].path)
  assert.deepEqual(
    grep(notes, 'proof', 2).map((h) => [h.line, h.column]),
    [
      [2, 5],
      [3, 0],
    ],
  )
  assert.equal(grep(notes, '').length, 0)
})

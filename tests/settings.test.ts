import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  defaults,
  migrate,
  parseSettings,
  restoreSettings,
  salvageSettings,
} from '../src/core/settings.ts'
import { findFiles, grep, noteIndex } from '../src/search/search.ts'
import { bindings, commandSearch, registerPlugins } from '../src/core/commands.ts'
import { plugins } from '../src/plugins/index.ts'

registerPlugins(plugins)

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
    lineNumbers: 'relative',
    theme: 'dark',
    layout: 'live',
    fontSize: 17,
    wrap: false,
    macros: [storage.macros],
  })
  assert.deepEqual(parseSettings(JSON.stringify(config), false), config)
})

test('the config accepts partial settings and rejects unknown or unsafe inputs', () => {
  assert.equal(parseSettings('{}', true).vim, false)
  assert.equal(parseSettings('{"keys":{"notes":"l"}}', false).keys.open, 'o')
  for (const value of [
    { token: 'x' },
    { keys: { new: 'f', grepnotes: 'fg' } },
    { keys: { ...defaults(false).keys, new: 'fg' } },
    { lineNumbers: 'invalid' },
    { keys: { notes: '<CR>' } },
    { keys: { typo: 'u' } },
    { fontSize: 4 },
    { font: 'wingdings' },
    { layout: 'wrong' },
    { macros: ['bad'] },
    { wrap: 'false' },
    { alignment: 'middle' },
    { editorWidth: 50000 },
    { keys: null },
    { plugins: { outline: 'on' } },
    { plugins: { typo: true } },
  ])
    assert.throws(() => parseSettings(JSON.stringify(value), false))
  assert.throws(() => parseSettings('{"__proto__":{"vim":true}}', false))
})

test('saved preferences survive a plugin that was removed', () => {
  const saved = JSON.stringify({
    theme: 'dark',
    plugins: { outline: false, retired: true },
    keys: { retired: 'zz', new: 'zn' },
  })
  assert.throws(() => parseSettings(saved, false), /retired/)
  const config = restoreSettings(saved, false)
  assert.equal(config.theme, 'dark')
  assert.equal(config.keys.new, 'zn')
  assert.deepEqual(config.plugins, { ...defaults(false).plugins, outline: false })
  assert.equal(Object.hasOwn(config.keys, 'retired'), false)
})

test('no default key of a new version ever clashes with one that was already chosen', () => {
  for (const [name, key] of Object.entries(bindings))
    // A key can also be the start of another one.
    for (const chosen of new Set([key, key.slice(0, 1), (key + 'x').slice(0, 4)])) {
      const other = name === 'copy' ? 'new' : 'copy'
      if (!key) continue
      const { keys, fontSize } = restoreSettings(
        JSON.stringify({ fontSize: 19, keys: { [other]: chosen } }),
        false,
      )
      assert.deepEqual([fontSize, keys[other], keys[name]], [19, chosen, ''], name + ' ' + chosen)
    }
})

test('one bad preference does not take the others with it', () => {
  const macros = ['\\Z = \\mathbb{Z}']
  const saved = {
    fontSize: 19,
    theme: 'pink',
    macros,
    keys: { new: 'zn', copy: 'zn' },
    plugins: null,
    x: 1,
  }
  assert.throws(() => restoreSettings(JSON.stringify(saved), false))
  assert.deepEqual(salvageSettings(JSON.stringify(saved), false), {
    ...defaults(false),
    fontSize: 19,
    macros,
  })
  for (const text of ['', 'null', '7', '[]', '{"fontSize":']) {
    assert.deepEqual(salvageSettings(text, false), defaults(false))
  }
})

test('the default key of a plugin never displaces one that was already chosen', () => {
  const config = parseSettings('{"keys":{"copy":"m"}}', false)
  assert.equal(config.keys.copy, 'm')
  assert.equal(config.keys.outline, '')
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

test('command search understands modifier separators and the literal plus binding', () => {
  const search = commandSearch(defaults(false).keys)
  for (const [key, action] of [
    ['Ctrl+Shift+Enter', 'trace'],
    ['cmd + shift + f', 'grepnotes'],
    ['⌘Shift+O', 'outline'],
    ['Space +', 'larger'],
    ['space+s', 'open'],
    ['ctrl+k', 'agent'],
  ])
    assert.equal(search(key)[0]?.action.execute, action, key)
})

test('file search keeps original column offsets and invalidates edits and replacements', () => {
  const read = noteIndex()
  const note = { path: 'Topic.md', cursor: 0, text: 'Heading\rİstanbul answer' }
  const indexed = read(note)
  assert.equal(findFiles([note], 'answer', true, read)[0].column, 9)
  assert.equal(grep([note], 'answer', 20, read)[0].line, 2)
  assert.equal(read(note), indexed)
  note.text = 'Other idea'
  assert.equal(findFiles([note], 'answer', true, read).length, 0)
  assert.equal(grep([note], 'idea', 20, read)[0].column, 6)
  const replacement = { ...note, text: 'New answer' }
  assert.equal(findFiles([replacement], 'answer', true, read)[0].column, 4)
})

test('existing layouts and custom bindings survive new live and picker defaults', () => {
  const initial = defaults(false)
  assert.equal(initial.layout, 'live')
  assert.equal(initial.keys.open, 'o')
  assert.equal(initial.keys.live, 'vl')
  const saved = parseSettings(
    JSON.stringify({ layout: 'editor', keys: { notes: 'o', new: 'vlm' } }),
    false,
  )
  assert.equal(saved.layout, 'editor')
  assert.equal(saved.keys.notes, 'o')
  assert.equal(saved.keys.new, 'vlm')
  assert.equal(saved.keys.open, '')
  assert.equal(saved.keys.live, '')
})

test('old preview configurations migrate without losing other settings or custom bindings', () => {
  for (const layout of [
    { layout: 'split' },
    { layout: 'editor', preview: true },
    { layout: 'stack', stackPercent: 58, scrollSync: false },
  ]) {
    const parsed = parseSettings(
      JSON.stringify({
        ...layout,
        previewSide: 'left',
        splitPercent: 52,
        editorWidth: 1040,
        fontSize: 20,
        keys: {
          stack: 'vb',
          zen: 'z',
          preview: 'p',
          split: 'vs',
          flip: 'vf',
          notes: '0',
          findnote: 'f1',
        },
      }),
      false,
    )
    assert.deepEqual(parsed, {
      ...defaults(false),
      layout: 'live',
      editorWidth: 1040,
      fontSize: 20,
      keys: { ...defaults(false).keys, notes: '0', open: 'f1', resetsize: '' },
    })
  }
  assert.equal(
    parseSettings('{"layout":"editor","scrollSync":true,"stackPercent":54}', false).layout,
    'editor',
  )
})

test('old picker shortcuts merge into a single binding and line number preferences survive', () => {
  const saved = parseSettings(
    JSON.stringify({
      keys: { open: 'o', findnote: 'ff', commands: 'a', shortcuts: '?' },
      lineNumbers: true,
      relativeNumbers: false,
    }),
    false,
  )
  assert.deepEqual(saved, { ...defaults(false), lineNumbers: 'absolute' })
  const custom = parseSettings(
    JSON.stringify({
      keys: { open: 'o', findnote: 'fc', commands: 'a', shortcuts: 'xk', export: 'm' },
      lineNumbers: true,
      relativeNumbers: true,
    }),
    false,
  )
  assert.equal(custom.keys.open, 'fc')
  assert.equal(custom.keys.commands, 'xk')
  assert.equal(custom.lineNumbers, 'relative')
  assert.equal(parseSettings('{"lineNumbers":false,"relativeNumbers":true}', false).lineNumbers, 'off')
  assert.deepEqual(parseSettings(JSON.stringify(custom), false), custom)
})

test('Space s opens the picker after upgrading, without stealing custom bindings', () => {
  const parse = (keys: object) => parseSettings(JSON.stringify({ keys }), false).keys
  assert.deepEqual(parse({ open: 'o', sync: 's' }), defaults(false).keys)
  assert.equal(parse({ sync: 'z' }).sync, 'z')
  assert.equal(parse({ open: 's' }).find, '')
  assert.equal(parse({ notes: 'sn' }).find, '')
  assert.equal(parse({ find: '', sync: 's' }).sync, 's')
  assert.throws(() => parse({ find: 's', sync: 's' }))
})

test('file matches include the best line and the precise positions in its snippet', () => {
  const notes = [
    { path: 'Plan.md', text: 'Quantum field\n\n' + 'a'.repeat(99) + ' QNTM FLD' },
    { path: 'Diary.md', text: 'First\r\n😺 Quantum field\nQuantum fields are interesting' },
    { path: 'Qntm fld.md', text: 'qntm fld' },
    { path: 'Noise.md', text: 'q' + 'X'.repeat(200) + 'ntm fld' },
  ].map((n) => ({ ...n, cursor: 0 }))
  // Notes with the words themselves hide those with only the letters.
  const hits = findFiles(notes, '  qNtm fld  ')
  const guesses = findFiles([notes[1], notes[3]], '  qNtm fld  ')
  assert.deepEqual(
    hits.map((h) => [h.path, h.line, h.column]),
    [
      ['Qntm fld.md', undefined, undefined],
      ['Plan.md', 3, 100],
    ],
  )
  assert.deepEqual(
    guesses.map((h) => [h.path, h.line, h.column]),
    [['Diary.md', 2, 3]],
  )
  for (const hit of [hits[1], guesses[0]]) {
    assert.equal(
      hit.positions
        .map((i) => hit.label[i])
        .join('')
        .toLowerCase(),
      'qntm fld',
    )
    const line = notes.find((n) => n.path === hit.path)!.text.split(/\r?\n/)[hit.line! - 1]
    assert.equal(line[hit.column!], hit.label[hit.positions[0]])
  }
  assert.equal(findFiles(notes, 'qntm fld', false).length, 1)
  assert.deepEqual(
    findFiles(notes, '').map((h) => h.path),
    notes.map((n) => n.path),
  )
})

test('an open outline migrates out of the file browser without reopening a hidden one', () => {
  for (const sidebar of [true, false]) {
    const migrated = parseSettings(JSON.stringify({ sidebar, sidebarView: 'outline' }), false)
    assert.equal(migrated.outline, sidebar)
    assert.equal(migrated.sidebar, false)
    assert(!('sidebarView' in migrated))
  }
  const both = parseSettings('{"outline":true,"sidebar":true}', false)
  assert.equal(both.outline, true)
  assert.equal(both.sidebar, true)
})

test('palette aliases work without overriding an existing custom Space p prefix', () => {
  const keys = defaults(false).keys
  assert.equal(keys.palette, 'p')
  const search = commandSearch(keys)
  assert.equal(search('Space p')[0].action.keys[0], 'Space p')
  assert.equal(search('Space p')[0].action.execute, 'commands')
  const migrated = parseSettings('{"keys":{"previous":"pr"}}', false)
  assert.equal(migrated.keys.previous, 'pr')
  assert.equal(migrated.keys.palette, '')
})

test('line numbers and numbered sections have defaults and preserve saved preferences', () => {
  for (const touch of [false, true]) {
    const settings = parseSettings('{}', touch)
    assert.equal(settings.numbered, true)
    assert.equal(settings.lineNumbers, touch ? 'off' : 'relative')
  }
  assert.equal(parseSettings('{"lineNumbers":"absolute"}', false).lineNumbers, 'absolute')
  // Saved as a default that nobody chose.
  assert.equal(parseSettings('{"font":"plex"}', false).font, 'latex')
  assert.equal(parseSettings('{"font":"ibm"}', false).font, 'ibm')
  assert.equal(parseSettings('{"relativeNumbers":false}', false).lineNumbers, 'absolute')
  assert.equal(
    migrate({ getItem: (key) => (key === 'relative' ? 'off' : null) }, false).lineNumbers,
    'absolute',
  )
  assert.equal(parseSettings('{"numbered":false}', false).numbered, false)
  assert.equal(defaults(false).keys.numbered, 'vn')
  const config = parseSettings('{"lineNumbers":"off","keys":{"copy":"vn"}}', false)
  assert.equal(config.numbered, true)
  assert.equal(config.lineNumbers, 'off')
  assert.equal(config.keys.numbered, '')
  assert.equal(config.keys.copy, 'vn')
  assert.throws(() => parseSettings('{"numbered":"true"}', false))
})

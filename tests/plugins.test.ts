import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Extension } from '@codemirror/state'
import { commandSearch, bindings, exNames, normalKeys, registerPlugins } from '../src/core/commands.ts'
import { createEventStream } from '../src/core/events.ts'
import type { Plugin } from '../src/core/plugin.ts'
import type { PluginEditor } from '../src/core/pluginEditor.ts'
import { pluginHost, type Scope } from '../src/core/pluginHost.ts'
import { defaults, parseSettings } from '../src/core/settings.ts'
import { plugins } from '../src/plugins/index.ts'
import { wordCount } from '../src/plugins/word-count/index.ts'

// Loading and registering the real list checks that no plugin touches the page
// while it loads and that names and shortcuts are unique.
registerPlugins(plugins)

test('every plugin describes itself and its default keys fit together', () => {
  for (const { id, label, description } of plugins) {
    assert.match(id, /^[a-z][a-z-]*$/)
    assert.ok(label && description, id)
  }
  // Defaults go through the same conflict check as keys people choose.
  assert.deepEqual(parseSettings(JSON.stringify(defaults(false)), false), defaults(false))
  assert.equal(defaults(false).plugins.spellcheck, false)
  assert.equal(defaults(false).plugins.outline, true)
})

test('plugin commands reach the palette, Vim names and normal-mode keys while they are on', () => {
  const search = commandSearch(bindings)
  for (const [term, command] of [
    ['insert boilerplate', 'template'],
    ['who links here', 'backlinks'],
    ['gf', 'follow'],
  ]) {
    assert.equal(search(term)[0].action.execute, command)
    assert.ok(exNames.has(command))
  }
  assert.equal(normalKeys.get('gf'), 'follow')
  const without = commandSearch(bindings, { ...defaults(false).plugins, links: false })
  assert.ok(!without('').some(({ action }) => action.execute === 'follow'))
  assert.ok(without('').some(({ action }) => action.execute === 'template'))
})

test('a name or shortcut that is already taken is refused', () => {
  const plugin = { id: 'copycat', label: 'Copycat', description: 'Takes names.' }
  const run = () => {}
  for (const [commands, reason] of [
    [{ open: { label: 'Open', run } }, /“open”/],
    [{ fresh: { label: 'Fresh', shortcut: 'Ctrl O', run } }, /“ctrl o”/],
    [{ other: { label: 'Other', vim: 'gf', run } }, /“gf”/],
  ] as const) {
    assert.throws(() => registerPlugins([{ ...plugin, id: 'copycat-' + reason, commands }]), reason)
  }
  assert.throws(() => registerPlugins([wordCount]), /word-count/)
})

// A host with just enough of an editor to see what plugins register.
function fixture(t: TestContext, list: Plugin[]) {
  const events = createEventStream()
  const refuse = new Set<string>()
  const on = new Set(list.filter(({ enabled }) => enabled !== false).map(({ id }) => id))
  const messages: string[] = []
  const items = new Map<string, { textContent: string }>()
  let extensions: Extension[] = []
  const state = { text: '' }
  t.mock.method(console, 'error', () => {})
  const host = pluginHost({
    plugins: list,
    enabled: ({ id }) => on.has(id),
    extend(next) {
      for (const id of refuse)
        if (next.includes(id as unknown as Extension)) throw new Error('No room for ' + id)
      extensions = next
    },
    notify: (text) => messages.push(text),
    editor(scope: Scope) {
      return {
        text: () => state.text,
        on: ((type, listener) => {
          const off = events.on(type, listener)
          scope(off)
          return off
        }) as typeof events.on,
        status(id: string) {
          const item = { textContent: '' }
          items.set(id, item)
          scope(() => items.delete(id))
          return item
        },
      } as unknown as PluginEditor
    },
  })
  return { events, on, messages, items, state, host, refuse, extensions: () => extensions }
}

const change = {
  type: 'document.changed',
  path: 'A.md',
  origin: 'user',
  from: 0,
  to: 0,
  inserted: 1,
  removed: 0,
  rangeCount: 1,
  length: 1,
} as const

test('word count coalesces edits and disappears when it is turned off', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { events, host, items, on, state } = fixture(t, [wordCount])
  state.text = 'Éléphant'
  host.update()
  const item = items.get('words')!
  t.mock.timers.tick(180)
  assert.equal(item.textContent, '1 word')
  state.text = 'α Éléphant ![ignored image](image.png) 42'
  events.publish(change)
  t.mock.timers.tick(100)
  events.publish(change)
  t.mock.timers.tick(100)
  assert.equal(item.textContent, '1 word')
  t.mock.timers.tick(80)
  assert.equal(item.textContent, '3 words')
  state.text = ''
  events.publish(change)
  on.clear()
  host.update()
  t.mock.timers.tick(1000)
  events.publish(change)
  t.mock.timers.tick(1000)
  assert.equal(item.textContent, '3 words')
  assert.equal(items.size, 0)
})

test('turning plugins on and off keeps their order and removes everything they added', (t) => {
  const seen: string[] = []
  const plugin = (id: string): Plugin => ({
    id,
    label: id,
    description: id,
    extensions: () => [{ extension: [] }, { extension: [] }],
    start(editor) {
      editor.on('document.changed', () => seen.push(id))
      return () => seen.push('stopped ' + id)
    },
  })
  const { events, host, on, extensions } = fixture(t, [plugin('first'), plugin('second')])
  host.update()
  const [first, second] = [extensions().slice(0, 2), extensions().slice(2)]
  host.update()
  assert.deepEqual(extensions(), [...first, ...second])
  on.delete('first')
  host.update()
  events.publish(change)
  assert.deepEqual(seen, ['stopped first', 'second'])
  assert.equal(extensions()[0], second[0])
  on.add('first')
  host.update()
  // Turned on last, but still first in the list.
  assert.equal(extensions()[2], second[0])
})

test('a broken plugin is reported, cleaned up and leaves the others running', async (t) => {
  const seen: string[] = []
  const describe = { description: 'Test' }
  const broken: Plugin = {
    ...describe,
    id: 'broken',
    label: 'Broken',
    start(editor) {
      editor.on('document.changed', () => seen.push('leaked'))
      throw new Error('Nope')
    },
  }
  const picky: Plugin = {
    ...describe,
    id: 'picky',
    label: 'Picky',
    commands: {
      complain: {
        label: 'Complain',
        async run() {
          throw new Error('Not now')
        },
      },
    },
  }
  const { events, host, on, messages } = fixture(t, [broken, picky, wordCount])
  host.update()
  host.update()
  events.publish(change)
  assert.deepEqual(messages, ['Broken could not start. Nope'])
  assert.deepEqual(seen, [])
  await host.run(picky, 'complain')
  assert.equal(messages.at(-1), 'Picky could not finish. Not now')
  on.delete('picky')
  host.update()
  await host.run(picky, 'complain')
  assert.match(messages.at(-1)!, /Turn on “Picky” with :plugins/)
})

test('a plugin whose editor extension does not fit is left out and named', (t) => {
  const plugin = (id: string): Plugin => ({
    id,
    label: id,
    description: id,
    extensions: () => id as unknown as Extension,
    start: () => () => stopped.push(id),
  })
  const stopped: string[] = []
  const { host, messages, on, extensions, refuse } = fixture(t, ['one', 'clash', 'two'].map(plugin))
  refuse.add('clash')
  t.mock.method(console, 'error', () => {})
  host.update()
  assert.deepEqual(extensions(), ['one', 'two'])
  assert.deepEqual(stopped, ['clash'])
  assert.deepEqual(messages, ['clash could not start. No room for clash'])
  host.update()
  assert.equal(messages.length, 1)
  // It comes back by itself once whatever it clashed with is turned off.
  refuse.clear()
  on.delete('one')
  host.update()
  assert.deepEqual(extensions(), ['clash', 'two'])
  assert.equal(messages.length, 1)
})

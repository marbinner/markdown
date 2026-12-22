import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindings, commandSearch, registerPlugins } from '../src/core/commands.ts'
import { plugins } from '../src/plugins/index.ts'
import { fillTemplate } from '../src/plugins/templates/fill.ts'

registerPlugins(plugins)
const now = new Date(2026, 2, 5, 7, 4)
const fill = (template: string, selection?: string) =>
  fillTemplate(template, { path: 'Analysis/Spectral theorem.md', selection, now })

test('a template gets the date, the time, the title, the selection and the cursor', () => {
  assert.deepEqual(
    fill('# {{title}}\n\n{{date}} {{time}}\n\n{{cursor}}\n\n> {{selection}}', 'a $x$ b'),
    {
      text: '# Spectral theorem\n\n2026-03-05 07:04\n\n\n\n> a $x$ b',
      cursor: 38,
    },
  )
  assert.equal(fill('{{ Title }}|{{selection}}|').text, 'Spectral theorem||')
  // Inserted text is not a template itself.
  assert.equal(fill('{{selection}}', '{{date}} $&').text, '{{date}} $&')
  assert.equal(
    fill('{{date:dddd, D MMMM YYYY}} at {{ time: HH.mm }}').text,
    'Thursday, 5 March 2026 at 07.04',
  )
})

test('everything else in a template stays as it is', () => {
  const text = '{{name}} {{dates}} {{ }} {date} $\\frac{{a}}{{b}}$ {{date'
  assert.deepEqual(fill(text), { text, cursor: text.length })
  assert.deepEqual(fill('one\r\n{{cursor}}two{{cursor}}'), { text: 'one\ntwo', cursor: 4 })
})

test('the palette finds daily notes by the words people use', () => {
  const search = commandSearch(bindings)
  for (const [query, id] of [
    ['today', 'daily'],
    ['daily note', 'daily'],
    ['journal', 'daily'],
    ['yesterday', 'daily previous'],
    ['previous daily note', 'daily previous'],
    ['next daily note', 'daily next'],
    ['insert template', 'template'],
  ])
    assert.equal(search(query)[0].action.execute, id, query)
})

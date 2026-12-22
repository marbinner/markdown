import { fuzzy, indexPhrases, paletteTerms } from '../search/paletteMatch.ts'
import { coreCommands } from './coreCommands.ts'
import type { Command, Plugin } from './plugin.ts'
import { textCommands } from './textCommands.ts'

// One table of every command, shared by the palette, menus, keyboard and Vim.
// The core fills it first. Plugins are added once, before settings are read.
const commands = new Map<string, Command>()
const owners = new Map<string, Plugin>()
export const plugins: Plugin[] = []

/** Default keys after Space, by command. People can change them in config.json. */
export const bindings: Record<string, string> = { find: 's', palette: 'p' }
export const exNames = new Set<string>()
export const exPrefixes: Record<string, string> = {}
export const aliases: Record<string, string> = {}
export const normalKeys = new Map<string, string>()
export const shortcutKeys = new Map<string, string>()

export const commandIds = () => [...commands.keys()]
export const commandOwner = (id: string) => owners.get(id)
export const shortcutOf = (id: string) => commands.get(id)?.shortcut

function claim(taken: { has(key: string): boolean }, key: string, id: string) {
  if (taken.has(key)) throw new Error('Command “' + id + '” reuses “' + key + '”. Choose another.')
}

function add(id: string, command: Command) {
  const names = id.includes(' ') ? [] : [id, ...(command.aliases ?? [])]
  claim(commands, id, id)
  for (const name of names) claim(exNames, name, id)
  if (command.vim) claim(normalKeys, command.vim, id)
  if (command.shortcut) claim(shortcutKeys, command.shortcut.toLowerCase(), id)

  commands.set(id, command)
  for (const name of names) exNames.add(name)
  for (const alias of command.aliases ?? []) aliases[alias] = id
  if (command.leader !== undefined) bindings[id] = command.leader
  if (command.prefix) exPrefixes[id] = command.prefix
  if (command.vim) normalKeys.set(command.vim, id)
  if (command.shortcut) shortcutKeys.set(command.shortcut.toLowerCase(), id)
}

for (const [id, command] of Object.entries(coreCommands)) add(id, command)

export function registerPlugins(list: readonly Plugin[]) {
  for (const plugin of list) {
    if (plugins.some(({ id }) => id === plugin.id))
      throw new Error('Two plugins are called “' + plugin.id + '”.')
    plugins.push(plugin)
    for (const [id, command] of Object.entries(plugin.commands ?? {})) {
      add(id, command)
      owners.set(id, plugin)
    }
  }
}

const vimHelp = [
  ['Insert before or after cursor', 'i / a'],
  ['Return to normal mode', 'Esc', 'exit insert mode, stop typing'],
  ['Select text or whole lines', 'v / V'],
  ['Undo or redo', 'u / Ctrl R'],
  ['Find in current note', '/ or ?'],
  ['Next or previous match', 'n / N'],
  [
    'Go to first or last line',
    'gg / G',
    'top of document, bottom of page, go to end of file, jump to start',
  ],
  ['Open a line below or above', 'o / O'],
  ['Change inside word', 'ciw'],
  ['Delete current line', 'dd'],
  ['Copy or paste line', 'yy / p'],
  ['Go to next or previous word', 'w / b'],
  ['Select a rectangular block', 'Ctrl V / Ctrl Q'],
  ['Previous or next heading in outline', 'Alt ↑ / ↓', 'go to next section, jump to previous heading'],
  ['Move through picker results', '↑ ↓ / Ctrl J K'],
  ['Create typed path in file picker', 'Ctrl Enter'],
  ['Delete selected note in file picker', 'Ctrl D', 'delete highlighted file, remove selected file'],
  ['Accept selection or open note', 'Enter'],
  ['Scroll agent chat up or down', 'Page Up / Page Down', 'scroll conversation, read older messages'],
  ['Scroll agent chat up half a page', 'Ctrl U', 'scroll chat up'],
  ['Scroll agent chat down half a page', 'Ctrl D', 'scroll chat down'],
]

export type PaletteAction = { label: string; execute?: string; keys: string[] }

function keyName(value: string) {
  return value
    .toLowerCase()
    .replace(/^(control|command)\b/, 'ctrl')
    .replace(/\s/g, '')
    .replace(/^(ctrl|cmd|⌘)[+-]?/, 'ctrl')
    .replace(/^ctrlshift[+-]/, 'ctrlshift')
    .replace(/^space\+(?=.)/, 'space')
}

// The bindings stay fixed for the lifetime of a palette. Build the list once.
// Leave out the commands of plugins that are turned off. Without Vim, leave
// out its keys too, and offer the same edits as commands that run.
export function commandSearch(
  keys: Record<string, string>,
  plugins: Record<string, boolean> = {},
  vim = true,
) {
  function index(action: PaletteAction, phrases?: string) {
    return {
      action,
      keys: action.keys.map(keyName),
      match: indexPhrases(action.label, phrases),
    }
  }
  const available = [...commands].filter(([id]) => plugins[owners.get(id)?.id ?? ''] !== false)
  const indexed = available.map(([id, def]) => {
    const vimKeys = [
      def.vim,
      ...[id, ...(def.aliases ?? [])].map((key) => keys[key] && 'Space ' + keys[key]),
      ':' + (def.prefix ?? id),
    ]
    const shortcuts = [def.shortcut, ...(vim ? vimKeys : [])]
    return index(
      { label: def.label, execute: id, keys: shortcuts.filter((k): k is string => !!k) },
      def.phrases,
    )
  })
  if (vim)
    for (const [label, key, phrases] of vimHelp) indexed.push(index({ label, keys: [key] }, phrases))
  else
    for (const [id, { label, key, phrases }] of Object.entries(textCommands))
      indexed.push(index({ label, execute: id, keys: [key] }, phrases))
  return (query: string) => {
    const term = query.trim().toLowerCase()
    const key = keyName(term)
    const name = term.replace(/^:/, '')
    const terms = paletteTerms(term)
    const results = indexed
      .flatMap(({ action, keys, match }) => {
        let hit = fuzzy(action.label, term)
        const phrase = match(terms)
        if (phrase && (!hit || phrase.score > hit.score)) hit = phrase
        let score = hit?.score
        if (term && action.label.toLowerCase().startsWith(term)) score = (score ?? 0) + 15
        if (key && keys.some((s) => s.includes(key))) score = Math.max(score ?? 0, 85)
        const matched = key ? keys.findIndex((s) => s === key || s === 'space' + key) : -1
        if (matched >= 0) score = 200
        if (action.execute && (action.execute === name || action.execute === aliases[name])) score = 250
        if (score === undefined) return []
        const result =
          matched > 0
            ? { ...action, keys: [action.keys[matched], ...action.keys.filter((_, i) => i !== matched)] }
            : action
        return [{ label: action.label, action: result, positions: hit?.positions ?? [], score }]
      })
      .sort((a, b) => b.score - a.score)
    // Fall back to scattered-letter matches for abbreviations. Avoid unrelated
    // rows when the query already matches words or shortcuts directly.
    return results[0]?.score >= 85 ? results.filter((row) => row.score >= 60) : results
  }
}

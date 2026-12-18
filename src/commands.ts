import type { Command, Settings } from './settings'
import { fuzzy } from './search.ts'

export const labels: Record<Command, string> = {
  agent: 'Agent chat · open, focus or hide',
  open: 'Find or create a note',
  grepnotes: 'Search note contents',
  notes: 'Toggle file sidebar',
  outline: 'Toggle document outline',
  new: 'New note',
  rename: 'Rename or move current note',
  remove: 'Delete current note',
  previous: 'Switch to previous note',
  copy: 'Copy Markdown',
  import: 'Import Markdown',
  write: 'Save current note',
  versions: 'Version history',
  commands: 'Commands and shortcuts',
  config: 'Edit settings · config.json',
  live: 'Toggle inline live preview',
  narrower: 'Decrease editor width',
  wider: 'Increase editor width',
  smaller: 'Zoom out · smaller text',
  larger: 'Zoom in · larger text',
  resetsize: 'Reset width and zoom',
  position: 'Cycle editor alignment',
  theme: 'Toggle dark mode',
  export: 'Export notes',
  account: 'GitHub account and sign in',
  sync: 'Sync now',
}
const shortcuts: Partial<Record<Command, string>> = {
  agent: 'Ctrl K',
  open: 'Ctrl O',
  grepnotes: 'Ctrl Shift F',
  notes: 'Ctrl B',
  outline: 'Ctrl Shift O',
  write: 'Ctrl S',
  commands: 'Ctrl P',
  config: 'Ctrl ,',
}
const extras = [
  ['Open private GitHub repository', 'repo'],
  ['Open agent trace', 'trace', 'Ctrl Shift Enter'],
  ['Edit agent instructions', 'instructions'],
  ['Agent token usage and cost', 'usage'],
  ['Show Markdown source', 'source'],
  ['Align editor left', 'left'],
  ['Center editor', 'center'],
  ['Align editor right', 'right'],
  ['Toggle Vim bindings', 'togglevim'],
  ['Toggle line wrapping', 'togglewrap'],
  ['Cycle line numbers', 'numbers'],
  ['Export current note as HTML', 'export html'],
  ['Export current note as Markdown', 'export md'],
  ['Print or save as PDF', 'export pdf'],
  ['Download all notes as ZIP', 'export zip'],
  ['Follow a Markdown link', 'follow', 'gf'],
  ['Save and open files', 'wq'],
]
const vimHelp = [
  ['Insert before or after cursor', 'i / a'],
  ['Return to normal mode', 'Esc'],
  ['Select text or whole lines', 'v / V'],
  ['Undo or redo', 'u / Ctrl R'],
  ['Find in current note', '/ or ?'],
  ['Next or previous match', 'n / N'],
  ['Go to first or last line', 'gg / G'],
  ['Open a line below or above', 'o / O'],
  ['Change inside word', 'ciw'],
  ['Delete current line', 'dd'],
  ['Copy or paste line', 'yy / p'],
  ['Go to next or previous word', 'w / b'],
  ['Open or create by path', ':e path.md'],
  ['Open the file picker', ':q'],
  ['Previous or next heading in outline', 'Alt ↑ / ↓'],
  ['Move through picker results', '↑ ↓ / Ctrl J K'],
  ['Create typed path in file picker', 'Ctrl Enter'],
  ['Accept selection or open note', 'Enter'],
]

export const shortcutKeys = new Map(
  Object.entries(shortcuts).map(([name, key]) => [key.slice(5).toLowerCase(), name]),
)
for (const [, name, key] of extras) {
  if (key?.startsWith('Ctrl ')) shortcutKeys.set(key.slice(5).toLowerCase(), name)
}
export const exPrefixes: Record<string, string> = { write: 'w', quit: 'q', edit: 'e' }
export const aliases: Record<string, string> = {
  help: 'commands',
  files: 'open',
  find: 'open',
  settings: 'config',
  grep: 'grepnotes',
}
export const exNames = new Set([
  ...Object.keys(labels),
  ...Object.keys(exPrefixes),
  ...Object.keys(aliases),
  ...extras.map(([, cmd]) => cmd.split(' ')[0]),
])

export type PaletteAction = { label: string; execute?: string; keys: string[] }

const keywords: Record<string, string> = {
  agent: 'ai assistant discuss edit notes chat window sidebar close toggle',
  open: 'find files open file telescope search documents switch note open recent files fuzzy contents',
  grepnotes: 'find text live grep search files',
  outline: 'table of contents toc headings sections hierarchy outline navigation',
  notes: 'file explorer navigation tree left navbar toggle sidebar',
  numbers: 'absolute relative line numbers off',
  commands: 'run actions commands command palette help search keybindings keys keyboard shortcuts',
  narrower: 'narrower reduce shrink width',
  wider: 'wider expand width',
  larger: 'increase font size zoom in',
  smaller: 'decrease font size zoom out',
  config: 'preferences settings keymap config.json',
  remove: 'delete file remove file',
  rename: 'rename file move file',
  new: 'new file create note',
  account: 'login logout sign out git backup',
  repo: 'github repo private repository open synced notes on github',
}

function keyName(value: string) {
  return value
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(/^(ctrl|cmd|⌘)\+?/, 'ctrl')
    .replace(/^ctrlshift\+/, 'ctrlshift')
    .replace(/^space\+(?=.)/, 'space')
}

// The bindings stay fixed for the lifetime of a palette. Build the list once.
export function commandSearch(bindings: Settings['keys']) {
  const rows: PaletteAction[] = []
  for (const name of Object.keys(labels) as Command[]) {
    const keys = [
      shortcuts[name],
      name === 'open' && bindings.find && 'Space ' + bindings.find,
      bindings[name] && 'Space ' + bindings[name],
      ':' + (exPrefixes[name] ?? name),
    ].filter((s): s is string => !!s)
    rows.push({ label: labels[name], execute: name, keys })
  }
  for (const [label, execute, key] of extras)
    rows.push({ label, execute, keys: [key, ':' + execute].filter(Boolean) })
  for (const [label, key] of vimHelp) rows.push({ label, keys: [key] })
  const indexed = rows.map((action) => ({
    action,
    keys: action.keys.map(keyName),
    words: keywords[action.execute ?? ''] ?? '',
  }))
  return (query: string) => {
    const term = query.trim().toLowerCase()
    const key = keyName(term)
    return indexed
      .flatMap(({ action, keys, words }) => {
        const hit = fuzzy(action.label, term)
        let score = hit?.score
        if (term && action.label.toLowerCase().startsWith(term)) score = (score ?? 0) + 15
        if (term && words.includes(term)) score = Math.max(score ?? 0, 80)
        if (key && keys.some((s) => s.includes(key))) score = Math.max(score ?? 0, 85)
        if (key && keys.some((s) => s === key || s === 'space' + key)) score = 200
        if (term && action.execute === term) score = 250
        if (score === undefined) return []
        return [{ label: action.label, action, positions: hit?.positions ?? [], score }]
      })
      .sort((a, b) => b.score - a.score)
  }
}

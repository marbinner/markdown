import type { Command } from './settings'

export const labels: Record<Command, string> = {
  agent: 'Agent chat · discuss or edit notes',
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
export const shortcuts: Partial<Record<Command, string>> = {
  agent: 'Ctrl K',
  open: 'Ctrl O',
  grepnotes: 'Ctrl Shift F',
  notes: 'Ctrl B',
  outline: 'Ctrl Shift O',
  write: 'Ctrl S',
  commands: 'Ctrl P',
  config: 'Ctrl ,',
}
export const extras = [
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
export const vimHelp = [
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

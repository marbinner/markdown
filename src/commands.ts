import type { Command } from './settings'

export const labels: Record<Command, string> = {
  findnote: 'Find or create a note',
  open: 'Open recent files',
  grepnotes: 'Search note contents',
  notes: 'Toggle file sidebar',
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
  shortcuts: 'Keyboard shortcuts',
  zen: 'Toggle preview below editor',
  live: 'Toggle inline live preview',
  stack: 'Toggle preview below editor',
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
  findnote: 'Ctrl O',
  grepnotes: 'Ctrl Shift F',
  notes: 'Ctrl B',
  write: 'Ctrl S',
  commands: 'Ctrl P',
  config: 'Ctrl ,',
  shortcuts: 'Ctrl /',
}
export const extras = [
  ['Show Markdown source', 'source'],
  ['Align editor left', 'left'],
  ['Center editor', 'center'],
  ['Align editor right', 'right'],
  ['Resize preview below', 'resize'],
  ['Toggle Vim bindings', 'togglevim'],
  ['Toggle line wrapping', 'togglewrap'],
  ['Toggle relative line numbers', 'togglerelative'],
  ['Toggle synchronized scrolling', 'togglescroll'],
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
  ['Move through picker results', '↑ ↓ / Ctrl J K'],
  ['Create typed path in file picker', 'Ctrl Enter'],
  ['Accept selection or open note', 'Enter'],
  ['Resize a focused divider', 'Arrow keys'],
]

export const shortcutKeys = new Map(
  Object.entries(shortcuts).map(([name, key]) => [key.slice(5).toLowerCase(), name]),
)
shortcutKeys.set('k', 'commands')
export const exPrefixes: Record<string, string> = { write: 'w', quit: 'q', edit: 'e' }
export const aliases: Record<string, string> = {
  help: 'shortcuts',
  keybindings: 'shortcuts',
  files: 'findnote',
  settings: 'config',
  grep: 'grepnotes',
}
export const exNames = new Set([
  ...Object.keys(labels),
  ...Object.keys(exPrefixes),
  ...Object.keys(aliases),
  ...extras.map(([, cmd]) => cmd.split(' ')[0]),
])

import { fuzzy } from './search.ts'

type Definition = {
  label: string
  leader?: string
  shortcut?: string
  words?: string
  prefix?: string
  aliases?: string[]
}

// Stable IDs are shared by the palette, menus, keyboard router and Vim.
export const definitions = {
  agent: {
    label: 'Agent chat · open, focus or hide',
    leader: 'a',
    shortcut: 'Ctrl K',
    words: 'ai assistant discuss edit notes chat window sidebar close toggle',
  },
  open: {
    label: 'Find or create a note',
    leader: 'o',
    shortcut: 'Ctrl O',
    aliases: ['files', 'find'],
    words:
      'find files open file telescope search documents switch note open recent files fuzzy contents',
  },
  search: {
    label: 'Find and replace in this note',
    shortcut: 'Ctrl F',
    words: 'search current document replace all',
  },
  grepnotes: {
    label: 'Search note contents',
    leader: 'fg',
    shortcut: 'Ctrl Shift F',
    aliases: ['grep'],
    words: 'find text live grep search files',
  },
  notes: {
    label: 'Toggle file sidebar',
    leader: 'e',
    shortcut: 'Ctrl B',
    words: 'file explorer navigation tree left navbar toggle sidebar',
  },
  outline: {
    label: 'Toggle document outline',
    leader: 'm',
    shortcut: 'Ctrl Shift O',
    words: 'table of contents toc headings sections hierarchy outline navigation',
  },
  new: { label: 'New note', leader: 'n', words: 'new file create note' },
  rename: { label: 'Rename or move current note', leader: 'r', words: 'rename file move file' },
  remove: { label: 'Delete current note', leader: 'd', words: 'delete file remove file' },
  previous: { label: 'Switch to previous note', leader: 'b' },
  copy: { label: 'Copy Markdown', leader: 'y' },
  import: { label: 'Import Markdown', leader: 'i' },
  write: { label: 'Save current note', leader: 'w', shortcut: 'Ctrl S', prefix: 'w' },
  recover: {
    label: 'Recover deleted notes and earlier drafts',
    words: 'restore local history trash undo',
  },
  versions: { label: 'Version history', leader: 'h' },
  commands: {
    label: 'Commands and shortcuts',
    leader: '?',
    shortcut: 'Ctrl P',
    aliases: ['help', 'palette'],
    words: 'run actions commands command palette help search keybindings keys keyboard shortcuts',
  },
  config: {
    label: 'Edit settings · config.json',
    leader: 'c',
    shortcut: 'Ctrl ,',
    aliases: ['settings'],
    words: 'preferences settings keymap config.json',
  },
  live: { label: 'Toggle inline live preview', leader: 'vl' },
  numbered: {
    label: 'Toggle numbered mode · headings and equations',
    leader: 'vn',
    words: 'automatic numbering sections subsections display math equation numbers latex',
  },
  narrower: { label: 'Decrease editor width', leader: '[', words: 'narrower reduce shrink width' },
  wider: { label: 'Increase editor width', leader: ']', words: 'wider expand width' },
  smaller: { label: 'Zoom out · smaller text', leader: '-', words: 'decrease font size zoom out' },
  larger: { label: 'Zoom in · larger text', leader: '+', words: 'increase font size zoom in' },
  resetsize: { label: 'Reset width and zoom', leader: '0' },
  position: { label: 'Cycle editor alignment', leader: 'va' },
  theme: { label: 'Toggle dark mode', leader: 't' },
  export: { label: 'Export notes', leader: 'x' },
  account: {
    label: 'GitHub account and sign in',
    leader: 'g',
    words: 'login logout sign out git backup',
  },
  sync: { label: 'Sync now', leader: '' },
  repo: {
    label: 'Open private GitHub repository',
    words: 'github repo private repository open synced notes on github',
  },
  trace: { label: 'Open agent trace', shortcut: 'Ctrl Shift Enter' },
  instructions: { label: 'Edit agent instructions' },
  guide: { label: 'Editor guide', words: 'documentation manual help settings how to' },
  usage: { label: 'Agent token usage and cost' },
  source: { label: 'Show Markdown source' },
  left: { label: 'Align editor left' },
  center: { label: 'Center editor' },
  right: { label: 'Align editor right' },
  togglevim: { label: 'Toggle Vim bindings' },
  togglewrap: { label: 'Toggle line wrapping' },
  numbers: { label: 'Cycle line numbers', words: 'absolute relative line numbers off' },
  'export html': { label: 'Export current note as HTML' },
  'export md': { label: 'Export current note as Markdown' },
  'export pdf': { label: 'Print or save as PDF' },
  'export zip': { label: 'Download all notes as ZIP' },
  follow: { label: 'Follow a Markdown link', shortcut: 'gf' },
  wq: { label: 'Save and open files' },
  back: { label: 'Go back', shortcut: 'Alt ArrowLeft', words: 'navigation history jump backward' },
  forward: { label: 'Go forward', shortcut: 'Alt ArrowRight', words: 'navigation history jump forward' },
  edit: { label: 'Open or create by path', prefix: 'e' },
  quit: { label: 'Open the file picker', prefix: 'q' },
  template: { label: 'Insert a note template', words: 'snippet templates' },
  backlinks: { label: 'Find notes linking here', words: 'backlinks references incoming' },
  diagram: { label: 'Insert Mermaid diagram', words: 'graph chart flowchart sequence state' },
  'diagram sequence': { label: 'Insert sequence diagram' },
  'diagram state': { label: 'Insert state diagram' },
  'diagram class': { label: 'Insert class diagram' },
  'diagram er': { label: 'Insert entity relationship diagram' },
  'diagram xy': { label: 'Insert bar chart' },
} satisfies Record<string, Definition>
export type CommandId = keyof typeof definitions
export type ActionId = Exclude<CommandId, `${string} ${string}`>
export type CommandHandlers = Record<ActionId, (arg?: string) => unknown>
export type Bindings = Record<
  | { [K in CommandId]: (typeof definitions)[K] extends { leader: string } ? K : never }[CommandId]
  | 'find'
  | 'palette',
  string
>
const entries = Object.entries(definitions) as [CommandId, Definition][]
export const bindings = Object.fromEntries([
  ...entries.filter(([, d]) => d.leader !== undefined).map(([id, d]) => [id, d.leader]),
  ['find', 's'],
  ['palette', 'p'],
]) as Bindings
export const exNames = new Set<string>()
export const exPrefixes: Record<string, string> = {}
export const aliases: Record<string, string> = {}
export const shortcutKeys = new Map<string, CommandId>()
for (const [id, def] of entries) {
  if (!id.includes(' ')) exNames.add(id)
  if (def.prefix) exPrefixes[id] = def.prefix
  for (const alias of def.aliases ?? []) {
    exNames.add(alias)
    aliases[alias] = id
  }
  if (def.shortcut) shortcutKeys.set(def.shortcut.toLowerCase(), id)
}

export function commands(handlers: CommandHandlers) {
  return (name: string, arg?: string): void => {
    const [id, param] = name.split(' ')
    if (Object.hasOwn(handlers, id)) void handlers[id as ActionId](arg ?? param)
  }
}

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
  ['Select a rectangular block', 'Ctrl V / Ctrl Q'],
  ['Previous or next heading in outline', 'Alt ↑ / ↓'],
  ['Move through picker results', '↑ ↓ / Ctrl J K'],
  ['Create typed path in file picker', 'Ctrl Enter'],
  ['Accept selection or open note', 'Enter'],
]

export type PaletteAction = { label: string; execute?: CommandId; keys: string[] }

function keyName(value: string) {
  return value
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(/^(ctrl|cmd|⌘)\+?/, 'ctrl')
    .replace(/^ctrlshift\+/, 'ctrlshift')
    .replace(/^space\+(?=.)/, 'space')
}

// The bindings stay fixed for the lifetime of a palette. Build the list once.

export function commandSearch(keys: Bindings) {
  const rows: PaletteAction[] = entries.map(([id, def]) => {
    const shortcuts = [
      def.shortcut,
      ...[id, ...(def.aliases ?? [])].map(
        (key) => keys[key as keyof Bindings] && 'Space ' + keys[key as keyof Bindings],
      ),
      ':' + (def.prefix ?? id),
    ]
    return { label: def.label, execute: id, keys: shortcuts.filter((k): k is string => !!k) }
  })
  for (const [label, key] of vimHelp) rows.push({ label, keys: [key] })
  const indexed = rows.map((action) => ({
    action,
    keys: action.keys.map(keyName),
    words: action.execute ? ((definitions[action.execute] as Definition).words ?? '') : '',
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
        const matched = key ? keys.findIndex((s) => s === key || s === 'space' + key) : -1
        if (matched >= 0) score = 200
        if (term && (action.execute === term || (action.execute === aliases[term] && !!action.execute)))
          score = 250
        if (score === undefined) return []
        const result =
          matched > 0
            ? { ...action, keys: [action.keys[matched], ...action.keys.filter((_, i) => i !== matched)] }
            : action
        return [{ label: action.label, action: result, positions: hit?.positions ?? [], score }]
      })
      .sort((a, b) => b.score - a.score)
  }
}

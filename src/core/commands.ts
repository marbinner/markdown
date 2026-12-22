import type { FeatureEditor } from './featureEditor'
import { featureCommands } from '../plugins/commands.ts'
import { fuzzy } from '../search/search.ts'
import { indexPhrases, paletteTerms } from '../search/paletteMatch.ts'

type Definition = {
  label: string
  leader?: string
  shortcut?: string
  vim?: string
  /** Comma-separated search phrases. Only aliases are registered with Vim. */
  phrases?: string
  prefix?: string
  aliases?: string[]
}

export type FeatureCommand = Definition & {
  run(editor: FeatureEditor, argument?: string): void | Promise<void>
}

// Stable IDs are shared by the palette, menus, keyboard router and Vim.
export const definitions = {
  agent: {
    label: 'Agent chat · open, focus or hide',
    leader: 'a',
    shortcut: 'Ctrl K',
    phrases:
      'ask AI, ask a question, talk to assistant, open chat, start a chat, chat with agent, AI sidebar, close chat window, discuss or edit notes',
  },
  open: {
    label: 'Find or create a note',
    leader: 'o',
    shortcut: 'Ctrl O',
    aliases: ['files', 'find'],
    phrases:
      'find a file, open a file, find files, open files, files, find a note, open note, switch files, switch notes, open a different file, open recent files, go to note, find by name, search filenames, find document, quick open, fuzzy file search, telescope',
  },
  findtext: {
    label: 'Find text in this note',
    shortcut: 'Ctrl F',
    phrases:
      'vim search, forward search, find in file, find in note, search in file, search in this note, search current file, find in document',
  },
  search: {
    label: 'Find and replace in this note',
    phrases: 'replace all, replace text, substitute, search and replace',
  },
  grepnotes: {
    label: 'Search note contents',
    leader: 'fg',
    shortcut: 'Ctrl Shift F',
    aliases: ['grep'],
    phrases:
      'search all notes, find in files, find in all files, search across files, search in all files, search text in all files, find text in all notes, search in all notes, search all documents, global search, live grep, search everywhere',
  },
  notes: {
    label: 'Toggle file sidebar',
    leader: 'e',
    shortcut: 'Ctrl B',
    phrases:
      'file browser, file explorer, file tree, folder tree, left sidebar, navigation bar, navbar, list all notes, all files, browse files',
  },
  outline: {
    label: 'Toggle document outline',
    leader: 'm',
    shortcut: 'Ctrl Shift O',
    phrases:
      'table of contents, toc, headings, sections, section list, document structure, heading tree, outline sidebar, heading navigation, hierarchy',
  },
  new: {
    label: 'New note',
    leader: 'n',
    phrases: 'new file, create note, create file, blank document, add note, start writing',
  },
  rename: {
    label: 'Rename or move current note',
    leader: 'r',
    phrases: 'rename file, move file, change file name, change note title, move note to folder',
  },
  remove: {
    label: 'Delete current note',
    leader: 'd',
    phrases: 'delete file, delete note, remove note, trash file, move note to trash',
  },
  previous: {
    label: 'Switch to previous note',
    leader: 'b',
    phrases: 'last note, previous file, switch back, last opened file, jump to last file',
  },
  copy: {
    label: 'Copy Markdown',
    leader: 'y',
    phrases:
      'copy note, copy source, copy to clipboard, copy file contents, copy current note as markdown',
  },
  import: {
    label: 'Import Markdown',
    leader: 'i',
    phrases: 'upload file, import note, load markdown file, open local file, import md',
  },
  write: {
    label: 'Save current note',
    leader: 'w',
    shortcut: 'Ctrl S',
    prefix: 'w',
    phrases: 'save file, save note, save now, save changes, write to disk',
  },
  recover: {
    label: 'Recover deleted notes and earlier drafts',
    phrases:
      'recover deleted files, restore deleted note, restore draft, local history, trash, undo delete, undelete file, lost notes, recycle bin',
  },
  versions: {
    label: 'Version history',
    leader: 'h',
    phrases:
      'previous versions, file history, note history, github history, restore old version, revision history',
  },
  commands: {
    label: 'Commands and shortcuts',
    leader: '?',
    shortcut: 'Ctrl P',
    aliases: ['help', 'palette'],
    phrases:
      'command palette, keybindings, keyboard shortcuts, key bindings, run command, search actions, hotkeys, shortcut list, keyboard help',
  },
  config: {
    label: 'Edit settings · config.json',
    leader: 'c',
    shortcut: 'Ctrl ,',
    aliases: ['settings'],
    phrases:
      'preferences, open settings, change settings, customize editor, keyboard settings, remap keys, keymap, edit config, change shortcuts, configure macros, latex macros, change agent model, edit preferences',
  },
  live: {
    label: 'Toggle inline live preview',
    leader: 'vl',
    phrases:
      'live view, live mode, preview markdown, render markdown, math preview, render math, live math, formatted view, preview equations',
  },
  numbered: {
    label: 'Toggle numbered mode · headings and equations',
    leader: 'vn',
    phrases:
      'equation numbers, number equations, equation numbering, number math blocks, math numbering, heading numbers, heading numbering, number headings, section numbering, section numbers, number sections, number subsections, automatic numbering, latex numbering',
  },
  narrower: {
    label: 'Decrease editor width',
    leader: '[',
    phrases:
      'narrower, narrow column, shrink editor, reduce width, smaller width, shorter lines, less wide, narrow writing area',
  },
  wider: {
    label: 'Increase editor width',
    leader: ']',
    phrases: 'wider, widen column, expand editor, longer lines, wider page, widen writing area',
  },
  smaller: {
    label: 'Zoom out · smaller text',
    leader: '-',
    phrases:
      'smaller font, shrink text, decrease font size, reduce text size, font size down, smaller letters, change font size, smaller math',
  },
  larger: {
    label: 'Zoom in · larger text',
    leader: '+',
    phrases:
      'bigger text, bigger font, larger font, increase font size, increase text size, enlarge text, font size up, bigger letters, change font size, bigger math',
  },
  resetsize: {
    label: 'Reset width and zoom',
    leader: '0',
    phrases: 'reset font size, reset text size, default width, reset zoom, restore default size',
  },
  position: {
    label: 'Cycle editor alignment',
    leader: 'va',
    phrases: 'move editor, change alignment, column position, align text',
  },
  theme: {
    label: 'Toggle dark mode',
    leader: 't',
    phrases:
      'dark theme, light mode, light theme, night mode, change theme, switch theme, day mode, color scheme, dark background',
  },
  export: {
    label: 'Export notes',
    leader: 'x',
    phrases: 'export file, export current note, save as, download notes, export options',
  },
  account: {
    label: 'GitHub account and sign in',
    leader: 'g',
    phrases:
      'login, log in, log out, logout, sign out, connect github, link github account, set up git backup, disconnect github',
  },
  sync: {
    label: 'Sync now',
    leader: '',
    phrases: 'sync notes, sync with github, save to github, back up notes, push changes, sync files',
  },
  repo: {
    label: 'Open private GitHub repository',
    phrases:
      'open repo, open github, open notebook on github, view repository, open synced notes on github',
  },
  trace: {
    label: 'Open agent trace',
    shortcut: 'Ctrl Shift Enter',
    phrases: 'agent logs, AI trace, model requests, debug agent, tool calls, chat history trace',
  },
  instructions: {
    label: 'Edit agent instructions',
    phrases:
      'custom instructions, system prompt, agent preferences, AI instructions, agent rules, change agent behavior',
  },
  guide: {
    label: 'Editor guide',
    phrases:
      'documentation, manual, editor help, how to, user guide, tutorial, read docs, help with settings, how to use the editor',
  },
  usage: {
    label: 'Agent token usage and cost',
    phrases:
      'token count, AI cost, chat spending, how much did I spend, how many tokens have I used, usage statistics, model cost',
  },
  source: {
    label: 'Show Markdown source',
    phrases: 'raw markdown, plain text, source mode, edit source, markdown only, unformatted text',
  },
  left: { label: 'Align editor left', phrases: 'move editor left, align left, left align text' },
  center: {
    label: 'Center editor',
    phrases:
      'centre editor, center text, center column, align center, move editor to middle, center writing area',
  },
  right: { label: 'Align editor right', phrases: 'move editor right, align right, right align text' },
  togglevim: {
    label: 'Toggle Vim bindings',
    phrases:
      'vim mode, vim keys, vim keybindings, normal typing, normal text editor, modal editing, vim shortcuts',
  },
  togglewrap: {
    label: 'Toggle line wrapping',
    phrases: 'word wrap, wrap text, wrap long lines, soft wrap, line breaks, unwrap text',
  },
  numbers: {
    label: 'Cycle line numbers',
    phrases:
      'line numbers, relative line numbers, absolute numbering, line numbering, gutter numbers, number lines',
  },
  'export html': {
    label: 'Export current note as HTML',
    phrases: 'save as html, download html, export as web page, html file',
  },
  'export md': {
    label: 'Export current note as Markdown',
    phrases:
      'download markdown, download file, download a copy, save as md, save as markdown, export markdown, download this note, download current note',
  },
  'export pdf': {
    label: 'Print or save as PDF',
    phrases:
      'print, print document, download pdf, export as pdf, save note as pdf, save file as pdf, create pdf, convert to pdf',
  },
  'export zip': {
    label: 'Download all notes as ZIP',
    phrases:
      'download all notes, download all files, export all notes, backup, backup notebook, back up all notes, zip backup, download notebook, save everything',
  },
  wq: { label: 'Save and open files', phrases: 'save and quit, save and switch files' },
  back: {
    label: 'Go back',
    shortcut: 'Alt ArrowLeft',
    phrases:
      'navigate back, jump backward, previous location, previous page, return to previous position',
  },
  forward: {
    label: 'Go forward',
    shortcut: 'Alt ArrowRight',
    phrases: 'navigate forward, jump forward, next location, next page',
  },
  edit: {
    label: 'Open or create by path',
    prefix: 'e',
    phrases: 'open by path, open path, create by filename',
  },
  quit: { label: 'Open the file picker', prefix: 'q', phrases: 'file picker, open picker' },
  ...featureCommands,
  diagram: {
    label: 'Insert Mermaid diagram',
    phrases: 'draw diagram, create flowchart, flow chart, insert graph, mermaid chart, add diagram',
  },
  'diagram sequence': {
    label: 'Insert sequence diagram',
    phrases: 'sequence chart, message sequence, interaction diagram',
  },
  'diagram state': { label: 'Insert state diagram', phrases: 'state machine, state transition diagram' },
  'diagram class': { label: 'Insert class diagram', phrases: 'uml class diagram, class relationships' },
  'diagram er': {
    label: 'Insert entity relationship diagram',
    phrases: 'er diagram, erd, database diagram, database schema',
  },
  'diagram xy': { label: 'Insert bar chart', phrases: 'bar graph, plot data, xy chart, column chart' },
} satisfies Record<string, Definition>
export type CommandId = keyof typeof definitions
export type ActionId = Exclude<CommandId, `${string} ${string}`>
export type CommandHandlers = Record<
  Exclude<ActionId, keyof typeof featureCommands>,
  (arg?: string) => unknown
>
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
export const normalKeys = new Map<string, CommandId>()
export const shortcutKeys = new Map<string, CommandId>()
for (const [id, def] of entries) {
  if (!id.includes(' ')) exNames.add(id)
  if (def.prefix) exPrefixes[id] = def.prefix
  for (const alias of def.aliases ?? []) {
    exNames.add(alias)
    aliases[alias] = id
  }
  if (def.vim) normalKeys.set(def.vim, id)
  if (def.shortcut) shortcutKeys.set(def.shortcut.toLowerCase(), id)
}

export function commands(editor: FeatureEditor, handlers: CommandHandlers) {
  const actions: Record<string, (arg?: string) => unknown> = { ...handlers }
  for (const [id, feature] of Object.entries<FeatureCommand>(featureCommands)) {
    actions[id] = (arg) => feature.run(editor, arg)
  }
  return (name: string, arg?: string): void => {
    const [id, param] = name.split(' ')
    if (Object.hasOwn(actions, id)) void actions[id](arg ?? param)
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

export type PaletteAction = { label: string; execute?: CommandId; keys: string[] }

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
export function commandSearch(keys: Bindings) {
  function index(action: PaletteAction, phrases?: string) {
    return {
      action,
      keys: action.keys.map(keyName),
      match: indexPhrases(action.label, phrases),
    }
  }
  const indexed = entries.map(([id, def]) => {
    const shortcuts = [
      def.shortcut,
      def.vim,
      ...[id, ...(def.aliases ?? [])].map(
        (key) => keys[key as keyof Bindings] && 'Space ' + keys[key as keyof Bindings],
      ),
      ':' + (def.prefix ?? id),
    ]
    return index(
      { label: def.label, execute: id, keys: shortcuts.filter((k): k is string => !!k) },
      def.phrases,
    )
  })
  for (const [label, key, phrases] of vimHelp) indexed.push(index({ label, keys: [key] }, phrases))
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

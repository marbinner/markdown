import type { Command } from './plugin.ts'

// Stable IDs are shared by the palette, menus, keyboard router and Vim.
export const coreCommands = {
  agent: {
    label: 'Agent chat · open, focus or hide',
    leader: 'a',
    shortcut: 'Ctrl K',
    phrases:
      'ask AI, ask a question, talk to assistant, open chat, start a chat, chat with agent, AI sidebar, close chat window, discuss or edit notes, new chat, clear chat, delete conversation, OpenRouter API key, change or remove API key',
  },
  'agent undo': {
    label: 'Undo what the agent did last',
    phrases:
      'undo agent changes, revert agent edits, undo comments, undo feedback, take back feedback, take back comments, restore comments, undo AI changes, undo sort, undo sorting, unsort my thoughts, put my thoughts back into the stream',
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
    label: 'Search in all notes',
    leader: 'fg',
    shortcut: 'Ctrl Shift F',
    aliases: ['grep'],
    phrases:
      'search all notes, search note contents, find in files, find in all files, search across files, search in all files, search text in all files, find text in all notes, search in all notes, search all documents, global search, live grep, search everywhere',
  },
  notes: {
    label: 'Toggle file sidebar',
    leader: 'e',
    shortcut: 'Ctrl B',
    phrases:
      'file browser, file explorer, file tree, folder tree, left sidebar, navigation bar, navbar, list all notes, all files, browse files',
  },
  new: {
    label: 'New note',
    leader: 'n',
    phrases: 'new file, create note, create file, blank document, add note, start writing',
  },
  'new here': {
    label: 'New note in this folder',
    phrases: 'new note here, create note in same folder, add note to folder, new file in folder',
  },
  rename: {
    label: 'Rename or move',
    leader: 'r',
    phrases:
      'rename or move current note, rename file, move file, change file name, change note title, move note to folder',
  },
  'rename folder': {
    label: 'Rename or move the folder of this note',
    phrases:
      'rename folder, move folder, rename directory, move directory, change folder name, move all notes in folder',
  },
  remove: {
    label: 'Delete current note',
    leader: 'd',
    phrases: 'delete file, delete note, remove note, trash file, move note to trash',
  },
  'remove folder': {
    label: 'Delete the folder of this note',
    phrases: 'delete folder, remove folder, delete directory, delete all notes in folder',
  },
  undomove: {
    label: 'Undo the last move or deletion',
    leader: 'u',
    phrases:
      'undo rename, undo move, undo delete, undo deletion, undo delete folder, put notes back, move folder back, revert rename',
  },
  report: {
    label: 'Copy problem report',
    aliases: ['bug'],
    phrases:
      'report a bug, report a problem, something broke, something went wrong, not working, error log, error message, debug, diagnostics, version, about this app, help with a problem, send feedback',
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
    label: 'Import notes or a ZIP backup',
    leader: 'i',
    phrases:
      'upload file, import note, load markdown file, open local file, import md, import files, import zip, open zip, restore backup, restore notebook, restore from zip, load backup, move notes here',
  },
  'import folder': {
    label: 'Import a folder of notes',
    phrases:
      'import directory, upload folder, open local folder, load folder, import vault, import obsidian vault, import notebook, restore unzipped backup',
  },
  write: {
    label: 'Save current note',
    leader: 'w',
    shortcut: 'Ctrl S',
    prefix: 'w',
    phrases: 'save file, save note, save now, save changes, write to disk',
  },
  recover: {
    label: 'Recover notes and drafts',
    phrases:
      'recover deleted notes and earlier drafts, recover local drafts, recover deleted files, restore deleted note, restore draft, local history, trash, undo delete, undelete file, lost notes, recycle bin',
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
    label: 'Settings',
    leader: 'c',
    shortcut: 'Ctrl ,',
    aliases: ['settings'],
    phrases:
      'edit settings, config.json, preferences, open settings, change settings, customize editor, keyboard settings, remap keys, keymap, edit config, change shortcuts, configure macros, latex macros, edit preferences',
  },
  plugins: {
    label: 'Turn plugins on or off',
    phrases:
      'extensions, add-ons, addons, optional features, manage plugins, enable plugin, disable plugin, install plugin, word count, count words, spell check, spelling',
  },
  live: {
    label: 'Toggle live view',
    leader: 'vl',
    phrases:
      'inline live preview, live view, live mode, preview markdown, render markdown, math preview, render math, live math, formatted view, preview equations',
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
  window: {
    label: 'Install as an app · own window',
    phrases:
      'install app, phone app, app on phone, get the app, open the editor in its own window, install editor, desktop app, standalone window, separate window, no tabs, hide tabs, hide address bar, hide url bar, without browser, add to dock, add to home screen, only the editor, pwa, full screen',
  },
  font: {
    label: 'Change the font of notes',
    phrases:
      'typeface, choose font, switch font, next font, other font, different font, font family, serif or monospace',
  },
  'font latex': {
    label: 'Font · Computer Modern, as in LaTeX',
    phrases:
      'latex font, tex font, standard math font, paper font, article look, cmu serif, latin modern, serif font',
  },
  'font serif': {
    label: 'Font · Source Serif',
    phrases: 'serif font, book font, proportional font, classic look, textbook look, no monospace',
  },
  'font ibm': {
    label: 'Font · IBM Plex Mono',
    phrases:
      'plex, monospace font, monospaced text, typewriter font, fixed width font, equal letter width',
  },
  'font jetbrains': {
    label: 'Font · JetBrains Mono',
    phrases: 'monospace font, code font, programming font, fixed width font',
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
      'login, log in, log out, logout, sign out, connect github, link github account, set up git backup, disconnect github, where are my notes stored, where are my notes saved',
  },
  sync: {
    label: 'Sync now',
    leader: '',
    phrases: 'sync notes, sync with github, save to github, back up notes, push changes, sync files',
  },
  conflicts: {
    label: 'Review conflicting notes',
    phrases:
      'sync conflict, resolve conflicts, merge versions, compare versions, side by side, local conflict',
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
  model: {
    label: 'Choose the agent’s model',
    phrases:
      'change agent model, switch AI model, pick a model, list models, model prices, use a different model, stronger model, cheaper model',
  },
  'model images': {
    label: 'Choose a model for images',
    phrases: 'vision model, image model, model that reads images, model for photos, multimodal model',
  },
  feedback: {
    label: 'Get feedback on this note',
    leader: 'vf',
    shortcut: 'Ctrl Shift M',
    phrases:
      'review my note, review this note, AI review, ask agent for comments, comment on my note, comment on my text, get comments, what do you think, critique, proofread, improve my writing, suggest improvements, feedback on selection, ask for new comments, review again',
  },
  'feedback edit': {
    label: 'Change what feedback looks for',
    phrases: 'edit feedback prompt, customize review, change review prompt, feedback instructions',
  },
  checkproof: {
    label: 'Check this proof',
    leader: 'vp',
    phrases:
      'check proof, verify proof, find errors in my proof, find gaps, review math, referee this, is this correct, check selection, check derivation, ask agent to check',
  },
  'checkproof edit': {
    label: 'Change how proofs are checked',
    phrases: 'edit proof prompt, customize proof check, change check prompt, proof instructions',
  },
  guide: {
    label: 'Editor guide',
    phrases:
      'documentation, manual, editor help, how to, user guide, tutorial, read docs, help with settings, how to use the editor, markdown syntax, cheat sheet, bold text, italic text, insert table, insert link, insert equation, write a formula, bullet list, commutative diagram',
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
  'export folder': {
    label: 'Download the folder of this note as ZIP',
    phrases: 'export folder, zip folder, download folder, download directory, back up folder',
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
} satisfies Record<string, Command>

export type CoreCommand = keyof typeof coreCommands

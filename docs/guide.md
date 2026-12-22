# Editor guide

## Overview

Write Markdown in the center of the window. In **live view**, the paragraph under the cursor shows its source. Move to another paragraph to see the formatting. Click a rendered paragraph, equation or diagram to edit it.

| To do this | Press |
| --- | --- |
| Find a command or shortcut | **Ctrl P** |
| Open or create a note | **Ctrl O** |
| Ask the notebook agent | **Ctrl K** |
| Edit settings | **Ctrl ,** |
| Save now | **Ctrl S** |

Use **Cmd** on a Mac. If you see **NORMAL** in the bottom bar, press **i** to type and **Esc** to return to normal mode. Click the mode badge to switch Vim off or on.

**Try asking the agent**

- “Make my text two pixels larger and keep the writing column centered.”
- “How do I preview equations while typing?”
- “Show relative line numbers and bind Space z to toggle the outline.”

Open this guide from the book icon, search **Editor guide** in the command palette, type `:guide` in Vim, or use `/guide` in chat.

## Settings

Press **Ctrl ,** or click the gear in the bottom bar to edit `config.json`. Save with **Ctrl S**. The layout menu has sliders for text size and column width. Preferences stay in this browser. Use **Download** and **Import** to move them between profiles. **Defaults** and **Import** fill the form for review before you save.

| Setting | Values |
| --- | --- |
| `fontSize` | 11–28 px, default 15. Scales source, prose and math. |
| `editorWidth` | 320–3200 px, default 820. The column shrinks to fit the window. |
| `alignment` | `left`, `center` or `right` |
| `theme` | `system`, `light` or `dark` |
| `layout` | `live` for previews or `editor` for source |
| `lineNumbers` | `relative` by default. The cursor line shows its line number and other lines show their distance from it. Also accepts `absolute` or `off`. |
| `numbered` | Number headings and display equations in every note. On by default. |
| `vim` | Enable Vim commands. Starts on for desktop and off for touch-first devices. |
| `wrap` | Wrap long source lines |
| `sidebar` | Show the file browser |
| `outline` | Show the heading outline on desktop |
| `keys` | Vim shortcuts after Space. See Shortcuts. |
| `macros` | One TeX definition per string. See Writing. |
| `agent.model` | OpenRouter model ID with tool support |
| `agent.instructions` | Personal guidance for future replies and edits |

Use `true` or `false` for switches. For example, ask “Use dark mode, wrap long lines and set the width to 940 pixels.” The agent can read your preferences and update individual settings. You review changes to the agent model or personal instructions before they take effect. It reports if the browser cannot save them. Use `/undo-settings` in the same chat tab to revert the last update before reloading.

## Plugins

Extra features are plugins that you can turn on and off. Type `:plugins` or search for “plugins” with **Ctrl P**. Changes apply right away and stay in this browser. The `plugins` field in `config.json` holds the same switches.

| Plugin | What it adds |
| --- | --- |
| Document outline | The headings of the note beside the text |
| Math editing | Formula colors in the source and a preview while you type |
| Links between notes | Path completion, following links and `:backlinks` |
| Smart paste | Embedded images and links from pasted addresses |
| Templates | `:template` inserts a note from the Templates folder |
| Diagram examples | `:diagram` inserts a starter to edit |
| Word count | The length of the note in the bottom bar |
| Spelling | Your browser’s spelling checker. Off until you turn it on |

Turning off a plugin never changes your notes. Math and diagrams still render.

## Shortcuts

**Ctrl P** lists commands and current keybindings. Use **↑** and **↓** or **Ctrl K** and **Ctrl J** to move through results. **Enter** selects and **Esc** cancels.

Describe what you want in your own words. Try “make the text bigger”, “equation numbers”, “find in all files” or “download as PDF”. Search works offline and accepts partial words, different word orders and small typos. The result shows the command that **Enter** will run. A toggle switches the current setting.

| Action | Shortcut | Default Vim keys |
| --- | --- | --- |
| Commands | Ctrl P | Space p |
| Open or create | Ctrl O | Space o or Space s |
| Delete the highlighted note in the file picker | Ctrl D | |
| Search all notes | Ctrl Shift F | Space fg |
| Find in this note | Ctrl F | `/` |
| Find and replace | | `:search` |
| File browser | Ctrl B | Space e |
| Heading outline | Ctrl Shift O | Space m |
| Back or forward | Alt ← or Alt → | `:back` or `:forward` |
| Agent | Ctrl K | Space a |
| Save | Ctrl S | Space w |
| Settings | Ctrl , | Space c |
| Toggle live view | | Space vl |
| Toggle numbered mode | | Space vn or `:numbered` |
| Zoom out or in | | Space - or Space + |
| Narrow or widen | | Space [ or Space ] |
| Reset width and zoom | | Space 0 |

With Vim on, **Ctrl F** opens the same search as `/`. Enter a pattern and press **Enter**. Use `n` for the next match and `N` for the previous one. For replacements, type `:search` or choose **Find and replace in this note** from the command palette. With Vim off, **Ctrl F** opens find and replace directly.

**Customize Vim keys**

Press **Esc** first, then Space and the mapped keys in order. In `keys`, set `"outline": "z"` for Space z. Use an empty string to disable a binding. Choose up to four characters from lowercase a–z, digits, `?`, `+`, `-`, `[` and `]`. Each binding must be unique and cannot start with another binding. The Ctrl and Cmd shortcuts stay available.

## Writing

**Math**

Type `$x^2$` or `\(x^2\)` in a sentence. In live view a small box shows all the inline equations on the current line, in order. It highlights the one you’re editing and stays visible as you move through the surrounding text. For a display equation put `$$` on separate lines above and below the formula. The preview appears under the source. Guessed braces and arguments stay out of your note.

Define macros as strings in the `macros` array. For example, `"\\N = \\mathbb{N}"` in JSON lets you type `$\N$` in Markdown. Ask the agent to add a macro while keeping your other definitions.

**Numbered mode**

Numbered mode starts on. To toggle it, choose **Layout → Numbered mode**, search for **numbered** with **Ctrl P**, or ask the agent. The setting applies to all notes in this browser. Each note starts its own sequence.

- Headings from `#` through `######` follow the outline hierarchy. For example, `# Results`, `## Trial A`, `## Trial B` and `# Discussion` become **1 Results**, **1.1 Trial A**, **1.2 Trial B** and **2 Discussion**.
- Display equations such as `$$x^2$$` get right-aligned labels **(1)**, **(2)** and so on across sections. A manual `\tag{A}` keeps its label and skips the automatic count. Inline math stays unnumbered.
- Numbers update as you edit. They appear in live view, the heading outline and HTML or PDF exports. Your Markdown and ZIP backups keep the original text.

**Links and structure**

- Start a heading with `# ` or `## `. The faint number on the right of each outline entry shows the heading’s starting line, even with numbered mode off. Click the heading or its line number to jump there, or use **Alt ↑** and **Alt ↓** with the outline open.
- Type `[label](` and choose a note with **Tab**. Use `:backlinks` to find incoming links.
- Follow a link with **Ctrl** and a click, or **Cmd** on a Mac. In Vim, `gf` follows the link at the cursor. Web pages open in a new tab.
- Link to a heading with `[label](Note.md#the-heading)`. Write the heading in lowercase with dashes for spaces, as on GitHub. Leave out the note to link within the same one.
- When you rename or move a note, the dialog offers to update the links to it. Earlier versions stay available with `:recover`.
- Save a note under `Templates/` and run **Insert a note template** to insert its text at the cursor.
- Paste an image to embed it. Add a language name to a code fence for highlighting. Search **diagram** in the palette to insert an editable Mermaid example.

## Notes

**Find or create**

Press **Ctrl O** and type a filename or a few words from a passage. Preview a match and press **Enter** to open it. To create a note, type a path like `Research/Ideas` and press **Ctrl Enter**. Use the filename menu in the bottom bar to rename, move, export or delete a note.

Press **Ctrl D** in the file picker to delete the highlighted note. Check the filename, then choose **Delete note** or press **Esc** to cancel. The picker keeps your search. Deleting a different note leaves your current draft open.

**Save and recover**

Edits save locally as you type. **Ctrl S** requests an immediate save and sync if GitHub is connected. Open the backup status to check whether changes have reached GitHub. Use **Recover deleted notes and earlier drafts** to restore a local copy under a new name. **Version history** shows saved GitHub versions of the current note. If the status reads **Sync issue**, open it to see which note could not sync and why. Other notes keep syncing.

**Back up and export**

Use the account icon to link a private GitHub notebook. Local notes can be lost if you clear site data. Download a ZIP for a separate copy of the notebook. To export just the current note, search for Markdown, HTML or PDF export in the palette. Settings and chat history stay out of note exports.

**Updates**

An **Update** button appears in the bottom bar when a new version of the editor is ready. It saves your work and restarts the editor. Close other editor windows first.

## Agent

Press **Ctrl K** and enter an OpenRouter key in the key form. **Use once** keeps it in this tab until reload. A linked notebook can also supply a key. Keep credentials out of messages, notes and settings. Model requests use your OpenRouter credits.

Select text before opening chat to give the agent a passage to discuss. **Enter** sends, **Shift Enter** inserts a line break and **Ctrl C** stops a run. **Esc** returns to the editor. Press **Ctrl K** in chat to hide it.

With chat focused, press **Page Up** or **Page Down** to scroll through messages. **Ctrl U** scrolls up half a page and **Ctrl D** scrolls down half a page. Your draft and selection stay in place. Scroll up to read while the agent replies, then return to the bottom to follow new text. **Ctrl F** searches the conversation.

While the agent works, the bar above the message box shows the current action and elapsed time. Click it to see details. If you hide chat, the activity moves to the bottom bar. Click it to reopen chat.

**What the agent sees**

Use `/context` before sending to inspect the text around your cursor and recent changes. Each side of the cursor includes up to three surrounding lines and 480 characters. The agent gets up to three short before-and-after excerpts of edits to this note in the last ten minutes, including deleted text. When you send another message, the previous automatic excerpts drop out of the conversation sent to the model. Your explicit selections and original local trace remain.

The agent can look up this guide, read settings and edit notes. Questions can be answered without changes. Direct edit requests apply immediately. Note edits follow normal backup behavior. Browser preferences stay local. Changes to the model or personal instructions take effect on the next run.

| Chat command | What it does |
| --- | --- |
| `/guide` | Open this guide locally |
| `/context` | Preview nearby text and recent edits locally |
| `/undo-settings` | Revert the last agent settings update in this tab |
| `/undo` | Reverse the last run that edited notes |
| `/instructions` | Edit your personal instructions |
| `/usage` | Review token use and cost |
| `/trace` | Inspect model requests and tool results |
| `/search` | Search this conversation |
| `/compact` | Summarize older messages |
| `/clear` | Choose **Clear chat** to erase the conversation, trace and agent undo history in this browser. Open chat windows clear immediately. Your notes stay unchanged. |
| `/key` or `/forget` | Change or remove the browser key |

OpenRouter and the model provider receive messages, editor context, personal instructions, notebook guidance from the root `AGENTS.md` and any note contents or settings the agent reads. Only use chat for material you are comfortable sharing. Opening this guide locally makes no model request.

## Integrations

Tools running on the editor page can use `window.markdownEditor` after the notebook opens. Call `position()` for the active note and cursor. Call `subscribe(listener)` to receive new events in this tab. The returned function stops that subscription.

```js
const editor = window.markdownEditor
let charactersInserted = 0
const stop = editor.subscribe((event) => {
  if (event.version !== 1) return
  if (event.type === 'document.changed' && event.origin === 'user') {
    charactersInserted += event.inserted
  }
})
// Call stop() when the tool closes.
```

**Version 1**

Every event has a `type`, a schema `version`, a per-tab `sequence` number and a `time` in milliseconds since the Unix epoch. Listeners run synchronously. Keep them short and move heavy work to a worker. The stream has no replay or network transport. Events can include private note paths. They omit note text, selection text, setting values, chat messages and credentials.

| Event | Data |
| --- | --- |
| `note.opened` | Active note and cursor after opening a buffer or changing its path |
| `selection.changed` | Current position after moving, selecting or editing |
| `mode.changed` | Note `path` and editing `mode` |
| `document.changed` | Active note `path`, `origin`, `from`, `to`, `rangeCount`, `inserted`, `removed` and resulting `length` |
| `note.persisted` | Local save of changed note data, with `path`, `deleted` and `dirty`. Cursor-only saves are skipped. A dirty note still needs backup. |
| `settings.changed` | Changed top-level `fields`, `origin` (user or agent) and whether the browser `saved` them |

A position contains `path`, `mode`, `line`, `column`, `offset`, `rangeCount` and optional selected `lines`. Lines and columns start at 1. Offsets and lengths count UTF-16 code units in Markdown with LF line endings. Offsets start at 0.

Document changes come from `user`, `undo`, `redo`, `agent` or `external` (sync or another tab). The range from `from` up to but excluding `to` bounds all changes in the old document. Counts exclude unchanged gaps between edits.

**Agent snapshots**

The chat builds one snapshot when you send a message. It includes the position, text on both sides of the cursor, up to 64 selection ranges sharing a 12,000-character text budget, up to three recently edited paths and up to three recent edits. Each edit records its original line and column, clipped before and after text, inserted and removed lengths and age in seconds. Use `/context` to inspect the excerpts. Tools that need a complete passage should read the note.

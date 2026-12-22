# Working on the editor

The editor is a small core plus plugins. The core opens, edits, renders, saves and syncs notes. Everything else is a plugin that can be turned off. Plugins import from the core. The core never imports a plugin, except for the Markdown rules listed in `src/plugins/syntax.ts`.

| Folder | What it holds |
| --- | --- |
| `src/main.ts`, `src/app.ts` | `main.ts` registers the plugins, reads the settings and makes sure the page may open the notebook. `app.ts` connects the parts below to the page. |
| `src/core/` | Settings, commands, keyboard shortcuts, editor events and the plugin system. |
| `src/editor/` | The CodeMirror editor, live view and jump history. `pointer.ts` handles the mouse on rendered text, with `align.ts` and `blockText.ts` to find the matching Markdown. `images.ts` shows the data of embedded images as labels. |
| `src/render/` | The Markdown parser, its worker, diagrams and exports. |
| `src/notebook/` | Notes, links and storage. `autosave.ts` schedules writes. `persistence.ts` journals them, checks for conflicts and stores recovery snapshots, and `retention.ts` decides which to keep. `merge.ts` combines two edits of a note and `conflicts.ts` settles those it cannot. `notebookSession.ts` manages the open note and changes from other windows, sync and the agent. |
| `src/sync/` | GitHub sign-in and requests. `reconcile.ts` compares the notebook with GitHub and picks the next upload. `sync.ts` handles timing and retries. `review.ts` shows conflicting versions side by side. |
| `src/search/` | The picker, ranking and the search worker. |
| `src/ui/` | Dialogs, menus, the file sidebar, the update button and shared styles. |
| `src/agent/` | The assistant. `bridge.ts` loads chat on demand, `runtime.ts` runs Pi, `context.ts` selects replayable messages and `requests.ts` records provider payloads separately. Keep local undo snapshots and raw request traces out of prompts. |
| `src/plugins/` | One folder for each plugin. |

## Adding a plugin

1. Create `src/plugins/<name>/index.ts` and export one `Plugin` object.
2. Add it to the list in `src/plugins/index.ts`.

That is all. The plugin appears in `:plugins` and `config.json`, and its commands appear in the palette, Vim and the keyboard help. This complete example adds `:today`, which also runs with **Space j**:

```ts
import type { Plugin } from '../../core/plugin'

export const today: Plugin = {
  id: 'today',
  label: 'Today’s date',
  description: 'Inserts the date at the cursor.',
  commands: {
    today: {
      label: 'Insert today’s date',
      phrases: 'date, calendar, journal entry',
      leader: 'j',
      run: (editor) => editor.replaceSelection(new Date().toLocaleDateString()),
    },
  },
}
```

A plugin can have any of these parts:

- **`commands`** are named actions. Add `leader`, `shortcut` or `vim` for keys and `menu` for a place in the layout menu. Two commands can never share a name or a key. The unit tests catch that.
- **`start(editor)`** runs when the plugin turns on. Use it to follow events, as in `word-count`, or to add a side panel, as in `outline`. Everything registered through `editor` is removed when the plugin turns off. Return a function to clean up anything else, such as a timer.
- **`extensions(editor)`** returns CodeMirror extensions, as in `math` and `links`. They apply to every note. For suggestions while typing, call `editor.complete(source)` in `start` instead of adding your own `autocompletion()`. All plugins share one list. See `src/plugins/links/completion.ts` for an example.
- **`style`** is CSS for the Markdown it adds, usually from `./style.css?inline`. It is in the page while the plugin is on, and in exported pages.
- **`enabled: false`** leaves the plugin off until someone turns it on, as in `spellcheck`.

`src/core/pluginEditor.ts` defines what `editor` can do. Read text on demand with `editor.text()`, and use `editor.replaceSelection(text)` for undoable edits. Use `editor.replace({ from, to, insert })` to change another part of the note without moving the cursor, and `editor.insertBlock(markdown)` for Markdown that needs lines of its own. It adds the blank lines around it. `editor.create(path, text, { cursor, draft })` creates a note and opens it, or opens the one that is there without changing it. A draft does not sync before someone writes in it. `editor.defineMacros(list)` adds TeX macros until the plugin turns off. See `daily` and `macros`. Pass paths to `editor.chooseNote` to let people pick a note. Keep document contents out of event payloads. Don't touch the page while the module loads, since the tests load plugins without a browser. A plugin that fails shows a message and leaves the rest of the editor running.

### Adding to Markdown

A plugin can also teach notes new Markdown. Write an ordinary markdown-it plugin in `src/plugins/<name>/syntax.ts` and list it in `src/plugins/syntax.ts` under the id of the plugin. The same rules draw live view, chat replies, exports and print. This example centers a paragraph written as `-> text <-`:

```ts
import type { Syntax } from '../../render/syntax'

export const centered: Syntax = (md) => {
  md.core.ruler.after('block', 'centered', ({ tokens }) => {
    for (const [i, text] of tokens.entries()) {
      const words = text.type === 'inline' && /^-> (.*) <-$/.exec(text.content)?.[1]
      if (!words) continue
      text.content = words
      tokens[i - 1].attrSet('class', 'centered')
    }
  })
}
```

Its `index.ts` holds the plugin itself, with `style: '.centered { text-align: center }'`.

The rules run in a worker, so nothing that `syntax.ts` imports may need the page. That is why they are listed apart from the plugins. `state.env` tells whether numbered mode is on and holds the labels that `\ref` can show. See `NoteEnv` in `src/render/syntax.ts`. Exports leave out elements with the class `live-only`. If a rule throws, the note is drawn without that plugin and the browser console says why. `tasks` is a short complete example.

Plugins ship with the app and work offline. The public `window.markdownEditor` interface remains read-only.

## Integrations

The [integration guide](guide.md#integrations) describes the local `window.markdownEditor` API and its events. [Events](../src/core/events.ts) carry metadata only. [Editor snapshots](../src/core/editorContext.ts) supply bounded text to chat on demand. [Change analysis](../src/core/changes.ts) is shared by live rendering, event summaries and recent edits.

## Checks

```sh
npx playwright install chromium
npm run check
```

This runs the unit tests, the type-checked production build and the browser tests in Chromium. For Firefox and WebKit, the engine of Safari, run `npx playwright install` and `npm run test:browsers`. GitHub runs all three before it publishes a new version.

The browser tests answer sign-in, sync and the agent with simulated services, and they cannot reach the internet. Tag a test with `@chromium` if only Chromium can run it, or `@offline` if it needs the service worker without a network.

For a live check, create a disposable note, type `:w`, verify its commit in the private repository, and open it from a second browser profile. Run `npm run benchmark` with the production preview on port 4173 to time editing a note with 600 formulas and finding a note among 1,000.

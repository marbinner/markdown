# Working on the editor

The editor is a small core plus plugins. The core opens, edits, renders, saves and syncs notes. Everything else is a plugin that can be turned off. Plugins import from the core. The core never imports a plugin, except for the Markdown rules listed in `src/plugins/syntax.ts`.

| Folder                      | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`, `src/app.ts` | `main.ts` registers the plugins, reads the settings and makes sure the page may open the notebook. `app.ts` connects the parts below to the page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/core/`                 | Settings, commands, keyboard shortcuts, editor events and the plugin system. `problems.ts` remembers errors for the problem report and removes private content from them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/editor/`               | The CodeMirror editor, live view and jump history. `pointer.ts` handles the mouse on rendered text, with `align.ts` and `blockText.ts` to find the matching Markdown. `images.ts` shows the data of embedded images as labels. `composing.ts` makes the keyboard of a phone finish its word before an edit. `newLine.ts` starts new lines in quotes, lists and equations. `vimMessages.ts` puts the messages of Vim in plain words. `drawing.ts` cleans up drawn text for use elsewhere on the page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src/render/`               | The Markdown parser, its worker, diagrams and exports. `background.ts` talks to the worker, which only knows the note it is given. `elsewhere.ts` finds what references to other notes show. `tables.ts` keeps the bars in formulas from ending a table cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `src/notebook/`             | Notes, links and storage. `moves.ts` plans what a rename or move does to every note in a folder, and `links.ts` updates the links. `labels.ts` knows which labels each note has and reads a note again only after its text has changed. `autosave.ts` schedules writes. `persistence.ts` journals them, checks for conflicts and stores recovery snapshots, and `retention.ts` decides which to keep. `merge.ts` combines two edits of a note and `conflicts.ts` settles those it cannot. `stream.ts` and `archive.ts` know where the stream of thought and its archive are and what the archive says. `places.ts` remembers where something should go that takes a while and finds the place again after edits and renames. `comments.ts` keeps a comment on its passage while the text changes, and `commentStore.ts` saves comments in this browser, apart from the notes. `notebookSession.ts` manages the open note and changes from other windows, sync and the agent. |
| `src/sync/`                 | GitHub sign-in and requests. `reconcile.ts` compares the notebook with GitHub and picks the next upload. `sync.ts` handles timing and retries. `review.ts` shows conflicting versions side by side.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `src/search/`               | The picker, ranking and the search worker.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `src/ui/`                   | Dialogs, menus, the file sidebar, the update button and shared styles. `viewport.ts` measures the part of the page above an on-screen keyboard.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/agent/`                | The assistant. `bridge.ts` loads chat on demand, `runtime.ts` runs Pi, `context.ts` selects replayable messages and `requests.ts` records provider payloads separately. `checks.ts` puts together what `/feedback` and `/check-proof` send, `proof.ts` finds the proof to check, and `comments.ts` lets the agent comment on passages and change its comments. `stream.ts` sorts the stream of thought, with `thoughts.ts` to take it apart, `filing.ts` to add to a note, `filedText.ts` to see what is missing or doubled and `notesMap.ts` to tell the agent which notes there are. `transcribe.ts` asks a model what a photo says, and `pictures.ts` prepares images for chat. Keep local undo snapshots and raw request traces out of prompts.                                                                                                                                                                                                                          |
| `src/plugins/`              | One folder for each plugin.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Adding a plugin

1. Create `src/plugins/<name>/index.ts` and export one `Plugin` object.
2. Add it to the list in `src/plugins/index.ts`.

That is all. The plugin appears in `:plugins` and `config.json`, and its commands appear in the palette, Vim and the keyboard help. This complete example adds `:clock`, which also runs with **Space j**:

```ts
import type { Plugin } from '../../core/plugin'

export const clock: Plugin = {
  id: 'clock',
  label: 'Clock',
  description: 'Inserts the time at the cursor.',
  commands: {
    clock: {
      label: 'Insert the time',
      phrases: 'hour, minutes, timestamp',
      leader: 'vk',
      run: (editor) => editor.replaceSelection(new Date().toLocaleTimeString()),
    },
  },
}
```

A plugin can have any of these parts:

- **`commands`** are named actions. Add `leader`, `shortcut` or `vim` for keys and `menu` for a place in the layout menu. Two commands can never share a name or a key. The unit tests catch that.
- **`start(editor)`** runs when the plugin turns on. Use it to follow events, as in `word-count`, or to add a side panel, as in `outline`. Everything registered through `editor` is removed when the plugin turns off. Return a function to clean up anything else, such as a timer.
- **`extensions(editor)`** returns CodeMirror extensions, as in `math` and `links`. They apply to every note. For suggestions while typing, call `editor.complete(source)` in `start` instead of adding your own `autocompletion()`. All plugins share one list. See `src/plugins/links/completion.ts` for an example.
- **`style`** is CSS for the Markdown it adds, usually from `./style.css?inline`. It is in the page while the plugin is on, and in exported pages.
- **`enabled: false`** leaves the plugin off until someone turns it on, as in `spellcheck`. With `enabled: 'touch'` it starts on only on phones and tablets, as in `touch-keys`.

`src/core/pluginEditor.ts` defines what `editor` can do. Read text on demand with `editor.text()`, and use `editor.replaceSelection(text)` for undoable edits. Use `editor.replace({ from, to, insert })` to change another part of the note without moving the cursor, and `editor.insertBlock(markdown)` for Markdown that needs lines of its own. It adds the blank lines around it. `editor.create(path, text, { cursor, draft })` creates a note and opens it, or opens the one that is there without changing it. A draft does not sync before someone writes in it. `editor.defineMacros(list)` adds TeX macros until the plugin turns off. See `daily` and `macros`. Pass paths to `editor.chooseNote` to let people pick a note, and a line and column for each path to show that place in the preview. See `links`.

- `editor.otherLabels()` lists the labels of the other notes. `editor.draw(note, lines, { links, beside })` draws some lines of any note as they look there. It returns a finished element for a card or a dialog. Its links lead nowhere unless `links` is set. For a text of your own, leave the path empty and name the note it is about in `beside`. See `link-previews` and `comments`.
- `editor.bar(id, label)` adds a row of buttons below the bar at the bottom. A button that changes the note while someone writes should first call `finishWord(view)` from `src/editor/composing.ts`. Otherwise the keyboard of an Android phone may overwrite the last word. See `touch-keys`.
- `editor.refresh()` asks for the plugin’s `extensions` again when they should change, and the page stays where it is. Don’t register anything else in `extensions` then. The facet `renderAll` in `src/editor/live.ts` draws every block, also the one with the cursor, for plugins that show a note without editing it. `editor.canGoBack()` says whether the command `back` has somewhere to go. See `reading`.
- `editor.save(path, text)` writes a note that the plugin keeps, without opening it. `editor.combine(path, how)` says how sync combines the versions of two devices. `how` gets the original, which is missing if there is none, and both versions. It returns the result, or nothing to leave it to the usual merge. See `review`.
- `editor.dialog(title, content, closed)` shows an element in the dialog and returns a function that closes it. The event `notes.moved` lists the old and new paths after a rename or a move in this window.
- The `label` of a command can be a getter, which the palette reads whenever it opens, also while the plugin is off.
- `editor.place()` remembers the cursor for something that takes a while. The place holds while people write on, rename the note or open another one. Call its `release()` when you are done. `editor.transcribe(job)` lets the model for images write into a place what photos say. See `photo`. Take pictures with `receiveImages` and `chooseImages` from `src/ui/photos.ts`, and embed them with `compact`, which makes them smaller and removes location data.
- `editor.writeOn()` lets someone write at the end of the open note right away, `editor.goOn()` lets them write on at the cursor, `editor.canWrite()` says whether they can change the note, `editor.invite(path, text)` says something else in an empty note, and `editor.sort(job)` lets the agent sort the stream of thought. See `stream`.
- `editor.button(id, run)` adds a button to the bar at the bottom, which stays hidden until the plugin shows it. See `comments`.
- `editor.comments` reads, adds and removes comments on a note. `dismiss` takes them away and remembers them for the agent, and `face` tells it which one is open. Call `editor.comments.follow(path, changes, doc)` for each edit, so that they stay on their passages. The agent can only comment while a plugin watches them with `editor.comments.watch`. Give an element over the text the class `over-text`. Then a tap on it does not count as a tap on the text, and links in it open with a plain click. See `comments`.

In `src/plugins/review`, `cards.ts` finds cards in a note, `file.ts` reads, writes and combines `Review.md`, `deck.ts` matches cards with their lines, `schedule.ts` is FSRS 6, `book.ts` keeps all of it up to date and `session.ts` is the view. The file keeps the days and grades, and each new due day is computed from them.

When you catch an error that nobody should see, pass it to `logProblem('What failed', error)` instead of `console.error`, so that it appears in the problem report. Never put note text or names in the first argument, since it is copied as it is.

Keep document contents out of event payloads. Don't touch the page while the module loads, since the tests load plugins without a browser. A plugin that fails shows a message and leaves the rest of the editor running.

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

The rules run in a worker, so nothing that `syntax.ts` imports may need the page. That is why they are listed apart from the plugins. `state.env` tells whether numbered mode is on and holds the labels that `\ref` can show. Add a label with `labels.define(name, number)`. It returns false if the name is taken, and references then say so. See `NoteEnv` in `src/render/syntax.ts`. Exports leave out elements with the class `live-only`. If a rule throws, the note is drawn without that plugin and the browser console says why. `tasks` is a short complete example.

Plugins ship with the app and work offline. The public `window.markdownEditor` interface remains read-only.

## Integrations

The [integration guide](guide.md#integrations) describes the local `window.markdownEditor` API and its events. [Events](../src/core/events.ts) carry metadata only. [Editor snapshots](../src/core/editorContext.ts) supply bounded text to chat on demand. [Change analysis](../src/core/changes.ts) is shared by live rendering, event summaries and recent edits.

## Checks

```sh
npx playwright install chromium
npm run check
```

This runs the unit tests, the type-checked production build and the browser tests in Chromium. For Firefox and WebKit, the engine of Safari, run `npx playwright install` and `npm run test:browsers`. GitHub runs all three before it publishes a new version.

The build adds a content security policy, so the page only runs its own code and only talks to GitHub, OpenRouter and the sign-in service. A feature that needs another host has to add it to `policy()` in `vite.config.ts`. The dev server has no policy, so try such a feature with `npm run build` and `npm run preview`.

The build takes its version from the last commit that changed the app, so it needs the full Git history. Without it, the problem report shows the latest commit or “unknown”.

The browser tests answer sign-in, sync and the agent with simulated services, and they cannot reach the internet. Tag a test with `@chromium` if only Chromium can run it, or `@offline` if it needs the service worker without a network.

For a live check, create a disposable note, type `:w`, verify its commit in the private repository, and open it from a second browser profile. Run `npm run benchmark` with the production preview on port 4173 to time editing a note with 600 formulas and finding a note among 1,000.

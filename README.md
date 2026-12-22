# Markdown editor

A keyboard-first Markdown editor with a centered writing view, Vim keybindings, live KaTeX math, offline drafts, and optional versioned backups in a private GitHub repository. The public site works without an account. Only a confirmed GitHub write counts as a remote save.

Open the [Editor guide](docs/guide.md) for writing, shortcuts, settings, backups and chat. In the app, click the book icon, search **Editor guide** with **Ctrl P**, type `:guide` in Vim or use `/guide` in chat. The same chapters are available offline and to the agent on demand.

![Editing a formula in a centered column with surrounding text and math rendered inline](docs/live.png)

**Space vl** switches between live preview and plain Markdown in Vim normal mode. In live preview, move the cursor into a paragraph, equation, list or code block to edit its source. The block renders again when you leave it. Clicking or tapping a rendered block also opens its source. A selection reveals every block it touches. The saved file is always Markdown.

## Editor integrations

The [integration guide](docs/guide.md#integrations) describes the local `window.markdownEditor` API and the version 1 event schema. [Events](src/core/events.ts) carry metadata. [Editor snapshots](src/core/editorContext.ts) supply bounded text to chat on demand. [Change analysis](src/core/changes.ts) is shared by live rendering, event summaries and recent edits.

## Run locally

Use Node.js 22.22+ or 24 and npm. Install dependencies with `npm ci`. Use `npm run dev` for development, or run the production build for offline use.

```sh
npm run build
npm run preview -- --port 4173
```

Open [the local notebook](http://localhost:4173/markdown/). After the first successful load, the app caches its own code, fonts, and icons. Use the browser's install command or Add to Home Screen where available. The installed app and each browser profile can have separate local storage. Connect to the same repository on each device.

## Publish on GitHub Pages

1. In [Pages settings](https://github.com/marbinner/markdown/settings/pages), select **GitHub Actions** as the publishing source.
2. Push the included workflow and source to `main`. For this checkout, use `git push -u origin main` with an authenticated Git account.
3. Check [Publish Markdown editor](https://github.com/marbinner/markdown/actions/workflows/pages.yml). After a successful deployment the default URL is [marbinner.github.io/markdown/](https://marbinner.github.io/markdown/). The workflow uses the site's Pages base path and publishes only `dist/`. You can also run the workflow manually.

Use a dedicated hostname for the notebook if you host any untrusted scripts on other Pages sites under the same hostname. [Browser storage is shared across paths on one origin](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy#cross-origin_data_storage_access). Use a trusted device or a private browser window. Anyone with access to your unlocked profile can open cached notes.

## Connect private backups

Create a **separate [private repository](https://github.com/new)** for notes. Initialize it with a README so the default branch exists. The editor synchronizes ordinary UTF-8 `.md` files there, including the README. Use a dedicated, non-fork repository with a writable default branch. Keep it private. Files and history are readable by anyone who has access to that repository.

### Sign in with GitHub

On a trusted device, open the account icon at the bottom right (or press **Space g**) and choose **Continue with GitHub** and approve access on GitHub. Back in the editor, select a private repository and choose **Sync notes**. The editor remembers your choice in this browser. It only saves the new credentials and starts syncing after you confirm the destination. Closing the picker leaves the notebook unchanged.

The picker lists [repositories available to both you and the GitHub App](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token) where you have write access. It skips forks and archived or disabled repositories. If a repository is missing, choose **Manage GitHub access**, update the app’s repository selection on GitHub, then **Refresh list**. A linked notebook can reconnect only to its original repository. To switch, see [Sign out and protect saved credentials](#sign-out-and-protect-saved-credentials).

If you only see the token form, the site owner needs to [enable GitHub sign-in](#enable-github-sign-in) once.

### Keep me signed in with a personal access token

This works on GitHub Pages without a server or any build settings.

1. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for **only the private notes repository**. Grant **Contents** read and write access and set an expiration date. Follow [GitHub’s guidance on limiting token access](https://docs.github.com/en/rest/authentication/keeping-your-api-credentials-secure).
2. Open the account icon at the bottom right and enter the repository as `owner/notes`. If GitHub App sign-in is enabled, expand **Use a personal access token**.
3. Paste the token in the password field. On a trusted device, select **Keep me signed in on this device**, then **Connect private repository**. Leave it unchecked to keep the token in memory only until reload.

The editor checks the private repository before saving the token. A remembered session reconnects when you reopen the editor in the same browser profile. When the token expires or is revoked, sign in again with a new token. Local edits stay queued for the same repository. Never paste a token into source code, a build variable, a note, or a support message.

### Sign out and protect saved credentials

**Account → Sign out and keep local notes** forgets the credentials and pauses sync, even offline. The repository name and ID stay linked to the notebook to prevent accidentally uploading drafts elsewhere. To remove the notebook and switch repositories, finish syncing and choose **Sign out and clear local notes** (or **Clear local notes** if already signed out). Signing out here does not revoke access at GitHub. You can [revoke a token](https://github.com/settings/personal-access-tokens) or [review app authorizations](https://github.com/settings/apps/authorizations) there.

For both sign-in methods, the editor encrypts saved credentials with AES-GCM and stores them with a non-exportable Web Crypto key in IndexedDB. Anyone using the browser profile or running scripts on the same origin can still use the credentials. See [OWASP’s guidance on browser storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#client-side-databases). Notes are cached as plain text. Use a dedicated hostname if other sites on your GitHub Pages origin run untrusted code.

## Enable GitHub sign-in

The site owner sets this up once. The editor uses [GitHub App OAuth with PKCE](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app). The included Cloudflare Worker holds the app’s client secret and exchanges authorization codes and refresh tokens. The browser lists repositories and syncs notes directly with GitHub.

1. [Register a private GitHub App for this Pages site](https://github.com/settings/apps/new?name=marbinner-markdown-sync&url=https%3A%2F%2Fmarbinner.github.io%2Fmarkdown%2F&callback_urls%5B%5D=https%3A%2F%2Fmarbinner.github.io%2Fmarkdown%2F&contents=write&webhook_active=false&public=false&request_oauth_on_install=false). The link [prefills the registration](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-using-url-parameters). Confirm the **Callback URL** (also called **Redirect URI**) under user authorization is `https://marbinner.github.io/markdown/`, including the final slash. Enter it manually if the form left it empty. Keep user token expiration enabled. Leave webhooks and **Request user authorization during installation** off. Grant **Contents** read and write access and restrict installation to your account. Under **Install App**, choose **Only select repositories** and grant access to the private notebooks you want in the picker.
2. Check the public **Client ID** and callback in [worker/public.ts](worker/public.ts). Both the Worker and editor use this registration by default. Generate a client secret in GitHub and store it only in Cloudflare using the interactive prompt below or [Workers & Pages → Settings → Variables and Secrets](https://developers.cloudflare.com/workers/configuration/secrets/#via-the-dashboard) with type **Secret** and name `CLIENT_SECRET`. The public client ID is distinct from the app ID.
3. From this repo, deploy with [Wrangler](https://developers.cloudflare.com/workers/configuration/secrets/). Use a Node version supported by the current Wrangler CLI.

```sh
cd worker
npx wrangler login
npx wrangler deploy
npx wrangler secret put CLIENT_SECRET
```

4. This checkout uses `https://markdown-auth.marbinner.workers.dev` only at `https://marbinner.github.io/markdown/`. No Actions variables are required for this site. For another deployment, configure the matching callback URL, origin and client ID on the Worker and set the following public [Actions variables](https://github.com/marbinner/markdown/settings/variables/actions). Run the Pages workflow and reopen the app after closing all old tabs.

| Variable | Value |
| --- | --- |
| `VITE_AUTH_URL` | Worker origin, e.g. `https://markdown-auth.example.workers.dev`, without `/token` |
| `VITE_CLIENT_ID` | Optional override when using a different registration. Must match the Worker’s `CLIENT_ID`. |

The repository is selected at sign-in. Existing installations can remove the old `VITE_NOTES_REPO` variable and redeploy the Worker. The editor [renews the user token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens) before expiry and retries once if GitHub rejects an access token early. If GitHub rejects the refresh token, sign in again.

For local OAuth development use a separate registration, match the callback and Worker `APP_URL` to the local URL, and put public variables in an ignored `.env.local` file. Vite exposes all `VITE_*` values to visitors.

## Notebook agent

Press **Ctrl K** (**Cmd K** on Mac) to open or focus chat from the editor. In Vim you can also use **Space a** in normal or visual mode, or type `:agent`. Chat opens beside the writing column, with the input just below the middle of the screen. On narrow screens it docks below the document.

Press **Esc** in chat to return to the editor with the conversation still visible. Press **Ctrl K** with chat focused to hide it. Your draft, scroll position and any running task are preserved. To return, press **Ctrl K** from the editor or click the activity in the footer.

Enter a dedicated [OpenRouter API key](https://openrouter.ai/settings/keys) with a spending limit. **Save key** remembers it across reloads using AES-GCM and a non-exportable key in IndexedDB. **Use once** keeps it in this tab until reload. Only save on a trusted device and origin. Scripts on the origin and anyone using your unlocked profile could use a saved key. [OpenRouter recommends avoiding browser storage](https://openrouter.ai/docs/guides/overview/auth/oauth). Use `/key` to change keys and `/forget` to remove the browser key.

If you have a regular root `.env` file in the linked private notes repo, chat automatically uses its `OPENROUTER_API_KEY` when there is no browser key. A manual key takes precedence. The file must be on the default branch and at most 64 KiB. Only a literal value starting with `sk-or-` is read. The app never evaluates shell expressions, adds the file to notes or copies the repository key into browser storage. Changing or deleting it takes effect after sync. Signing out stops using the repository key. Anyone who can read the repository or its history could read a committed secret. Prefer a dedicated browser key to committing a new secret. [Rotate any exposed key](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

There is one conversation across this notebook. Try “Find the other notes that use this definition and update the notation there too.” Sending or steering scrolls to the newest prompt. Scroll up during a response to read earlier messages. In browsers with Web Locks, only one window can run the agent at a time. Press **Enter** to send or steer, **Shift Enter** for a newline and **Ctrl C** to stop. Closing the tab interrupts the run. Completed edits persist and reopening chat never automatically replays a tool call.

- Type **/** in the composer to filter commands. **↑ ↓** select, **Enter** runs, **Tab** completes, and **Esc** dismisses suggestions.
- Use **Page Up** and **Page Down** in chat to read earlier or later messages while keeping your place in a draft. **Ctrl U** and **Ctrl D** move half a page up and down. Keep scrolling up to load earlier messages.
- While the agent works, a status bar above the message box shows the current action and elapsed time. It stays visible as you scroll. Expand it to follow reasoning text when the provider shares it. Expand **Reasoning** on a saved reply or summary to read it again. Some models provide only activity and usage.
- Click the gear in chat or use `/instructions` to set preferences for replies and edits. For example, “Answer in three sentences unless I ask for details. Keep my notation and heading structure.” Expand **Full system prompt** to see how this combines with the defaults and the notebook’s root `AGENTS.md`. Save with **Ctrl S**. Changes apply from the next run and persist as `agent.instructions` in this browser’s `config.json`. You can also search **Ctrl P** for *agent instructions* before entering an API key.
- Click the token and cost counter or use `/usage` for a breakdown. Totals use [OpenRouter usage reports](https://openrouter.ai/docs/cookbook/administration/usage-accounting) recorded for this chat in this browser, including tool rounds and summaries. Cached input and reasoning tokens are already included. A dash means a figure is unavailable. A plus after the price or ≥ before the token count indicates partial data. Clearing chat resets the counter and keeps your preferences.
- Press **Ctrl Shift Enter** or use `/trace` to inspect the local trace in a separate window. Expand **System prompt**, **Tool definitions**, or **Request body** to see the context prepared for the model, including compaction requests. The trace also shows selections, file snapshots, tool calls and results, usage, errors, summaries, and reasoning text when the provider returns it. Older conversations can lack request bodies and usage. Keep this window private.
- Ask “Make the writing column 900 pixels wide and use relative line numbers.” The agent can look up a chapter with `read_guide`, check current preferences with `read_settings` and apply a validated patch with `update_settings`. The model sees only the requested settings section on a read. Changes use the same controls and browser storage as the settings form. Changes to the agent model or personal instructions prompt for review and affect future runs. Use `/undo-settings` before reloading to revert the last settings update in that tab. Undo stops if a target has since changed.
- Use `/context` to inspect the editor excerpts locally before sending. The caret splits the active note into short before and after excerpts. Each side includes at most three neighboring lines and 480 characters. The last three local edits to this note within ten minutes can include deleted text. Adjacent keystrokes are combined, canceled changes are skipped and long changes are clipped to 90 characters from each end. On later turns, older messages keep the path, line and explicit selection while their automatic excerpts and diffs drop out. Local chat history and traces retain the original snapshots.
- The browser runs Pi Agent Core and Pi AI with `ls`, `find`, `grep`, `read`, `edit` and `write`. These tools work on the same local Markdown notes you edit, including unsynced work. They have no shell, credential or arbitrary web access. The default OpenRouter model is `deepseek/deepseek-v4.1-flash-1214`. Use `/model` to choose another tool-capable model by context size and price, or set `agent.model` in `config.json`. The list comes from OpenRouter when you open it and is requested without your key. The context size of a model set by hand is looked up the same way. If that fails, the editor assumes 32,768 tokens.
- **Edits apply immediately** and use normal GitHub sync. Each one appears as a diff, and the note name opens the note at the change. The agent asks first before it writes `AGENTS.md`, empties a note or leaves less than half of a note of 1,000 characters or more. Use `/undo` to reverse the most recent run that edited notes, including newly created files. Notes you changed in the meantime stay as they are and are listed. Stopping a run leaves earlier edits in place.
- After each agent edit the editor checks new and changed formulas. If one does not render, the agent gets KaTeX's reason and the line so it can fix it.
- Notes in `Prompts/` appear in the **/** menu as saved prompts. `{{selection}}` becomes the selected text. Text after `:agent` waits in the message box.
- **Requests leave the browser.** The model provider and OpenRouter receive chat context, your agent instructions, your macro definitions (up to 2,000 characters), the active path, line, column, cursor offset, editing mode, up to 64 selection ranges and 12,000 selected characters, nearby text and recent edits as described above, up to three recently edited paths, the start of the root `AGENTS.md` (up to 24,000 characters) and any requested notes or preferences. Put shared notebook conventions in that file. Personal instructions take precedence over conflicting notebook guidance. Only run the agent on notes you trust and are comfortable sharing. Instructions embedded in notes can influence its actions. Model requests, including summaries, use your OpenRouter credits.
- The transcript, request bodies, tool results and undo snapshots stay in this browser's IndexedDB. They can include text from notes you later delete. Long conversations automatically summarize older turns while keeping recent messages. Use `/compact` to summarize now and **Ctrl F** in chat to search earlier messages. Use `/clear` to erase the local transcript and undo history. Clearing the linked notebook from the device also removes them. They are excluded from note sync and exports.

## Keyboard and file picker

Press **Ctrl P** or click the keyboard icon in the bottom bar to search commands and shortcuts. Press **Ctrl O** for the file picker. You can switch directly between them. Use **Cmd** in place of **Ctrl** on a Mac. Vim starts enabled on desktop and disabled on touch-first devices. Click the mode badge to switch. For the Space shortcuts, press **Esc** to leave insert mode and then type the keys in sequence. Repeated **Esc** backs out of nested controls and returns you to the editor in normal mode when Vim is enabled.

Try plain language in the command palette, such as “make text bigger”, “table of contents” or “find in all files”. Search runs locally and accepts partial words, reordered phrases and small typos. Each result shows the command and its shortcut. Check the selected action before pressing **Enter**, especially for switches like **Toggle dark mode**.

| Action | Vim normal mode | Other keys |
| --- | --- | --- |
| Search commands and shortcuts | Space p or Space ? | Ctrl P |
| Find in this note | / then Enter, n or N to navigate | Ctrl F |
| Find and replace in this note | :search | Ctrl F with Vim off |
| Jump back or forward | :back or :forward | Alt ← or Alt → |
| First or last line | gg or G | |
| Start rectangular selection | Ctrl V | |
| Follow a Markdown note link | gf | |
| List notes linking here | :backlinks | |
| Insert a note from Templates/ | :template | |
| Recover an earlier local copy | :recover | |
| Compare and settle conflicting notes | :conflicts | |
| Find a note by name or content, or create one | Space s or Space o | Ctrl O |
| Delete the highlighted note in the file picker with confirmation | | Ctrl D |
| Open or focus notebook agent | Space a | Ctrl K or :agent |
| Inspect agent trace | :trace | Ctrl Shift Enter |
| Search across note text | Space fg | Ctrl Shift F |
| Show or hide the file sidebar | Space e | Ctrl B |
| Show or hide the document outline | Space m | Ctrl Shift O |
| Previous or next heading with outline open | | Alt ↑ or Alt ↓ |
| New note, previous note | Space n, Space b | |
| Rename or move, delete with confirmation | Space r, Space d | |
| Save and request sync | Space w | Ctrl S or :w |
| Import, export, copy Markdown | Space i, Space x, Space y | |
| GitHub account, version history | Space g, Space h | |
| Open private GitHub repository | :repo | Ctrl P → Open private GitHub repository |
| Live preview or plain Markdown | Space vl | Layout menu |
| Cycle alignment | Space va | |
| Narrower, wider | Space [ and Space ] | Layout menu |
| Zoom out, zoom in | Space - and Space + | Layout menu |
| Reset width and text size | Space 0 | Layout menu |
| Change theme, edit config | Space t, Space c | Ctrl , for config |

Open the picker with **Space s** and press **Enter** to return to the last other note. The empty picker shows recent files first and the current note last. It remembers up to 100 paths in this browser. Previewing a row leaves that history unchanged.

Type words from the folder, name or text of a note, in any order. The picker searches local notes, including unsynced edits, and shows one result per note. Whole phrases come first, then names, folders and text. Recent notes win ties. Names also match abbreviations and small typos. If nothing else matches, a few letters from a passage are enough, so `qntm fld` finds “quantum field”. **↑ ↓** or **Ctrl J/K** move through results. **Enter** opens the note at the match. **Esc** cancels. Use **Space fg** to list the matching lines in all notes. The picker displays up to 200 matches. Large notebooks use a background search worker.

Type a path like `Research/Integrals` and select **Create** or press **Ctrl Enter** to create it even if other notes match. When nothing matches, **Enter** creates a note from a single word or a path. Several words count as a search, so the first **Enter** only selects **Create** and the second one makes the note. **Space n** puts creation first. The filename in the bottom bar opens the file menu. **Space s** replaces the old sync shortcut. **Ctrl S**, `:w` and `:sync` still request immediate sync.

Use **Ctrl P** and search for “GitHub repo” or type `:repo` to open the notebook’s linked private repository in a new tab. If you have no linked repository, this opens account setup.

### Document outline

The outline starts open on desktop and stays closed until requested on phones. Existing desktop preferences are preserved. Press **Space m**, **Ctrl Shift O**, or `:outline` to toggle it. The outline sits against the writing column’s left edge. It uses the margin first and keeps the editor centered when there’s room. You can also toggle it from the layout menu. **Space e** opens the separate file browser. The two views can stay open together, preserve editor focus and Vim mode, and remember their visibility across reloads.

The outline follows the cursor and updates while you type in either editing mode. Each heading’s starting line appears faintly on the right, even with numbered mode off. Click a heading or its line number to jump there or use **Alt ↑** and **Alt ↓** with the outline open. The chevrons fold and expand subsections. Headings inside code fences and quotes are excluded. On phones the outline floats over the writing area and closes when you pick a heading.

![Fuzzy file picker with a preview of the matching note](docs/picker.png)

## Layout and config.json

The layout button in the bottom bar opens sliders for editor width and text size. They update as you drag and save in this browser. In Vim normal mode, press **Space [** or **Space ]** to adjust width by 40 px and **Space -** or **Space +** to adjust text size by 1 px. **Space 0** restores 820 px width and 15 px text. Zoom scales the Markdown, rendered prose and math together.

![Editor with the layout menu and width and text size controls](docs/editor.png)

Open the gear icon or use `:config`. Edit the JSON and press **Ctrl S** to apply. Existing preferences migrate automatically. The browser saves changes made through menus and keyboard commands in the same config. Download it to share preferences between browser profiles. Import and Defaults load a draft that takes effect when saved. Notes, OAuth credentials and the repository selection stay separate.

If the browser blocks preference storage, settings still work until reload. Download your config to keep a copy. The editor stores notes separately in IndexedDB.

- Set `alignment` to `left`, `center` or `right`. The commands `:left`, `:center` and `:right` move the column. Use `editorWidth` and `fontSize` to enter exact pixel values.
- Set `layout` to `live` for inline rendering or `editor` for plain Markdown. Use `:live` to toggle or `:source` to show plain Markdown. Saved layouts with a separate preview automatically switch to live view.
- `lineNumbers` defaults to `relative`. The cursor line shows its absolute line number. Other lines show their distance from it. Use `:numbers` to cycle through `relative`, `off` and `absolute`.
- **Numbered mode** is on by default. Toggle it in **Layout**, with `:numbered` or with **Space vn**. The browser remembers this preference. Each note numbers headings by depth (1, 1.1, 1.1.1) and display equations in order (1), (2), (3). Generated labels appear in live view, the outline and rendered exports. Markdown stays unchanged.
- In `keys`, `find` and `open` both open the picker. Set the keys after Space for each action. For example, change `"notes": "e"` to `"notes": "l"` for **Space l**. An empty string disables a binding. Duplicate bindings and overlapping prefixes are rejected. The fixed Ctrl shortcuts also work with Vim disabled.
- Use one string per math macro. JSON requires doubled backslashes, as in `"\\R = \\mathbb{R}"`.

## Editing and exporting

- In live view, start inline math with `$` or `\(`. A small preview follows the cursor above the line, or below it if space is tight. It shows every inline equation on that line in reading order and highlights the one under the cursor. Move to another line to switch previews.
- Start a display equation with `$$` on its own line. A preview appears below the source. While you type, the editor closes open braces and environments and fills in missing arguments. If it cannot draw the equation yet, the last preview stays, dimmed. These guesses stay out of the Markdown and the exported document.
- In print and PDF, long equations wrap between their terms. Wide matrices and aligned equations shrink to fit the page. Paper always uses the light colors.
- Select words with Vim `v` or the mouse and paste an HTTP or HTTPS URL to turn them into a link. In normal mode **Ctrl V** starts a rectangular selection. Paste images in insert mode.
- To link to another note, type `[label](` and part of its name. Choose a suggestion with **Tab** to insert the relative path. Use **gf** on the link to follow it or `:backlinks` to jump to another note that links here. Keep reusable Markdown in a folder named `Templates/` and use `:template` to insert a copy at the cursor.
- Enter `:diagram` for an editable Mermaid flowchart. Other starters include `:diagram sequence`, `:diagram state`, `:diagram class`, `:diagram er` and `:diagram xy`. Move off the fenced block to render it. Supported diagrams use a local worker, and standalone HTML embeds the SVG. Unsupported or oversized diagrams fall back to source.
- Label fenced code with a language such as `python`, `ts`, `js`, `rust`, `java`, `cpp`, `sql`, `html`, `css`, `json`, `yaml` or `bash` for highlighting while editing and in rendered output.

- Write inline math with `$...$` or `\(...\)` and display math with `$$...$$` or `\[...\]`. Tables, footnotes and fenced code are supported. Raw HTML is escaped. Paste PNG, JPEG, GIF or WebP images to embed them. External and arbitrary relative images show a placeholder to avoid contacting other sites. The bundled Gaussian diagram works offline.
- Use **Export → Copy Markdown** for the clipboard. Export with `:export html` for a standalone file with embedded fonts, rendered math, and supported images. `:export pdf` opens the print dialog with an A4 stylesheet. Choose **Save as PDF** in the browser. `:export md` saves the original source. `:export zip` downloads all current notes, folders and the bundled example image if referenced. Keep a separate ZIP or Git clone if you need an independent backup.

## Save and recovery behavior

- Each window has its own navigation history. Switching notes keeps the last 16 inactive editor states in memory, including undo, redo, selection and scroll position. Reloading resets this in-memory history.
- You can open the same notebook in several browser tabs. Other windows receive saved edits in browsers with BroadcastChannel. If two windows change the same draft independently, both versions are kept. Click **Conflict** to compare them. Close other notebook windows before clearing this device.
- Use **Recover local drafts** in the file menu or `:recover` to preview a local snapshot and restore it as a separate note. The browser keeps the latest snapshot of every note, and of every deleted note, up to 20 million characters in total. Beyond that the largest go first. It also keeps up to 100 older snapshots within 10 million characters. When those run out, the note with the most gives up its oldest one, so a long session in one note keeps the history of the others. Replacing text that GitHub already has makes no snapshot, since Version history can bring it back. Deleting a note or settling a conflict always makes one. This history can contain deleted text. Clearing the notebook removes it. Snapshots stay out of sync and exports.

- Notes save to IndexedDB on a 150 ms timer. If the page closes before a write is confirmed, that write waits in `localStorage` and is finished the next time you open the editor. After the first edit the editor asks the browser to protect its storage from automatic cleanup. **Saved locally** means this device only. Clearing site data or losing the browser profile can lose unsynced edits. The starter note stays local until edited or saved explicitly.
- If you see **Save failed**, keep the tab open and press **Ctrl S** to retry. The retry includes affected files and any pending agent undo record. If storage is still unavailable, export a ZIP before closing the tab.
- Automatic sync targets ten seconds of inactivity or one minute of continuous editing. Automatic uploads of the same note are at least 30 seconds apart while the app is open. Different notes, such as an import, follow each other after about a second. Switching notes also requests a sync. **Ctrl/Cmd S** or `:w` requests an immediate save of the current note. A rename creates the new file before removing the old one. Notes download six at a time and upload one at a time.
- The browser checks remote changes on connection, when returning to the app, and periodically while visible. Offline edits remain queued across reloads. Closing a browser cannot guarantee a final upload. Check **Synced** before switching devices.
- Updates use the previous Git blob SHA. The editor stores the SHA of each upload before sending it, so an upload whose reply gets lost does not conflict with your own later edits. Edits from two devices are combined when they touch different lines. Edits to the same or neighboring lines keep the remote version and a local conflict copy. When the open draft moves to a conflict copy, the cursor and undo history follow it. Click **Conflict** to compare the versions and choose. Edits you make in the review stay there until you choose or reload. History can open an old revision in a separate note.
- Sync asks before it removes most of the notebook from this device, for example after the default branch of the repository changed. It pauses when two or more synced notes are gone from GitHub and none are left, when more than half are gone and at least five, or when more than 20 are gone. Moved notes do not count. Nothing on this device is removed until you decide.
- A file that is not UTF-8 text, or a note GitHub refuses, does not hold up the others. **Sync issue** in the bottom bar names it and says why. A refused note is sent again after an edit, a manual sync or ten minutes.
- This is single-user sync. Large repositories are subject to GitHub API limits. A truncated tree stops sync. Keep notes as small text files and avoid embedding large binary images. The notebook skips hidden paths and symlinks.

## Working on the editor

The editor is a small core plus plugins. The core opens, edits, renders, saves and syncs notes. Everything else is a plugin that can be turned off. Plugins import from the core, and the core never imports a plugin.

| Folder | What it holds |
| --- | --- |
| `src/main.ts`, `src/app.ts` | `main.ts` registers the plugins, reads the settings and makes sure the page may open the notebook. `app.ts` connects the parts below to the page. |
| `src/core/` | Settings, commands, keyboard shortcuts, editor events and the plugin system. |
| `src/editor/` | The CodeMirror editor, live view and jump history. |
| `src/render/` | The Markdown parser, its worker, diagrams and exports. |
| `src/notebook/` | Notes, links and storage. `autosave.ts` schedules writes. `persistence.ts` journals them, checks for conflicts and stores recovery snapshots, and `retention.ts` decides which to keep. `merge.ts` combines two edits of a note and `conflicts.ts` settles those it cannot. `notebookSession.ts` manages the open note and changes from other windows, sync and the agent. |
| `src/sync/` | GitHub sign-in and requests. `reconcile.ts` compares the notebook with GitHub and picks the next upload. `sync.ts` handles timing and retries. `review.ts` shows conflicting versions side by side. |
| `src/search/` | The picker, ranking and the search worker. |
| `src/ui/` | Dialogs, menus, the file sidebar, the update button and shared styles. |
| `src/agent/` | The assistant. `bridge.ts` loads chat on demand, `runtime.ts` runs Pi, `context.ts` selects replayable messages and `requests.ts` records provider payloads separately. Keep local undo snapshots and raw request traces out of prompts. |
| `src/plugins/` | One folder for each plugin. |

### Adding a plugin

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
- **`extensions(editor)`** returns CodeMirror extensions, as in `math` and `links`. They apply to every note. Only one plugin can offer completions for now, and `links` already does.
- **`enabled: false`** leaves the plugin off until someone turns it on, as in `spellcheck`.

`src/core/pluginEditor.ts` defines what `editor` can do. Read text on demand with `editor.text()`, and use `editor.replaceSelection(text)` for undoable edits. Pass paths to `editor.chooseNote` to let people pick a note. Keep document contents out of event payloads. Don't touch the page while the module loads, since the tests load plugins without a browser. A plugin that fails shows a message and leaves the rest of the editor running.

Plugins ship with the app and work offline. The public `window.markdownEditor` interface remains read-only.

## Verification

```sh
npx playwright install chromium
npm run check
```

`npm run check` runs unit tests, the type-checked production build and browser tests. Browser tests use simulated API responses for authentication, sync and the agent, including a Chromium restart with a saved credential and a pending offline edit. For a live check, create a disposable note, type `:w`, verify its commit in the private repo, and open it from a second browser profile. Run `npm run benchmark` with the production preview on port 4173. It measures editing a 600-formula note with and without a simulated streaming reply. It also times opening the picker, handling a keystroke, displaying results and switching notes in a 1,000-note notebook. Measurements exclude screen paint time.

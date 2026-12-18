# Markdown editor

A split-pane Markdown editor with Vim keybindings, live KaTeX math, offline drafts, and optional versioned backups in a private GitHub repository. The public site works without an account. Only a confirmed GitHub write counts as a remote save.

![Markdown and a rendered Gaussian integral side by side](docs/editor.png)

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

### Temporary access

Choose **Sign in** and enter the repository as `owner/notes`. Use a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for **only that repository**, with **Contents** set to **Read and write**. Choose an expiration. The token stays in memory for this tab until reload. The local notebook and its repository binding persist. Reconnect to the same repository to resume syncing. Never paste a token into source code, a build variable, a note, or a support message.

### Sign in with GitHub on any device

For automatic renewal, configure the included Cloudflare Worker once. The browser exchanges OAuth codes through the Worker and calls the GitHub API directly for notes. The Worker receives the code and refresh token during exchanges. It does not process note contents.

1. [Register a GitHub App](https://github.com/settings/apps/new) owned by your personal account. Set the homepage and callback URL to the exact Pages URL, including the final slash. Keep user token expiration enabled, disable webhooks, grant **Contents** read and write, and restrict installation to your account. Install the app on just the private notes repository.
2. Copy the **Client ID** into [worker/wrangler.toml](worker/wrangler.toml) and verify `APP_URL`. Generate a client secret. Store it only in Cloudflare, using the interactive prompt below. The public client ID is distinct from the app ID.
3. From this repo, deploy with [Wrangler](https://developers.cloudflare.com/workers/configuration/secrets/). Use a Node version supported by the current Wrangler CLI.

```sh
cd worker
npx wrangler login
npx wrangler deploy
npx wrangler secret put CLIENT_SECRET
```

4. Under [Actions variables](https://github.com/marbinner/markdown/settings/variables/actions) in the public repo, add the following **public** configuration. Run the Pages workflow again and reopen the app after all old tabs have closed.

| Variable | Value |
| --- | --- |
| `VITE_AUTH_URL` | Worker origin, e.g. `https://markdown-auth.example.workers.dev`, without `/token` |
| `VITE_CLIENT_ID` | Same GitHub App client ID as the Worker |
| `VITE_NOTES_REPO` | `owner/notes` (the repository name will appear in the client bundle) |

5. Choose **Sign in → Continue with GitHub**. This uses [GitHub's authorization code flow with PKCE](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [refreshable user tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens). The browser keeps the session in IndexedDB. To remove local drafts and credentials, wait for **Synced**, then choose **Account → Sign out and clear local notes**. To revoke authorization, use GitHub's application settings.

For local OAuth development use a separate registration, match the callback and Worker `APP_URL` to the local URL, and put public variables in an ignored `.env.local` file. Vite exposes all `VITE_*` values to visitors.

## Editing and exporting

- Open the notes panel to import Markdown or search your notebook. Click the filename for rename, move, delete, history, and install options. Use paths like `Research/Integrals.md` to create folders.
- Vim is on by default with a desktop pointer. On touch-first devices, tap the mode badge to enable it. Press **Esc** to enter normal mode. Click the keyboard icon for shortcuts. Use **Space ff** to find files, **Space fg** to search across notes, **Space n** for a new note, **Space z** for editor focus, and **Space p** for preview. **Esc** leaves full preview.
- Drag the split divider to resize or double-click to center it. Use Settings for scroll sync, line wrapping, relative numbers, font size, theme, and per-browser KaTeX macros.
- Write inline math with `$...$` or `\\(...\\)` and display math with `$$...$$` or `\\[...\\]`. Tables, footnotes and fenced code are supported. Raw HTML is escaped. Paste PNG, JPEG, GIF or WebP images to embed them. External and arbitrary relative images show a placeholder to avoid contacting other sites. The bundled Gaussian diagram works offline.
- Use **Export → Copy Markdown** for the clipboard. Export with `:export html` for a standalone file with embedded fonts, rendered math, and supported images. `:export pdf` opens the print dialog with an A4 stylesheet. Choose **Save as PDF** in the browser. `:export md` saves the original source. `:export zip` downloads all current notes, folders and the bundled example image if referenced. Keep a separate ZIP or Git clone if you need an independent backup.

## Save and recovery behavior

- Notes save to IndexedDB on a 150 ms timer. **Saved locally** means this device only. Clearing site data or losing the browser profile can lose unsynced edits. The starter note stays local until edited or saved explicitly.
- Automatic sync targets ten seconds of inactivity or one minute of continuous editing. Automatic uploads are spaced at least 30 seconds apart while the app is open. Switching notes also requests a sync. **Ctrl/Cmd S** or `:w` requests an immediate save of the current note. A rename creates the new file before removing the old one.
- The browser checks remote changes on connection, when returning to the app, and periodically while visible. Offline edits remain queued across reloads. Closing a browser cannot guarantee a final upload. Check **Synced** before switching devices.
- Updates use the previous Git blob SHA. Divergent edits preserve the remote version and a local conflict copy. Click **Conflict** to review. History can open an old revision in a separate note. One tab per origin and app path holds the editing lock where Web Locks are available.
- This is single-user sync. Large repositories are subject to GitHub API limits. A truncated tree stops sync. Keep notes as small text files and avoid embedding large binary images. The notebook skips hidden paths and symlinks.

## Verification

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Browser tests use simulated API responses for authentication and sync. For a live check, create a disposable note, type `:w`, verify its commit in the private repo, and open it from a second browser profile. To measure 600-formula editing latency, run `npm run benchmark` with the production preview running on port 4173. The benchmark measures DOM updates, excluding screen paint time.

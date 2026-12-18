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

### Sign in with GitHub

On a trusted device, choose **Sign in → Continue with GitHub** and approve access on GitHub. Back in the editor, select a private repository and choose **Sync notes**. The editor remembers your choice in this browser. It only saves the new credentials and starts syncing after you confirm the destination. Closing the picker leaves the notebook unchanged.

The picker lists [repositories available to both you and the GitHub App](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token) where you have write access. It skips forks and archived or disabled repositories. If a repository is missing, choose **Manage GitHub access**, update the app’s repository selection on GitHub, then **Refresh list**. A linked notebook can reconnect only to its original repository. To switch, see [Sign out and protect saved credentials](#sign-out-and-protect-saved-credentials).

If you only see the token form, the site owner needs to [enable GitHub sign-in](#enable-github-sign-in) once.

### Keep me signed in with a personal access token

This works on GitHub Pages without a server or any build settings.

1. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for **only the private notes repository**. Grant **Contents** read and write access and set an expiration date. Follow [GitHub’s guidance on limiting token access](https://docs.github.com/en/rest/authentication/keeping-your-api-credentials-secure).
2. Choose **Sign in** and enter the repository as `owner/notes`. If GitHub App sign-in is enabled, expand **Use a personal access token**.
3. Paste the token in the password field. On a trusted device, select **Keep me signed in on this device**, then **Connect private repository**. Leave it unchecked to keep the token in memory only until reload.

The editor checks the private repository before saving the token. A remembered session reconnects when you reopen the editor in the same browser profile. When the token expires or is revoked, sign in again with a new token. Local edits stay queued for the same repository. Never paste a token into source code, a build variable, a note, or a support message.

### Sign out and protect saved credentials

**Account → Sign out and keep local notes** forgets the credentials and pauses sync, even offline. The repository name and ID stay linked to the notebook to prevent accidentally uploading drafts elsewhere. To remove the notebook and switch repositories, finish syncing and choose **Sign out and clear local notes** (or **Clear local notes** if already signed out). Signing out here does not revoke access at GitHub. You can [revoke a token](https://github.com/settings/personal-access-tokens) or [review app authorizations](https://github.com/settings/apps/authorizations) there.

For both sign-in methods, the editor encrypts saved credentials with AES-GCM and stores them with a non-exportable Web Crypto key in IndexedDB. Anyone using the browser profile or running scripts on the same origin can still use the credentials. See [OWASP’s guidance on browser storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#client-side-databases). Notes are cached as plain text. Use a dedicated hostname if other sites on your GitHub Pages origin run untrusted code.

## Enable GitHub sign-in

The site owner sets this up once. The editor uses [GitHub App OAuth with PKCE](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app). The included Cloudflare Worker holds the app’s client secret and exchanges authorization codes and refresh tokens. The browser lists repositories and syncs notes directly with GitHub.

1. [Register a private GitHub App for this Pages site](https://github.com/settings/apps/new?name=marbinner-markdown-sync&url=https%3A%2F%2Fmarbinner.github.io%2Fmarkdown%2F&callback_urls%5B%5D=https%3A%2F%2Fmarbinner.github.io%2Fmarkdown%2F&contents=write&webhook_active=false&public=false&request_oauth_on_install=false). The link [prefills the registration](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-using-url-parameters). Check the homepage and callback against the exact editor URL, including the final slash. Keep user token expiration enabled. Leave webhooks and **Request user authorization during installation** off. Grant **Contents** read and write access and restrict installation to your account. Under **Install App**, choose **Only select repositories** and grant access to the private notebooks you want in the picker.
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

Browser tests use simulated API responses for authentication and sync, including a Chromium restart with a saved credential and a pending offline edit. For a live check, create a disposable note, type `:w`, verify its commit in the private repo, and open it from a second browser profile. To measure 600-formula editing latency, run `npm run benchmark` with the production preview running on port 4173. The benchmark measures DOM updates, excluding screen paint time.

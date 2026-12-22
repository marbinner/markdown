# Back up notes to GitHub

Create a **separate [private repository](https://github.com/new)** for notes. Initialize it with a README so the default branch exists. The editor synchronizes ordinary UTF-8 `.md` files there, including the README. Use a dedicated, non-fork repository with a writable default branch. Keep it private. Files and history are readable by anyone who has access to that repository.

## Sign in with GitHub

On a trusted device, open the account icon at the bottom right (or press **Space g**) and choose **Continue with GitHub** and approve access on GitHub. Back in the editor, select a private repository and choose **Sync notes**. The editor remembers your choice in this browser. It only saves the new credentials and starts syncing after you confirm the destination. Closing the picker leaves the notebook unchanged.

The picker lists [repositories available to both you and the GitHub App](https://docs.github.com/en/rest/apps/installations#list-repositories-accessible-to-the-user-access-token) where you have write access. It skips forks and archived or disabled repositories. If a repository is missing, choose **Manage GitHub access**, update the app’s repository selection on GitHub, then **Refresh list**. A linked notebook can reconnect only to its original repository. To switch, see [Sign out and protect saved credentials](#sign-out-and-protect-saved-credentials).

If you only see the token form, the site owner needs to [enable GitHub sign-in](hosting.md#enable-github-sign-in) once.

## Keep me signed in with a personal access token

This works on GitHub Pages without a server or any build settings.

1. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for **only the private notes repository**. Grant **Contents** read and write access and set an expiration date. Follow [GitHub’s guidance on limiting token access](https://docs.github.com/en/rest/authentication/keeping-your-api-credentials-secure).
2. Open the account icon at the bottom right and enter the repository as `owner/notes`. If GitHub App sign-in is enabled, expand **Use a personal access token**.
3. Paste the token in the password field. On a trusted device, select **Keep me signed in on this device**, then **Connect private repository**. Leave it unchecked to keep the token in memory only until reload.

The editor checks the private repository before saving the token. A remembered session reconnects when you reopen the editor in the same browser profile. When the token expires or is revoked, sign in again with a new token. Local edits stay queued for the same repository. Never paste a token into source code, a build variable, a note, or a support message.

## Sign out and protect saved credentials

**Account → Sign out and keep local notes** forgets the credentials and pauses sync, even offline. The repository name and ID stay linked to the notebook to prevent accidentally uploading drafts elsewhere. To remove the notebook and switch repositories, finish syncing and choose **Sign out and clear local notes** (or **Clear local notes** if already signed out). Signing out here does not revoke access at GitHub. You can [revoke a token](https://github.com/settings/personal-access-tokens) or [review app authorizations](https://github.com/settings/apps/authorizations) there.

For both sign-in methods, the editor encrypts saved credentials with AES-GCM and stores them with a non-exportable Web Crypto key in IndexedDB. Anyone using the browser profile or running scripts on the same origin can still use the credentials. See [OWASP’s guidance on browser storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#client-side-databases). Notes are cached as plain text. Use a dedicated hostname if other sites on your GitHub Pages origin run untrusted code.

## Save and recovery behavior

- Each window has its own navigation history. Switching notes keeps the last 16 inactive editor states in memory, including undo, redo, selection and scroll position. Reloading resets this in-memory history.
- You can open the same notebook in several browser tabs. Other windows receive saved edits in browsers with BroadcastChannel. If two windows change the same draft independently, both versions are kept. Click **Conflict** to compare them. Close other notebook windows before clearing this device.
- Use **Recover notes and drafts** in the file menu or `:recover` to preview a local snapshot and restore it as a separate note. The browser keeps the latest snapshot of every note, and of every deleted note, up to 20 million characters in total. Beyond that the largest go first. It also keeps up to 100 older snapshots within 10 million characters. When those run out, the note with the most gives up its oldest one, so a long session in one note keeps the history of the others. Replacing text that GitHub already has makes no snapshot, since Version history can bring it back. Deleting a note, settling a conflict or replacing a note with an import always makes one. This history can contain deleted text. Clearing the notebook removes it. Snapshots stay out of sync and exports.

- Notes save to IndexedDB on a 150 ms timer. If the page closes before a write is confirmed, that write waits in `localStorage` and is finished the next time you open the editor. After the first edit the editor asks the browser to protect its storage from automatic cleanup. **Saved locally** means this device only. Clearing site data or losing the browser profile can lose unsynced edits. The starter note and an untouched daily note stay local until edited or saved explicitly.
- If you see **Save failed**, keep the tab open and press **Ctrl S** to retry. The retry includes affected files and any pending agent undo record. If storage is still unavailable, export a ZIP before closing the tab.
- Automatic sync targets ten seconds of inactivity or one minute of continuous editing. Automatic uploads of the same note are at least 30 seconds apart while the app is open. Different notes, such as an import, follow each other after about a second. Switching notes also requests a sync. **Ctrl/Cmd S** or `:w` requests an immediate save of the current note. A rename creates the new file before removing the old one. Notes download six at a time and upload one at a time.
- The browser checks remote changes on connection, when returning to the app, and periodically while visible. Offline edits remain queued across reloads. Closing a browser cannot guarantee a final upload. Check **Synced** before switching devices.
- Updates use the previous Git blob SHA. The editor stores the SHA of each upload before sending it, so an upload whose reply gets lost does not conflict with your own later edits. Edits from two devices are combined when they touch different lines. Edits to the same or neighboring lines keep the remote version and a local conflict copy. When the open draft moves to a conflict copy, the cursor and undo history follow it. Click **Conflict** to compare the versions and choose. Edits you make in the review stay there until you choose or reload. History can open an old revision in a separate note.
- Sync asks before it removes most of the notebook from this device, for example after the default branch of the repository changed. It pauses when two or more synced notes are gone from GitHub and none are left, when more than half are gone and at least five, or when more than 20 are gone. Moved notes do not count. Nothing on this device is removed until you decide.
- A file that is not UTF-8 text, or a note GitHub refuses, does not hold up the others. **Sync issue** in the bottom bar names it and says why. A refused note is sent again after an edit, a manual sync or ten minutes.
- This is single-user sync. Large repositories are subject to GitHub API limits. A truncated tree stops sync. Keep notes as small text files and avoid embedding large binary images. The notebook skips hidden paths and symlinks.

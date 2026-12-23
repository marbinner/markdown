# Back up notes to GitHub

Your notes are in this browser. The backup keeps a second copy in a private repository on GitHub, brings the notes to your other devices and remembers every version. It needs a free GitHub account.

## Set it up

Click the person icon at the bottom right, or press **Space g**. There are two ways to connect.

**Continue with GitHub.** Sign in or create an account there, and allow the editor. Then choose the repository for your notes. If there is none yet, the dialog has a link that fills in the form for a new one and another that lets the editor use it. Come back to the editor afterwards and the repository shows up by itself. If GitHub shows an error instead, use a token.

**Use an access token.** This works on every copy of the editor, also without the sign-in above.

1. [Create a private repository](https://github.com/new?name=notes&visibility=private). It can stay empty.
2. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Markdown+editor&contents=write&expires_in=366). Under **Repository access**, choose **Only select repositories** and pick the new one. The permission it needs is **Contents**, read and write.
3. Copy the token into the editor. On a device that others use, turn off **Stay signed in on this device**. The token is then gone after a reload.

Before anything is saved, the editor checks that the repository is private and that it may write there. It asks first if the repository looks like a project, or if your notes already belong to another one. Use a repository of its own for your notes. Whoever can open the repository can read all notes and their history.

If you only see the form for a token, the owner of the site has not [enabled GitHub sign-in](hosting.md#enable-github-sign-in).

## See how it is doing

| Status                    | Meaning                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| **Synced**                | GitHub has everything. Click it to see when the editor last checked.                   |
| **Backup pending**        | Changes go out about ten seconds after you stop typing, and at least every minute.     |
| **Backing up · 120 left** | A first backup or an import. You can go on writing.                                    |
| **Saved locally**         | There is no backup, or you just started.                                               |
| **Not backed up**         | Text has been only in this browser for more than a day.                                |
| **Sign in to sync**       | The sign-in has ended. Nothing is lost, and the backup goes on once you sign in again. |
| **Offline**               | Changes wait until you are online.                                                     |
| **Waiting for GitHub**    | GitHub asked for a pause. Click to see until when.                                     |
| **Sync issue**            | One note could not go out. Click to see which one and why. The others go on.           |
| **Sync failed**           | Click for the reason. The editor tries again by itself.                                |
| **Sync paused**           | Most of your notes are gone from GitHub. Nothing changes here until you decide.        |
| **Conflict**              | Two devices changed the same lines. Click to compare and choose.                       |

Without a backup, the editor reminds you once a week. **Don’t remind me** in the backup dialog stops that.

## Get something back

- **Version history** (**Space h**) lists all versions of a note by day, also from before it was renamed. Choose one to see what changed since then. Go back to it, or open it as a new note.
- **Go back to an earlier day** in the backup dialog lists what was deleted, changed or moved since the end of that day. Choose what to bring back, or everything.
- **Recover notes and drafts** has texts from this browser that were replaced or deleted, also without a backup.
- **Download all notes as ZIP** saves a copy on your computer. Import it in any browser to get the notes and folders back.

## What is in the repository

- Your notes as ordinary Markdown files in their folders. Files that are not Markdown stay as they are, and hidden folders are left out.
- `.markdown/settings.json` has your settings. Text size, Vim keys and other things that depend on the screen or the keyboard are kept separately for phones and for computers. A new device starts with them.
- `.markdown/comments.json` has the comments on your notes, also those that you dismissed.

Keys for the agent, sign-ins and chats never go there. The one exception is a key that you put into a `.env` file there yourself, which the editor only reads.

## Use several devices

Connect each device to the same repository. The editor looks for changes when you come back to it and every now and then while it is open. Wait for **Synced** before you close it and go on elsewhere.

Edits of different lines come together by themselves. If two devices change the same or neighboring lines, both versions are kept and the bar shows **Conflict**. A renamed note keeps the edits that another device makes under the old name.

You can also open the notebook in several windows of one browser. They share what you type.

## Sign out or change the repository

- **Sign out and keep local notes** stops the backup. The notebook still belongs to its repository, so signing in again goes on where it stopped.
- **Use another repository** copies all notes to a new one. The old one keeps what it has.
- **Sign out and clear local notes** removes everything from this browser. The dialog says first if GitHub does not have the latest changes.

Signing out does not take back the access itself. Do that on GitHub, for [tokens](https://github.com/settings/personal-access-tokens) or for [apps](https://github.com/settings/apps/authorizations).

Saved sign-ins are encrypted with a key that this browser does not give out. Whoever uses your browser profile can still use them. Notes are stored as plain text. See [OWASP on browser storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#client-side-databases). If other sites on your GitHub Pages address run code that you don’t trust, give the editor an address of its own.

## Details

- Notes are saved in the browser within a fraction of a second. If the page closes earlier, the last words wait in `localStorage` for the next visit. If saving fails, the editor keeps trying. Leave the window open, or export a copy.
- Safari deletes the data of a site that you have not opened for a week of using Safari. An app on the Home Screen or in the Dock has its own storage and is not affected. Other browsers do so only if space runs out, and the editor asks them not to.
- Several notes go to GitHub in one commit, up to 100 at a time. A renamed note and its old file always go together. If the rules of a repository do not allow that, notes go one by one.
- The same note goes out at most every 30 seconds while you write. **Ctrl S** and switching to another app or tab send it earlier. A browser cannot promise to finish an upload while it closes.
- Every upload names the version that it replaces, and the editor writes down what it sends. So an upload whose answer gets lost is recognized later and makes no conflict.
- If GitHub asks for a pause, the editor waits as long as it says. The status tells until when.
- Sync asks before it removes most of the notebook from a device. It stops if two or more notes are gone from GitHub and none are left, if more than half and at least five are gone, or if more than 20 are gone. Moved notes do not count.
- The browser keeps the latest text of each note that was replaced or deleted, up to 20 million characters, and up to 100 older ones. These texts do not go to GitHub.
- A note with many large images takes long to upload. GitHub does not accept files above 100 MB, and the editor stops if a repository has more files than GitHub can list at once.

# Markdown editor

A keyboard-first Markdown editor for mathematical notes. It runs in the browser, works offline and keeps your notes on your device. If you like, it backs them up to a private GitHub repository.

**[Open the editor](https://marbinner.github.io/markdown/)**. You don’t need an account.

![A note with a definition, a theorem and its proof. The paragraph with the cursor shows its Markdown, with the formula drawn above it](docs/live.png)

## What it does

- **Live view.** You see formatted text, and the paragraph you are in shows its Markdown. The saved file is always plain Markdown.
- **Math.** Previews while you type, suggestions for TeX commands, your own macros, numbered equations and references, theorem blocks.
- **Vim** keys that you can remap, or none at all. Everything is also in the command palette under **Ctrl P**.
- **Connected notes.** One search box for names and text, links and equation references across notes with a preview on hover, backlinks, folders and a heading outline.
- **Reading view.** The finished text of a note, safe from accidental edits. On a phone or tablet, writing gets a row of keys for math.
- **Sync** through a private GitHub repository. Edits from two devices are combined, and you decide where they clash.
- **An agent** that answers questions about your notes, edits them on request and, at the press of a key, reviews a note or a proof with comments in the margin, with your own OpenRouter key. It can also turn a photo of handwriting into text and LaTeX.
- **A stream of thought.** Press **Ctrl J**, write or dictate whatever comes to mind, and press it again. The agent puts each thought into the note where it belongs, and an archive keeps your own words.
- **Voice messages.** Tap the microphone below any note, say what is on your mind and put the phone away. A speech model writes it down, the agent sorts it into your notes, and the archive keeps the sound.
- **Review cards** made from the definitions and theorems you already have, to repeat just before you forget them.
- **Plugins.** Most features are small plugins that you can turn off.

## Learn more

| Page                                         | What it covers                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| [Editor guide](docs/guide.md)                | Writing, shortcuts, settings, notes and chat. Also in the app under the book icon |
| [Back up notes to GitHub](docs/backup.md)    | Connecting a repository, credentials, and how saving and sync work                |
| [Notebook agent](docs/agent.md)              | Keys, what is sent, tools, limits and costs                                       |
| [Host your own copy](docs/hosting.md)        | GitHub Pages and GitHub sign-in                                                   |
| [Working on the editor](docs/development.md) | How the code is organized, writing a plugin, checks                               |

## Run locally

Use Node.js 22.22+ or 24.

```sh
npm ci
npm run dev
```

For the production build with offline use:

```sh
npm run build
npm run preview -- --port 4173
```

Then open [localhost:4173/markdown/](http://localhost:4173/markdown/). Every browser profile and installed app keeps its own notes. Connect the same repository to share them.

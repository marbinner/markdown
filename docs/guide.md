# Editor guide

## Overview

Write Markdown in the center of the window. In **live view**, the paragraph under the cursor shows its source. Move to another paragraph to see the formatting. Click a word, formula or image in rendered text to edit it at that exact place. Drag over rendered text to select it. Copying gives you the Markdown.

| To do this                       | In the bottom bar                           | Press            |
| -------------------------------- | ------------------------------------------- | ---------------- |
| Find any command                 | Keyboard icon                               | **Ctrl P**       |
| Open or create a note            | Magnifying glass, or the name of the note   | **Ctrl O**       |
| See all your notes               | Panel icon on the left                      | **Ctrl B**       |
| Change the text size or the view | Notebook icon                               |                  |
| Ask the notebook agent           | Keyboard icon, then **Agent chat**          | **Ctrl K**       |
| Get feedback on a note           | The name of the note, then **Get feedback** | **Ctrl Shift M** |
| Write down a stream of thought   | Notebook icon, then **Stream of thought**   | **Ctrl J**       |
| Record a voice message           | Notebook icon, then **Voice message**       |                  |
| Edit settings                    | Gear                                        | **Ctrl ,**       |
| Back up to GitHub                | Person icon                                 |                  |

Notes save themselves as you type. They stay in this browser, so clearing the data of this site deletes them. Click **Saved locally** in the bar to back them up to a private repository on GitHub, which is free, or to download all of them as a ZIP. **Synced** means that GitHub has them, too.

To have the editor in a window without tabs and an address bar, click the notebook icon and choose **Open in its own window**, or type `:window`. Chrome and Edge ask whether to install it. From then on it opens like any other app, also offline, with the same notes and settings. In Safari it is **File**, then **Add to Dock**. That window has its own storage, so connect GitHub first to have your notes there. Firefox opens a plain window that still shows the address.

**As an app on your phone**

The editor offers by itself to go on your home screen once you have written something or come back another day. You can also tap the notebook icon and choose **Install as an app**. Android then asks whether to install it. Everywhere else, the editor shows the steps for your browser. The app opens like any other one, also without internet.

- Press and hold its icon and choose **Record a thought** to talk right away, or **Stream of thought** to write. This works on Android. On an iPhone, open the app and tap the microphone.
- On Android, share text, links and sounds from other apps, such as a voice message from a chat, and choose **Markdown**. They go into your notes like any [message](#agent).
- On an iPhone or iPad, the app keeps its own notes, apart from those in Safari. Connect GitHub before you install it and sign in there again, and all your notes are in both. The app asks for this when you open it for the first time.

Commands with a colon, such as `:daily`, are for Vim. Without Vim, press **Ctrl P** or tap the keyboard icon and type the name of the command there.

New to Markdown? The chapter **Writing** starts with the basics.

The word on the left of the bar is the mode. **TEXT** means that you can just type. **NORMAL** means that Vim is on. Press **i** to write and **Esc** to stop, or click the word to turn Vim off.

**Try asking the agent**

- “Make my text two pixels larger and keep the writing column centered.”
- “How do I preview equations while typing?”
- “Show relative line numbers and bind Space z to toggle the outline.”

To open this guide again, find **Editor guide** among the commands or type `/guide` in chat. In Vim, type `:guide`.

## Settings

Press **Ctrl ,** or click the gear in the bottom bar to edit `config.json`. Save with **Ctrl S**. The layout menu has sliders for text size and column width. With a backup, your preferences go along to your other devices. Text size, Vim and other things that depend on the screen or the keyboard stay as they are there. You can also use **Download** and **Import** to move them. **Defaults** and **Import** fill the form for review before you save.

| Setting              | Values                                                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fontSize`           | 11–28 px, default 15. Scales source, prose and math.                                                                                                                                                                                                   |
| `editorWidth`        | 320–3200 px, default 820. The column shrinks to fit the window.                                                                                                                                                                                        |
| `alignment`          | `left`, `center` or `right`                                                                                                                                                                                                                            |
| `font`               | `latex` (Computer Modern, the font of LaTeX and the default) or `serif` (Source Serif), both for finished text with JetBrains Mono for its source. `ibm` (IBM Plex Mono) and `jetbrains` (JetBrains Mono) are for both. Exports and print use it, too. |
| `theme`              | `system`, `light` or `dark`                                                                                                                                                                                                                            |
| `layout`             | `live` for previews or `editor` for source                                                                                                                                                                                                             |
| `lineNumbers`        | `relative`, `absolute` or `off`. With `relative`, the default, the cursor line shows its number and other lines show their distance from it. Without Vim, all lines show their number. Starts off on touch devices.                                    |
| `numbered`           | Number headings and display equations in every note. On by default.                                                                                                                                                                                    |
| `vim`                | Enable Vim commands. Starts on for desktop and off for touch-first devices.                                                                                                                                                                            |
| `wrap`               | Wrap long source lines                                                                                                                                                                                                                                 |
| `sidebar`            | Show the file browser                                                                                                                                                                                                                                  |
| `outline`            | Show the heading outline on desktop                                                                                                                                                                                                                    |
| `comments`           | Show comments next to the text                                                                                                                                                                                                                         |
| `keys`               | Vim shortcuts after Space. See Shortcuts.                                                                                                                                                                                                              |
| `macros`             | One TeX definition per string. See Writing.                                                                                                                                                                                                            |
| `agent.model`        | OpenRouter model ID with tool support. Use `/model` in chat to pick one from a list.                                                                                                                                                                   |
| `agent.imageModel`   | Another model just for messages with images and for Photo to LaTeX. Leave it empty to use the same one. Use `/image-model` in chat to pick one from a list.                                                                                            |
| `agent.instructions` | Personal guidance for future replies and edits                                                                                                                                                                                                         |

Use `true` or `false` for switches. For example, ask “Use dark mode, wrap long lines and set the width to 940 pixels.” The agent can read your preferences and update individual settings. You review changes to the agent model or personal instructions before they take effect. It reports if the browser cannot save them. Use `/undo-settings` in the same chat tab to revert the last update before reloading.

## Plugins

Extra features are plugins that you can turn on and off. Type `:plugins` or search for “plugins” with **Ctrl P**. Changes apply right away. The `plugins` field in `config.json` holds the same switches.

| Plugin                  | What it adds                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Document outline        | The headings of the note beside the text                                                                                               |
| Math editing            | Formula colors in the source and a preview while you type                                                                              |
| Math shorthands         | In formulas, `x,.` for bold, `xhat` for accents, `Rbb` and `Lcal`, `...` for dots and quotes for words. See Writing                    |
| Fast math typing        | Suggestions for TeX commands, environments and labels, closing marks, **Tab** through arguments and the Vim text objects `i$` and `a$` |
| Macros note             | TeX macros from the note `Macros.md`, opened with `:macros`                                                                            |
| Theorems and notes      | Blocks for theorems, proofs, definitions and notes. `:theorem` inserts one                                                             |
| Task lists              | Boxes to tick in lists, and `:check`                                                                                                   |
| Front matter            | Shows the fields at the start of a note in small print and leaves them out of exports                                                  |
| Links between notes     | Suggestions for notes, headings and labels, following links and `:backlinks`                                                           |
| Link previews           | A card with the theorem, equation or note behind a link while the mouse rests on it                                                    |
| Comments                | What the agent has to say about a passage, next to it. Comments never change the note                                                  |
| Reading view            | The whole note as finished text that cannot change by accident, with `:reading`                                                        |
| Smart paste             | Embedded images when you paste or drop them, links from pasted addresses, and `:image`                                                 |
| Photo to LaTeX          | `:transcribe` writes down in your note what a photo of handwriting or print says, as text and formulas                                 |
| Keys above the keyboard | Keys for math, lists, links, photos and undo while you write. On from the start on phones and tablets                                  |
| Templates               | `:template` inserts a note from the Templates folder and fills in the date, title and selection                                        |
| Daily notes             | `:daily` opens a note for today                                                                                                        |
| Stream of thought       | **Ctrl J** opens a page for whatever comes to mind, and the agent sorts it into your notes                                             |
| Voice messages          | `:voice` records what you say, and the agent sorts it into your notes                                                                  |
| Message bar             | A field below your notes for whatever comes to mind, with a microphone. On from the start on phones and tablets                        |
| Review cards            | `:review` asks you the definitions and theorems of the notes you choose, just before you forget them                                   |
| Diagram examples        | `:diagram` inserts a starter to edit                                                                                                   |
| Word count              | The length of the note in the bottom bar                                                                                               |
| Spelling                | Your browser’s spelling checker. On a phone, the keyboard may also correct sentences, but not math or code. Off until you turn it on   |

Turning off a plugin never changes your notes. Math and diagrams still render. Theorem blocks, task boxes and front matter show as ordinary Markdown until you turn their plugin on again.

## Shortcuts

Use **Cmd** instead of **Ctrl** on a Mac. **Ctrl P** lists all commands and their keys. Use **↑** and **↓** or **Ctrl K** and **Ctrl J** to move through results. **Enter** selects and **Esc** cancels.

Describe what you want in your own words. Try “make the text bigger”, “equation numbers”, “find in all files” or “download as PDF”. Search works offline and accepts partial words, different word orders and small typos. The result shows the command that **Enter** will run. A toggle switches the current setting.

| Action                                                   | Shortcut                 | Default Vim keys                                     |
| -------------------------------------------------------- | ------------------------ | ---------------------------------------------------- |
| Commands                                                 | Ctrl P                   | Space p                                              |
| Open or create a note                                    | Ctrl O                   | Space o or Space s                                   |
| New note, previous note                                  |                          | Space n, Space b                                     |
| Rename or move, delete                                   |                          | Space r, Space d                                     |
| Undo the last move or deletion                           |                          | Space u                                              |
| Rename, delete or export the folder of this note         |                          | `:rename folder`, `:remove folder`, `:export folder` |
| Rename, delete, new note or menu in the file browser     | F2, Del                  | `r`, `d`, `n`, `m`                                   |
| Delete the highlighted note in the file picker           | Ctrl D                   |                                                      |
| Search in all notes                                      | Ctrl Shift F             | Space fg                                             |
| Find in this note                                        | Ctrl F                   | `/`, then `n` or `N`                                 |
| Find and replace                                         | Ctrl F with Vim off      | `:search`                                            |
| Back or forward                                          | Alt ← or Alt →           | `:back` or `:forward`                                |
| Follow a link or reference                               | Ctrl and a click         | `gf`                                                 |
| Preview a link or reference                              | Rest the mouse on it     | `K`                                                  |
| Notes that link here                                     |                          | `:backlinks`                                         |
| File browser                                             | Ctrl B                   | Space e                                              |
| Heading outline                                          | Ctrl Shift O             | Space m                                              |
| Leave the text, for example for the button in a message  | Esc, then Tab            | Esc, Esc, then Tab (Shift Tab to the file browser)   |
| Previous or next heading, with the outline open          | Alt ↑ or Alt ↓           |                                                      |
| Agent, agent trace                                       | Ctrl K, Ctrl Shift Enter | Space a, `:trace`                                    |
| Undo what the agent did last                             |                          | `:agent undo`                                        |
| Write down a stream of thought, or go back and sort it   | Ctrl J                   | Space j or `:stream`                                 |
| Everything you wrote into the stream                     |                          | Space vj or `:stream archive`                        |
| Record a voice message, or finish it                     |                          | Space vm or `:voice`                                 |
| Get feedback on this note or the selection               | Ctrl Shift M             | Space vf or `:feedback`                              |
| Check this proof                                         |                          | Space vp or `:checkproof`                            |
| Next or previous comment                                 |                          | `]c` or `[c`                                         |
| Open the comment at the cursor, or the nearest one       | Ctrl .                   | Space vc or `:comment`                               |
| Accept or dismiss a comment                              | `a` or `d` on its card   | Space vy, Space vx                                   |
| Reply to a comment in chat                               | `r` on its card          | `:comment reply`                                     |
| Hide or show all comments                                |                          | Space vh or `:comment hide`                          |
| Dismiss all comments in this note                        |                          | `:comment clear`                                     |
| Save and sync                                            | Ctrl S                   | Space w or `:w`                                      |
| Import, export, copy Markdown                            |                          | Space i, Space x, Space y                            |
| Recover an earlier copy, review conflicts                |                          | `:recover`, `:conflicts`                             |
| GitHub account, version history, repository              |                          | Space g, Space h, `:repo`                            |
| Settings, theme                                          | Ctrl ,                   | Space c, Space t                                     |
| Reading view                                             | Ctrl Shift E             | Space vr or `:reading`                               |
| Live view, numbered mode                                 |                          | Space vl, Space vn                                   |
| Move the writing column                                  |                          | Space va, `:left`, `:center` or `:right`             |
| A window without tabs and an address bar                 |                          | `:window`                                            |
| Font                                                     |                          | `:font`, or `:font serif` for one of them            |
| Line numbers                                             |                          | `:numbers`                                           |
| Tick or clear a task                                     |                          | Space k or `:check`                                  |
| Insert a theorem, diagram or template                    |                          | `:theorem`, `:diagram`, `:template`                  |
| Insert an image                                          |                          | `:image`                                             |
| Photo to LaTeX                                           |                          | `:transcribe` or `:ocr`                              |
| Today’s note, TeX macros                                 |                          | `:daily`, `:macros`                                  |
| Review your cards                                        |                          | Space q or `:review`                                 |
| Add this note, block or folder to review, or take it out |                          | `:review note`, `:review block`, `:review folder`    |
| Copy a problem report                                    |                          | `:report`                                            |
| Zoom out or in                                           |                          | Space - or Space +                                   |
| Narrow or widen                                          |                          | Space [ or Space ]                                   |
| Reset width and zoom                                     |                          | Space 0                                              |

With Vim on, **Ctrl F** opens the same search as `/`. Enter a pattern and press **Enter**. Use `n` for the next match and `N` for the previous one. For replacements, type `:search` or choose **Find and replace in this note** from the command palette. With Vim off, **Ctrl F** opens find and replace directly. The panel counts the matches as you type. It can match case, whole words or a regular expression.

**Ctrl P** shows only the keys that work with your Vim setting. It also runs undo, redo, delete line and going to the start or end of the note, with Vim on or off. With Vim off, their keys are **Ctrl Z**, **Ctrl Shift Z**, **Ctrl Shift K**, **Ctrl Home** and **Ctrl End**.

In a list of suggestions, use **↑** and **↓** or **Ctrl P** and **Ctrl N** to move, **Tab** or **Enter** to choose and **Esc** to close it. After a whole command, **Enter** starts a new line and **Tab** just closes the list. With Vim on, **Esc** also leaves insert mode.

**Customize Vim keys**

Press **Esc** first, then Space and the mapped keys in order. In `keys`, set `"outline": "z"` for Space z. Use an empty string to disable a binding. `find` and `open` both open the file picker. Choose up to four characters from lowercase a–z, digits, `?`, `+`, `-`, `[` and `]`. Each binding must be unique and cannot start with another binding. The Ctrl and Cmd shortcuts stay available.

## Writing

**The basics**

| To get                     | Write                                                                      |
| -------------------------- | -------------------------------------------------------------------------- |
| A heading                  | `# Chapter`, `## Section` or `### Part`                                    |
| **Bold** and _italic_ text | `**bold**` and `*italic*`                                                  |
| A list                     | `- First` and `- Second` on lines of their own, or `1. First` with numbers |
| A task                     | `- [ ] Read chapter 3`                                                     |
| A link                     | `[Fatou](Measure.md)` to a note, or `[arXiv](https://arxiv.org)`           |
| A formula                  | `$x^2$` in a sentence                                                      |
| Code                       | `` `x = 1` `` in a sentence, or lines between two lines with ` ``` `       |

A blank line starts a new paragraph. A table has a line for each row, and dashes below the first:

```markdown
| Space | Complete |
| ----- | -------- |
| $L^2$ | Yes      |
```

**Math**

Type `$x^2$` or `\(x^2\)` in a sentence. In live view a small box shows all the inline equations on the current line, in order. It highlights the one you’re editing and stays visible as you move through the surrounding text. For a display equation put `$$` on separate lines above and below the formula. The preview appears under the source.

The preview stays while you type `align`, `cases`, matrices and other environments, also in lists and quotes. A small square marks what is still missing, and guesses stay out of your note. If something is wrong, a short message such as “Unknown command `\foo`” appears at the preview. In finished text, point at the red source to see the reason.

For a commutative diagram, use the environment `CD` in a display equation. `@>f>>` is an arrow to the right with the name _f_, and `@VgVV` one down. `@.` stands for no arrow.

```tex
\begin{CD}
A @>f>> B \\
@VgVV @VVhV \\
C @>k>> D
\end{CD}
```

**Type math faster**

- In a formula, type a backslash and a letter or two, such as `\al`, and choose a command with **Tab** or **Enter**. Your own macros are in the list, too. With the list closed, **Tab** moves to the next argument, out of brackets, to the next cell and finally out of the formula.
- Type `$$` on an empty line and press **Enter** to open a display equation. `\begin{` suggests environments and adds the matching `\end`.
- Brackets and dollars close themselves where that helps. Type the closing mark to move over it, or press **Backspace** to remove an empty pair. Prices such as `$5` and intervals such as `[0,1)` stay as you type them. With Vim off, select text and type `$`, `*`, `_`, `` ` `` or a bracket to wrap it.
- Type `\eqref{` or `\ref{` to choose a label. Those of this note come first, then those of your other notes.
- With Vim on, `o` and `O` go on with a list, a quote or a theorem, as **Enter** does. Between an item and its next lines, such as an equation, they add a line to that item.
- With Vim on, `i$` and `a$` stand for the formula at the cursor or the next one on the line, and `ie` and `ae` for the environment around the cursor. Try `ci$`, `da$` or `yie`.

**Shorthands in formulas**

These work only inside formulas. Text, code, labels and what stands in `\text{}` stay as you type them.

| Type                                              | Get                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| `x,.` or `x.,`                                    | $\mathbf{x}$, and $\boldsymbol{\alpha}$ for a Greek letter          |
| `xhat`, `xbar`, `xtilde`, `xvec`, `xdot`, `xddot` | $\hat{x}$, $\bar{x}$, $\tilde{x}$, $\vec{x}$, $\dot{x}$, $\ddot{x}$ |
| `Rbb`, `Lcal`                                     | $\mathbb{R}$, $\mathcal{L}$, with any capital letter                |
| `...`                                             | $\dots$                                                             |
| `x_"max"`                                         | $x_\text{max}$                                                      |

- They go together: `x,.hat` gives $\hat{\mathbf{x}}$. A letter keeps its index, so `x_1,.` gives $\mathbf{x}_1$. With a letter as the power, start with the bold one, as in `x,.^k`. Lists such as `x_1,...,x_n` stay as they should be.
- The first quote starts ordinary text and the second one leaves it. Spaces inside the quotes count, so write `x " if " y`. With Vim off, select a part of a formula and type a quote to turn it into text.
- **Backspace** or undo right after a shorthand gives back what you typed. To keep `f(x,.)` as it is, type a space after the comma.
- To turn them all off, open `:plugins` and clear **Math shorthands**.

**References and macros**

Name a display equation with `\label{energy}`. Then `\eqref{energy}` shows **(1)** and `\ref{energy}` shows **1**, in a sentence or inside math. A label in another note works, too. The reference then shows its number there and the name of the note, as in **(3) in Measure theory**. If this note has the same label, its own counts.

A red name with a question mark means that no note has that label. Red also marks a label that this note has more than once or that several other notes have. Rest the mouse on it to see why.

Type `:macros` to define your own commands in the note `Macros.md`. Write one per line in the `tex` code block there, as `\N = \mathbb{N}` or as you would in LaTeX with `\newcommand`, `\def` or `\DeclareMathOperator`. Other lines count as explanation. The macros work in all notes, exports and chat, and they sync with your notes. A list below the text shows an example of each macro and says what is wrong with a broken one. Click an entry to go to its line.

You can also define macros for this browser only, as strings in the `macros` array of `config.json`. For example, `"\\N = \\mathbb{N}"` in JSON lets you type `$\N$` in Markdown. If both define the same name, the note wins.

**Numbered mode**

Numbered mode starts on. To toggle it, choose **Layout → Numbered mode**, search for **numbered** with **Ctrl P**, or ask the agent. The setting applies to all notes. Each note starts its own sequence.

- Headings from `#` through `######` follow the outline hierarchy. For example, `# Results`, `## Trial A`, `## Trial B` and `# Discussion` become **1 Results**, **1.1 Trial A**, **1.2 Trial B** and **2 Discussion**.
- Display equations such as `$$x^2$$` get right-aligned labels **(1)**, **(2)** and so on across sections. A manual `\tag{A}` keeps its label and skips the automatic count. Inline math stays unnumbered.
- Each row of `align` and `gather` gets its own number. Use `\notag` to skip a row, or a starred form such as `align*` to skip them all. An equation with an error takes no number once you leave it. With numbered mode off, a reference shows the name of its label.
- Numbers update as you edit. They appear in live view, the heading outline and HTML or PDF exports. Your Markdown and ZIP backups keep the original text.

**Theorems and notes**

Start a quote with a word in `[!...]`. A name after it is optional.

```markdown
> [!theorem] Fatou \label{thm:fatou}
> Let $f_n \ge 0$ be measurable. Then ...

> [!proof]
> Set $g_k = \inf_{n \ge k} f_n$ ...

By Theorem \ref{thm:fatou}, ...
```

- Use `theorem`, `lemma`, `proposition`, `corollary`, `definition`, `example`, `exercise`, `conjecture` or `axiom`. In numbered mode they share one count, as in **Theorem 1** (Fatou) and **Lemma 2**.
- `proof`, `remark`, `note`, `tip`, `important` and `warning` have no number. A proof ends with a small box. Any other word works, too.
- Write `> [!proof] of Lemma \ref{lem:main}` to say what you prove.
- Put `\label{...}` in the first line, next to the name. Then `\ref{...}` shows the number and leads to the block.
- Formulas, lists and other blocks work inside. Headings inside stay out of the outline.
- `:theorem` inserts a block at the cursor. `:theorem lemma` picks another kind. The command list also offers definition, lemma, proof and the others by name.
- Write `> [!card] What is a Banach space?` with the answer below it to make a review card of your own. `:review card` inserts one. In the note it shows as the question and its answer.

**Links and structure**

- Start a heading with `# ` or `## `. The faint number on the right of each outline entry shows the heading’s starting line, even with numbered mode off. Click the heading or its line number to jump there, or use **Alt ↑** and **Alt ↓** with the outline open.
- Type `[label](` and choose a note with **Tab**. Add `#` after a note to choose one of its headings, or type `[label](#` for a heading in this note. Use `:backlinks` to find the notes that link here or refer to a label in this note.
- Follow a link with **Ctrl** and a click, or **Cmd** on a Mac. In Vim, `gf` follows the link at the cursor. Both also work on `\eqref` and `\ref`, and take you to the equation. If several notes have the label, you can choose one. Web pages open in a new tab. On a phone or tablet, tap the link and then the small **Open** button near the cursor.
- Rest the mouse on a link or reference to see what it leads to. In Vim, press `K`, and `K` again to scroll the card with the arrow keys. Without Vim, choose **Preview the link at the cursor** with **Ctrl P**. Click in the card to keep it open, and press **Esc** to close it.
- Link to a heading with `[label](Note.md#the-heading)`. Write the heading in lowercase with dashes for spaces, as on GitHub. Leave out the note to link within the same one. A label works in the same place, as in `[Fatou](Measure%20theory.md#thm:fatou)`. This also says which note you mean when several have the label.
- When you rename or move a note or folder, the dialog offers to update the links in other notes. Links inside the moved notes always stay right.
- Write `- [ ] Read chapter 3` for a task. Click its box in live view to tick it. The cursor stays where it is, and undo takes the tick back. **Space k** or `:check` ticks the item at the cursor and turns a plain list item into a task.
- Save a note under `Templates/` and run **Insert a note template** to insert its text at the cursor. `{{date}}`, `{{time}}` and `{{title}}` fill in the date, the time and the name of the note. `{{cursor}}` marks the place to go on writing. To put a template around selected text, use `{{selection}}` in it and open the palette with **Ctrl P**. For another date format, write `{{date:D MMMM YYYY}}`.
- Type `:daily` to open today’s note in the `Daily` folder. It starts from `Templates/Daily.md` if you have that note, and syncs once you write in it. `:daily previous` and `:daily next` go to the daily notes before and after it.
- A note can start with fields such as `title: Measure theory` between two `---` lines. Leave no blank line right after the first `---` or right before the second. The fields show in small print and stay out of HTML and PDF exports. The title names the exported HTML page.
- Paste an image or drop it on the note to embed it. `:image` chooses one from your device, and on a phone you can also pick a photo. Large images are saved smaller, with the longest side at 1,600 pixels. Location data and other camera details are removed from photos. GIFs, other animated images and small images without such details stay as they are.
- To turn a page into text instead, use `:transcribe` or search for **Photo to LaTeX**. Choose your photos, paste them, or use the copied image. Choose several at once to have them read as pages, in order. The text appears where your cursor was, even if you write on or open another note meanwhile. The row at the bottom shows the progress and lets you stop. Anything the model could not read is marked with `[?]`. Compare the result with the page. Tick **Keep the photo below the text** to have both. This needs an OpenRouter key and a model that reads images.
- Set the width of an image after its description: `![Plot|400](...)` shows it 400 pixels wide, but never wider than the column. In a table, write `\|` instead of `|` there. Formulas in a table can contain `|` as usual, and `\|` is a double bar there, too.
- In the source, an embedded image shows as a short label such as **PNG, 92 KB**. The cursor steps over it like a single character, and one **x** or **Backspace** deletes it. The picture stays below the line while you edit.
- Images on other websites stay hidden, so that opening a note never contacts them.
- Add a language name such as `python`, `rust`, `sql` or `bash` to a code fence for highlighting.
- Type `:diagram` for an editable Mermaid flowchart. `:diagram sequence`, `state`, `class`, `er` and `xy` insert other kinds.

**Reading view**

Press **Ctrl Shift E**, type `:reading` or choose **Reading view** in the layout menu to see the whole note as finished text that cannot change by accident. A click or tap opens a link, and the arrow beside **Reading** takes you back. Task boxes still tick. **Space** and **Shift Space** move by a page, `j` and `k` by a few lines, and `g` and `G` go to the start and the end. Search with `/`, then use `n` and `N`. Press **Edit** to go on writing. The reading view belongs to the window and stays on after a reload.

**On a phone or tablet**

Below every note stands a field with a microphone for whatever comes to mind. See [Messages and voice messages](#agent). While you write in a note, a row of keys takes its place. Hide the keyboard to have the field back. If you don’t want it, turn off **Message bar** in `:plugins`.

A row of keys stands above the on-screen keyboard while you write. It has undo and redo, math in a sentence, a backslash, superscript, subscript, brackets, display equations, headings, lists, links and photos. The key next to **Photo** turns a photo of a page into text and formulas. The key with the arrow goes to the next field of a TeX command, leaves a bracket or indents the line. Swipe the row to see all keys. Turn it off under **Keys above the keyboard** in `:plugins`.

## Notes

**Find or create**

Press **Ctrl O** and type a few words from the folder, name or text of a note, in any order. For example, “converse spectral” finds the line about the converse in _Spectral theorem_. You can leave out accents, and names also match abbreviations and small typos. Among equal matches, notes you opened recently come first. Press **Enter** to open the selected note at the match.

Before you type, the picker lists recent notes. **Space s** and **Enter** take you back to the last one. If nothing else matches, a few letters are enough, so `qntm fld` finds “quantum field”.

To create a note, type its name or a path like `Research/Ideas` and press **Ctrl Enter**. When nothing matches, **Enter** also creates a note from a single word or a path. Several words count as a search, so the first **Enter** only selects **Create** and the second one makes the note.

Use the filename menu in the bottom bar to rename, move, export or delete a note. After you delete the open note, the one you had open before comes back.

Press **Ctrl D** in the file picker to delete the highlighted note. Check the filename, then choose **Delete note** or press **Esc** to cancel. The picker keeps your search. Deleting a different note leaves your current draft open.

**Browse files**

Press **Ctrl B** to show the file sidebar. When you open a note, the sidebar opens its folders and scrolls to it. Click a folder or, in Vim’s normal mode, press **Tab** to move into the sidebar. Without Vim, press **Esc** and then **Shift Tab**. If the outline is open, that comes first. Then use **↑** and **↓** to move, **→** to open a folder and **←** to close it. **Home** and **End** jump to the first and last row. With Vim on, `h` `j` `k` `l` work too. This browser remembers the folders you open and close. In a notebook with more than 60 notes, the other folders start closed.

Right-click a note or folder, press and hold it on a touch screen, or use the **…** button on its row to create a note there, rename, move, export or delete it. From the keyboard, press **F2** to rename and **Del** to delete the selected row. With Vim on, use `r` and `d`, `n` for a new note there and `m` for the menu.

**Move and undo**

To move a note or folder, drag it onto another folder with the mouse, or rename it and change the whole path, as in `Archive/2026/Groups`. Typing right away replaces only the name. All notes in a folder move together and links keep working. A move never replaces a note with the same name. If the other folder already has notes, the editor asks before it merges the two.

After you move or delete something, choose **Undo** in the message or press **Space u** to take it back. This covers the last move or deletion until you reload the page. After that, use **Recover notes and drafts** for deleted notes.

**Save and recover**

Edits save locally as you type. **Ctrl S** requests an immediate save and sync if GitHub is connected. Click the status in the bar to see when everything was last backed up. **Not backed up** warns you if new text has been only in this browser for more than a day. Use **Recover notes and drafts** to restore a local copy under a new name. **Version history** (**Space h**) lists every version of the open note on GitHub by day and shows what changed since then. You can go back to one or open it as a new note. **Go back to an earlier day** in the backup dialog brings back notes that were deleted or changed since that day. If the status reads **Sync issue**, open it to see which note could not sync and why. Other notes keep syncing.

If the status reads **Save failed**, keep the window open. The editor tries again by itself, and **Ctrl S** does so at once. You can also export a copy. If you close the window anyway, the editor tries to restore the text the next time you open it.

You can edit the same note on two devices. If the edits touch different parts, sync combines them and tells you. If they touch the same or neighboring lines, the bottom bar shows **Conflict**. Click it, choose **Review** in the message, or run **Review conflicting notes**, to see both versions with their differences. Keep one, keep both as separate notes, or edit your version and save the result. Closing the review settles nothing, and the recovery list keeps the version you leave out.

If most of your notes disappear from GitHub at once, sync stops and the bottom bar shows **Sync paused**. Open it to keep your notes and save them to GitHub again, or to remove them from this device too.

**Reviewing**

The editor can ask you what your notes say, just before you forget it. Every definition, theorem, lemma, proposition, corollary, conjecture and axiom with a name is a card. You see its kind and name, and try to say the rest. A proof right below it, or one that starts with `> [!proof] of Theorem \ref{thm:fatou}`, can be shown as a further step. Blocks without a name are not asked.

You choose what to review. `:review note` adds the open note, `:review folder` its folder and `:review block` only the block at the cursor. The same command takes it out again and keeps your answers. Notes that you add to a chosen folder later are in review, too.

`:review` starts. The first time, it offers to add the open note. Press **Space** to see the answer, then grade yourself with **1** (again), **2** (hard), **3** (good) or **4** (easy). Each button says when the card comes back. **Space** also scrolls a long answer and then shows the proof. Press **e** to open the note at the block, **u** to take back the last answer and **Esc** to stop at any time. On a phone, tap the buttons. You get up to ten new cards a day and can ask for more at the end. A new day starts at four in the morning.

Your choices and answers are in the note `Review.md`, with one line for each card, so they sync and are backed up like everything else. You can review on several devices, and the answers come together. Cards keep their answers when you edit, rename or move them. If you delete a block, its line stays for 30 days in case you bring it back. If you edit `Review.md` by hand and a line can’t be read, the line stays there and the next review tells you about it. Keep the name of the note, since the editor looks for it there.

**Import**

Press **Space i** or search for **import** to bring in Markdown and text files or a ZIP, such as a backup you exported here. **Import a folder of notes** takes a whole folder. You can also drop files, a ZIP or a folder anywhere on the window. Folders and links between notes stay as they are.

Before a ZIP or a folder is saved, a summary shows how many notes are new, already here, different from yours or left out, and why. Notes that differ are saved beside yours with “(imported)” in their name. Choose **Replace mine** to use the imported text instead. The recovery list keeps your old text. A single file imports right away. Limits are 20 MB per note and 200 MB per import. Voice messages in a ZIP do not count towards that.

**Back up and export**

Click the person icon to back up to a private repository on GitHub. The dialog leads you through it, also if you have no account there yet. Your settings and comments go along, so another device looks the same. Keys and chats never do. Without a backup, notes are lost if you clear the data of this site. Download a ZIP for a separate copy of the notebook. To restore it, import the ZIP in any browser. You get the same notes and folders back. To download one folder as a ZIP, choose **Export folder** in its menu in the file browser. To export just the current note, search for Markdown, HTML or PDF export in the palette. The HTML file works on its own, with fonts, formulas and images inside. For a PDF, choose **Save as PDF** in the print dialog. Links to other notes become plain text in both. Links within the note still work in the HTML file. Long equations wrap between their terms on paper, and wide matrices shrink to fit. Settings and chats are not part of an export.

**Updates**

An **Update** button appears in the bottom bar when a new version of the editor is ready. It saves your work and restarts the editor. Close other editor windows first.

**Report a problem**

If something goes wrong, search for **Copy problem report** with **Ctrl P** or type `:report`. Describe what happened, look the report over and copy it into a message. The dialog shows exactly what is copied: the version, your browser and settings, sizes and the latest errors. The text and names of your notes, your repository, keys and chats are left out.

## Agent

Press **Ctrl K** and enter an OpenRouter key in the key form. **Use once** keeps it in this tab until reload. A linked notebook can also supply a key. Keep credentials out of messages, notes and settings. Model requests use your OpenRouter credits.

Select text before opening chat to give the agent a passage to discuss. **Enter** sends, **Shift Enter** inserts a line break and **Ctrl C** stops a run. **Esc** returns to the editor. Press **Ctrl K** in chat to hide it.

To ask about a picture, paste it into chat, drop it there or click the image button in the message box. A message takes up to eight images. The line above them names the model that gets them. If it cannot read images, choose one that can. Your other messages still go to the usual model.

With chat focused, press **Page Up** or **Page Down** to scroll through messages. **Ctrl U** scrolls up half a page and **Ctrl D** scrolls down half a page. Your draft and selection stay in place. Scroll up to read while the agent replies, then return to the bottom to follow new text. **Ctrl F** searches the conversation.

While the agent works, the bar above the message box shows the current action and elapsed time. Click it to see details. If you hide chat, the activity moves to the bottom bar. Click it to reopen chat.

Each note the agent changes appears in chat as a short diff. Click the note name to open it at the change. If a formula the agent wrote does not render, the diff says why and the agent is told too.

**Messages and voice messages**

This is the quickest way to get something out of your head, above all on a phone. Whatever note is open, type into the field at the bottom and tap the arrow. Or tap the microphone, say it and tap **Done**. You don’t need to say where it belongs. The agent puts it into the right note, as it does with your [stream of thought](#agent), and a message tells you where that is, with an **Undo**. You can send the next one right away.

On a computer, press **Space vm** with Vim, choose **Voice message** in the layout menu, or use the microphone on the page of your stream. You can go on reading and writing in your notes while you talk.

- Every second of a recording is saved at once. A call, a locked phone or a closed app can end it, but not delete what you have said. The recording then waits with a **Continue** button, or is there when you open the editor again. The screen stays on while you talk. Many phones stop the microphone of an app that you leave.
- **Discard** deletes the recording, and **Undo** brings it back.
- Without internet, or before you have added an OpenRouter key, messages and recordings wait on your device. They go on by themselves as soon as they can. The archive lists these recordings at the top, under **Not written down yet**, with those that wait on another device or whose words are in no note any more.
- The words of a recording and its sound are both in the archive. The sound is a file in the folder `Stream of thought/Recordings`. With a backup, it goes to your private repository, and your other devices get it when you press play. A minute takes about a quarter of a megabyte, and on some iPhones half of one.
- Press play to hear a recording in the archive, or in any note where its link has a paragraph to itself. Drag the line to move, or use the arrow keys. In a sentence, the link opens the recording in a small window. The three dots in the archive let you download the sound or delete it. The words stay.
- To write down what you say, the editor sends the sound to a speech model at OpenRouter. It understands most languages and costs about 20 cents for an hour. If the model has a problem, one from another company takes over. Set `agent.voiceModel` in the settings to use another [speech model](https://openrouter.ai/models?output_modalities=transcription).
- Names that a model cannot know may come out wrong. The agent is told to spell them the way your notes do, and the archive keeps what the model heard.

**Stream of thought**

Press **Ctrl J**, or **Space j** with Vim, and write whatever comes to mind. Jump between topics, skip the grammar, talk to yourself. On a phone, tap the notebook icon in the bottom bar and choose **Stream of thought**. An installed editor also offers the page when you press and hold its icon, if your device supports that.

Press **Ctrl J** again and you are back where you were, or tap **Sort into my notes** on the page and stay there. In the background, the agent puts each thought into the note and section where it belongs, or starts a new note. Errands go into the note that has a list for them. Those without one, and whatever else fits nowhere, go into the daily note, or into `Inbox.md` if you have turned off daily notes. For “tomorrow” or “this weekend” it writes the date. It fixes typos and turns “x squared” into a formula, but it is told to keep your words and to add nothing of its own, and it cannot change what a note says already. If you say that something is done, it writes that down without ticking the box.

A message tells you where everything went. What is new in a note lights up for a moment when the agent writes it, or when you open the note for the first time after that. **Undo** in the message takes it all back, even if you have written more in these notes since. If you have changed the new lines themselves, that note stays as it is and the message names it. All thoughts are then back in the stream, also the one that this note still has. `:agent undo` does the same for the last thing the agent did.

Nothing gets lost. What the agent has not sorted stays in the note `Stream of thought.md`, for example if you are offline. You can leave it there and sort it later with the button on the page. The agent starts when you ask for it, or when you send a message from the field at the bottom or with your voice. If you reload the page while it works, a message offers to go on. If it leaves out something you said, the message quotes it.

**The archive** keeps everything the agent has sorted, in your own words, under the day on which it was sorted. What is not sorted yet stands at the top. Use the button on the page, press **Space vj** with Vim, or press **Ctrl P** and type **archive**. You can search it, and a link below each passage leads to the lines that came from it. The archive is made of ordinary notes, one for each day in the folder `Stream of thought`, so it syncs and is backed up like everything else. Other searches list these notes last. Keep the names of this folder and of the note `Stream of thought.md`, since the editor finds them by these.

To change how the agent sorts, choose **Change how the agent sorts my thoughts** with **Ctrl P**. This opens the note `Prompts/Stream of thought.md`, which starts with the original instructions. Add what you want, such as “Recipes go into the folder Kitchen. Leave my slang as it is.” Delete the note to go back to the original. What `AGENTS.md` says about your notebook counts here, too.

**Get feedback on a note**

Press **Ctrl Shift M**, or **Space vf** with Vim. With the mouse or on a phone, click the name of the note in the bottom bar and choose **Get feedback**. The agent reads the note and puts short comments next to the text, each pointing at a highlighted passage. Chat stays closed, and you can go on writing. When it is done, a message says how many comments there are. **Show** opens the first new one, and **Summary** opens the answer in chat. Select text first to hear only about that.

Press the key again after you have worked on the note. The agent sees its earlier comments and what you dismissed. It removes what is settled, changes what no longer fits, adds what is new and does not repeat what you dismissed. To take back the last round, choose **Undo what the agent did last** with **Ctrl P**, or type `/undo` in chat.

To ask for something in particular, type `/feedback Is it convincing?` in chat, or `:feedback Is it convincing?` with Vim. To change what the agent looks for in general, choose **Change what feedback looks for** with **Ctrl P**. This opens the note `Prompts/Feedback.md`. Delete it to go back to the original. The agent cannot change your notes while it gives feedback.

**Check a proof**

Place the cursor in a proof and choose **Check this proof** with **Ctrl P**, press **Space vp** or type `/check-proof` in chat. The agent goes through the proof step by step, looks up definitions and earlier results in your notes, and leaves a comment next to each passage where it found something. The answer in chat is a short verdict.

It checks the selected text if there is any, or else the proof at the cursor together with the statement it proves, or else the section. Add what you want to know after the command, as in `/check-proof Is the bound sharp?` in chat or, with Vim, `:checkproof Is the bound sharp?` The agent cannot change your notes or settings during a check. It can be wrong, so read its comments as you would those of a colleague.

To change what the agent looks for, choose **Change how proofs are checked** with **Ctrl P**. This opens the note `Prompts/Check proof.md`. Delete it to go back to the original.

**Comments**

The agent also comments when you talk to it in chat about parts of a note. A comment is a problem, a question, a suggestion or a remark about a highlighted passage. It stands to the right of the text if there is room. Otherwise, click or tap the passage to open it, and the cross to close it again. On a phone, tap the passage once more to write there. **Accept** puts the suggested text in the note, and one undo takes that back. **Reply** opens chat, where the agent knows which comment you mean and can change it or take it back. Press **Ctrl .** or click a card to use the keys on it: `a` to accept, `d` to dismiss, `r` to reply, `n` or `p` for the next or previous comment and **Esc** to return to the text.

To hide all comments, click the button with their number in the bottom bar or press **Space vh**. Do the same to show them again. They stay hidden in every note until then, or until you ask for feedback or go to a comment, or the agent has a new one for you. Hidden comments do not go along when you write in chat.

Comments follow their passage while you edit. If the passage changes, the comment says so. If you rewrite or delete the passage, the comment goes away, and an undo brings it back. The agent still knows which ones you dismissed. Comments are never part of the note or its exports, and they go away with a deleted note. If you have a backup, they come to your other devices, too. In the reading view you can read and dismiss them.

**Links in answers**

References in an answer show the number and the note, as in your notes. Click one, or a link to a note, to open the place it leads to. Links to the web open in a new tab, and show their address when you rest the mouse on them.

**What the agent sees**

Use `/context` before sending to inspect the text around your cursor and recent changes. Each side of the cursor includes up to three surrounding lines and 480 characters. The agent gets up to three short before-and-after excerpts of edits to this note in the last ten minutes, including deleted text. When you send another message, the previous automatic excerpts drop out of the conversation sent to the model. Your explicit selections and original local trace remain. If a comment is open or the cursor is on one, and no text is selected, that goes along as well, and the line above the message box shows it.

The agent can look up this guide, read settings and edit notes. Questions can be answered without changes. Direct edit requests apply immediately. The agent asks first, and shows the change, before it writes `AGENTS.md`, `Prompts/Feedback.md`, `Prompts/Check proof.md` or `Prompts/Stream of thought.md`, empties a note, removes most of a long note or changes its own model or instructions. Note edits follow normal backup behavior. Changes to the model or personal instructions take effect on the next run.

**Saved prompts**

Keep prompts you use often as notes in a `Prompts` folder. Type `/` in chat to find them by name. Choosing one fills the message box, so you can change it before you send it. Write `{{selection}}` where the selected text should go. For example, `Prompts/Check derivation.md` could say “Check each step of {{selection}} and name the theorem it uses.”

With Vim on, you can also start a message from the editor. Type `:agent` followed by your text, and it waits in the message box. Select text first to include it.

| Chat command        | What it does                                                                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/feedback`         | Comment on this note or the selected text                                                                                                                      |
| `/check-proof`      | Check the selected text, or the proof or section at the cursor, and comment on it                                                                              |
| `/guide`            | Open this guide locally                                                                                                                                        |
| `/context`          | Preview nearby text and recent edits locally                                                                                                                   |
| `/undo-settings`    | Revert the last agent settings update in this tab                                                                                                              |
| `/undo`             | Reverse the last run that edited or commented on notes. Notes you changed since stay as they are and are listed.                                               |
| `/model`            | Choose a model by name, context size and price                                                                                                                 |
| `/image-model`      | Choose a model for images                                                                                                                                      |
| `/instructions`     | Edit your personal instructions                                                                                                                                |
| `/usage`            | Review token use and cost                                                                                                                                      |
| `/trace`            | Inspect model requests and tool results                                                                                                                        |
| `/search`           | Search this conversation                                                                                                                                       |
| `/help`             | Show the keys that work in chat                                                                                                                                |
| `/compact`          | Summarize older messages                                                                                                                                       |
| `/clear`            | Choose **Clear chat** to erase the conversation, trace and agent undo history in this browser. Open chat windows clear immediately. Your notes stay unchanged. |
| `/key` or `/forget` | Change or remove the browser key                                                                                                                               |

A reply that is too long for the model goes on by itself in the next one, up to four in a row. With little credit left at OpenRouter, the agent asks for shorter replies.

Long chats are summarized to keep them affordable, at about 65,000 tokens or earlier for smaller models. The agent then works from the summary and can read your notes again. Your full conversation stays in this browser.

OpenRouter and the model provider receive messages, editor context, personal instructions, your macros, notebook guidance from the root `AGENTS.md` and any note contents or settings the agent reads. They also receive the images you add, made smaller and without their location data. Voice messages go to a speech model, which gets the sound and nothing else. To sort a stream of thought, the agent gets its text, the notes that seem to fit, as a whole and up to 24,000 characters together, and the names and headings of others. With a small notebook, that can be all of it. Only use chat for material you are comfortable sharing. Opening this guide locally makes no model request.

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

| Event               | Data                                                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `note.opened`       | Active note and cursor after opening a buffer or changing its path                                                                                              |
| `selection.changed` | Current position after moving, selecting or editing                                                                                                             |
| `mode.changed`      | Note `path` and editing `mode`                                                                                                                                  |
| `document.changed`  | Active note `path`, `origin`, `from`, `to`, `rangeCount`, `inserted`, `removed` and resulting `length`                                                          |
| `macros.changed`    | Plugins changed the TeX macros in use, for example after an edit to `Macros.md`. No other data.                                                                 |
| `note.persisted`    | Local save of changed note data, here or in another window, with `path`, `deleted` and `dirty`. Cursor-only saves are skipped. A dirty note still needs backup. |
| `notes.moved`       | Notes were renamed or moved in this window. `moves` lists the old and new path of each.                                                                         |
| `settings.changed`  | Changed top-level `fields`, `origin` (user or agent) and whether the browser `saved` them                                                                       |

A position contains `path`, `mode`, `line`, `column`, `offset`, `rangeCount` and optional selected `lines`. Lines and columns start at 1. Offsets and lengths count UTF-16 code units in Markdown with LF line endings. Offsets start at 0.

Document changes come from `user`, `undo`, `redo`, `agent` or `external` (sync or another tab). The range from `from` up to but excluding `to` bounds all changes in the old document. Counts exclude unchanged gaps between edits.

**Agent snapshots**

The chat builds one snapshot when you send a message. It includes the position, text on both sides of the cursor, up to 64 selection ranges sharing a 12,000-character text budget, up to three recently edited paths and up to three recent edits. Each edit records its original line and column, clipped before and after text, inserted and removed lengths and age in seconds. Use `/context` to inspect the excerpts. Tools that need a complete passage should read the note.

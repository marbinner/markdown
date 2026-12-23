import type { CodeMirror } from '@replit/codemirror-vim'
import { notify } from '../ui/ui'

// What Vim says, in the words of this editor.
const words: [RegExp, string][] = [
  // The search is a regular expression with its flags, as in /limit/im.
  [/^No match(?:es)? (?:found|for) \/(.*)\/[a-z]*(?: \(set .*\))?$/s, 'No match for “$1”'],
  [
    /^Invalid regex: (.*)$/s,
    'Vim cannot read the pattern “$1”. To find a sign such as ( or *, put a backslash before it.',
  ],
  [/^Not an editor command "(.*)"$/s, 'There is no command “$1”'],
  // Vim itself reports three lines or more.
  [/^[12] lines yanked.*$/, ''],
  [/^Error: /, ''],
]

const prompts: Record<string, string> = {
  '/': 'Find in this note',
  '?': 'Find backwards in this note',
  ':': 'Command',
}

/**
 * Show the messages of Vim as every other message, so that screen readers read
 * them out and they go away, and give the fields it opens a name.
 */
export function plainMessages(cm: CodeMirror) {
  const show = cm.openNotification.bind(cm)
  cm.openNotification = (template, options) => {
    const said = template.textContent!.trim()
    // Lists, such as the one of :registers, need more room and time.
    if (!options.duration || said.includes('\n')) return show(template, options)
    const message = words.reduce((text, [vim, plain]) => text.replace(vim, plain), said)
    if (message) notify(message)
    return () => {}
  }
  const ask = cm.openDialog.bind(cm)
  cm.openDialog = (template, callback, options) => {
    const [prompt, hint] = template.children
    const mark = prompt.textContent!
    prompt.querySelector('input')?.setAttribute('aria-label', prompts[mark] ?? mark)
    // It says which kind of regular expressions Vim uses.
    hint?.remove()
    return ask(template, callback, options)
  }
}

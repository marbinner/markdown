import type { CodeMirror } from '@replit/codemirror-vim'
import { alsoNotify } from '../ui/ui'

function unreadable(typed: string) {
  const pattern = typed ? `“${typed}”` : 'this pattern'
  return `Vim cannot read ${pattern}. To find a sign such as (, * or \\, put a backslash before it.`
}

// What Vim says, in the words of this editor.
const words: [RegExp, string][] = [
  [/ \(set nopcre .*\)$/, ''],
  [/^No match(?:es)? (?:found|for)/, 'No match for'],
  [/^Found 1 matches/, 'Found 1 match'],
  // The search is a regular expression with its flags, as in /limit/im.
  [/ for (?:pattern: )?\/(.*)\/[a-z]*$/s, ' for “$1”'],
  [/^Invalid regex: (.*)$/s, unreadable('$1')],
  [/^SyntaxError: .*$/s, unreadable('')],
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
    if (message) alsoNotify(message)
    return () => {}
  }
  /** Vim throws a pattern that it cannot read. Its field still has to work and to close. */
  function understand(run: () => void, typed?: string) {
    try {
      run()
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      if (typed !== undefined) alsoNotify(unreadable(typed))
    }
  }
  const ask = cm.openDialog.bind(cm)
  cm.openDialog = (template, callback, options) => {
    const field = template.querySelector('input')
    // Without a field, it says that Vim records a macro.
    if (field) {
      const mark = field.parentElement!.textContent!
      field.setAttribute('aria-label', prompts[mark] ?? mark)
      // The hint says which kind of regular expressions Vim uses.
      template.children[1]?.remove()
    }
    // Vim also searches while someone is still typing the pattern.
    const { onKeyUp } = options
    return ask(template, (text: string) => understand(() => callback?.(text), text), {
      ...options,
      onKeyUp: onKeyUp && ((...args: unknown[]) => understand(() => onKeyUp(...args))),
    })
  }
}

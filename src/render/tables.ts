import MarkdownIt from 'markdown-it'
import type { Syntax } from './syntax.ts'

// A table knows nothing about formulas, so the bars of |x| end its cells and
// \| loses its backslash. Hide the bars of formulas while the table is read.
// The parser has replaced every null character that a note could have.
const hidden = '\0'

// Code and escaped characters come first, since a dollar sign in there opens
// no formula. The rest follows the rules of the formulas in ordinary text.
const code = '(?<!`)(`+)(?!`).*?[^`]\\1(?!`)'
const brackets = String.raw`\\\((?:\\[^()]|[^\\])*?\\\)`
const dollars = String.raw`(?<![\w$])\$(?![\s$])(?:\\.|\s\$(?=\s)|[^\\$])*(?<!\s)\$(?![\w$])`
const formula = new RegExp([code, brackets, String.raw`\\.`, dollars].join('|'), 'g')

const hideBars = (text: string) =>
  text.replace(/^.*\|.*$/gm, (line) =>
    line.replace(formula, (part) => (/^(?:\$|\\\()/.test(part) ? part.replaceAll('|', hidden) : part)),
  )

/** Lets formulas in tables contain bars, as in $|x|$ and $\|f\|$. */
export const mathInTables: Syntax = (md) => {
  const plain = new MarkdownIt().block.ruler
  plain.enableOnly('table')
  const [table] = plain.getRules('')
  // Only once for each text, since a long note can have many tables.
  const readable = new WeakMap<object, string>()
  md.block.ruler.at(
    'table',
    (state, start, end, silent) => {
      const { src, tokens } = state
      const { length } = tokens
      if (!readable.has(state)) readable.set(state, hideBars(src))
      state.src = readable.get(state)!
      try {
        return table(state, start, end, silent)
      } finally {
        state.src = src
        for (const token of tokens.slice(length)) token.content = token.content.replaceAll(hidden, '|')
      }
    },
    { alt: ['paragraph', 'reference'] },
  )
}

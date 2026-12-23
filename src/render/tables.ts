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

const hideBars = (line: string) =>
  line.replace(formula, (part) => (/^(?:\$|\\\()/.test(part) ? part.replaceAll('|', hidden) : part))

/** Lets formulas in tables contain bars, as in $|x|$ and $\|f\|$. */
export const mathInTables: Syntax = (md) => {
  const plain = new MarkdownIt().block.ruler
  plain.enableOnly('table')
  const [table] = plain.getRules('')
  md.block.ruler.at(
    'table',
    (state, start, end, silent) => {
      const { src, tokens, bMarks, eMarks } = state
      const line = (at: number) => src.slice(bMarks[at], eMarks[at])
      // Look for the line below the head first. Every line of a note comes by here.
      if (start + 1 >= end || !/^[\s|:-]+$/.test(line(start + 1))) return false
      let last = start
      while (last < end && !state.isEmpty(last)) last++
      const lines = src.slice(bMarks[start], eMarks[last - 1])
      const count = tokens.length
      state.src =
        src.slice(0, bMarks[start]) +
        lines.split('\n').map(hideBars).join('\n') +
        src.slice(eMarks[last - 1])
      try {
        return table(state, start, end, silent)
      } finally {
        state.src = src
        for (const token of tokens.slice(count)) token.content = token.content.replaceAll(hidden, '|')
      }
    },
    { alt: ['paragraph', 'reference'] },
  )
}

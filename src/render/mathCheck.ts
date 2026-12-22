import katex from 'katex'
import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import { tex } from '@mdit/plugin-tex'
import { mathRenderer, parseMacros } from './math.ts'

type Formula = { source: string; display: boolean; line: number }
export type BrokenFormula = { line: number; source: string; reason: string }

// Finds formulas the way render.ts does, without rendering the rest of the note.
// Links have to match too, since a dollar sign in an address is not math.
const parser = new MarkdownIt({ linkify: true })
  .use(footnote)
  .use(tex, { delimiters: 'all', mathFence: true, render: () => '' })

const breaks = (text: string) => text.split('\n').length - 1

function formulas(text: string): Formula[] {
  const lines = text.split('\n')
  let start = 0
  return parser.parse(text, {}).flatMap((token): Formula[] => {
    // Table cells have no lines of their own. Their row does. The text of an inline
    // footnote comes after everything else, so look up where it was written.
    const note = token.type === 'inline' && !token.map ? text.indexOf('^[' + token.content) : -1
    start = token.map?.[0] ?? (note < 0 ? start : breaks(text.slice(0, note)))
    if (token.type === 'math_block' || (token.type === 'fence' && token.info.trim() === 'math')) {
      // The formula starts below an opening line that holds nothing but $$, \[ or ```math.
      const alone = token.type === 'fence' || /^[\s>]*(?:\$\$|\\\[)\s*$/.test(lines[start])
      return [{ source: token.content, display: true, line: start + (alone ? 2 : 1) }]
    }
    let end = 0
    return (token.children ?? [])
      .filter((child) => child.type === 'math_inline')
      .map(({ content, markup }) => {
        const at = Math.max(end, token.content.indexOf(markup + content, end))
        end = at + markup.length + content.length
        return { source: content, display: false, line: start + 1 + breaks(token.content.slice(0, at)) }
      })
  })
}

function problem({ source, display, line }: Formula, macros: Record<string, string>): BrokenFormula {
  let reason = 'KaTeX cannot render this.'
  let position = 0
  try {
    katex.renderToString(source, {
      macros: { ...macros },
      displayMode: display,
      strict: 'ignore',
      maxExpand: 500,
    })
  } catch (error) {
    if (error instanceof katex.ParseError) {
      reason = error.rawMessage
      position = Math.min(error.position ?? 0, source.trimEnd().length)
    }
  }
  const before = source.slice(0, position)
  return { line: line + breaks(before), source: source.split('\n')[breaks(before)].trim(), reason }
}

/** The formulas of a new text that do not render and that the old text did not have. */
export function brokenFormulas(before: string, after: string, macros: string): BrokenFormula[] {
  const id = ({ source, display }: Formula) => Number(display) + source
  const seen = new Set(formulas(before).map(id))
  const { formula } = mathRenderer(macros)
  return formulas(after)
    .filter((entry) => {
      if (seen.has(id(entry))) return false
      seen.add(id(entry))
      return !formula(entry.source, entry.display)
    })
    .map((entry) => problem(entry, parseMacros(macros)))
}

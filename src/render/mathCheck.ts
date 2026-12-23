import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import { tex } from '@mdit/plugin-tex'
import { Labels } from './equations.ts'
import { mathRenderer } from './math.ts'
import { addSyntax, withPlugins, type NoteEnv } from './syntax.ts'
import { mathInTables } from './tables.ts'

type Formula = { source: string; display: boolean; line: number }
export type BrokenFormula = { line: number; source: string; reason: string }

// Finds formulas the way render.ts does, without rendering the rest of the note.
// Links have to match too, since a dollar sign in an address is not math.
function noteParser(plugins: readonly string[]) {
  const md = new MarkdownIt({ linkify: true })
    .use(footnote)
    .use(tex, { delimiters: 'all', mathFence: true, render: () => '' })
    .use(mathInTables)
  addSyntax(md, plugins)
  return (text: string) => {
    const env: NoteEnv = { numbered: false, labels: new Labels(), line: 0 }
    return md.parse(text, env)
  }
}

const breaks = (text: string) => text.split('\n').length - 1

function formulas(text: string, parse: ReturnType<typeof noteParser>): Formula[] {
  const lines = text.split('\n')
  let start = 0
  return parse(text).flatMap((token): Formula[] => {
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

/** The formulas of a new text that do not render and that the old text did not have. */
export function brokenFormulas(
  before: string,
  after: string,
  macros: string,
  plugins: string[] = [],
): BrokenFormula[] {
  const id = ({ source, display }: Formula) => Number(display) + source
  const [known, current] = withPlugins(plugins, (ids) => {
    const parse = noteParser(ids)
    return [formulas(before, parse), formulas(after, parse)]
  })
  const seen = new Set(known.map(id))
  const { mistake } = mathRenderer(macros)
  return current.flatMap((entry) => {
    if (seen.has(id(entry))) return []
    seen.add(id(entry))
    const { source, display, line } = entry
    const found = mistake(source, display)
    if (!found) return []
    // KaTeX may stop past the end. Report the last line with content then.
    const above = breaks(source.slice(0, Math.min(found.position, source.trimEnd().length)))
    return [{ line: line + above, source: source.split('\n')[above].trim(), reason: found.reason }]
  })
}

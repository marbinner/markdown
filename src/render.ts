import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import { tex } from '@mdit/plugin-tex'
import { mathRenderer } from './math.ts'
export { parseMacros } from './math.ts'

export type Heading = { level: number; title: string; line: number }

// Zero-based, half-open source lines. Generated footnotes have no editable range.
export type Block = {
  line: number
  endLine?: number
  html: string
  heading?: Heading
  fence?: { name: string; text: string }
  math?: { preview?: string; open: boolean }
}
export type MathDraft = { line: number; endLine: number }
export type RenderInput = { text: string; macros: string; draft?: MathDraft }

// Reuse the parser and its formula cache until the macro definitions change.
export function documentRenderer() {
  let macros: string
  let render: ReturnType<typeof renderer>
  return (input: RenderInput) => {
    if (!render || macros !== input.macros) {
      render = renderer(input.macros)
      macros = input.macros
    }
    return render(input.text, input.draft)
  }
}

export function renderer(input: string) {
  const { formula, draft } = mathRenderer(input)
  const md = new MarkdownIt({ html: false, linkify: true, typographer: true }).use(footnote).use(tex, {
    delimiters: 'all',
    mathFence: true,
    render: (content: string, displayMode: boolean): string =>
      formula(content, displayMode) ||
      '<code class="math-error">' + md.utils.escapeHtml(content) + '</code>',
  })
  // Bound an unfinished equation before the TeX parser looks for a closing
  // delimiter elsewhere. Keep the literal Markdown as its non-preview output.
  md.block.ruler.before(
    'math_block_dollar',
    'math_draft',
    (state, line, end, silent) => {
      const range = state.env.draft as MathDraft | undefined
      if (range?.line !== line || state.level || range.endLine <= line) return false
      if (!silent) {
        // CodeMirror includes an empty final line after a trailing newline.
        state.line = Math.min(end, range.endLine)
        const token = state.push('math_draft', '', 0)
        token.map = [line, range.endLine]
        token.content = state.getLines(line, state.line, 0, false)
      }
      return true
    },
    { alt: ['paragraph'] },
  )
  md.renderer.rules.math_draft = (tokens, i) =>
    '<pre>' + md.utils.escapeHtml(tokens[i].content) + '</pre>'

  // Never contact a third party or send private paths while previewing a note.
  md.renderer.rules.image = (tokens, i) => {
    const src = String(tokens[i].attrGet('src') || '')
    const alt = md.utils.escapeHtml(tokens[i].content)
    if (src === 'gaussian.svg' || /^data:image\/(png|gif|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(src))
      return '<img src="' + src + '" alt="' + alt + '">'
    return '<span class="image-placeholder">[Image: ' + alt + ']</span>'
  }
  md.renderer.rules.link_open = (tokens, i, opts, _env, self) => {
    if (!String(tokens[i].attrGet('href')).startsWith('#')) {
      tokens[i].attrSet('rel', 'noopener noreferrer')
      tokens[i].attrSet('target', '_blank')
    }
    return self.renderToken(tokens, i, opts)
  }
  return (source: string, activeDraft?: MathDraft): Block[] => {
    const env = { draft: activeDraft }
    const lines = source.includes('$$') ? source.split('\n') : undefined
    const tokens = md.parse(source, env)
    const blocks: Block[] = []
    let start = 0
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]
      if (t.level !== 0 || t.nesting === 1) continue
      const range = tokens[start].map
      const line = range?.[0] ?? blocks.at(-1)?.line ?? 0
      const html = md.renderer.render(tokens.slice(start, i + 1), md.options, env)
      const block: Block = { line, endLine: range?.[1], html }
      const first = tokens[start]
      if (first.type === 'fence' && first.info && first.content.length <= 64000) {
        const name = first.info.trim().split(/\s+/)[0].toLowerCase()
        if (name && !html.includes('katex-display')) block.fence = { name, text: first.content }
      }
      if (
        lines &&
        range &&
        first.type !== 'fence' &&
        first.type !== 'code_block' &&
        /^ {0,3}\$\$/.test(lines[line])
      ) {
        const input = lines.slice(line, range[1]).join('\n').trim().slice(2)
        const open = !input.endsWith('$$')
        const body = open ? input : input.slice(0, -2)
        block.math = {
          open,
          preview:
            !open && body.trim() && html.includes('katex-display') ? undefined : draft(body, true),
        }
      }
      // Reuse the Markdown parser so fenced code, quotes and formulas
      // cannot produce phantom sections. Strip inline formatting for labels.
      if (tokens[start].type === 'heading_open') {
        const title = tokens[start + 1].children
          ?.map((child) =>
            child.type === 'softbreak' || child.type === 'hardbreak' ? ' ' : child.content,
          )
          .join('')
          .trim()
        block.heading = {
          level: Number(tokens[start].tag[1]),
          line: line + 1,
          title: title || 'Untitled heading',
        }
      }
      blocks.push(block)
      start = i + 1
    }
    return blocks
  }
}

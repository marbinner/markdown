import MarkdownIt, { type Token } from 'markdown-it'
import footnote from 'markdown-it-footnote'
import { tex } from '@mdit/plugin-tex'
import { mathRenderer, type Drawing } from './math.ts'
import { onlyDefines } from './definitions.ts'
import { documentNumbers, numberEquation } from './numbering.ts'
import { equationAddress, fillReferences, findLabels, referencePattern } from './equations.ts'
import { addSyntax, withPlugins, type NoteEnv } from './syntax.ts'
import { imageSize } from './images.ts'
export { parseMacros } from './math.ts'

export type Heading = { level: number; title: string; line: number; number?: string }

// Zero-based, half-open source lines. Generated footnotes have no editable range.
export type Block = {
  line: number
  endLine?: number
  html: string
  heading?: Heading
  fence?: { name: string; text: string }
  math?: Equation
  /** Display equations inside a list or a quote. */
  nested?: Equation[]
}
// Lines count from the start of the block.
export type Equation = {
  line: number
  endLine: number
  /** The closing marks are still missing. */
  open: boolean
  /** What to show while editing, unless the finished markup will do. */
  preview?: string
  /** What is wrong, in plain words. */
  error?: string
  /** Only closing marks or arguments are missing. */
  unfinished?: boolean
  /** The first number in it. */
  number?: number
  /** Broken for now, but the other equations keep their numbers. */
  held?: boolean
}
export type MathDraft = { line: number; endLine: number }
export type RenderInput = {
  text: string
  macros: string
  /** The plugins that are on, by id. */
  plugins?: string[]
  numbered?: boolean
  draft?: MathDraft
  /** The line being edited, counted from 0. */
  cursor?: number
}

const label = /(\((?:c|r|tm)\))/i

type RenderEnvironment = NoteEnv & {
  draft?: MathDraft
  cursor?: number
  numbers?: ReturnType<typeof documentNumbers>
  section?: string
  /** The equations of the current block. */
  equations: Equation[]
}

// Reuse the formula cache until the macros change, and the parser as long as
// the same plugins are on.
export function documentRenderer() {
  let macros: string | undefined
  let ids: string | undefined
  let math: ReturnType<typeof mathRenderer>
  let render: ReturnType<typeof renderer>
  return ({ text, plugins = [], ...input }: RenderInput) => {
    const changed = macros !== input.macros
    if (changed) math = mathRenderer(input.macros)
    if (changed || ids !== plugins.join()) render = renderer(input.macros, plugins, math)
    macros = input.macros
    ids = plugins.join()
    return render(text, input.draft, input.numbered, input.cursor)
  }
}

/** Draws notes with the given macros and the rules of the given plugins. */
export function renderer(macros: string, plugins: string[] = [], math = mathRenderer(macros)) {
  // One parser for each set of plugins. A second one is only needed after a rule threw.
  const drawings = new Map<string, ReturnType<typeof drawing>>()
  return (...note: Parameters<ReturnType<typeof drawing>>) =>
    withPlugins(plugins, (ids) => {
      const draw = drawings.get(ids.join()) ?? drawing(macros, ids, math)
      drawings.set(ids.join(), draw)
      return draw(...note)
    })
}

function drawing(
  macros: string,
  plugins: readonly string[],
  { formula, draft, settle }: ReturnType<typeof mathRenderer>,
) {
  const md = new MarkdownIt({ html: false, linkify: true, typographer: true }).use(footnote)
  md.use(tex, {
    delimiters: 'all',
    render: (content) => finished(formula(content, false), content),
  })
  const { fence } = md.renderer.rules
  md.renderer.rules.math_block = (tokens, i, _options, env) =>
    equation(tokens[i], env as RenderEnvironment)
  md.renderer.rules.fence = (tokens, i, options, env, self) =>
    tokens[i].info.trim() === 'math'
      ? equation(tokens[i], env as RenderEnvironment)
      : fence!(tokens, i, options, env, self)

  function finished({ html, error }: Drawing, content: string) {
    if (html) return html
    const { escapeHtml } = md.utils
    return `<code class="math-error" title="${escapeHtml(error ?? '')}">${escapeHtml(content)}</code>`
  }
  // Add numbers and anchors outside the formula cache. They change more often.
  function equation({ content: text, map, level }: Token, env: RenderEnvironment) {
    const content = text.trim()
    // Definitions draw nothing by themselves, so show them as they are.
    if (onlyDefines(content)) return `<pre><code>${md.utils.escapeHtml(content)}</code></pre>`
    const [line, endLine] = map!
    const { cursor = -1, numbers } = env
    const edited = cursor >= line && cursor < endLine
    const result = formula(content, true)
    const sketch = result.html && !edited ? result : draft(content, true, false)
    const done = result.html && sketch.html === result.html
    // Typing breaks an equation at almost every key. The one being edited
    // keeps its numbers, so that the rest of the note stays still.
    const counter = done || edited ? numbers?.nextEquation : undefined
    const { html, rows, number } = numberEquation(sketch.html, content, counter)
    env.equations.push({
      line: line - env.line,
      endLine: endLine - env.line,
      open: false,
      number,
      // The markup of a block has more in it than an equation in a list.
      ...((level || !done) && { preview: html }),
      ...(!done && { error: sketch.error, unfinished: sketch.unfinished, held: !!number }),
    })
    let anchors = ''
    for (const { name, row } of findLabels(content)) {
      if (env.labels.has(name)) continue
      env.labels.set(name, rows[rows.length > 1 ? row : 0])
      anchors += `<span id="${equationAddress(name)}"></span>`
    }
    if (done) return anchors + html
    // Leave guesses out of the finished note.
    const plain = numberEquation(result.html, content).html
    return anchors + finished({ ...result, html: plain }, content)
  }
  // An equation without its closing marks is an ordinary paragraph so far. It
  // can start below other text, as it often does in a quote or a theorem.
  function unclosed({ content, map }: Token, env: RenderEnvironment) {
    const at = content.lastIndexOf('$$')
    if (at < 0 || !map) return
    const above = content.slice(0, at)
    if (/\S[ \t]*$/.test(above) || above.split('$$').length % 2 === 0) return
    const body = content.slice(at + 2)
    const { html, error } = draft(body, true)
    const preview = numberEquation(html, body).html
    env.equations.push({
      line: map[0] + above.split('\n').length - 1 - env.line,
      endLine: map[1] - env.line,
      open: true,
      preview,
      error,
    })
  }
  // "(c)" usually labels part of a proof or an exam question. Keep the dashes
  // and ellipses of the typographer, without turning labels into © or ®.
  md.core.ruler.before('replacements', 'literal_labels', (state) => {
    for (const { type, content, children } of state.tokens) {
      if (type !== 'inline' || !children || !label.test(content)) continue
      const literal = children.flatMap((child) => {
        if (child.type !== 'text' || !label.test(child.content)) return child
        return child.content.split(label).flatMap((part, i) => {
          if (!part) return []
          const token = new state.Token(i % 2 ? 'text_special' : 'text', '', 0)
          return Object.assign(token, { content: part, level: child.level })
        })
      })
      children.splice(0, children.length, ...literal)
    }
  })
  md.renderer.rules.heading_open = (tokens, i, options, env, self) => {
    const tag = self.renderToken(tokens, i, options)
    const { section } = env as RenderEnvironment
    return section ? tag + '<span class="section-number">' + section + '</span> ' : tag
  }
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

  // A reference leaves the same link as one inside a formula.
  const reference = new RegExp(referencePattern, 'y')
  md.inline.ruler.before('escape', 'reference', (state, silent) => {
    reference.lastIndex = state.pos
    const match = !state.linkLevel && reference.exec(state.src)
    if (!match || reference.lastIndex > state.posMax) return false
    if (!silent) state.push('reference', '', 0).content = match[0]
    state.pos = reference.lastIndex
    return true
  })
  md.renderer.rules.reference = (tokens, i) =>
    tokens[i].content.replace(/^.(\w+) *\{(.*)\}$/, '<a href="#$1:$2">$2</a>')

  // Never contact a third party or send private paths while previewing a note.
  md.renderer.rules.image = (tokens, i) => {
    const src = String(tokens[i].attrGet('src') || '')
    const { alt: text, width } = imageSize(tokens[i].content)
    const alt = md.utils.escapeHtml(text)
    if (src === 'gaussian.svg' || /^data:image\/(png|gif|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(src))
      return `<img src="${src}" alt="${alt}"${width ? ` width="${width}"` : ''}>`
    return '<span class="image-placeholder">[Image: ' + alt + ']</span>'
  }
  md.renderer.rules.link_open = (tokens, i, opts, _env, self) => {
    if (!String(tokens[i].attrGet('href')).startsWith('#')) {
      tokens[i].attrSet('rel', 'noopener noreferrer')
      tokens[i].attrSet('target', '_blank')
    }
    return self.renderToken(tokens, i, opts)
  }
  addSyntax(md, plugins)
  return (source: string, activeDraft?: MathDraft, numbered = false, cursor?: number): Block[] => {
    const env: RenderEnvironment = {
      draft: activeDraft,
      cursor,
      numbered,
      numbers: numbered ? documentNumbers() : undefined,
      labels: new Map(),
      line: 0,
      equations: [],
    }
    const tokens = md.parse(source, env)
    const blocks: Block[] = []
    let start = 0
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]
      if (t.level !== 0 || t.nesting === 1) continue
      const first = tokens[start]
      const range = first.map
      const line = range?.[0] ?? blocks.at(-1)?.line ?? 0
      env.section =
        first.type === 'heading_open' ? env.numbers?.section(Number(first.tag[1])) : undefined
      env.line = line
      env.equations = []
      const html = md.renderer.render(tokens.slice(start, i + 1), md.options, env)
      const block: Block = { line, endLine: range?.[1], html }
      if (first.type === 'fence' && first.info && first.content.length <= 64000) {
        const name = first.info.trim().split(/\s+/)[0].toLowerCase()
        if (name && !html.includes('katex-display')) block.fence = { name, text: first.content }
      }
      for (const token of tokens.slice(start, i + 1))
        if (token.type === 'inline' || token.type === 'math_draft') unclosed(token, env)
      if (env.equations.length) {
        if (first.nesting === 0 || first.type === 'paragraph_open') block.math = env.equations[0]
        else block.nested = env.equations
      }
      // Reuse the Markdown parser so fenced code, quotes and formulas
      // cannot produce phantom sections. Strip inline formatting for labels.
      if (first.type === 'heading_open') {
        const title = tokens[start + 1].children
          ?.map((child) =>
            child.type === 'softbreak' || child.type === 'hardbreak' ? ' ' : child.content,
          )
          .join('')
          .trim()
        block.heading = {
          level: Number(first.tag[1]),
          line: line + 1,
          title: title || 'Untitled heading',
        }
        if (env.section) block.heading.number = env.section
      }
      blocks.push(block)
      start = i + 1
    }
    settle()
    // Macros can contain references, too.
    if (/ref/.test(source + macros)) for (const block of blocks) fillReferences(block, env.labels)
    return blocks
  }
}

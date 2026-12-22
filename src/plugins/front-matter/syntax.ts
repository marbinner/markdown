import type { Syntax } from '../../render/syntax'

const fence = /^---[ \t]*$/
const field = /^[\p{L}_][\p{L}\p{M}\p{N}_. -]*:(?:[ \t]|$)/u
const inside = /^(?:[ \t]|-[ \t]|#|[\]}]|$)/

/**
 * Count the lines of the front matter at the start of a note, or return 0. The
 * fields have to touch both rules. Markdown sees a heading in such text, which
 * nobody means, while a rule with a blank line next to it stays a rule.
 */
export function frontMatterLines(lineAt: (index: number) => string | undefined) {
  if (!fence.test(lineAt(0) ?? '') || !field.test(lineAt(1) ?? '')) return 0
  for (let i = 2; ; i++) {
    const line = lineAt(i)
    if (line === undefined) return 0
    if (fence.test(line)) return lineAt(i - 1)!.trim() ? i + 1 : 0
    if (!field.test(line) && !inside.test(line)) return 0
  }
}

// Leave out an empty title and one that only starts on the next line, after | or >.
const title = /^title:[ \t]*(["']?)([^|>"'\s].*?)\1[ \t]*$/im

/** Shows the fields between two `---` lines small, and only while writing. */
export const frontMatter: Syntax = (md) => {
  md.block.ruler.before('table', 'front_matter', (state, line, end) => {
    if (line || state.level) return false
    const lineAt = (i: number) =>
      i < end ? state.src.slice(state.bMarks[i], state.eMarks[i]) : undefined
    const count = frontMatterLines(lineAt)
    if (!count) return false
    state.line = count
    const token = state.push('front_matter', 'div', 0)
    token.map = [0, count]
    token.content = state.getLines(1, count - 1, 0, false)
    return true
  })
  md.renderer.rules.front_matter = (tokens, i) => {
    const { content } = tokens[i]
    const { escapeHtml } = md.utils
    const name = title.exec(content)?.[2]
    const data = name ? ` data-title="${escapeHtml(name)}"` : ''
    return `<div class="front-matter live-only"${data}>${escapeHtml(content)}</div>`
  }
}

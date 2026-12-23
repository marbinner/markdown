import type { Token } from 'markdown-it'
import { equationAddress } from '../../render/equations'
import type { NoteEnv, Syntax } from '../../render/syntax'

// In numbered mode these share one count. Any other word only gets its name.
const counted = new Set(
  'theorem lemma proposition corollary definition example exercise conjecture axiom'.split(' '),
)
// [!word] and a name, up to the end of the line. Obsidian adds - or + to fold.
export const opening = /^\[!(\p{L}[\p{L}\p{M}\p{N} -]*)\][-+]?(?:[ \t]+(.*))?(?:\n|$)/u
export const label = /\\label\s*\{([^{}\n]+)\}/
const closing = /^(?:paragraph|list_item|bullet_list|ordered_list)_close$/

/**
 * Turns a quote that starts with `[!theorem] Name` into a theorem, and so on
 * for any other word. This happens before the text of paragraphs is parsed, so
 * names can have formulas and everything inside works as it does elsewhere.
 */
export const theorems: Syntax = (md) => {
  md.core.ruler.after('block', 'theorems', (state) => {
    const { numbered, labels } = state.env as NoteEnv
    const { tokens, Token } = state
    const result: Token[] = []
    const open: { level: number; kind: string }[] = []
    let count = 0

    // "Theorem 1 (Fatou)." runs into the first words, as it does in books.
    function heading(text: Token, title: string) {
      const start = new Token('callout_name', 'span', 1)
      const name = new Token('inline', '', 0)
      const end = new Token('callout_name', 'span', -1)
      const [line] = text.map!
      start.attrSet('class', 'callout-name')
      Object.assign(name, { content: title + ' ', map: [line, line + 1], children: [] })
      for (const token of [start, name, end]) token.level = text.level
      return [start, name, end]
    }
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.type === 'blockquote_close' && token.level === open.at(-1)?.level) {
        token.tag = 'div'
        if (open.pop()!.kind === 'proof') {
          // The box shares the line with the last words.
          let last = result.length
          while (closing.test(result[last - 1].type)) last--
          const box = new Token('proof_end', '', 0)
          box.level = token.level + 1
          result.splice(last, 0, box)
        }
      }
      result.push(token)
      if (token.type !== 'blockquote_open' || tokens[i + 1].type !== 'paragraph_open') continue
      const text = tokens[i + 2]
      const [line, word, rest = ''] = opening.exec(text.content) ?? []
      if (!line) continue

      const kind = word.trim().toLowerCase()
      const number = numbered && counted.has(kind) ? String(++count) : undefined
      const id = label.exec(rest)?.[1]
      open.push({ level: token.level, kind })
      token.tag = 'div'
      token.attrSet('class', 'callout')
      token.attrSet('data-kind', kind)
      if (id && labels.define(id, number)) token.attrSet('id', equationAddress(id))
      let title = `**${kind[0].toUpperCase() + kind.slice(1)}${number ? ' ' + number : ''}**`
      const name = rest.replace(label, '').trim()
      // Keep "of Lemma 2" after a proof as it is, and parentheses that are there.
      if (name) title += /^(?:of\s|\(.*\)$)/i.test(name) ? ' ' + name : ` (${name})`
      // The question of a review card speaks for itself.
      title = name && kind === 'card' ? `**${name}**` : title + '.'

      // Without more text in the first paragraph, continue with the next one.
      const more = line.length < text.content.length
      const next = !more && tokens[i + 4].type === 'paragraph_open'
      result.push(tokens[next ? i + 4 : i + 1], ...heading(text, title))
      if (more) {
        text.content = text.content.slice(line.length)
        text.map = [text.map![0] + 1, text.map![1]]
        result.push(text)
      }
      i += next ? 4 : 2
    }
    state.tokens = result
  })
  md.renderer.rules.proof_end = () =>
    '<span class="proof-end" role="img" aria-label="End of proof"></span>'
}

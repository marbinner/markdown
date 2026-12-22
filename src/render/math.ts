import katex from 'katex'
import { renderCache } from './cache.ts'
import { onlyDefines } from './definitions.ts'
import { argumentCount, complete, finish, type Problem } from './draft.ts'

export function parseMacros(input: string) {
  const entries = input
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const match = line.match(/^\s*(\\[a-zA-Z]+)\s*=\s*(.+)$/)
      if (!match) throw new Error('Use one macro per line, e.g. \\R = \\mathbb{R}')
      return [match[1], match[2]]
    })
  return Object.fromEntries(entries)
}

/**
 * Markup, or an empty string, and what is wrong with the source. In an
 * unfinished one only closing marks or arguments are missing.
 */
export type Drawing = { html: string; error?: string; unfinished?: boolean }

// KaTeX has no references of its own. Leave a link with the name of the
// equation. The document fills in the number once it has counted them all.
type Expander = { consumeArgs(count: number): { text: string }[][] }
function argument(expander: Expander) {
  const [tokens] = expander.consumeArgs(1)
  return tokens
    .map((token) => token.text)
    .reverse()
    .join('')
}
const reference = (command: 'ref' | 'eqref') => (expander: Expander) => {
  const name = argument(expander)
  const text = name.replaceAll('_', '\\_')
  return `{\\href{#${command}:${name}}{\\text{${command === 'ref' ? text : '(' + text + ')'}}}}`
}
const references = {
  '\\label': (expander: Expander) => (argument(expander), ''),
  '\\ref': reference('ref'),
  '\\eqref': reference('eqref'),
}

const plainWords: [RegExp, string][] = [
  [/^Undefined control sequence: /, 'Unknown command '],
  [/^No such environment: /, 'Unknown environment '],
  [/^Expected 'EOF', got '(.*)'$/, 'Unexpected $1'],
  [/^Unexpected end of input.*expected '}'$/, 'Missing } or argument'],
  [/^(?:Expected|Unexpected end of input.*expected) '(.*?)'.*$/, 'Missing $1'],
  [/^Expected & or .*$/, 'Missing \\end'],
  [/^Expected group (?:after|as argument to) '(.*)'$/, 'Nothing follows $1'],
  [/^Got function '(.*?)' with no arguments.*$/, 'Put braces around $1'],
  [/^Can't use function '\$' in math mode$/, 'Closing marks are missing before $'],
  [/^Mismatch: (.*) matched by (.*)$/, '$1 does not match $2'],
  [/^Too many expansions.*$/, 'A macro uses itself'],
]
function explain({ message }: Problem) {
  const [pattern, words] = plainWords.find(([pattern]) => pattern.test(message)) ?? []
  return pattern ? message.replace(pattern, words!) : message
}

export function mathRenderer(input: string) {
  const own: Record<string, string> = parseMacros(input)
  const macros = { ...own, ...references }
  const { get, settle } = renderCache<Drawing>(1200)
  function takes(command: string) {
    if (!own[command]) return argumentCount(command)
    return Math.max(0, ...Array.from(own[command].matchAll(/#(\d)/g), (match) => Number(match[1])))
  }

  function typeset(content: string, displayMode: boolean): { html: string; problem?: Problem } {
    try {
      const html = katex.renderToString(content, {
        macros: { ...macros },
        displayMode,
        // Only the references above become links. They stay within the note.
        trust: (context) => context.command === '\\href' && /^#(?:eq)?ref:/.test(context.url),
        strict: 'ignore',
        maxSize: 50,
        maxExpand: 500,
        output: 'htmlAndMathml',
      })
      return { html }
    } catch (error) {
      if (!(error instanceof katex.ParseError))
        return { html: '', problem: { message: 'KaTeX cannot draw this' } }
      const { rawMessage: message, position, length } = error
      return { html: '', problem: { message, position, length } }
    }
  }

  function formula(content: string, displayMode: boolean) {
    return get(Number(displayMode) + content, () => {
      const { html, problem } = typeset(content, displayMode)
      return { html, error: problem && explain(problem) }
    })
  }

  // Draw what is there so far. An open equation still grows, so whatever is
  // missing at its end is not an error yet.
  function draft(source: string, displayMode: boolean, open = true): Drawing {
    const text = source.trim()
    if (!text) return formula('\\square', displayMode)
    const exact = formula(text, displayMode)
    if (text.length > 4096) return exact
    const whole = complete(text, takes) || '\\square'
    if (exact.html && whole === text) return exact
    return get('draft' + Number(displayMode) + Number(open) + text, () => {
      let html = ''
      const problems: Problem[] = []
      finish(whole, (version) => {
        const result = typeset(version, displayMode)
        html = result.html
        if (result.problem) problems.push(result.problem)
        return result.problem
      })
      const unfinished = !problems.length
      if (!open) return { html: html || exact.html, error: exact.error, unfinished }
      if (unfinished) return { html }
      const { position = 0, length = 0 } = problems[0]
      return { html, error: position + length < text.length ? explain(problems[0]) : undefined }
    })
  }
  /** Why a formula cannot be drawn, and the place in its source. */
  function mistake(source: string, displayMode: boolean) {
    if (onlyDefines(source)) return undefined
    const { problem } = typeset(source, displayMode)
    return problem && { reason: explain(problem), position: problem.position ?? 0 }
  }
  return { formula, draft, mistake, settle }
}

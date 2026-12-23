import { commonCommands, otherCommands } from '../tex/commands'

/** What to put in the place of the text from an offset up to the cursor. */
export type Shorthand = { from: number; insert: string }

/** Commands that stand for one symbol, such as a Greek letter. */
export const symbols =
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega varepsilon vartheta varkappa varpi varrho varsigma varphi digamma Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega ell hbar imath jmath nabla partial'.split(
    ' ',
  )
export const accents = ['hat', 'bar', 'tilde', 'vec', 'ddot', 'dot']
const known = [...commonCommands, ...otherCommands].map(({ name }) => name)
/** Commands that are a power or an index more often than what has one. */
const marks = 'top star ast dagger prime intercal perp max min infty circ sharp flat'.split(' ')
const alphabets = [
  'mathbf',
  'boldsymbol',
  'bm',
  'mathcal',
  'mathbb',
  'mathfrak',
  'mathscr',
  'mathsf',
  'mathrm',
]

/** The writer's own macros by name, and whether they work without arguments. */
export type Macros = ReadonlyMap<string, boolean>

type Atom = { from: number; code: string; kind: 'letter' | 'digit' | 'command' | 'styled' | 'group' }

/** Whether the character at an offset has a backslash in front of it that counts. */
const escaped = (text: string, at: number) => /(?:^|[^\\])(?:\\\\)*\\$/.test(text.slice(0, at))

/** The letter, digit, command or group that ends some TeX. */
function lastAtom(text: string): Atom | undefined {
  const atom = (from: number, kind: Atom['kind']) => ({ from, code: text.slice(from), kind })
  if (text.endsWith('}')) {
    let depth = 0
    for (let at = text.length - 1; at >= 0; at--) {
      if (!/[{}]/.test(text[at]) || escaped(text, at)) continue
      depth += text[at] === '}' ? 1 : -1
      if (depth) continue
      const [whole, name] = /\\([a-zA-Z]+)$/.exec(text.slice(0, at)) ?? []
      return whole && [...accents, ...alphabets].includes(name)
        ? atom(at - whole.length, 'styled')
        : atom(at, 'group')
    }
    return undefined
  }
  const command = /\\[a-zA-Z]+$/.exec(text)
  // Two backslashes end a row, and a letter comes after them.
  if (command && !escaped(text, command.index)) return atom(command.index, 'command')
  const end = text.length - 1
  if (/[a-zA-Z]$/.test(text)) return escaped(text, end) ? undefined : atom(end, 'letter')
  return /\d$/.test(text) ? atom(end, 'digit') : undefined
}

/**
 * What an accent or bold print at the end of some TeX is for. Of a letter with
 * an index or a power, that is the letter, as in x_1. In e^x it is the x.
 */
function target(text: string, fits: (atom: Atom) => boolean) {
  const nearest = lastAtom(text)
  const isMark = ({ from, code }: Atom) =>
    /[_^]$/.test(text.slice(0, from)) && marks.includes(code.slice(1))
  if (nearest?.kind === 'command' && !isMark(nearest) && !fits(nearest)) return undefined
  let rest = text
  while (rest) {
    const [end] = /(?:\^\*|')$/.exec(rest) ?? []
    const atom = lastAtom(rest)
    const script = atom && rest[atom.from - 1]
    // With an index as well, as in x^i_j and x_i^k, any power belongs to the letter.
    const indexed = atom && /_(?:\w|\\[a-zA-Z]+|\{[^{}]*\})\^$/.test(rest.slice(0, atom.from))
    const power =
      atom && (rest !== text || indexed || /^(?:\d|T|\{[^]*)$/.test(atom.code) || isMark(atom))
    if (end) rest = rest.slice(0, -end.length)
    else if (script === '_' || (script === '^' && power)) rest = rest.slice(0, atom!.from - 1)
    else {
      // An operator stays as it is. In \nabla_x it is the x.
      const scripts = text.slice(rest.length)
      const operator = scripts && /^\\(?:nabla|partial|mathbb)/.test(atom?.code ?? '')
      if (atom && !operator && fits(atom)) return { ...atom, scripts }
      break
    }
  }
  return nearest && fits(nearest) ? { ...nearest, scripts: '' } : undefined
}

// Here TeX takes the next character, or a command only with braces around it.
const argument = new RegExp(
  String.raw`(?:[_^]|\\(?:${[...accents, ...alphabets].join('|')}|wide(?:hat|tilde)|(?:over|under)line|sqrt|[dt]?frac|[dt]?frac\s*(?:\{[^{}]*\}|\s[a-zA-Z]|\d))\s*)$`,
)

function embolden(code: string): string | undefined {
  const [, style, inner] = /^\\([a-zA-Z]+)\{([^]*)\}$/.exec(code) ?? []
  if (/^(?:mathbf|boldsymbol|bm)$/.test(style)) return undefined
  if (!accents.includes(style)) return `\\${code.startsWith('\\') ? 'boldsymbol' : 'mathbf'}{${code}}`
  const heavy = embolden(inner)
  return heavy && `\\${style}{${heavy}}`
}

/**
 * Read some TeX up to the cursor. If it ends with a shorthand, such as `xhat`,
 * `x,.` or `Rbb`, tell what that stands for.
 */
export function expand(text: string, macros: Macros = new Map()): Shorthand | undefined {
  // Someone who goes on with a fourth dot wants dots.
  if (/(?:^|[^.])\.{3}$/.test(text)) return { from: text.length - 3, insert: '\\dots' }

  const [typed, name] = new RegExp(`(?:(${accents.join('|')}|bb|cal)|,\\.|\\.,)$`).exec(text) ?? []
  if (!typed) return undefined
  const before = text.slice(0, -typed.length)
  const alphabet = name === 'bb' || name === 'cal'

  function fits({ from, code, kind }: Atom) {
    if (alphabet) return /^[A-Z]$/.test(code)
    if (kind === 'letter' || kind === 'styled') return true
    // A bold 0 or 1 is a vector. Other digits belong to what is before them.
    if (kind === 'digit') return typed === ',.' && !/[\w.,)\]}^]$/.test(text.slice(0, from))
    if (kind === 'group') return false
    const command = code.slice(1)
    // Someone may be typing a longer one.
    if ([...known, ...macros.keys()].some((other) => other.startsWith(command + (name ?? ','))))
      return false
    return symbols.includes(command) || !!macros.get(command)
  }
  // A command needs a space or its letters run into those of the shorthand.
  const spaced = !alphabet && /\\[a-zA-Z]+ $/.test(before)
  const base = alphabet ? lastAtom(before) : target(spaced ? before.slice(0, -1) : before, fits)
  if (!base || !fits(base)) return undefined
  const { from, code } = base
  const drawn = !name ? embolden(code) : `\\${alphabet ? 'math' : ''}${name}{${code}}`
  if (!drawn) return undefined
  const scripts = 'scripts' in base ? base.scripts : ''
  return { from, insert: (argument.test(text.slice(0, from)) ? `{${drawn}}` : drawn) + scripts }
}

const words =
  /^(?:text\w*|emph|[hmf]box|operatorname|math(?:rm|sf|tt|it|normal|op)|label|(?:eq)?ref|tag|begin|end|href|url|includegraphics|color|textcolor|colorbox|fcolorbox|html\w+)$/

/**
 * The innermost command around the cursor whose argument is words or a name
 * instead of math, such as \text. Dollars in \text start another formula.
 */
export function wordsAround(text: string) {
  const open: (string | undefined)[] = []
  let command: string | undefined
  for (const { 0: mark, 1: name } of text.matchAll(/\\([a-zA-Z]+)\*?|\\[^]|\S/g)) {
    if (mark === '{') open.push(command)
    else if (mark === '}') open.pop()
    else if (mark === '$' && open.at(-1) === '$') open.pop()
    else if (mark === '$' && open.some((around) => around && words.test(around))) open.push('$')
    command = name
  }
  const around = open.findLast((name) => name && (name === '$' || words.test(name)))
  return around === '$' ? undefined : around
}

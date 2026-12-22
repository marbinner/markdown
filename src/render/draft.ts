// An equation that is still being typed is rarely valid TeX. Find out what a
// reader would expect to see. The note itself never changes.

export type Problem = { message: string; position?: number; length?: number }

const token =
  /%[^\n]*|\\(begin|end)\s*\{([a-zA-Z]+\*?)\}|\\(?:begin|end)(?![a-zA-Z])(?:\{[a-zA-Z*]*\}?)?|\\(left|right)(?![a-zA-Z])\s*(\\[a-zA-Z]+|\\[|{}]|[()[\]|/.<>])?|\\(?:sqrt|x[a-zA-Z]+)\s*\[|\\[a-zA-Z]+|\\[^]|[{}\]&]/g
const square = '{\\square}'
const twoArguments = /^\\(?:[cdt]?frac|[dt]?binom|overset|underset|stackrel|textcolor)$/
const oneArgument = new RegExp(
  '^\\\\(?:sqrt|text(?:bf|it|rm|sf|tt|up)?|math(?:bb|bf|cal|frak|it|op|rm|scr|sf|tt)|bm|bold(?:symbol)?' +
    '|operatorname|(?:wide)?(?:hat|tilde|check)|bar|vec|d{1,3}ot|over[a-z]+|under[a-z]+|x[a-z]*arrow' +
    '|boxed|[bx]?cancel|[hv]?phantom|substack|tag|label|(?:eq)?ref)$',
)

/** How many arguments a command takes, as far as it is a common one. */
export const argumentCount = (command: string) =>
  twoArguments.test(command) ? 2 : Number(oneArgument.test(command))

// `wanted` is what the command before this group still waits for after it.
type Group = { kind: string; close: string; wanted: number; environment?: boolean; end?: number }

// These take text or a name, where KaTeX cannot draw a square.
const wordy = /^\\(?:text|tag|label|(?:eq)?ref)/

/** Close every open group in order and fill in the arguments that are missing or empty. */
export function complete(text: string, takes = argumentCount) {
  const parts: string[] = []
  // What to add in front of each part.
  const added: string[] = []
  const open: Group[] = []
  let wanted = 0
  // The command that waits for these arguments, if it isn't ^ or _.
  let command = ''
  function add(marks: string, at = parts.length) {
    if (marks) added[at] = (added[at] ?? '') + marks
  }
  function read(words: string) {
    parts.push(words)
    const letters = words.trim()
    if (!letters) return
    wanted = /[\^_]$/.test(letters) ? 1 : Math.max(0, wanted - letters.length)
    command = ''
  }
  // KaTeX would take the mark that ends a row or a group for an argument.
  function supply() {
    add(square.repeat(wanted))
    wanted = 0
  }
  function close({ close, wanted, end }: Group) {
    add(close + square.repeat(wanted), end)
  }
  function leave(kind: string, environment = false) {
    supply()
    const last = open.findLastIndex((group) => group.kind === kind)
    if (last < 0 || (!environment && open.slice(last).some((group) => group.environment))) return
    // Groups inside the one that ends here were left open.
    while (open.length > last + 1) close(open.pop()!)
    wanted = open.pop()!.wanted
  }
  function enter(kind: string, close: string, wanted = 0, environment = false) {
    open.push({ kind, close, wanted, environment })
  }
  let from = 0
  let comment = false
  for (const match of text.matchAll(token)) {
    const [mark, edge, name, side, delimiter] = match
    read(text.slice(from, match.index))
    from = match.index + mark.length
    comment = mark[0] === '%'
    if (edge === 'end') leave(name, true)
    else if (side === 'right') leave('left')
    else if (mark === '}') leave('{')
    else if (mark === ']') leave('[')
    else if (mark === '&' || mark === '\\\\') {
      supply()
      // Groups rarely span cells. One that is never closed ends here.
      for (let i = open.length - 1; i >= 0 && !open[i].environment; i--) open[i].end ??= parts.length
    } else if (edge || side || mark === '{' || /^\\.+\[$/.test(mark)) {
      if (edge) enter(name, '\\end{' + name + '}', 0, true)
      else if (side) enter(side, '\\right.')
      else if (mark === '{') enter(mark, '}', Math.max(0, wanted - 1))
      else enter('[', ']', 1)
      // An argument needs something in it.
      wanted = Number(mark === '{' && wanted > 0 && !wordy.test(command))
    } else if (!comment) {
      wanted = takes(mark) || Math.max(0, wanted - 1)
      command = mark
    }

    if (side && !delimiter) parts.push(mark + '.')
    else if (!name && /^\\(?:begin|end)(?![a-zA-Z])/.test(mark)) parts.push('')
    else parts.push(mark)
  }
  const rest = text.slice(from).replace(/\\$/, '')
  read(rest)
  if (comment && !rest && (open.length || wanted)) add('\n')
  supply()
  while (open.length) close(open.pop()!)
  return [...parts, ''].map((part, i) => (added[i] ?? '') + part).join('')
}

const delimited = /\\(?:left|right|middle|[bB]igg?[lrm]?)\s*$/

/** Work around one problem that KaTeX reported, or give up. */
function mend(text: string, { message, position, length = 0 }: Problem) {
  if (position === undefined) return
  const before = text.slice(0, position)
  const found = text.slice(position, position + length)
  const after = text.slice(position + length)
  const hole = delimited.test(before) ? '.' : square
  const says = (...starts: string[]) => starts.some((start) => message.startsWith(start))

  if (says('Undefined control sequence'))
    return before + (found === '\\square' ? '' : hole === '.' ? hole : '\\square ') + after
  if (says('Expected group', 'Unexpected end of input', 'Got function', 'Invalid delimiter'))
    return before + hole + found + after
  if (says('Double s')) return before + '{}' + found + after
  if (says('Unexpected character', "Expected 'EOF'"))
    return before + (found === '\\end' ? after.replace(/^\s*\{[^{}]*\}/, '') : after)
  // The closing marks are missing, so the rest is ordinary text.
  if (says("Can't use function '$'")) return before
  // Someone renames an environment. Trust the name at the other end.
  if (says('Mismatch')) {
    const name = /^Mismatch: \\begin\{([a-zA-Z*]+)/.exec(message)?.[1]
    return before + after.replace(/^\s*\{[^{}]*\}/, '\\end{' + name + '}')
  }
  if (says('No such environment')) {
    const names = [...after.matchAll(/\\end\{([a-zA-Z]+\*?)\}/g)].map((match) => match[1])
    const name = names.find((name) => '{' + name + '}' !== found)
    return before.replace(/\\begin\s*$/, '') + (name ? '\\begin{' + name + '}' : square) + after
  }
  return
}

/**
 * Make the most of an unfinished equation. `typeset` returns the problem with
 * a version of it, or nothing once it has drawn that version.
 */
export function finish(text: string, typeset: (version: string) => Problem | undefined) {
  let version: string | undefined = text
  for (let i = 0; version !== undefined && i < 8; i++) {
    const problem = typeset(version)
    if (!problem) return
    version = mend(version, problem)
  }
}

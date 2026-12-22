// Read TeX definitions as people write them in a preamble or in config.json.
// KaTeX gets all of them as `\name = body` and counts the arguments itself.

export type Definition = { name: string; body: string; args: number; line: number }
export type Mistake = { line: number; reason: string }

const command =
  /\\(newcommand|renewcommand|providecommand|DeclareMathOperator|[gex]?def)(\*?)(?![a-zA-Z])\s*/y
// What a body can hold. It ends at an empty line, at the end of a code or math
// block and at the next definition, so that a forgotten brace stays harmless.
const next = String.raw`[ \t]*(?:\n|\`{3}|~{3}|\$\$|\\(?:(?:re)?new|provide)command|\\DeclareMath|\\[gex]?def(?![a-zA-Z])|$)`
const piece = new RegExp(String.raw`[^\\%{}\n]+|\\[^\n]|%[^\n]*|[{}]|\\?\n(?!${next})`, 'y')

function reader(text: string) {
  let at = 0
  function take(pattern: RegExp) {
    pattern.lastIndex = at
    const match = pattern.exec(text)
    if (match) at = pattern.lastIndex
    return match
  }
  /** Read what stands between braces, on one line and without comments. */
  function group() {
    if (!take(/\s*\{/y)) throw new Error('Put the definition in braces')
    let body = ''
    for (let depth = 1; depth;) {
      const [part] = take(piece) ?? []
      if (!part) throw new Error('Missing }')
      if (part === '{') depth++
      if (part === '}') depth--
      if (depth && part[0] !== '%') body += part
    }
    return body.replace(/\\?\s*\n\s*/g, ' ').trim()
  }

  /** Read the definition that starts here, if there is one. */
  function definition(): Omit<Definition, 'line'> | undefined {
    const line = take(/(\\[a-zA-Z]+)[ \t]*=(?!=)([^\n]*)/y)
    if (line) {
      const body = line[2].replace(/(?<!\\)%.*|\$\$\s*$/g, '').trim()
      if (!body) throw new Error('Nothing follows ' + line[1] + ' =')
      const braces = body.replace(/\\./g, '').replace(/[^{}]/g, '')
      const open = braces.split('{').length - braces.split('}').length
      if (open) throw new Error(open > 0 ? 'Missing }' : 'Missing {')
      return finish(line[1], body)
    }
    const other = take(/\\(let|DeclarePairedDelimiter)(?![a-zA-Z])/y)
    if (other) throw new Error(`Use \\newcommand instead of \\${other[1]}`)
    const start = take(command)
    if (!start) return undefined
    const [, kind, star] = start
    const names = take(/\{\s*(\\[a-zA-Z]+)\s*\}|(\\[a-zA-Z]+)/y)
    if (!names) throw new Error('Use a name with only letters, such as \\R')
    const name = names[1] ?? names[2]
    if (kind === 'DeclareMathOperator') return finish(name, `\\operatorname${star}{${group()}}`)
    let args = 0
    if (kind.endsWith('def')) while (take(new RegExp('#' + (args + 1), 'y'))) args++
    else {
      args = Number(take(/\s*\[([0-9])\]/y)?.[1] ?? 0)
      if (take(/\s*\[/y)) throw new Error('Optional arguments do not work here')
    }
    return finish(name, group(), args)
  }
  return {
    take,
    definition,
    get at() {
      return at
    },
    set at(offset) {
      at = offset
    },
  }
}

function finish(name: string, source: string, declared?: number) {
  // Definitions only run in math, so these two have nothing to do.
  const body = source
    .replace(/\\(?:ensuremath|xspace)(?![a-zA-Z])\s*/g, '')
    .replace(/[\r\u2028\u2029]/g, ' ')
    // KaTeX would take the number sign in \#1 for an argument.
    .replace(/(\\#)(?=[#\d])|\\./g, (part, sign) => (sign ? part + '{}' : part))
  const uses = [...body.replace(/\\.|##/g, '').matchAll(/#(.?)/g)].map(([, n]) => Number(n))
  if (uses.some((n) => !n)) throw new Error('Write an argument as #1, #2 and so on')
  const most = Math.max(0, ...uses)
  const args = declared ?? most
  if (most > args)
    throw new Error(`Uses #${most}, but takes ${args || 'no'} argument${args === 1 ? '' : 's'}`)
  // KaTeX counts #1, #2 and so on in the body. Mention those it leaves out.
  let unused = ''
  for (let n = 1; n <= args; n++) if (!uses.includes(n)) unused += `\\@firstoftwo{}{#${n}}`
  return { name, body: unused + body || '{}', args }
}

/** Find the definitions in a note. Anything else in it is explanation. */
export function readDefinitions(text: string) {
  const definitions = new Map<string, Definition>()
  const mistakes: Mistake[] = []
  const read = reader(text)
  let line = 1
  let counted = 0
  while (read.at < text.length) {
    // Definitions start a line. They can stand in a list or behind $$.
    read.take(/[ \t]*(?:[-*+] +)?(?:\$\$[ \t]*)?/y)
    let start = read.at
    try {
      while (true) {
        while (counted < start) if (text[counted++] === '\n') line++
        const provided = text.startsWith('\\providecommand', start)
        const found = read.definition()
        if (!found) break
        if (!provided || !definitions.has(found.name)) {
          // The last one counts. Keep the order in which they are written.
          definitions.delete(found.name)
          definitions.set(found.name, { ...found, line })
        }
        read.take(/[ \t]*/y)
        start = read.at
      }
    } catch (error) {
      mistakes.push({ line, reason: (error as Error).message })
      // Go on with the next line, whatever was read until here.
      read.at = start
    }
    read.take(/[^\n]*\n?/y)
  }
  return { definitions: [...definitions.values()], mistakes }
}

/** Whether a formula only defines commands and draws nothing. */
export function onlyDefines(source: string) {
  if (!/\\(?:(?:re)?new|provide)command|\\DeclareMath|\\[gex]?def|(?<!\\)#/.test(source)) return false
  const read = reader(source)
  const blank = /(?:\s|%[^\n]*)*/y
  try {
    read.take(blank)
    while (read.definition()) read.take(blank)
    return read.at === source.length
  } catch {
    return false
  }
}

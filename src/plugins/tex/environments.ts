type Environment = { name: string; from: number; bodyStart: number; bodyEnd: number; to: number }

const edge = /\\(begin|end)\s*\{([^{}\n]*)\}/g

/** Every complete environment in some TeX, inner ones first, and those still open at its end. */
export function environments(text: string) {
  const done: Environment[] = []
  const open: Pick<Environment, 'name' | 'from' | 'bodyStart'>[] = []
  for (const { 0: whole, 1: kind, 2: name, index } of text.matchAll(edge)) {
    const after = index + whole.length
    if (kind === 'begin') open.push({ name, from: index, bodyStart: after })
    else {
      const start = open.pop()
      if (start) done.push({ ...start, bodyEnd: index, to: after })
    }
  }
  return { done, open }
}

const count = (text: string, edge: RegExp) => text.match(edge)?.length ?? 0
/** How many environments still need their \end. Less than none if there are too many. */
export const unclosed = (text: string) =>
  count(text, /\\begin(?![a-zA-Z])/g) - count(text, /\\end(?![a-zA-Z])/g)

/** Common ones first. */
export const environmentNames =
  'align align* aligned cases pmatrix bmatrix matrix vmatrix Bmatrix Vmatrix gather gather* gathered array split equation equation* smallmatrix rcases dcases drcases alignat alignat* alignedat darray subarray CD'.split(
    ' ',
  )

// What comes after \begin{name}, and the rows to start with. The cursor goes in
// front of the first one, and Tab moves on from cell to cell.
const starts: [RegExp, string, string[]][] = [
  [/^align(?:ed|\*)?$|^split$/, '', [' &= ']],
  [/^align.*at/, '{2}', [' &= ']],
  [/^d?array$/, '{cc}', [' &  \\\\', ' & ']],
  [/^subarray$/, '{c}', ['']],
  [/matrix|cases/, '', [' &  \\\\', ' & ']],
]

/** What stands between the cursor and the end of an environment in which all other cells are empty. */
export const emptyCells = /^[\s>&=\\]*$/

/** The text around the cursor in a new environment, on lines of its own or on one. */
export function newEnvironment(name: string, indent?: string) {
  const [, argument, rows] = starts.find(([names]) => names.test(name)) ?? ['', '', ['']]
  const begin = '\\begin{' + name + '}' + argument
  const end = '\\end{' + name + '}'
  if (indent === undefined) return [begin + ' ', rows.join(' ') + ' ' + end]
  const next = '\n' + indent
  return [begin + next + '  ', rows.join(next + '  ') + next + end]
}

import { pickedCompletion, type CompletionContext } from '@codemirror/autocomplete'
import type { EditorState, TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { allMacros } from '../../core/macros'
import type { Suggestion, Suggestions } from '../../editor/completion'
import { formulaAt, inCode } from '../../editor/math'
import { edit } from '../../editor/vim'
import { commonCommands, otherCommands, type Command } from './commands'
import { environmentNames, environments, newEnvironment, unclosed } from './environments'
import { addClosers, continued, escaped } from './pairs'
import { picture } from './picture'

type Apply = Exclude<Suggestion['apply'], string | undefined>

function pick(view: EditorView, option: Suggestion, spec: TransactionSpec) {
  edit(view, {
    ...spec,
    annotations: pickedCompletion.of(option),
    scrollIntoView: true,
    userEvent: 'input.complete',
  })
}

/** Match before the cursor, but not after a backslash that belongs to \\. */
function typedBefore(context: CompletionContext, pattern: RegExp) {
  const match = context.matchBefore(pattern)
  if (!match || escaped.test(context.state.sliceDoc(Math.max(0, match.from - 20), match.from)))
    return null
  return match
}

// Insert a command with the cursor in its first argument. One that already
// has its arguments only gets a new name.
const applyCommand =
  ({ name, text }: Command): Apply =>
  (view, option, from, to) => {
    const insert = /^\s*[{[]/.test(view.state.sliceDoc(to, to + 5)) ? '\\' + name : text
    const braces = Array.from(insert.matchAll(/\{\}/g), ({ index }) => from + index + 1)
    pick(view, option, {
      changes: { from, to, insert },
      selection: { anchor: braces[0] ?? from + insert.length },
      effects: addClosers.of(braces.map((at) => ({ from: at, to: at + 1 }))),
    })
  }

type Entry = Suggestion & { name: string }
const entry = (command: Command, detail?: string): Entry => ({
  name: command.name,
  label: command.text,
  detail,
  picture: picture(command.sample),
  ...(command.text.includes('{}') && { apply: applyCommand(command) }),
  more: /^(?:begin|end|(?:eq)?ref)$/.test(command.name),
})

function ownCommands() {
  return allMacros()
    .split('\n')
    .flatMap((line) => {
      const [, name, body] = /^\s*\\([a-zA-Z]+)\s*=\s*(.+)$/.exec(line) ?? []
      if (!name) return []
      const count = Math.max(0, ...Array.from(body.matchAll(/#(\d)/g), (match) => Number(match[1])))
      const example = [...'xyzuvwabc'].slice(0, count).map((letter) => '{' + letter + '}')
      return entry(
        { name, text: '\\' + name + '{}'.repeat(count), sample: '\\' + name + example.join('') },
        body,
      )
    })
}

const common = commonCommands.map((command) => entry(command))
const others = otherCommands.map((command) => entry(command))

/** Every command: the writer's own and common ones, then those used nearby, then the rest. */
function vocabulary(state: EditorState, at: number) {
  const own = ownCommands()
  const defined = new Set(own.map(({ name }) => name))
  const nearby =
    state.sliceDoc(Math.max(0, at - 50_000), at) +
    ' ' +
    state.sliceDoc(at, at + 50_000).replace(/^[a-zA-Z]+/, '')
  const used = new Set(Array.from(nearby.matchAll(/\\([a-zA-Z]+)/g), (match) => match[1]))
  const known = [
    ...common,
    ...others.filter(({ name }) => used.has(name)),
    ...others.filter(({ name }) => !used.has(name)),
  ]
  return [...own, ...known.filter(({ name }) => !defined.has(name))]
}

/** Names that start as typed come first, then those with other capitals or with it inside. */
export function matching<T extends { name: string }>(entries: readonly T[], typed: string) {
  const lower = typed.toLowerCase()
  const kinds: T[][] = [[], [], [], []]
  for (const item of entries) {
    const { name } = item
    if (name === typed) kinds[0].push(item)
    else if (name.startsWith(typed)) kinds[1].push(item)
    else if (name.toLowerCase().startsWith(lower)) kinds[2].push(item)
    else if (typed.length > 2 && name.toLowerCase().includes(lower)) kinds[3].push(item)
  }
  return kinds.flat().slice(0, 40)
}

function commands(context: CompletionContext): Suggestions | null {
  const { state, pos, explicit } = context
  const word = typedBefore(context, /\\[a-zA-Z]*$/)
  if (!word || (word.text.length < 2 && !explicit) || !formulaAt(state, pos)) return null
  const known = vocabulary(state, word.from)
  // Filter here instead of in the list, so that it follows this order.
  function offer(state: EditorState, from: number, to: number): Suggestions | null {
    const text = state.sliceDoc(from, to)
    // A letter behind the cursor means that someone corrects a command.
    if (!/^\\[a-zA-Z]*$/.test(text) || /[a-zA-Z]/.test(state.sliceDoc(to, to + 1))) return null
    const typed = text.slice(1)
    const options = matching(known, typed)
    if (!options.length || (options.length === 1 && options[0].label === text)) return null
    return {
      from,
      options,
      filter: false,
      getMatch({ label }) {
        const at = label.toLowerCase().indexOf(typed.toLowerCase())
        return at < 0 ? [] : [at, at + typed.length]
      },
      update: (_result, from, to, { state }) => offer(state, from, to),
    }
  }
  return offer(state, word.from, pos)
}

const beginEnvironment: Apply = (view, option, from, to) => {
  const { state } = view
  const line = state.doc.lineAt(from)
  const start = from - '\\begin{'.length
  const alone = formulaAt(state, from)?.display
  const [before, after] = newEnvironment(option.label, alone ? continued(line.text) : undefined)
  const closed = state.sliceDoc(to, to + 1) === '}'
  pick(view, option, {
    changes: { from: start, to: closed ? to + 1 : to, insert: before + after },
    selection: { anchor: start + before.length },
  })
}

function environmentNamesIn(context: CompletionContext): Suggestions | null {
  const { state, pos } = context
  const group = typedBefore(context, /\\(?:begin|end)\{[a-zA-Z]*\*?$/)
  const formula = group && formulaAt(state, pos)
  if (!formula) return null
  const from = group.from + group.text.indexOf('{') + 1
  const validFor = /^[a-zA-Z]*\*?$/
  const missing = unclosed(state.sliceDoc(formula.start, formula.end))
  if (group.text.startsWith('\\end')) {
    const { open } = environments(state.sliceDoc(formula.start, group.from))
    const last = open.at(-1)
    // Someone who types a second \end moves on to the first one with its brace.
    if (!last || missing < 0) return null
    return { from, options: [{ label: last.name, close: '}' }], validFor }
  }
  // With an \end for every \begin, someone changes the name of one.
  const options = environmentNames.map((label, i) => ({
    label,
    boost: 90 - i,
    ...(missing > 0 ? { apply: beginEnvironment } : { close: '}' }),
  }))
  return { from, options, validFor }
}

// What stands next to a label, or on the nearest line if it stands alone.
function describe(text: string, at: number) {
  const plain = (line = '') =>
    line
      .replace(/\\(?:begin|end)\s*\{[^{}]*\}|\\label\s*\{[^{}]*\}|\$\$|\\[[\]\\]|&/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  const start = text.lastIndexOf('\n', at - 1) + 1
  const [line, ...after] = text.slice(start, start + 1000).split('\n')
  const before = text
    .slice(Math.max(0, start - 1000), start)
    .split('\n')
    .slice(1)
    .reverse()
  const found = [line, ...after.slice(0, 2), ...before.slice(0, 2)].map(plain).find(Boolean) ?? ''
  return found.length > 48 ? found.slice(0, 47) + '…' : found
}

function labels(context: CompletionContext): Suggestions | null {
  const { state, pos } = context
  const group = typedBefore(context, /\\(?:eq)?ref\s*\{[^{}\n]*$/)
  if (!group || inCode(state, pos)) return null
  const text = state.doc.toString()
  const options = new Map<string, Suggestion>()
  for (const { 1: label, index } of text.matchAll(/\\label\s*\{([^{}\n]+)\}/g))
    if (!options.has(label) && !inCode(state, index + 1))
      options.set(label, {
        label,
        detail: describe(text, index),
        close: '}',
        sortText: String(options.size).padStart(6, '0'),
      })
  if (!options.size) return null
  return {
    from: group.from + group.text.indexOf('{') + 1,
    options: [...options.values()],
    validFor: /^[^{}\n]*$/,
  }
}

export const suggestions = [commands, environmentNamesIn, labels]

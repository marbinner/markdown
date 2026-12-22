import { logProblem } from '../core/problems.ts'
import type { Env, MarkdownIt } from 'markdown-it'
import { syntaxes } from '../plugins/syntax.ts'
import type { Labels } from './equations.ts'

/**
 * What a plugin adds to Markdown. This is an ordinary markdown-it plugin, a
 * function that adds rules to the parser and to `md.renderer.rules`. The same
 * rules draw live view, chat replies, exports and print. `tasks` is a short
 * example.
 *
 * Put it in `syntax.ts` next to the plugin and list it in
 * `src/plugins/syntax.ts`. It runs in a worker, so nothing it imports may need
 * the page. Give what only helps while writing the class `live-only`, and
 * exports leave it out.
 */
export type Syntax = (md: MarkdownIt) => void

/** What the rules find in `state.env` while parsing and in `env` while drawing. */
export type NoteEnv = Env & {
  /** Numbered mode is on. */
  numbered: boolean
  /** Use `labels.define(name, number)`, and `\ref{name}` shows the number. */
  labels: Labels
  /** The first line of the block that is being drawn, counted from 0. */
  line: number
}

/** Add the rules of these plugins to a parser. Many plugins have none. */
export function addSyntax(md: MarkdownIt, plugins: readonly string[]) {
  for (const id of plugins) if (Object.hasOwn(syntaxes, id)) md.use(syntaxes[id])
}

/**
 * Work with the rules of these plugins. If a rule throws, leave out the plugin
 * it belongs to. A broken plugin must never blank a note.
 */
export function withPlugins<T>(plugins: readonly string[], work: (plugins: readonly string[]) => T): T {
  try {
    return work(plugins)
  } catch (error) {
    for (const broken of plugins) {
      try {
        const result = work(plugins.filter((id) => id !== broken))
        logProblem('Plugin ' + broken + ' could not read this note', error)
        return result
      } catch {
        // Another one is broken.
      }
    }
    return work([])
  }
}

import type { NoteEnv, Syntax } from '../../render/syntax'

/** What tells one box from another. `line` counts from the start of its block. */
export const taskState = (done: boolean, line: number) => `aria-checked="${done}" data-line="${line}"`

/** Turns `[ ]` and `[x]` at the start of a list item into a box. */
export const tasks: Syntax = (md) => {
  md.core.ruler.after('block', 'tasks', (state) => {
    state.tokens = state.tokens.flatMap((text, i, tokens) => {
      if (tokens[i - 2]?.type !== 'list_item_open' || tokens[i - 1].type !== 'paragraph_open')
        return text
      const [mark] = /^\[[ xX]\](?=\s|$)[ \t]*/.exec(text.content) ?? []
      if (!mark) return text
      const box = new state.Token('task_box', 'span', 0)
      Object.assign(box, { level: text.level, map: text.map, markup: mark })
      text.content = text.content.slice(mark.length)
      tokens[i - 2].attrJoin('class', 'task')
      return [box, text]
    })
  })
  md.renderer.rules.task_box = (tokens, i, _options, env) => {
    const words = tokens[i + 1].children
      ?.map(({ type, content }) => (type.endsWith('break') ? ' ' : content))
      .join('')
    const name = md.utils.escapeHtml(words?.slice(0, 200).trim() || 'Task')
    const state = taskState(tokens[i].markup[1] !== ' ', tokens[i].map![0] - (env as NoteEnv).line)
    return `<span class="task-box" role="checkbox" aria-label="${name}" ${state}></span>`
  }
}

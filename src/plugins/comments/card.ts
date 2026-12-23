import type { PluginEditor } from '../../core/pluginEditor'
import type { Comment } from '../../notebook/comments'
import { icon, type Icon } from '../../ui/icons'

const kinds: Record<Comment['kind'], [name: string, icon: Icon]> = {
  problem: ['Problem', 'TriangleAlert'],
  question: ['Question', 'CircleQuestionMark'],
  suggestion: ['Suggestion', 'Lightbulb'],
  remark: ['Remark', 'MessageSquareText'],
}

export type CardActions = {
  /** `mouse` tells that a click asked for it and not a key. */
  accept: (mouse?: boolean) => void
  dismiss: (mouse?: boolean) => void
  reply: () => void
  close: () => void
  undo: () => void
  step: (direction: 1 | -1) => void
  leave: () => void
}

// The same as the buttons. They only work inside a card, so letters are enough.
const keys: Record<string, (actions: CardActions) => void> = {
  a: ({ accept }) => accept(),
  d: ({ dismiss }) => dismiss(),
  r: ({ reply }) => reply(),
  n: ({ step }) => step(1),
  j: ({ step }) => step(1),
  ArrowDown: ({ step }) => step(1),
  p: ({ step }) => step(-1),
  k: ({ step }) => step(-1),
  ArrowUp: ({ step }) => step(-1),
  Escape: ({ leave }) => leave(),
}

/** A key on a button also makes a click, but one without a count. */
const byMouse = (run: (mouse: boolean) => void) => (event: MouseEvent) => run(event.detail > 0)

function button(symbol: Icon, label: string, run: (mouse: boolean) => void) {
  const el = document.createElement('button')
  el.type = 'button'
  el.title = label
  el.setAttribute('aria-label', label)
  el.append(icon(symbol))
  el.onclick = byMouse(run)
  return el
}

/** Markdown as it looks in a note. References find their labels in any note, but here first. */
function draw(editor: PluginEditor, text: string) {
  const all = { line: 0, endLine: text.split('\n').length }
  return editor.draw({ path: '', text }, all, { links: true, beside: editor.position().path })
}

/** What a comment suggests, as finished text or, if that is not possible, as source. */
async function change(editor: PluginEditor, replacement: string, formula: boolean) {
  const el = document.createElement('div')
  el.className = 'comment-change'
  const title = document.createElement('small')
  title.textContent = 'Replace with'
  el.append(title)
  const drawn = await draw(editor, formula ? '$' + replacement.trim() + '$' : replacement)
  if (drawn.querySelector('.math-error') || !drawn.textContent!.trim()) {
    const code = document.createElement('code')
    code.textContent = replacement
    drawn.replaceChildren(code)
  }
  el.append(drawn)
  return el
}

/** The card for a comment. `formula` tells that its passage is TeX inside of a formula. */
export function commentCard(
  editor: PluginEditor,
  comment: Comment,
  formula: boolean,
  actions: CardActions,
) {
  const [name, symbol] = kinds[comment.kind]
  const el = document.createElement('section')
  el.className = 'comment'
  el.dataset.kind = comment.kind
  el.tabIndex = -1
  el.setAttribute('aria-label', name)

  const bar = document.createElement('div')
  bar.className = 'comment-bar'
  const title = document.createElement('span')
  title.append(icon(symbol), name)
  const place = document.createElement('small')
  bar.append(
    title,
    place,
    button('ChevronUp', 'Previous comment', () => actions.step(-1)),
    button('ChevronDown', 'Next comment', () => actions.step(1)),
    // Over the text, people expect it to close the card.
    button('X', 'Dismiss', actions.dismiss),
    button('X', 'Close', actions.close),
  )
  const body = document.createElement('div')
  body.className = 'comment-body'
  // A screen reader reads the text together with the name when the card gets the focus.
  body.id = 'comment-' + comment.id
  el.setAttribute('aria-describedby', body.id)
  const changed = document.createElement('p')
  changed.className = 'comment-changed'
  changed.textContent = 'This passage has changed since.'
  el.append(bar, body, changed)
  const answers = document.createElement('div')
  answers.className = 'comment-answers'
  function answer(symbol: Icon | undefined, label: string, run: (mouse: boolean) => void) {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'outline comment-' + label.toLowerCase()
    if (symbol) el.append(icon(symbol))
    el.append(label)
    el.onclick = byMouse(run)
    answers.append(el)
    return el
  }
  if (comment.replacement !== undefined) answer('Check', 'Accept', actions.accept)
  answer('Reply', 'Reply', actions.reply).title = 'Talk to the agent about this'
  answer(undefined, 'Dismiss', actions.dismiss)
  el.append(answers)

  // The buttons leave the cursor in the note.
  el.onmousedown = (event) => {
    if ((event.target as Element).closest('button')) event.preventDefault()
  }
  el.onkeydown = (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key === 'z') {
      event.preventDefault()
      return actions.undo()
    }
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const run = keys[event.key]
    if (!run) return
    event.preventDefault()
    event.stopPropagation()
    run(actions)
  }

  const drawn = Promise.all([
    draw(editor, comment.text),
    comment.replacement === undefined ? '' : change(editor, comment.replacement, formula),
  ]).then((parts) => {
    body.replaceChildren(...parts)
    el.classList.add('drawn')
  })
  return {
    el,
    drawn,
    /** Whether the card still says what the comment does. The agent can change that. */
    shows: ({ kind, text, replacement }: Comment) =>
      kind === comment.kind && text === comment.text && replacement === comment.replacement,
    update(comment: Comment, at: number, count: number) {
      const label = count > 1 ? `${at + 1} of ${count}` : ''
      // This runs for every key that someone types.
      if (place.textContent !== label) place.textContent = label
      el.classList.toggle('changed', comment.passage !== comment.quote)
      el.classList.toggle('single', count === 1)
    },
  }
}
export type CommentCard = ReturnType<typeof commentCard>

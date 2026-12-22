import type { PluginEditor } from '../../core/pluginEditor'
import type { Comment } from '../../notebook/comments'
import { icon, type Icon } from '../../ui/icons'

const kinds: Record<Comment['kind'], [name: string, icon: Icon]> = {
  problem: ['Problem', 'TriangleAlert'],
  question: ['Question', 'CircleQuestionMark'],
  suggestion: ['Suggestion', 'Lightbulb'],
}

export type CardActions = {
  accept: () => void
  dismiss: () => void
  step: (direction: 1 | -1) => void
  leave: () => void
}

// The same as the buttons. They only work inside a card, so letters are enough.
const keys: Record<string, (actions: CardActions) => void> = {
  a: ({ accept }) => accept(),
  d: ({ dismiss }) => dismiss(),
  n: ({ step }) => step(1),
  j: ({ step }) => step(1),
  ArrowDown: ({ step }) => step(1),
  p: ({ step }) => step(-1),
  k: ({ step }) => step(-1),
  ArrowUp: ({ step }) => step(-1),
  Escape: ({ leave }) => leave(),
}

function button(symbol: Icon, label: string, run: () => void) {
  const el = document.createElement('button')
  el.type = 'button'
  el.title = label
  el.setAttribute('aria-label', label)
  el.append(icon(symbol))
  el.onclick = run
  return el
}

/** Markdown as it looks in a note. References find their labels in any note. */
async function draw(editor: PluginEditor, text: string) {
  const el = document.createElement('div')
  el.className = 'live-block'
  el.innerHTML = await editor.draw({ path: '', text }, { line: 0, endLine: text.split('\n').length })
  for (const part of el.querySelectorAll('.live-only')) part.remove()
  for (const part of el.querySelectorAll('[id]')) part.removeAttribute('id')
  for (const link of el.querySelectorAll('a')) {
    link.dataset.href = link.getAttribute('href') ?? ''
    link.removeAttribute('href')
    link.role = 'link'
    link.tabIndex = 0
  }
  return el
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
    button('X', 'Dismiss', actions.dismiss),
  )
  const body = document.createElement('div')
  body.className = 'comment-body'
  const changed = document.createElement('p')
  changed.className = 'comment-changed'
  changed.textContent = 'This passage has changed since.'
  el.append(bar, body, changed)
  if (comment.replacement !== undefined) {
    const accept = document.createElement('button')
    accept.type = 'button'
    accept.className = 'outline comment-accept'
    accept.append(icon('Check'), 'Accept')
    accept.onclick = actions.accept
    el.append(accept)
  }

  // The buttons leave the cursor in the note.
  el.onmousedown = (event) => {
    if ((event.target as Element).closest('button')) event.preventDefault()
  }
  el.onkeydown = (event) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Enter' && event.target instanceof HTMLAnchorElement) event.target.click()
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

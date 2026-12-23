import { drawDiff } from './changeCard.ts'
import { diffLines } from './diff.ts'
import { remarkTitle, type Remark } from './notebook.ts'
import './remarkCard.css'

/** A comment of the agent, in place of the arguments of its tool call. */
export function remarkCard(remark: Remark, draw: (text: string) => HTMLElement, open: () => void) {
  const { path, comment, gone } = remark
  const { kind, quote, replacement } = comment
  const card = document.createElement('section')
  card.className = 'chat-change chat-remark'
  card.dataset.kind = kind
  card.classList.toggle('gone', !!gone)
  card.setAttribute('aria-label', 'Comment on ' + path)
  card.innerHTML = '<header><span></span><button type="button"></button><small></small></header>'
  card.querySelector('span')!.textContent = remarkTitle(remark)
  const name = card.querySelector('button')!
  name.textContent = path
  name.title = 'Open ' + path + (gone ? '' : ' at this comment')
  name.onclick = open
  card.querySelector('small')!.textContent = kind
  const lines =
    replacement === undefined || gone
      ? quote.split('\n').map((text, i) => ({ kind: 'same' as const, text, line: i + 1 }))
      : diffLines(quote, replacement)
  card.append(drawDiff(lines), draw(comment.text))
  return card
}

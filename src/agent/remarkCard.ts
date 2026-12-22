import { drawDiff } from './changeCard.ts'
import { diffLines } from './diff.ts'
import type { Remark } from './notebook.ts'
import './remarkCard.css'

/** A comment that the agent left, in place of the arguments of its tool call. */
export function remarkCard(
  { path, comment }: Remark,
  draw: (text: string) => HTMLElement,
  open: () => void,
) {
  const { kind, quote, replacement } = comment
  const card = document.createElement('section')
  card.className = 'chat-change chat-remark'
  card.dataset.kind = kind
  card.setAttribute('aria-label', 'Comment on ' + path)
  card.innerHTML =
    '<header><span>Commented on</span><button type="button"></button><small></small></header>'
  const name = card.querySelector('button')!
  name.textContent = path
  name.title = 'Open ' + path + ' at this comment'
  name.onclick = open
  card.querySelector('small')!.textContent = kind
  const lines =
    replacement === undefined
      ? quote.split('\n').map((text, i) => ({ kind: 'same' as const, text, line: i + 1 }))
      : diffLines(quote, replacement)
  card.append(drawDiff(lines), draw(comment.text))
  return card
}

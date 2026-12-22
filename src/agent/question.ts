import { drawDiff } from './changeCard'
import { diffLines } from './diff'

/** A change that waits until the person agrees. */
export type Question = { title: string; detail: string; before: string; after: string }

// One question at a time, right above the message box. The rest of the editor
// keeps working, so people can look at the note before they answer.
export function questionBox(root: HTMLElement) {
  const box = root.querySelector<HTMLElement>('#chat-question')!
  const [title, detail] = box.querySelectorAll('p')
  const [refuse, allow] = box.querySelectorAll('button')
  let answer: ((allowed: boolean) => void) | undefined

  function settle(allowed: boolean) {
    const inside = box.contains(document.activeElement)
    box.hidden = true
    box.querySelector('.chat-diff')?.remove()
    answer?.(allowed)
    answer = undefined
    if (inside) root.querySelector('textarea')!.focus()
  }
  refuse.onclick = () => settle(false)
  allow.onclick = () => settle(true)

  return {
    get open() {
      return !box.hidden
    },
    focus: () => refuse.focus(),
    cancel: () => settle(false),
    ask({ title: text, detail: note, before, after }: Question) {
      title.textContent = text
      detail.textContent = note
      const diff = drawDiff(diffLines(before, after), true)
      diff.tabIndex = 0
      diff.setAttribute('aria-label', 'What would change')
      detail.after(diff)
      box.hidden = false
      return new Promise<boolean>((resolve) => (answer = resolve))
    },
  }
}

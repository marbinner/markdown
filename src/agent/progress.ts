import { icon } from '../ui'

export function createProgress(root: HTMLElement, preserve: (change: () => void) => void) {
  const button = root.querySelector<HTMLButtonElement>('#chat-progress')!
  const label = root.querySelector<HTMLElement>('#chat-state')!
  const elapsed = root.querySelector<HTMLElement>('#chat-elapsed')!
  const body = root.querySelector<HTMLElement>('#chat-progress-body')!
  const field = root.querySelector('textarea')!
  let activity = ''
  let text = ''
  let timer: number | undefined

  function render() {
    if (body.hidden) return
    const follow = body.scrollHeight - body.clientHeight - body.scrollTop < 20
    const fallback =
      activity === 'Thinking'
        ? 'Waiting for the model…'
        : activity === 'Writing'
          ? 'Writing a reply. No reasoning text was shared.'
          : activity + '…'
    body.textContent = text || fallback
    if (follow) body.scrollTop = body.scrollHeight
  }
  function expand(open: boolean) {
    if (!open && document.activeElement === body) button.focus()
    button.setAttribute('aria-expanded', String(open))
    body.hidden = !open
    if (open) render()
    else body.textContent = ''
  }
  button.append(icon('ChevronUp'))
  button.onclick = () => preserve(() => expand(!!body.hidden))

  function finish() {
    const expanded = !body.hidden
    text = ''
    if (expanded) expand(false)
    return expanded
  }
  function status(state: string) {
    if (state === activity) return
    activity = state
    if (!state) {
      window.clearInterval(timer)
      timer = undefined
      elapsed.textContent = ''
      finish()
      if (document.activeElement === button) field.focus()
    } else if (timer === undefined) {
      const start = performance.now()
      const tick = () => {
        const seconds = Math.floor((performance.now() - start) / 1000)
        elapsed.textContent =
          seconds < 60
            ? seconds + 's'
            : Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
      }
      tick()
      timer = window.setInterval(tick, 1000)
    }
    button.hidden = !state
    button.title = state + ' · Run time and model reasoning'
    label.textContent = state === 'Preparing tool' ? 'Preparing' : state
    if (!body.hidden) preserve(render)
  }

  return {
    status,
    finish,
    thinking(value: string) {
      text = value
      if (!body.hidden) preserve(render)
    },
  }
}

import { diffLines, type DiffLine } from './diff.ts'
import type { Change } from './notebook.ts'

const tags = { same: 'div', gap: 'div', added: 'ins', removed: 'del' }
// Fold a longer change to about this many lines, unless that hides very little.
const short = 12
const spare = 4
// A rough guess at how many letters fit on a line in a narrow chat.
const width = 45
const height = ({ text }: DiffLine) => Math.ceil(text.length / width) || 1

function drawLine({ kind, text, marks = [] }: DiffLine) {
  const row = document.createElement(tags[kind])
  row.className = 'diff-' + kind
  if (kind === 'gap') row.textContent = '⋯'
  let end = 0
  for (const [from, to] of marks) {
    if (from === to) continue
    const mark = document.createElement('mark')
    mark.textContent = text.slice(from, to)
    row.append(text.slice(end, from), mark)
    end = to
  }
  if (kind !== 'gap') row.append(text.slice(end) || '\n')
  return row
}

/** The changed lines of a text. Long ones start folded unless `full` is set. */
export function drawDiff(lines: DiffLine[], full = false) {
  const box = document.createElement('div')
  box.className = 'chat-diff'
  if (full || lines.reduce((sum, line) => sum + height(line), 0) <= short + spare) {
    box.append(...lines.map(drawLine))
    return box
  }
  let space = short
  const fold = lines.findIndex((line) => (space -= height(line)) < 0)
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'diff-more'
  function show(open: boolean) {
    // Leave at least one line. The style shortens it if it is very long.
    box.replaceChildren(...lines.slice(0, open ? undefined : Math.max(1, fold)).map(drawLine), more)
    box.classList.toggle('folded', !open)
    more.textContent = open ? 'Show less' : 'Show all'
    more.setAttribute('aria-expanded', String(open))
  }
  more.onclick = () => {
    show(more.getAttribute('aria-expanded') !== 'true')
    more.focus({ preventScroll: true })
  }
  show(false)
  return box
}

const count = (lines: DiffLine[], kind: DiffLine['kind']) =>
  lines.filter((line) => line.kind === kind).length

/** What the agent did to a note, in place of the arguments of its tool call. */
export function changeCard(change: Change, open: () => void) {
  const lines = changedLines(change)
  const card = document.createElement('section')
  card.className = 'chat-change'
  card.setAttribute('aria-label', 'Change to ' + change.path)
  card.innerHTML =
    '<header><span></span><button type="button"></button><small><ins></ins> <del></del></small></header>'
  const [label, name] = card.querySelectorAll<HTMLElement>('span, button')
  label.textContent = change.before ? 'Edited' : 'Created'
  name.textContent = change.path
  name.title = 'Open ' + change.path + ' at this change'
  name.onclick = open
  const added = count(lines, 'added'),
    removed = count(lines, 'removed')
  card.querySelector('ins')!.textContent = added ? '+' + added : ''
  card.querySelector('del')!.textContent = removed ? '−' + removed : ''
  card.append(drawDiff(lines))
  return card
}

// The transcript is drawn again for every search. Compare each pair of texts once.
const compared = new WeakMap<Change, DiffLine[]>()
export function changedLines(change: Change) {
  let lines = compared.get(change)
  if (!lines) compared.set(change, (lines = diffLines(change.before?.text ?? '', change.after)))
  return lines
}

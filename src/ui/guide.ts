import markdown from '../../docs/guide.md?raw'
import { touch } from '../core/config'
import { $, modal } from './ui'
import './styles/guide.css'

// The offline reader and the agent use exactly the same published chapters.
const chapters = new Map(
  markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const title = section.split('\n', 1)[0].trim()
      return [title, '## ' + section.trim()] as const
    }),
)
export const topics = [...chapters.keys()]
export function readGuide(topic?: string) {
  if (!topic) return markdown
  const chapter = chapters.get(topic)
  if (!chapter) throw new Error('Choose a topic from ' + topics.join(', '))
  return chapter
}

// A phone has no keys to press. Leave out the columns about them, and tables
// that are about nothing else.
function withoutKeys(content: HTMLElement) {
  for (const table of content.querySelectorAll('table')) {
    const { cells } = table.rows[0]
    const at = [...cells].findIndex(({ textContent }) => /^(Keys|Press)$/.test(textContent!))
    if (at < 0) continue
    if (cells.length < 3) table.remove()
    else for (const row of table.rows) row.cells[at].remove()
  }
}

export async function showGuide() {
  modal(
    'Editor guide',
    '<div id="guide"><nav aria-label="Guide topics"></nav><div id="chapter" tabindex="0"></div></div>',
  )
  const nav = $('#guide nav')
  const content = $('#chapter')
  const module = await import('../render/render').catch(() => null)
  if (!nav.isConnected) return
  if (!module) {
    content.textContent = markdown
    content.style.whiteSpace = 'pre-wrap'
    return
  }
  const render = module.renderer('')
  function display(topic: string) {
    for (const button of nav.querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(button.textContent === topic))
    content.innerHTML = render(readGuide(topic))
      .map((block) => block.html)
      .join('')
    if (touch()) withoutKeys(content)
    content.scrollTop = 0
  }
  const isKeys = (topic: string) => topic === 'Shortcuts'
  const order = touch() ? [...topics.filter((t) => !isKeys(t)), ...topics.filter(isKeys)] : topics
  for (const topic of order) {
    const button = document.createElement('button')
    button.textContent = topic
    button.onclick = () => display(topic)
    nav.append(button)
  }
  display(topics[0])
}

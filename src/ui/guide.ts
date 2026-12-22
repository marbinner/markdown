import markdown from '../../docs/guide.md?raw'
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
    content.scrollTop = 0
  }
  for (const topic of topics) {
    const button = document.createElement('button')
    button.textContent = topic
    button.onclick = () => display(topic)
    nav.append(button)
  }
  display(topics[0])
}

import { settings } from '../core/config'
import { describeModel, imageModel, listModels, type Model } from './models'

const terms = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean)

// Focus stays in the filter, as in the other pickers.
export function modelPanel(
  panel: HTMLElement,
  forImages: boolean,
  choose: (model: Model, forImages: boolean) => void,
) {
  const inUse = forImages ? imageModel() : settings.agent.model
  panel.insertAdjacentHTML(
    'beforeend',
    '<input type="search" role="combobox" aria-label="Filter models" aria-controls="chat-models" aria-expanded="true" aria-autocomplete="list" placeholder="Filter models…" autocomplete="off" spellcheck="false">' +
      '<p role="status">Loading models…</p>' +
      '<div id="chat-models" role="listbox" aria-label="Models"></div>',
  )
  const field = panel.querySelector('input')!
  const status = panel.querySelector('p')!
  const list = panel.querySelector<HTMLElement>('#chat-models')!
  let models: Model[] = []
  let matches: Model[] = []
  let index = 0

  function row(model: Model, i: number) {
    const button = document.createElement('button')
    button.type = 'button'
    button.role = 'option'
    button.tabIndex = -1
    button.id = 'chat-model-' + i
    button.title = model.id
    const name = document.createElement('span')
    name.textContent = model.name + (model.id === inUse ? ' · current' : '')
    const facts = document.createElement('small')
    facts.textContent = describeModel(model) + (model.images && !forImages ? ' · Reads images' : '')
    button.append(name, facts)
    button.onmousedown = (e) => e.preventDefault()
    button.onclick = () => choose(model, forImages)
    return button
  }
  function select(at: number) {
    list.children[index]?.setAttribute('aria-selected', 'false')
    index = (at + matches.length) % matches.length
    const button = list.children[index]
    button.setAttribute('aria-selected', 'true')
    field.setAttribute('aria-activedescendant', button.id)
    button.scrollIntoView({ block: 'nearest' })
  }
  function draw() {
    const words = terms(field.value)
    matches = models.filter(({ name, id }) => {
      const text = (name + ' ' + id).toLowerCase()
      return words.every((word) => text.includes(word))
    })
    list.replaceChildren(...matches.map(row))
    field.removeAttribute('aria-activedescendant')
    status.textContent = matches.length
      ? (forImages ? 'Only answers messages with images. ' : '') +
        'Prices are per million tokens read (in) and written (out).'
      : `No matches. To use a model that is not listed, set agent.${forImages ? 'imageModel' : 'model'} in config.json.`
    if (matches.length) select(0)
  }
  field.onkeydown = (event) => {
    if (event.isComposing || !matches.length) return
    if (event.key === 'ArrowDown') select(index + 1)
    else if (event.key === 'ArrowUp') select(index - 1)
    else if (event.key === 'Enter') choose(matches[index], forImages)
    else return
    event.preventDefault()
  }
  field.focus()
  void listModels()
    .then((all) => {
      const current = (model: Model) => Number(model.id === inUse)
      models = all.filter(({ images }) => images || !forImages).sort((a, b) => current(b) - current(a))
      field.oninput = draw
      draw()
    })
    .catch(() => {
      status.textContent =
        'Could not load the models from OpenRouter. Check your connection or try again later.'
    })
}

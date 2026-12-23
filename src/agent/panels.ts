import { saveSettings, settings } from '../core/config'
import { checkInstructions } from '../core/settings'
import { icon } from '../ui/icons'
import { message } from '../ui/ui'
import { systemPrompt } from './instructions'
import { modelPanel } from './modelPanel'
import { rememberLimits, type Model } from './models'
import type { Entry, Notebook } from './notebook'
import { amount, usageLabel, usageParts, usageStats } from './usage'

const titles = {
  usage: 'Chat usage',
  instructions: 'Agent instructions',
  model: 'Choose a model',
  'image-model': 'Choose a model for images',
}
export type Panel = keyof typeof titles
export const panelNames = Object.keys(titles) as Panel[]

// Keep the conversation mounted underneath so opening a panel never loses
// a draft, expanded tool result or scroll position.
export function chatPanels(
  root: HTMLElement,
  book: Notebook,
  log: Entry[],
  modelChosen: (model: Model, forImages: boolean) => void,
) {
  const main = root.querySelector<HTMLElement>('#chat-main')!
  const usage = root.querySelector<HTMLButtonElement>('#chat-usage')!
  const instructions = root.querySelector<HTMLButtonElement>('#chat-instructions')!
  const panel = document.createElement('section')
  panel.id = 'chat-panel'
  panel.hidden = true
  root.append(panel)
  let focus: HTMLElement | null = null

  function close() {
    main.inert = false
    panel.hidden = true
    panel.replaceChildren()
    const target =
      focus instanceof HTMLButtonElement
        ? (main.querySelector<HTMLElement>('#chat-key:not([hidden]) input') ??
          main.querySelector<HTMLElement>('textarea'))
        : focus
    target?.focus({ preventScroll: true })
  }
  function refresh() {
    const stats = usageStats(log)
    const [tokenLabel, price] = usageParts(stats)
    usage.firstElementChild!.textContent = tokenLabel
    usage.lastElementChild!.textContent = price
    const partial = stats.calls !== stats.counted || stats.calls !== stats.priced
    usage.title =
      usageLabel(stats, true) + (partial ? ' · Some calls came without numbers' : '') + ' · View usage'
    const details = panel.querySelector('dl')
    if (!details) return
    const { calls, summaries, input, cached, output, reasoning, tokens, cost, counted, priced, last } =
      stats
    details.replaceChildren()
    function row(name: string, value: number | string) {
      const term = document.createElement('dt')
      const data = document.createElement('dd')
      term.textContent = name
      data.textContent = value.toLocaleString('en-US')
      details!.append(term, data)
    }
    row('Model calls', calls)
    if (summaries) row('Compactions', summaries)
    row('Input tokens', counted || !calls ? input : '—')
    if (cached) row('From cache', cached)
    row('Output tokens', counted || !calls ? output : '—')
    if (reasoning) row('Of which reasoning', reasoning)
    row('Total tokens', counted || !calls ? tokens : '—')
    row('Reported cost', priced || !calls ? amount(cost, true) : '—')
    if (last?.totalTokens) row('Last call', last.totalTokens.toLocaleString('en-US') + ' tokens')
    if (last?.cost?.totalFromProvider) row('Last cost', amount(last.cost.total, true))
    panel.querySelector('p')!.textContent =
      (partial
        ? 'Partial totals. Token counts for ' +
          counted +
          ' of ' +
          calls +
          ' calls and costs for ' +
          priced +
          ' of ' +
          calls +
          '. '
        : '') +
      'This chat in this browser, including tool rounds and compaction. Clearing chat resets these totals.'
  }

  function choose(model: Model, forImages: boolean) {
    // The size comes first. A run that starts now would otherwise look it up again.
    rememberLimits(model)
    const { agent } = settings
    // The model of the chat needs no setting of its own.
    const imageModel = model.id === agent.model ? '' : model.id
    saveSettings({ agent: { ...agent, ...(forImages ? { imageModel } : { model: model.id }) } })
    close()
    modelChosen(model, forImages)
  }

  function show(which: Panel) {
    if (!panel.hidden) close()
    focus =
      document.activeElement instanceof HTMLElement && main.contains(document.activeElement)
        ? document.activeElement
        : null
    main.inert = true
    panel.hidden = false
    root.scrollTop = 0
    panel.innerHTML =
      '<div><strong></strong><button type="button" title="Back to chat · Esc" aria-label="Back to chat"></button></div>'
    const back = panel.querySelector('button')!
    back.append(icon('X'))
    back.onclick = close
    panel.querySelector('strong')!.textContent = titles[which]
    if (which === 'model' || which === 'image-model')
      return modelPanel(panel, which === 'image-model', choose)
    if (which === 'usage') {
      panel.insertAdjacentHTML('beforeend', '<dl></dl><p></p>')
      refresh()
      back.focus()
      return
    }
    panel.insertAdjacentHTML(
      'beforeend',
      '<form><textarea aria-label="Agent instructions" placeholder="Keep replies brief. Preserve my notation. Prefer small edits."></textarea>' +
        '<details><summary>Full system prompt</summary><pre></pre></details>' +
        '<p>Saved in this browser. Applies from the next run.</p>' +
        '<button class="accent" type="submit" title="Ctrl or Cmd S">Save instructions</button></form>',
    )
    const field = panel.querySelector('textarea')!
    const full = panel.querySelector('details')!
    const preview = () => {
      if (full.open) full.querySelector('pre')!.textContent = systemPrompt(book, field.value)
    }
    field.value = settings.agent.instructions
    field.oninput = preview
    full.ontoggle = preview
    field.focus()
    panel.querySelector('form')!.onsubmit = (event) => {
      event.preventDefault()
      try {
        checkInstructions(field.value)
        saveSettings({ agent: { ...settings.agent, instructions: field.value } })
        close()
      } catch (e) {
        panel.querySelector('p')!.textContent = message(e)
      }
    }
  }
  panel.onkeydown = (event) => {
    if (event.isComposing) return
    if (event.key === 'Escape') close()
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')
      panel.querySelector('form')?.requestSubmit()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  instructions.append(icon('Settings'))
  instructions.onclick = () => show('instructions')
  usage.onclick = () => show('usage')
  refresh()
  return {
    refresh,
    show,
    close,
    get active() {
      return !panel.hidden
    },
  }
}

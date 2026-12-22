import { amount } from './usage.ts'
import { modelId } from '../core/settings.ts'

/** What a run needs to know about a model. Sizes are in tokens. */
export type Limits = { id: string; context: number; output?: number }
/** Prices are in dollars per million tokens. They are missing if they vary. */
export type Model = Limits & { name: string; tools: boolean; input?: number; reply?: number }

const url = 'https://openrouter.ai/api/v1/models'
const standard: Limits = { id: 'deepseek/deepseek-v4.1-flash-1214', context: 1048576 }
// Assume little of a model that nobody can look up. Notes then get summarized
// early, which is better than a request that the model refuses.
const cautious = 32768
// The instructions and tools need most of a smaller window.
const smallest = 16384

const size = (value: unknown) => (typeof value === 'number' && value > 0 ? value : undefined)
// OpenRouter sends prices per token as text, and -1 for routers without a fixed price.
function price(value: unknown) {
  const perToken = typeof value === 'string' && value ? Number(value) : NaN
  return perToken >= 0 ? Number((perToken * 1e6).toFixed(4)) : undefined
}

/** Read https://openrouter.ai/docs/guides/overview/models. Skip entries that make no sense. */
export function parseModels(body: any): Model[] {
  if (!Array.isArray(body?.data)) throw new Error('OpenRouter sent a list this editor cannot read.')
  return body.data.flatMap((entry: any): Model[] => {
    const { id, name, pricing, top_provider: provider, supported_parameters: parameters } = entry ?? {}
    const context = size(provider?.context_length) ?? size(entry?.context_length)
    if (typeof id !== 'string' || !modelId.test(id) || !context) return []
    return [
      {
        id,
        name: typeof name === 'string' && name ? name : id,
        context,
        output: size(provider?.max_completion_tokens),
        tools: Array.isArray(parameters) && parameters.includes('tools'),
        input: price(pricing?.prompt),
        reply: price(pricing?.completion),
      },
    ]
  })
}

async function fetchModels(timeout: number) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) })
  if (!response.ok) throw new Error('OpenRouter answered with status ' + response.status + '.')
  return parseModels(await response.json())
}

/** The models that can work with notes, straight from OpenRouter. */
export async function listModels() {
  const models = await fetchModels(20000)
  return models.filter(({ tools, context }) => tools && context >= smallest)
}

// Keep the size of the chosen model next to the settings, tied to its ID. A model
// typed into config.json later can never inherit the size of another one.
const key = 'folio:' + import.meta.env?.BASE_URL + 'model'

export function rememberLimits({ id, context, output }: Limits) {
  try {
    localStorage.setItem(key, JSON.stringify({ id, context, output }))
  } catch {
    // It can be looked up again.
  }
}

function remembered(id: string): Limits | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (saved?.id === id && size(saved.context))
      return { id, context: saved.context, output: size(saved.output) }
  } catch {
    // Look it up instead.
  }
  return undefined
}

/** The size of any model, including one set by hand. */
export async function modelLimits(id: string): Promise<Limits> {
  if (id === standard.id) return standard
  const saved = remembered(id)
  if (saved) return saved
  try {
    const models = await fetchModels(5000)
    // Variants such as ":nitro" are not listed. They share the size of the plain model.
    const found =
      models.find((model) => model.id === id) ?? models.find((model) => model.id === id.split(':')[0])
    if (found) {
      const limits = { id, context: found.context, output: found.output }
      rememberLimits(limits)
      return limits
    }
  } catch {
    // Offline or refused. Try again before the next run.
  }
  return { id, context: cautious }
}

const tokens = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 0 })
export function describeModel({ context, input, reply }: Model) {
  const cost =
    input === undefined || reply === undefined
      ? 'Price varies'
      : input || reply
        ? amount(input) + ' in · ' + amount(reply) + ' out'
        : 'Free'
  return tokens.format(context) + ' context · ' + cost
}

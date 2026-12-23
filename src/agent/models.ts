import { amount } from './usage.ts'
import { settings } from '../core/config.ts'
import { modelId } from '../core/settings.ts'

/** What a run needs to know about a model. Sizes are in tokens. */
export type Limits = {
  id: string
  /** What people call it, if that is known. */
  name?: string
  context: number
  /** The longest reply. */
  output?: number
  /** Whether that holds for all providers of the model. The list of models names one of them. */
  surveyed?: boolean
  /** Whether it reads images. Missing if nobody knows. */
  images?: boolean
}
/** Prices are in dollars per million tokens. They are missing if they vary. */
export type Model = Limits & { name: string; tools: boolean; input?: number; reply?: number }

const url = 'https://openrouter.ai/api/v1/models'
const standard: Limits = { id: 'deepseek/deepseek-v4.1-flash-1214', context: 1048576 }
// Assume little of a model that nobody can look up. Notes then get summarized
// early, which is better than a request that the model refuses.
const cautious = 32768
// The instructions and tools need most of a smaller window.
const smallest = 16384

/** Room for much thinking and a long note. Nobody has to wait for more than that, or pay for it. */
export const longestReply = 32768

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
    const inputs = entry?.architecture?.input_modalities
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
        ...(Array.isArray(inputs) && { images: inputs.includes('image') }),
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

/** What answers messages with images. It is the usual model unless someone chose another one. */
export const imageModel = () => settings.agent.imageModel || settings.agent.model

// Keep what is known of the chosen models next to the settings, tied to their
// IDs. A model typed into config.json later can never inherit the size of
// another one. Earlier versions saved a single model.
const key = 'folio:' + import.meta.env?.BASE_URL + 'model'

function saved(): Limits[] {
  try {
    return [JSON.parse(localStorage.getItem(key) ?? '[]')].flat()
  } catch {
    return [] // Look them up instead.
  }
}

export function rememberLimits({ id, name, context, output, surveyed, images }: Limits) {
  const others = saved().filter((model) => model?.id !== id)
  try {
    const models = [{ id, name, context, output, surveyed, images }, ...others]
    localStorage.setItem(key, JSON.stringify(models.slice(0, 4)))
  } catch {
    // It can be looked up again.
  }
}

function remembered(id: string): Limits | undefined {
  const found = saved().find((model) => model?.id === id)
  if (!found || !size(found.context)) return
  const { name, context, output, surveyed, images } = found
  return {
    id,
    ...(typeof name === 'string' && { name }),
    context,
    output: size(output),
    ...(surveyed === true && { surveyed }),
    ...(typeof images === 'boolean' && { images }),
  }
}

async function lookUp(id: string, images: boolean): Promise<Limits> {
  const known = remembered(id) ?? (id === standard.id ? standard : undefined)
  if (known && (!images || known.images !== undefined)) return known
  try {
    const models = await fetchModels(5000)
    // Variants such as ":nitro" are not listed. They share the size of the plain model.
    const found =
      models.find((model) => model.id === id) ?? models.find((model) => model.id === id.split(':')[0])
    if (found) {
      rememberLimits({ ...found, id })
      return remembered(id) ?? { ...found, id }
    }
  } catch {
    // Offline or refused. Try again before the next run.
  }
  return known ?? { id, context: cautious }
}

/**
 * The list has the limit of a single provider, which can be a small part of what
 * the others allow. Read https://openrouter.ai/docs/api/api-reference/endpoints/list-endpoints.
 */
async function survey(limits: Limits): Promise<Limits> {
  const { id, output, surveyed } = limits
  if (surveyed || !output || output >= longestReply) return limits
  try {
    const response = await fetch(url + '/' + id + '/endpoints', { signal: AbortSignal.timeout(2000) })
    const all: any[] = (await response.json()).data.endpoints
    // The agent cannot use the others, however long their replies are.
    const able = all.filter((provider) => provider?.supported_parameters?.includes('tools'))
    const providers = able.length ? able : all
    const outputs = providers.map((provider) => size(provider?.max_completion_tokens))
    // One without a limit, or an alias without providers of its own, sets none.
    const known = outputs.length && outputs.every((value) => value !== undefined)
    const found = { ...limits, output: known ? Math.max(...outputs) : undefined, surveyed: true }
    rememberLimits(found)
    return found
  } catch {
    return limits // Try again before the next run.
  }
}

/** The size of any model, including one set by hand, and with `images` also whether it reads them. */
export const modelLimits = async (id: string, images = false) => survey(await lookUp(id, images))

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

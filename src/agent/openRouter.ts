import {
  createAssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type TranscriptContext,
} from '@earendil-works/pi-ai'
import { streamSimple } from '@earendil-works/pi-ai/api/openai-completions'
import { longestReply, type Limits } from './models.ts'

type ChatModel = Model<'openai-completions'>

export function openRouter({ id, context, output = Infinity }: Limits, images: boolean): ChatModel {
  return {
    id,
    name: id,
    provider: 'openrouter',
    api: 'openai-completions',
    baseUrl: 'https://openrouter.ai/api/v1',
    // Pi replaces the images in a conversation by a remark for all other models.
    input: images ? ['text', 'image'] : ['text'],
    reasoning: false,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: context,
    // Thinking counts, and so does a note that the agent writes. OpenRouter only
    // asks providers that allow this much. Leave most of a small window to notes.
    maxTokens: Math.floor(Math.min(output, longestReply, Math.max(8192, context / 4))),
    compat: {
      maxTokensField: 'max_tokens',
      supportsDeveloperRole: false,
      supportsStore: false,
      supportsStrictMode: false,
      openRouterRouting: { require_parameters: true },
    },
  }
}

/**
 * How long a reply may be after OpenRouter turned down the usual one. That could
 * cost more than the credit left, or be more than any provider allows by now.
 */
function shorter(error = '') {
  const [, tokens] = /^402\b.*can only afford (\d+)/s.exec(error) ?? []
  if (tokens) return Number(tokens)
  return /^404\b.*No endpoints found/s.test(error) && !/image/i.test(error) ? 8192 : 0
}

/** Ask the model, and once more for a shorter reply if the usual one is not possible. */
export function streamReply(model: ChatModel, context: TranscriptContext, options: SimpleStreamOptions) {
  const reply = createAssistantMessageEventStream()
  async function run(maxTokens: number, again: boolean) {
    for await (const event of streamSimple(model, context, { ...options, maxTokens })) {
      const possible = event.type === 'error' && again ? shorter(event.error.errorMessage) : 0
      if (possible >= 1024 && possible < maxTokens) return run(possible, false)
      reply.push(event)
    }
  }
  void run(options.maxTokens ?? model.maxTokens, true)
  return reply
}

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

/** OpenRouter turns down a reply that could cost more than the credit left, and tells what it allows. */
function affordable(error = '') {
  const [, tokens] = /^402\b.*can only afford (\d+)/s.exec(error) ?? []
  return Number(tokens ?? 0)
}

/** Ask the model. With little credit left, ask again for a reply as long as that allows. */
export function streamReply(model: ChatModel, context: TranscriptContext, options: SimpleStreamOptions) {
  const reply = createAssistantMessageEventStream()
  async function run(maxTokens: number, again: boolean) {
    for await (const event of streamSimple(model, context, { ...options, maxTokens })) {
      const enough = event.type === 'error' && again ? affordable(event.error.errorMessage) : 0
      if (enough >= 1024 && enough < maxTokens) return run(enough, false)
      reply.push(event)
    }
  }
  void run(options.maxTokens ?? model.maxTokens, true)
  return reply
}

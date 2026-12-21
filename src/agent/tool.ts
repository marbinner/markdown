import type { Schema, Static } from '@earendil-works/pi-schema'
import type { AgentTool } from '@earendil-works/pi-agent-core'

export function tool<S extends Schema>(
  name: string,
  description: string,
  parameters: S,
  run: (args: Static<S>) => string | Promise<string>,
): AgentTool<S> {
  return {
    name,
    label: name,
    description,
    parameters,
    async execute(_id, args, signal) {
      signal?.throwIfAborted()
      const text = await run(args)
      return { content: [{ type: 'text', text }], details: undefined }
    },
  }
}

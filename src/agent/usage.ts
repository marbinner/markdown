import type { Usage } from '@earendil-works/pi-ai'
import type { Entry } from './notebook'

/** What the provider reported for each call behind an entry. */
export function callsOf(entry: Entry): (Usage | undefined)[] {
  switch (entry.kind) {
    case 'message':
      return entry.message.role === 'assistant' ? [entry.message.usage] : []
    case 'summary':
    case 'failedSummary':
      return [entry.usage]
    case 'photo':
    case 'voice':
      return entry.usage
    default:
      return []
  }
}

export function usageStats(log: Entry[]) {
  const usages = log.flatMap(callsOf)
  const summaries = log.filter(({ kind }) => kind === 'summary' || kind === 'failedSummary').length
  let tokens = 0,
    input = 0,
    output = 0,
    cached = 0,
    reasoning = 0
  let cost = 0,
    priced = 0,
    counted = 0
  for (const usage of usages) {
    if (!usage) continue
    // Cache reads and writes are separated from input by Pi. Reasoning is
    // already part of output. Count both subsets only once in the total.
    if (usage.totalTokens > 0) {
      counted++
      tokens += usage.totalTokens
      input += usage.input + usage.cacheRead + usage.cacheWrite
      cached += usage.cacheRead
      output += usage.output
      reasoning += usage.reasoning ?? 0
    }
    if (usage.cost?.totalFromProvider) {
      cost += usage.cost.total
      priced++
    }
  }
  const [calls, last] = [usages.length, usages.at(-1)]
  return { calls, summaries, tokens, input, cached, output, reasoning, cost, priced, counted, last }
}

const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
export function amount(cost: number, full = false) {
  if (cost > 0 && cost < (full ? 1e-10 : 1e-4)) return full ? '<$0.0000000001' : '<$0.0001'
  return (
    '$' +
    cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: full ? 10 : 4 })
  )
}
export function usageParts(stats: ReturnType<typeof usageStats>, full = false) {
  const { calls, tokens, cost, counted, priced } = stats
  const n = full ? tokens.toLocaleString('en-US') : compactNumber.format(tokens)
  const total = counted === calls ? n : counted ? n + '+' : '—'
  const price = amount(cost, full)
  const billed = priced === calls ? price : priced ? price + '+' : '—'
  return [total + ' tokens', billed] as const
}
export function usageLabel(stats: ReturnType<typeof usageStats>, full = false) {
  return usageParts(stats, full).join(' · ')
}

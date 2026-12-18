import type { Usage } from '@earendil-works/pi-ai'
import type { Entry } from './notebook'

export function usageStats(log: Entry[]) {
  let calls = 0,
    summaries = 0,
    tokens = 0,
    input = 0,
    output = 0,
    cached = 0,
    reasoning = 0
  let cost = 0,
    priced = 0,
    counted = 0
  let last: Usage | undefined
  for (const entry of log) {
    if (entry.kind === 'message' && entry.message.role === 'assistant') last = entry.message.usage
    else if (entry.kind === 'summary' || entry.kind === 'failedSummary') {
      last = entry.usage
      summaries++
    } else continue
    calls++
    if (!last) continue
    // Cache reads and writes are separated from input by Pi. Reasoning is
    // already part of output. Count both subsets only once in the total.
    if (last.totalTokens > 0) {
      counted++
      tokens += last.totalTokens
      input += last.input + last.cacheRead + last.cacheWrite
      cached += last.cacheRead
      output += last.output
      reasoning += last.reasoning ?? 0
    }
    if (last.cost?.totalFromProvider) {
      cost += last.cost.total
      priced++
    }
  }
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
  const total = counted === calls ? n : counted ? '≥' + n : '—'
  const price = amount(cost, full)
  const billed = priced === calls ? price : priced ? price + '+' : '—'
  return [total + ' tokens', billed] as const
}
export function usageLabel(stats: ReturnType<typeof usageStats>, full = false) {
  return usageParts(stats, full).join(' · ')
}

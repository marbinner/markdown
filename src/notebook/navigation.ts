// Location history is independent of the most-recently-used list. A new
// branch discards forward jumps. Each location records a source offset.
export type Location = { path: string; offset: number }
export function navigation() {
  const back: Location[] = []
  const forward: Location[] = []
  function push(stack: Location[], point: Location) {
    const last = stack.at(-1)
    if (last?.path === point.path && last.offset === point.offset) return
    stack.push(point)
    if (stack.length > 100) stack.shift()
  }
  return {
    canGoBack: () => back.length > 0,
    leave(point: Location) {
      forward.length = 0
      push(back, point)
    },
    jump(direction: -1 | 1, current: Location, exists: (path: string) => boolean) {
      const from = direction === -1 ? back : forward
      while (from.length) {
        const point = from.pop()!
        if (!exists(point.path) || (point.path === current.path && point.offset === current.offset))
          continue
        push(direction === -1 ? forward : back, current)
        return point
      }
      return undefined
    },
    move(path: string, destination?: string) {
      for (const stack of [back, forward])
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].path !== path) continue
          if (destination) stack[i].path = destination
          else stack.splice(i, 1)
        }
    },
  }
}

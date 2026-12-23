import { expect, test, type Page } from '@playwright/test'
import { open, put } from './typing'

type Box = { x: number; y: number; width: number; height: number }
type Point = { x: number; y: number }

/** The boxes and arrows of the diagram on the page. */
function drawn(page: Page) {
  return page.locator('img.diagram').evaluate((img: HTMLImageElement) => {
    const source = decodeURIComponent(img.src.slice(img.src.indexOf(',') + 1))
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml')
    const number = (el: Element, name: string) => Number(el.getAttribute(name))
    const boxes = Array.from(svg.querySelectorAll('.node'), (node) => {
      const rect = node.querySelector('rect')!
      const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => number(rect, name))
      return [node.getAttribute('data-id')!, { x, y, width, height }] as const
    })
    const arrows = Array.from(svg.querySelectorAll('.edge'), (edge) => {
      const points = edge.getAttribute('points')!.split(' ')
      const name = edge.getAttribute('data-from')! + edge.getAttribute('data-to')
      return [
        name,
        points.map((point) => point.split(',').map(Number)).map(([x, y]) => ({ x, y })),
      ] as const
    })
    return { boxes: Object.fromEntries(boxes), arrows: Object.fromEntries(arrows) }
  })
}
/** Whether an arrow of straight lines runs through a box. */
const crosses = (arrow: Point[], { x, y, width, height }: Box) =>
  arrow.slice(1).some((to, i) => {
    const from = arrow[i]
    return (
      Math.max(from.x, to.x) > x &&
      Math.min(from.x, to.x) < x + width &&
      Math.max(from.y, to.y) > y &&
      Math.min(from.y, to.y) < y + height
    )
  })

for (const direction of ['LR', 'TD', 'RL', 'BT'])
  test(`an arrow that skips a step goes around the box between, ${direction}`, async ({ page }) => {
    await open(page)
    await put(
      page,
      `\`\`\`mermaid\nflowchart ${direction}\n  A[Bounded] --> B[Weakly convergent]\n  B --> C[Convergent]\n  A --> C\n\`\`\`\n\n‸End`,
    )
    await expect(page.locator('img.diagram')).toBeVisible()
    const { boxes, arrows } = await drawn(page)
    expect(Object.keys(arrows).sort()).toEqual(['AB', 'AC', 'BC'])
    expect(crosses(arrows.AC, boxes.B)).toBe(false)
  })

test('arrows from two boxes that skip a step go around the box between, too', async ({ page }) => {
  await open(page)
  const steps = ['A --> C', 'A --> D', 'B --> C', 'B --> D', 'C --> D', 'C --> E']
  await put(page, `\`\`\`mermaid\nflowchart TD\n  ${steps.join('\n  ')}\n\`\`\`\n\n‸End`)
  await expect(page.locator('img.diagram')).toBeVisible()
  const { boxes, arrows } = await drawn(page)
  for (const arrow of [arrows.AD, arrows.BD]) expect(crosses(arrow, boxes.C)).toBe(false)
})

test('arrows to boxes side by side leave as one', async ({ page }) => {
  await open(page)
  await put(page, '```mermaid\nflowchart TD\n  A --> B\n  A --> C\n  A --> D\n```\n\n‸End')
  await expect(page.locator('img.diagram')).toBeVisible()
  const { arrows } = await drawn(page)
  expect(arrows.AC[0]).toEqual(arrows.AB[0])
  expect(arrows.AD[0]).toEqual(arrows.AB[0])
})

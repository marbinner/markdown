import assert from 'node:assert/strict'
import { test } from 'node:test'
import { imageSize } from '../src/render/images.ts'
import { renderer } from '../src/render/render.ts'

const image = 'data:image/png;base64,iVBORw0KGgo='
const html = (markdown: string) =>
  renderer('')(markdown)
    .map((block) => block.html)
    .join('')

test('a width after the description sizes an image and stays out of the description', () => {
  assert.deepEqual(imageSize('Plot|400'), { alt: 'Plot', width: 400 })
  assert.deepEqual(imageSize('Plot | 400x300'), { alt: 'Plot', width: 400 })
  assert.deepEqual(imageSize('|80'), { alt: '', width: 80 })
  assert.deepEqual(imageSize('The set {x | x > 0}'), { alt: 'The set {x | x > 0}', width: undefined })
  assert.deepEqual(imageSize('Plot|0'), { alt: 'Plot', width: undefined })
  assert.match(html(`![Plot|400](${image})`), /^<p><img src="data:[^"]+" alt="Plot" width="400"><\/p>/)
  assert.match(html(`![Plot](${image})`), /^<p><img src="data:[^"]+" alt="Plot"><\/p>/)
  assert.match(html('![Plot|400](https://example.org/a.png)'), /\[Image: Plot\]/)
})

test('a table needs an escaped bar before the width', () => {
  assert.match(html(`| a |\n| - |\n| ![Plot\\|90](${image}) |`), /alt="Plot" width="90"/)
})

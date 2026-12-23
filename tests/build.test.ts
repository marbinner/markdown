import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { diagramArrows, policy } from '../vite.config.ts'
import { signInService } from '../worker/public.ts'

/** The hosts that the page may talk to in a build with this address for sign-in. */
function hosts(address?: string) {
  const plugin = policy() as any
  plugin.configResolved({ env: { VITE_AUTH_URL: address } })
  const [{ attrs }] = plugin.transformIndexHtml()
  return attrs.content.match(/connect-src ([^;]*)/)[1].match(/https:\S+/g)
}

test('the page may only talk to GitHub, OpenRouter and the sign-in of its own site', () => {
  const services = ['https://api.github.com', 'https://openrouter.ai']
  assert.deepEqual(hosts('https://auth.example.org/'), [...services, 'https://auth.example.org'])
  // Without an address, or with an empty variable on GitHub.
  for (const address of [undefined, '']) assert.deepEqual(hosts(address), [...services, signInService])
})

test('the build stops when the diagrams come from a version that it does not know', () => {
  const { transform } = diagramArrows() as any
  const id = '/node_modules/beautiful-mermaid/dist/index.js'
  const context = {
    error(message: string) {
      throw new Error(message)
    },
  }
  const code = readFileSync(new URL('..' + id, import.meta.url), 'utf8')
  assert.equal(transform.call(context, code, id).match(/ if \(passing\(/g).length, 2)
  assert.throws(() => transform.call(context, 'export {}', id), /beautiful-mermaid has changed/)
  assert.equal(transform.call(context, code, '/src/app.ts'), undefined)
})

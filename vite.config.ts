import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'

// For problem reports. The last commit that changed the app, so that the same
// app always gives the same files.
function version() {
  const app = [
    'src',
    'public',
    'scripts',
    'docs/guide.md',
    'index.html',
    'package-lock.json',
    'vite.config.ts',
  ]
  try {
    const log = execFileSync('git', ['log', '-1', '--format=%H %ct', '--', ...app], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const [commit, time] = log.trim().split(' ')
    return commit.slice(0, 8) + ' from ' + new Date(Number(time) * 1000).toISOString().slice(0, 10)
  } catch {
    return 'unknown'
  }
}

export default defineConfig({
  base: process.env.VITE_BASE || '/markdown/',
  define: { __VERSION__: JSON.stringify(version()) },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'languages',
              priority: 5,
              includeDependenciesRecursively: false,
              test: /node_modules\/(?:@codemirror\/lang-(?:markdown|javascript|css|html)|@lezer\/(?:markdown|html|javascript|css))/,
            },
            {
              name: 'codemirror',
              test: /node_modules\/(?:@codemirror\/(?!lang-|legacy-modes)[^/]+|@lezer\/(?:common|highlight|lr)|@marijn|style-mod|w3c-keyname|crelt)\//,
            },
            // Cache the provider SDK independently from our agent runtime.
            { name: 'provider', test: /node_modules\/openai\// },
            { name: 'vim', test: /node_modules\/@replit\// },
          ],
        },
      },
    },
  },
})

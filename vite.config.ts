import { execFileSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import { signInService } from './worker/public.ts'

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

/**
 * A second wall around the notes and keys. Should text from somewhere else ever
 * end up in the page as code, it cannot run or send anything away. The dev
 * server needs more than this allows.
 */
export function policy(): Plugin {
  let signIn = ''
  return {
    name: 'policy',
    apply: 'build',
    configResolved({ env }) {
      signIn = new URL(env.VITE_AUTH_URL || signInService).origin
    },
    transformIndexHtml() {
      const content = [
        "default-src 'none'",
        "script-src 'self'",
        // The editor and KaTeX set styles in the page.
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        // Voice messages.
        'media-src blob: data:',
        `connect-src 'self' data: https://api.github.com https://openrouter.ai ${signIn}`,
        "worker-src 'self'",
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ')
      const attrs = { 'http-equiv': 'Content-Security-Policy', content }
      return [{ tag: 'meta', attrs, injectTo: 'head-prepend' }]
    },
  }
}

/**
 * beautiful-mermaid draws the arrows from or to one box as a bundle that turns
 * only once. If they pass another box on the way, they can run behind it. The
 * layout has found a way around by then, so leave those arrows as they are.
 */
export function diagramArrows(): Plugin {
  const bundle = /const (?:targets|sources) = forward\.map\(.*\);/g
  const passing = `
function passing(arrows, boxes, isHorizontal) {
  const span = ({ x, y, width, height }) => isHorizontal ? [x, x + width] : [y, y + height];
  const ends = boxes.filter(({ id }) => arrows.some(({ source, target }) => id === source || id === target)).map(span);
  const from = Math.min(...ends.map(([, end]) => end));
  const to = Math.max(...ends.map(([start]) => start));
  return boxes.map(span).some(([start, end]) => from < start && end < to);
}`
  return {
    name: 'diagram-arrows',
    transform(code, id) {
      if (!/beautiful-mermaid\/dist\/index\.js/.test(id)) return
      if (code.match(bundle)?.length !== 2)
        this.error('beautiful-mermaid has changed. See whether an arrow still hides behind a box.')
      return code.replace(bundle, '$& if (passing(forward, nodes, isHorizontal)) continue;') + passing
    },
  }
}

export default defineConfig({
  base: process.env.VITE_BASE || '/markdown/',
  define: { __VERSION__: JSON.stringify(version()) },
  plugins: [policy()],
  // Diagrams are drawn in a worker. The dev server prepares packages on their own.
  worker: { plugins: () => [diagramArrows()] },
  optimizeDeps: { rolldownOptions: { plugins: [diagramArrows()] } },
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

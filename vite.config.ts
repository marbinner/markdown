import { defineConfig } from 'vite'
export default defineConfig({
  base: process.env.VITE_BASE || '/markdown/',
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'languages',
              priority: 5,
              includeDependenciesRecursively: false,
              test: /node_modules\/(?:@codemirror\/lang-|@lezer\/(?:markdown|html|javascript|css))/,
            },
            {
              name: 'codemirror',
              test: /node_modules\/(?:@codemirror|@lezer|@marijn|style-mod|w3c-keyname|crelt)\//,
            },
            { name: 'vim', test: /node_modules\/@replit\// },
          ],
        },
      },
    },
  },
})

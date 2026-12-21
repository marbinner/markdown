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

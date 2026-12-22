import { registerHooks } from 'node:module'

// Let unit tests load the same modules as the browser build. Vite resolves
// imports without an extension and turns stylesheets into side effects.
registerHooks({
  resolve(specifier, context, next) {
    if (/\.css(\?inline)?$/.test(specifier))
      return { url: 'data:text/javascript,export default ""', shortCircuit: true }
    if (!specifier.startsWith('.')) return next(specifier, context)
    for (const suffix of ['', '.ts', '/index.ts']) {
      try {
        return next(specifier + suffix, context)
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException
        if (code !== 'ERR_MODULE_NOT_FOUND' && code !== 'ERR_UNSUPPORTED_DIR_IMPORT') throw error
      }
    }
    return next(specifier, context)
  },
})

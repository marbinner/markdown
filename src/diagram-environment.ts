// ELK's bundled transport otherwise claims the outer Worker's onmessage.
// Select its in-process adapter before importing the layout library.
Object.defineProperty(globalThis, 'document', { value: null })
Object.defineProperty(globalThis, 'self', { value: globalThis, writable: true })

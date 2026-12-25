import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'

// Cache this build's public assets only. Notes, API responses and OAuth
// callbacks must never be copied into the app's static cache. The system has its
// own copy of the icons in app/, and the pictures there are only for installing.
const files = (await readdir('dist', { recursive: true }))
  .filter(
    (f) =>
      /\.(html|css|js|woff2|svg|png|webmanifest)$/.test(f) && f !== 'sw.js' && !f.startsWith('app/'),
  )
  .sort()
const digest = createHash('sha256')
const worker = await readFile('scripts/sw.js', 'utf8')
digest.update(worker)
for (const file of files) digest.update(file).update(await readFile('dist/' + file))
const version = digest.digest('hex').slice(0, 16)
await writeFile('dist/sw.js', `const version='${version}', files=${JSON.stringify(files)};\n${worker}`)
console.log('Precached', files.length, 'public app assets for offline use')

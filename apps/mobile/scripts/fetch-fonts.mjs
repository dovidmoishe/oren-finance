/**
 * Downloads Cabinet Grotesk from Fontshare into assets/fonts.
 *
 * Its licence (ITF Free Font License) allows embedding it in the app but not redistributing
 * the files, so they stay out of this public repo and every install fetches them instead.
 * Runs on postinstall; does nothing when the files are already there.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SOURCE = 'https://api.fontshare.com/v2/fonts/download/cabinet-grotesk'
const WEIGHTS = ['Medium', 'Bold', 'Extrabold']
const target = join(import.meta.dirname, '..', 'assets', 'fonts')
const files = WEIGHTS.map((weight) => `CabinetGrotesk-${weight}.ttf`)

if (files.every((file) => existsSync(join(target, file)))) process.exit(0)

const response = await fetch(SOURCE)
if (!response.ok) {
  console.error(`fetch-fonts: Fontshare answered ${response.status}; Cabinet Grotesk is needed to build the app.`)
  process.exit(1)
}
const work = mkdtempSync(join(tmpdir(), 'cabinet-'))
try {
  const zip = join(work, 'cabinet.zip')
  writeFileSync(zip, Buffer.from(await response.arrayBuffer()))
  execFileSync('unzip', ['-q', '-j', zip, ...files.map((file) => `*/WEB/fonts/${file}`), '-d', work])
  for (const file of files) copyFileSync(join(work, file), join(target, file))
  console.log(`fetch-fonts: saved ${files.join(', ')}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}

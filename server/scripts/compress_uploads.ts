/**
 * Shrinks images uploaded before the size cap existed.
 *
 * New uploads are handled as they arrive, so this exists only for the backlog.
 * It is a plain script rather than an ace command because `@adonisjs/ace`
 * cannot load project commands on this Node version — its `jsonschema`
 * dependency throws "Invalid URL" validating any command's metadata, including
 * the one `make:command` generates.
 *
 * Run it against the build, where the import map resolves and no TypeScript
 * loader is needed:
 *
 *   cd build
 *   node scripts/compress_uploads.js <uploads-dir>          # report only
 *   node scripts/compress_uploads.js <uploads-dir> --apply  # rewrite
 *
 * The directory is an argument rather than read from config, so the script
 * needs no application boot and can be pointed at a backup copy first. It
 * defaults to $UPLOADS_DIR when one is set.
 *
 * Reporting is the default on purpose: this rewrites files in place, and the
 * uploads directory is the one place in this app holding data that is not in
 * the database, and therefore not in a database backup.
 */
import { readdir, stat } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { RESIZABLE_EXTNAMES, MAX_EDGE, shrinkStoredImage } from '#services/image_service'
import { Jimp } from 'jimp'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const directory = args.find((a) => !a.startsWith('--')) ?? process.env.UPLOADS_DIR

if (!directory) {
  console.error('Usage: node scripts/compress_uploads.js <uploads-dir> [--apply]')
  process.exit(1)
}

function human(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)}MB`
    : `${Math.round(bytes / 1024)}KB`
}

const entries = await readdir(directory).catch(() => {
  console.error(`Cannot read ${directory}`)
  process.exit(1)
})

/** Everything else in here — GIFs, WebP, and the document attachments that
 *  share this directory — is left alone. */
const candidates = entries.filter((name) =>
  RESIZABLE_EXTNAMES.includes(extname(name).toLowerCase())
)

console.log(
  `${directory}: ${candidates.length} image(s) to consider` +
    (apply ? '' : '  [reporting only — pass --apply to rewrite]')
)

let count = 0
let saved = 0

for (const name of candidates) {
  const path = join(directory, name)

  if (!apply) {
    /**
     * A dry run still has to decode each file to know whether it is over the
     * cap, but must not write. This is the same test the real path applies, so
     * the report cannot disagree with what --apply would do.
     */
    try {
      const image = await Jimp.read(path)
      if (image.bitmap.width > MAX_EDGE || image.bitmap.height > MAX_EDGE) {
        count++
        const size = (await stat(path)).size
        console.log(`  would shrink ${name} — ${image.bitmap.width}x${image.bitmap.height}, ${human(size)}`)
      }
    } catch {
      console.log(`  cannot read ${name}, would skip`)
    }
    continue
  }

  const result = await shrinkStoredImage(path)
  if (result.changed) {
    count++
    saved += result.before - result.after
    console.log(
      `  ${name} — ${human(result.before)} -> ${human(result.after)} ` +
        `(${result.width}x${result.height})`
    )
  }
}

console.log(
  apply
    ? `\nRewrote ${count} of ${candidates.length}, saving ${human(saved)}.`
    : `\n${count} of ${candidates.length} are above the ${MAX_EDGE}px cap.`
)

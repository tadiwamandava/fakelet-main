import { Jimp } from 'jimp'
import { extname } from 'node:path'
import { stat, writeFile } from 'node:fs/promises'

/**
 * Shrinking uploaded images to the size the site actually displays them at.
 *
 * A photo straight from a phone or a stock library arrives around 3000px wide
 * and several megabytes. The widest an upload is ever drawn here is the card
 * editor's preview at roughly 450px, and a card in a column is 288px — so most
 * of what is downloaded on a first visit is discarded by the browser before
 * anything appears on screen.
 *
 * Nothing here touches the container, deliberately: the backfill script runs
 * this outside a booted application, so a dependency on the app logger would
 * make it unusable there. Callers get a result describing what happened and
 * decide for themselves whether it is worth reporting.
 */

/**
 * The longest edge an image is stored at.
 *
 * More than three times the widest slot in the layout, which leaves room for
 * high-density screens and for a future design that shows pictures larger,
 * while still cutting a camera-sized photo by roughly five times.
 */
export const MAX_EDGE = 1600

/** Visually indistinguishable from the original at these sizes. */
const JPEG_QUALITY = 80

/**
 * Formats safe to rewrite.
 *
 * GIF is excluded deliberately: the decoder only ever sees the first frame, so
 * "compressing" an animated one would quietly replace it with a still. WebP is
 * excluded because this decoder cannot read it at all — and being already a
 * compressed format, it is the least likely to be the problem.
 */
export const RESIZABLE_EXTNAMES = ['.jpg', '.jpeg', '.png']

export type ShrinkResult =
  /** Left alone, with the reason. */
  | { changed: false; reason: 'unsupported' | 'within-cap' | 'no-gain' | 'unreadable' }
  /** Rewritten in place. */
  | { changed: true; width: number; height: number; before: number; after: number }

/**
 * Rewrites an image in place at a sensible size.
 *
 * Deliberately total: an upload that cannot be shrunk is still a perfectly good
 * upload, so every failure path leaves the original file exactly as it was and
 * reports rather than throwing. Losing the optimisation is a far smaller harm
 * than failing the upload that triggered it.
 */
export async function shrinkStoredImage(filePath: string): Promise<ShrinkResult> {
  if (!RESIZABLE_EXTNAMES.includes(extname(filePath).toLowerCase())) {
    return { changed: false, reason: 'unsupported' }
  }

  try {
    const before = (await stat(filePath)).size
    const image = await Jimp.read(filePath)

    /**
     * Only images above the cap are touched. Re-encoding one that is already
     * small enough can make it *bigger* — an already-optimised JPEG re-encoded
     * at quality 80 measured 1.5x its original size — so leaving them alone is
     * both faster and safer.
     */
    if (image.bitmap.width <= MAX_EDGE && image.bitmap.height <= MAX_EDGE) {
      return { changed: false, reason: 'within-cap' }
    }

    image.scaleToFit({ w: MAX_EDGE, h: MAX_EDGE })

    const encoded =
      extname(filePath).toLowerCase() === '.png'
        ? await image.getBuffer('image/png')
        : await image.getBuffer('image/jpeg', { quality: JPEG_QUALITY })

    // Never trade a smaller file for a larger one, whatever the dimensions say.
    if (encoded.length >= before) return { changed: false, reason: 'no-gain' }

    await writeFile(filePath, encoded)

    return {
      changed: true,
      width: image.bitmap.width,
      height: image.bitmap.height,
      before,
      after: encoded.length,
    }
  } catch {
    return { changed: false, reason: 'unreadable' }
  }
}

/**
 * Reading a YouTube link.
 *
 * Cards store whatever URL was pasted and parse it at render time, so the
 * original form is still around when it is needed — which is what lets a Short
 * be recognised as one rather than flattened into a bare video id on save.
 */

export type YouTubeVideo = {
  id: string
  /** Shorts are filmed portrait, so they need a portrait frame. */
  vertical: boolean
}

/**
 * Every link shape YouTube hands out.
 *
 * Order matters only for readability; the ids are the same eleven characters in
 * all of them. `v=` is anchored to a `?` or `&` so it cannot match the middle of
 * some other parameter.
 */
const PATTERNS = [
  /youtube\.com\/shorts\/([\w-]{11})/i,
  /youtube\.com\/live\/([\w-]{11})/i,
  /youtube\.com\/embed\/([\w-]{11})/i,
  /youtu\.be\/([\w-]{11})/i,
  /[?&]v=([\w-]{11})/i,
]

export function parseYouTube(url: string | null | undefined): YouTubeVideo | null {
  if (!url) return null

  for (const pattern of PATTERNS) {
    const match = url.match(pattern)
    if (match) {
      /**
       * Orientation comes from the link, because that is all there is to go on
       * without asking YouTube. The same video is reachable at a /watch URL, so
       * a Short pasted in that form plays in a landscape frame — correct for
       * what was pasted, and the fix is to paste the Shorts link.
       */
      return { id: match[1], vertical: /youtube\.com\/shorts\//i.test(url) }
    }
  }

  return null
}

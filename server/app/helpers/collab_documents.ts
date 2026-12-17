import type * as Y from 'yjs'
import { getSchema } from '@tiptap/core'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from 'y-prosemirror'
import { editorExtensions, EDITOR_FIELD } from '#shared/editor_schema'
import { documentToPlain, toDocument } from '#helpers/rich_text'
import type { RichDocument } from '#helpers/rich_text'

/**
 * Turning a Y.Doc into HTML and back.
 *
 * Deliberately free of any database import: this is the part of collaborative
 * editing most worth testing on its own, and requiring a booted application to
 * exercise a pure conversion would make that awkward. Persistence lives in
 * #services/collab_service.
 */

/** A room the socket will accept, and which row its HTML belongs to. */
export type DocumentRef = { kind: 'card'; id: number } | { kind: 'board'; id: number }

/**
 * Parses a room name.
 *
 * Rooms are named by the client, so this is a validation boundary rather than a
 * convenience: anything that is not exactly `card:<id>` or `board:<id>` is
 * refused instead of being opened as a new empty document.
 */
export function parseDocumentName(name: string): DocumentRef | null {
  const match = /^(card|board):(\d+)$/.exec(name)
  if (!match) return null

  const id = Number(match[2])
  if (!Number.isSafeInteger(id) || id <= 0) return null

  return { kind: match[1] as 'card' | 'board', id }
}

export function documentName(ref: DocumentRef): string {
  return `${ref.kind}:${ref.id}`
}

/**
 * The Y.Doc's body as a Tiptap document, ready for storage.
 *
 * Stops at the node tree rather than going on to HTML: the tree is what is
 * stored, and rendering happens only where something needs to display it.
 */
export function renderDocument(doc: Y.Doc): RichDocument {
  return yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(EDITOR_FIELD)) as RichDocument
}

/**
 * Seeds a fresh Y.Doc from stored HTML, so the first person to open a document
 * sees the content that was already there.
 *
 * Only ever runs on a document with no Yjs state yet. Seeding one that already
 * has state would append the content rather than replace it, because a CRDT
 * merges rather than overwrites.
 */
export function seedDocument(doc: Y.Doc, content: unknown): void {
  const source = toDocument(content)
  if (!source.content || source.content.length === 0) return

  const fragment = doc.getXmlFragment(EDITOR_FIELD)
  if (fragment.length > 0) return

  prosemirrorJSONToYXmlFragment(getSchema(editorExtensions), source as never, fragment)
}

/**
 * Makes a document say exactly `content`, whatever it said before.
 *
 * For writes that arrive from outside the editor. The change is applied as an
 * edit to the existing document instead of starting a new one, because anyone
 * with it open holds its history: given an unrelated document under the same
 * name, their browser would merge the two and keep both texts.
 */
export function replaceDocument(doc: Y.Doc, content: unknown): void {
  const fragment = doc.getXmlFragment(EDITOR_FIELD)
  const source = toDocument(content)

  if (!source.content || source.content.length === 0) {
    fragment.delete(0, fragment.length)
    return
  }

  const schema = getSchema(editorExtensions)
  try {
    prosemirrorJSONToYXmlFragment(schema, source as never, fragment)
  } catch {
    // Nodes this editor does not know. Its readable text is still worth having.
    prosemirrorJSONToYXmlFragment(schema, toDocument(documentToPlain(source)) as never, fragment)
  }
}

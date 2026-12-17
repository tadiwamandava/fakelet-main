import * as Y from 'yjs'
import db from '@adonisjs/lucid/services/db'
import Board from '#models/board'
import Card from '#models/card'
import { documentName, replaceDocument } from '#helpers/collab_documents'
import type { DocumentRef } from '#helpers/collab_documents'
import { runningCollabServer } from '#services/collab_server'
import type { RichDocument } from '#helpers/rich_text'

/**
 * Where a collaborative document lives between sessions.
 *
 * Each one is persisted twice, on purpose. The Yjs state is what lets two
 * people type at once; the rendered HTML is what the public board, the token
 * API, search and the card previews actually read, none of which understand a
 * CRDT. The HTML is derived from the state on the server rather than sent up by
 * the client, so it cannot fall behind when the last editor closes their laptop
 * mid-sentence.
 */

/** The Yjs state for a room, or null the first time it is opened. */
export async function loadState(name: string): Promise<Uint8Array | null> {
  const row = await db.from('collab_documents').where('name', name).select('state').first()
  if (!row?.state) return null

  return new Uint8Array(row.state)
}

export async function storeState(name: string, state: Uint8Array): Promise<void> {
  await db
    .table('collab_documents')
    .insert({ name, state: Buffer.from(state), updated_at: new Date() })
    .onConflict('name')
    .merge(['state', 'updated_at'])
}

/**
 * What a document already holds, for seeding a Y.Doc the first time.
 *
 * Both models `consume` this column, so a row still holding plain text from
 * before this feature arrives here already shaped as a document — the tolerance
 * lives in the model rather than being repeated at every reader.
 */
export async function loadContent(ref: DocumentRef): Promise<RichDocument | null> {
  if (ref.kind === 'card') {
    const card = await Card.query().where('id', ref.id).where('is_deleted', false).first()
    return card?.description ?? null
  }

  const board = await Board.find(ref.id)
  return board?.document ?? null
}

/**
 * Writes the document back to the row the rest of the app reads.
 *
 * Goes through the model deliberately. The raw query builder would bypass the
 * column's `prepare` hook, and the symptom would be an object stringified by
 * the driver's own rules landing in a text column — the write would appear to
 * succeed and the row would be unreadable.
 */
export async function storeContent(ref: DocumentRef, content: RichDocument): Promise<void> {
  if (ref.kind === 'card') {
    const card = await Card.find(ref.id)
    if (!card) return

    card.description = content
    await card.save()
    return
  }

  const board = await Board.find(ref.id)
  if (!board) return

  board.document = content
  await board.save()
}

/**
 * Carries a description written outside the editor into its shared document.
 *
 * The editor reads the Yjs state, not the column, once a card has been edited
 * collaboratively. Without this a description set through the API would show on
 * the board until someone next opened the card, and then be overwritten by the
 * text it had replaced.
 */
export async function syncCardDescription(cardId: number, content: unknown): Promise<void> {
  const name = documentName({ kind: 'card', id: cardId })

  /**
   * With a server running, the edit goes through it, so anyone who has the card
   * open sees it arrive like any other person's typing. Disconnecting stores the
   * document and tells the rest of the board.
   */
  const server = await runningCollabServer()
  if (server) {
    const connection = await server.openDirectConnection(name)
    try {
      await connection.transact((doc) => replaceDocument(doc, content))
    } finally {
      await connection.disconnect()
    }
    return
  }

  // Never edited collaboratively, so the column is still what seeds the editor.
  const state = await loadState(name)
  if (!state) return

  const doc = new Y.Doc()
  Y.applyUpdate(doc, state)
  replaceDocument(doc, content)
  await storeState(name, Y.encodeStateAsUpdate(doc))
}

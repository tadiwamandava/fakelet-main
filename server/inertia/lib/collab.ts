import { useEffect, useState } from 'react'
import * as Y from 'yjs'
import { HocuspocusProvider } from '@hocuspocus/provider'

/**
 * The connection behind a collaborative editor.
 *
 * One socket per document, opened when an editor mounts and closed when it
 * unmounts — a card editor is a modal, so holding connections open for cards
 * nobody is looking at would be pure cost.
 */

export type CollabIdentity = { name: string; color: string }

type CollabPass = CollabIdentity & { token: string }

/**
 * A ticket for the socket, fetched from an authenticated route.
 *
 * The upgrade never reaches the router, so the session cookie cannot authorise
 * it. Fetched afresh for every connection rather than kept: a ticket lasts five
 * minutes and a board stays open far longer, so a remembered one would be
 * refused for every card opened, and every dropped connection resumed, after
 * that.
 */
async function fetchPass(): Promise<CollabPass> {
  const response = await fetch('/collab/ticket', {
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`collab ticket: ${response.status}`)
  return response.json()
}

export type CollabSession = {
  doc: Y.Doc
  provider: HocuspocusProvider
  identity: CollabIdentity
}

/**
 * Everyone currently in a document, including you.
 *
 * Read from Yjs awareness, which the caret extension already writes each
 * person's identity into — so presence costs no extra traffic, it is the same
 * channel that positions the carets.
 */
export function useCollabPeers(session: CollabSession | null): CollabIdentity[] {
  const [peers, setPeers] = useState<CollabIdentity[]>([])

  useEffect(() => {
    if (!session) {
      setPeers([])
      return
    }

    // Typed nullable because a provider can be built without awareness; ours
    // always has it, since the carets depend on it.
    const awareness = session.provider.awareness
    if (!awareness) return

    const read = () => {
      const seen = new Map<string, CollabIdentity>()

      for (const state of awareness.getStates().values()) {
        const user = (state as { user?: CollabIdentity })?.user
        if (!user?.name) continue

        /**
         * Keyed by name, so the same person with two tabs open counts once.
         * Otherwise reopening a card would inflate the count and make it look
         * like colleagues had arrived.
         */
        seen.set(user.name, user)
      }

      setPeers([...seen.values()])
    }

    read()
    awareness.on('change', read)
    return () => awareness.off('change', read)
  }, [session])

  return peers
}

export type CollabConnection = {
  /** Null until the document has synced for the first time. */
  session: CollabSession | null
  /** The server turned this person away, so nothing typed now would be saved. */
  refused: boolean
}

/**
 * Opens a document and keeps it open while the component is mounted.
 *
 * The session is null until the socket is ready, which is the editor's cue to
 * stay read-only: binding Tiptap to a document that has not synced yet shows an
 * empty box and then floods it with content, and anything typed in between is
 * merged in at the wrong place.
 */
export function useCollabDocument(name: string | null, enabled: boolean): CollabConnection {
  const [session, setSession] = useState<CollabSession | null>(null)
  const [refused, setRefused] = useState(false)

  useEffect(() => {
    if (!name || !enabled) return

    const doc = new Y.Doc()
    const url = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/collab`
    let identity: CollabIdentity | null = null

    const provider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      /** Called on every connection, including each reconnect. */
      token: async () => {
        const pass = await fetchPass()
        identity = { name: pass.name, color: pass.color }
        return pass.token
      },
      /**
       * Only surfaced once the document has synced, so the editor never binds to
       * a half-loaded document. A reconnect syncs again, and keeps the session it
       * has: replacing it would rebuild the editor under someone's cursor.
       */
      onSynced: () => {
        setRefused(false)
        setSession((current) => current ?? { doc, provider, identity: identity! })
      },
      /** Signed out, no longer an admin, or no ticket to be had. */
      onAuthenticationFailed: () => setRefused(true),
    })

    return () => {
      setSession(null)
      setRefused(false)
      provider.destroy()
    }
  }, [name, enabled])

  return { session, refused }
}

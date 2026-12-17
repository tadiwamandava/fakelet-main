import app from '@adonisjs/core/services/app'
import type { Hocuspocus } from '@hocuspocus/server'

/**
 * Reaching the running collaboration server from the rest of the app.
 *
 * It is held in the container rather than in a module variable because only the
 * HTTP process has one. Ace commands and seeders run the same services with no
 * socket open, and for them "there is no server" is an ordinary answer.
 */
declare module '@adonisjs/core/types' {
  interface ContainerBindings {
    collab: Hocuspocus
  }
}

/** Application-defined close code: the user may no longer edit. */
const ACCESS_REVOKED = { code: 4403, reason: 'Access revoked' }

export async function runningCollabServer(): Promise<Hocuspocus | null> {
  return app.container.hasBinding('collab') ? app.container.make('collab') : null
}

/**
 * Drops every document a user has open.
 *
 * A ticket is only checked when a socket connects, so without this someone
 * whose access has just been removed could go on typing for as long as they
 * kept the tab open. The socket itself is closed, not only the document, which
 * makes the browser reconnect and ask for a new ticket: a person who may still
 * edit carries on, and one who may not is refused there.
 *
 * Call after the transaction that changed their access has committed, or that
 * reconnect could be checked against the old row.
 */
export async function disconnectCollabUser(userId: number): Promise<void> {
  const server = await runningCollabServer()
  if (!server) return

  for (const document of server.documents.values()) {
    for (const connection of document.getConnections()) {
      if (connection.context?.user?.userId !== userId) continue

      connection.close(ACCESS_REVOKED)
      connection.webSocket.close(ACCESS_REVOKED.code, ACCESS_REVOKED.reason)
    }
  }
}

import type { Server as NodeHttpServer } from 'node:http'
import { test } from '@japa/runner'
import * as Y from 'yjs'
import { HocuspocusProvider } from '@hocuspocus/provider'
import app from '@adonisjs/core/services/app'
import env from '#start/env'
import testUtils from '@adonisjs/core/services/test_utils'
import Card from '#models/card'
import type User from '#models/user'
import * as admin from '#services/admin_writes'
import { documentToPlain } from '#helpers/rich_text'
import { issueCollabTicket } from '#helpers/collab_auth'
import { renderDocument, replaceDocument } from '#helpers/collab_documents'
import { loadState, syncCardDescription } from '#services/collab_service'
import { COLLAB_PATH, startCollaboration } from '#providers/collab_provider'
import { createBoard, createCard, createUser } from '#tests/helpers'

const textOf = (doc: Y.Doc) => documentToPlain(renderDocument(doc))

async function until(what: string, check: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 5000
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting until ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test.group('Collaboration', (group) => {
  const open: HocuspocusProvider[] = []

  /** What a browser does: a fresh ticket for every connection. */
  function connect(cardId: number, user: User, ticket?: string) {
    const client = {
      doc: new Y.Doc(),
      synced: false,
      refused: 0,
      provider: null as unknown as HocuspocusProvider,
    }
    client.provider = new HocuspocusProvider({
      url: `ws://${env.get('HOST')}:${env.get('PORT')}${COLLAB_PATH}`,
      name: `card:${cardId}`,
      document: client.doc,
      token: () => ticket ?? issueCollabTicket({ userId: user.id, name: user.email }),
      onSynced: () => void (client.synced = true),
      onAuthenticationFailed: () => void client.refused++,
    })
    open.push(client.provider)
    return client
  }

  group.setup(async () => {
    const server = await app.container.make('server')
    return startCollaboration(app, server.getNodeServer() as NodeHttpServer)
  })
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => open.splice(0).forEach((provider) => provider.destroy()))

  test('an API description reaches an open editor and survives its next edit', async ({
    assert,
    client,
  }) => {
    const { column } = await createBoard()
    const card = await createCard(column.id, { description: 'Old text' })
    const user = await createUser()
    const editor = connect(card.id, user)
    await until('the editor shows the old text', () => textOf(editor.doc) === 'Old text')

    const response = await client
      .put(`/api/v1/cards/${card.id}`)
      .withGuard('api')
      .loginAs(user)
      .json({ description: 'New text' })
    response.assertStatus(200)

    await until('the editor shows the new text', () => textOf(editor.doc) === 'New text')

    replaceDocument(editor.doc, 'New text, edited')
    await until('the edit is stored', async () => {
      const stored = await Card.findOrFail(card.id)
      return documentToPlain(stored.description) === 'New text, edited'
    })
    assert.equal(textOf(editor.doc), 'New text, edited')
  })

  test('an API description replaces the saved state of a closed card', async ({ assert }) => {
    const { column } = await createBoard()
    const card = await createCard(column.id, { description: 'Old text' })
    await syncCardDescription(card.id, 'Edited together')
    await syncCardDescription(card.id, 'New text')

    const doc = new Y.Doc()
    Y.applyUpdate(doc, (await loadState(`card:${card.id}`))!)
    assert.equal(textOf(doc), 'New text')

    await syncCardDescription(card.id, null)
    await card.refresh()
    assert.equal(documentToPlain(card.description), '')
  })

  test('revoking admin disconnects an open editor and keeps it out', async ({ assert }) => {
    const { column } = await createBoard()
    const card = await createCard(column.id, { description: 'Original' })
    const [master, user, colleague] = await Promise.all([
      createUser({ isMasterAdmin: true }),
      createUser(),
      createUser(),
    ])
    const editor = connect(card.id, user)
    const bystander = connect(card.id, colleague)
    await until('both are connected', () => editor.synced && bystander.synced)

    await admin.toggleAdmin(master.id, user.id)
    await until('the reconnect is refused', () => editor.refused > 0)

    replaceDocument(editor.doc, 'Vandalised')
    replaceDocument(bystander.doc, 'Still working')
    await until('the colleague’s edit is stored', async () => {
      const stored = await Card.findOrFail(card.id)
      return documentToPlain(stored.description) === 'Still working'
    })
    assert.equal(textOf(bystander.doc), 'Still working')
    assert.equal(bystander.refused, 0)
  })

  test('signing out everywhere voids tickets already issued', async ({ assert }) => {
    const { column } = await createBoard()
    const card = await createCard(column.id)
    const [master, user] = await Promise.all([createUser({ isMasterAdmin: true }), createUser()])
    const ticket = issueCollabTicket({ userId: user.id, name: user.email })
    await new Promise((resolve) => setTimeout(resolve, 5))

    await admin.forceSignOut(master.id, user.id)
    const stale = connect(card.id, user, ticket)
    await until('the old ticket is refused', () => stale.refused > 0)
    assert.isFalse(stale.synced)

    const fresh = connect(card.id, user)
    await until('a new ticket is accepted', () => fresh.synced)
  })
})
